import { createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../protocol/v1/input.schema.json' with { type: 'json' };
import type { Envelope, Observation, Request } from '../net/protocol.ts';
import type { Input } from '../core/types.ts';
import { allowed, genesis, rules, step } from '../core/world.ts';

const valid = new Ajv2020({ strict: true }).compile<Request>(schema);
export const capacity = 32;
export const lease = 150;

export function readIntent(envelope: Envelope, manifest: string): Request | null {
  try {
    if (typeof envelope.data !== 'string' || envelope.data.length > 1024 ||
        typeof envelope.signature !== 'string' || envelope.signature.length !== 88) return null;
    const request = JSON.parse(envelope.data);
    if (!valid(request) || request.manifest !== manifest) return null;
    const raw = Buffer.from(request.input.id, 'base64');
    if (raw.toString('base64') !== request.input.id) return null;
    const key = createPublicKey({
      format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }
    });
    return verify(null, Buffer.from(envelope.data), key, Buffer.from(envelope.signature, 'base64'))
      ? request : null;
  } catch {
    return null;
  }
}

export function attest(data: string, key: KeyObject): string {
  return sign(null, Buffer.from(data), key).toString('base64');
}

// Session rules are deterministic. Even a bad ingress cannot forge a player's identity.
// Leases use the committed tick count, never a machine's wall clock.
export class Referee {
  #manifest: string;
  #state = genesis();
  #sessions = new Map<string, { seen: number; seq: number }>();
  #retired = new Map<string, number>();

  constructor(manifest: string) {
    this.#manifest = manifest;
  }

  get tick() { return this.#state.tick; }

  apply(batch: Envelope[]): Observation {
    const inputs: Input[] = [];
    const depart = (id: string) => {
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
      const req = readIntent(envelope, this.#manifest);
      if (!req || req.tick > this.tick || this.tick - req.tick >= rules.maxAge) continue;
      const { input } = req;
      const { id } = input;
      const session = this.#sessions.get(id);
      if (input.type === 'join') {
        if (session || this.#retired.has(id) || this.#sessions.size >= capacity) continue;
        this.#sessions.set(id, { seen: this.tick, seq: 0 });
        inputs.push(input);
      } else if (session) {
        if (input.type === 'leave') {
          depart(id);
        } else if (input.type === 'ping') {
          session.seen = Math.max(session.seen, req.tick);
        } else if (input.seq > session.seq) {
          session.seen = Math.max(session.seen, req.tick);
          session.seq = input.seq;
          inputs.push(input);
        }
      }
    }
    const next = step(this.#state, inputs);
    this.#state = next.state;
    const hints = next.state.players.map(p => [p.id, allowed(next.state, p.id)]);
    return { manifest: this.#manifest, ...next, allowed: Object.fromEntries(hints) };
  }
}
