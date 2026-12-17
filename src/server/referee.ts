import { createHash, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../protocol/v1/input.schema.json' with { type: 'json' };
import savedSchema from '../../protocol/v1/input-1.2.schema.json' with { type: 'json' };
import { profileMessage, type Envelope, type Observation, type Request } from '../net/protocol.ts';
import type { Input, Player, State } from '../core/types.ts';
import { civicDigest, coinfallDigest, venueDigest } from '../core/replay.ts';
import { allowed, genesis, rules, step } from '../core/world.ts';

const valid = new Ajv2020({ strict: true }).compile<Request>(schema);
const validSaved = new Ajv2020({ strict: true }).compile<Request>(savedSchema);
export const capacity = 32;
export const lease = 150;
export const profileLimit = 256;

function authentic(id: string, data: string, signature: string) {
  const raw = Buffer.from(id, 'base64');
  if (raw.toString('base64') !== id) return false;
  const key = createPublicKey({
    format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }
  });
  return verify(null, Buffer.from(data), key, Buffer.from(signature, 'base64'));
}

export function readIntent(envelope: Envelope, manifest: string, saved = false): Request | null {
  try {
    if (typeof envelope.data !== 'string' || envelope.data.length > 1024 ||
        typeof envelope.signature !== 'string' || envelope.signature.length !== 88) return null;
    const request = JSON.parse(envelope.data);
    const validate = saved ? validSaved : valid;
    if (!validate(request) || request.manifest !== manifest) return null;
    const { input, tick } = request;
    if (!authentic(input.id, envelope.data, envelope.signature)) return null;
    if (saved && input.type === 'join') {
      const proof = input.profile!;
      if (!authentic(proof.id, profileMessage(manifest, input.id, tick), proof.signature)) return null;
    }
    return request;
  } catch {
    return null;
  }
}

export function attest(data: string, key: KeyObject): string {
  return sign(null, Buffer.from(data), key).toString('base64');
}

export type Checkpoint = {
  format: 1;
  manifest: string;
  state: State;
  active: [string, string][];
  offline: [string, Player][];
};
export const checkpointDigest = (raw: string) => createHash('sha256').update(raw).digest('hex');

// Session rules are deterministic. Leases use committed ticks, never a machine's wall clock.
export class Referee {
  #manifest: string;
  #state: State;
  #sessions = new Map<string, { seen: number; seq: number; owner?: string }>();
  #retired = new Map<string, number>();
  #offline = new Map<string, Player>();
  #bootTick = -1;
  readonly saved: boolean;

  constructor(manifest: string, saved = false, checkpoint?: Checkpoint, islands = false) {
    this.#state = genesis(islands);
    if (checkpoint && Boolean(checkpoint.state.forest) !== islands) throw Error('Wrong checkpoint map');
    this.#manifest = manifest;
    this.saved = saved;
    if (!checkpoint) return;
    if (!saved || checkpoint.format !== 1 || checkpoint.manifest !== manifest) throw Error('Wrong checkpoint');
    // A fresh stream revokes all previous leases. Suspend active players exactly where
    // they were confirmed. All new joins must refer to a post-restart observation.
    this.#bootTick = checkpoint.state.tick;
    this.#state = { ...checkpoint.state, players: [] };
    this.#offline = new Map(checkpoint.offline);
    const owners = new Map(checkpoint.active);
    for (const player of checkpoint.state.players) {
      const owner = owners.get(player.id);
      if (!owner || this.#offline.has(owner)) throw Error('Invalid checkpoint ownership');
      const restored = { ...player };
      delete restored.harvesting;
      this.#offline.set(owner, restored);
    }
    if (this.#offline.size !== checkpoint.offline.length + checkpoint.active.length ||
        this.#offline.size > profileLimit) throw Error('Invalid profile count');
  }

  get tick() { return this.#state.tick; }

  checkpoint(): string | undefined {
    if (!this.saved) return;
    const snapshot: Checkpoint = {
      format: 1, manifest: this.#manifest, state: this.#state,
      active: [...this.#sessions].map(([id, session]) => [id, session.owner!]),
      offline: [...this.#offline]
    };
    return JSON.stringify(snapshot);
  }

  apply(batch: Envelope[]): Observation {
    const inputs: Input[] = [];
    const touched = new Set<string>();
    const resumes = new Map<string, Player>();
    const depart = (id: string) => {
      const owner = this.#sessions.get(id)?.owner;
      if (owner) {
        const player = { ...this.#state.players.find(p => p.id === id)! };
        delete player.harvesting;
        this.#offline.set(owner, player);
      }
      this.#sessions.delete(id);
      this.#retired.set(id, this.tick);
      inputs.push({ type: 'leave', id });
    };
    for (const [id, when] of this.#retired) {
      if (this.tick - when > rules.maxAge) this.#retired.delete(id);
    }
    for (const [id, session] of this.#sessions) {
      if (this.tick - session.seen >= lease) depart(id);
    }

    for (const envelope of batch.slice(0, 64)) {
      const req = readIntent(envelope, this.#manifest, this.saved);
      if (!req || req.tick <= this.#bootTick || req.tick > this.tick || this.tick - req.tick >= rules.maxAge) continue;
      const { input } = req;
      const { id } = input;
      const session = this.#sessions.get(id);
      // Never suspend a stale pre-action player or duplicate a pack by switching
      // sessions between an action and step() in the same batch.
      const owner = input.type === 'join' ? input.profile?.id : session?.owner;
      if (owner && touched.has(owner)) continue;
      if (input.type === 'join') {
        if (session || this.#retired.has(id)) continue;
        if (owner) {
          const prior = [...this.#sessions].find(([, s]) => s.owner === owner);
          if (prior) depart(prior[0]);
          if (!this.#offline.has(owner) && this.#offline.size + this.#sessions.size >= profileLimit) continue;
        }
        if (this.#sessions.size >= capacity) continue;
        if (owner) {
          const player = this.#offline.get(owner);
          if (player) resumes.set(id, player);
          this.#offline.delete(owner);
          touched.add(owner);
        }
        this.#sessions.set(id, { seen: this.tick, seq: 0, owner });
        inputs.push(input);
      } else if (session) {
        if (input.type === 'leave') {
          depart(id);
          if (owner) touched.add(owner);
        } else if (input.type === 'ping') {
          session.seen = Math.max(session.seen, req.tick);
        } else if (input.seq > session.seq) {
          session.seen = Math.max(session.seen, req.tick);
          session.seq = input.seq;
          inputs.push(input);
          if (owner) touched.add(owner);
        }
      }
    }
    const next = step(this.#state, inputs);
    this.#state = next.state;
    for (const player of this.#state.players) {
      const previous = resumes.get(player.id);
      if (previous) Object.assign(player, previous, { id: player.id, name: player.name, kind: player.kind });
    }
    const hints = next.state.players.map(p => [p.id, allowed(next.state, p.id)]);
    return { manifest: this.#manifest, ...next, ...(next.state.forest && { venueDigest, coinfallDigest, civicDigest }), allowed: Object.fromEntries(hints) };
  }
}
