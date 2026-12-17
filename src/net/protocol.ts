import { expand, type Patch } from './delta.ts';
import { canonical } from '../core/canonical.ts';
import { coinfall } from '../core/coinfall.ts';
import { civic } from '../core/civic.ts';
import { lounge, venueRules } from '../core/lounge.ts';
import { archipelago } from '../core/islands.ts';
import type { Action, Input, Step, Terrain } from '../core/types.ts';

export interface Descriptor {
  version: '1.1' | '1.2';
  profile: 'lockstep';
  world: string;
  epoch: string;
  tickHz: 10;
  rulesDigest: string;
  terrain: Terrain;
  validators: string[];
}
export type ProfileProof = { id: string; signature: string };
export const profileMessage = (manifest: string, session: string, tick: number) =>
  JSON.stringify(['agentWorld/profile/1', manifest, session, tick]);
export type Intent = (Input & { profile?: ProfileProof }) | { type: 'ping'; id: string };
export type Request = { manifest: string; tick: number; input: Intent };
export type Envelope = { data: string; signature: string };
export type Observation = Step & { venueDigest?: string; coinfallDigest?: string; civicDigest?: string; saveDigest?: string; manifest: string; allowed: Record<string, Action[]> };
export type Vote = { index: number; signature: string };
export type Delta = { type: 'delta'; base: number; tick: number; patch: Patch; signatures: Vote[] };
export type Frame = { type: 'frame'; data: string; signatures: Vote[] };

export const encode = (text: string) => new TextEncoder().encode(text);
export const base64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
export const unbase64 = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));

export async function fingerprint(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export class Identity {
  id: string;
  #key: CryptoKey;
  private constructor(id: string, key: CryptoKey) {
    this.id = id;
    this.#key = key;
  }

  static async create() {
    const pair = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']) as CryptoKeyPair;
    return Identity.fromPair(pair);
  }

  static async fromPair(pair: CryptoKeyPair) {
    return new Identity(base64(await crypto.subtle.exportKey('raw', pair.publicKey)), pair.privateKey);
  }

  async proof(manifest: string, session: string, tick: number): Promise<ProfileProof> {
    const data = encode(profileMessage(manifest, session, tick));
    return { id: this.id, signature: base64(await crypto.subtle.sign('Ed25519', this.#key, data)) };
  }

  async sign(request: Request): Promise<Envelope> {
    const data = JSON.stringify(request);
    const signature = base64(await crypto.subtle.sign('Ed25519', this.#key, encode(data)));
    return { data, signature };
  }
}

export class FrameVerifier {
  readonly descriptor: Descriptor;
  readonly manifest: string;
  #keys: CryptoKey[];
  #venue?: string;
  #city?: string;
  #civic?: string;
  #tick = -1;
  #data = '';

  private constructor(descriptor: Descriptor, manifest: string, keys: CryptoKey[]) {
    this.descriptor = descriptor;
    this.manifest = manifest;
    this.#keys = keys;
  }

  static async open(text: string, pin?: string) {
    if (text.length > 65536) throw Error('Oversized descriptor');
    const manifest = await fingerprint(text);
    if (pin !== undefined && manifest !== pin) throw Error('World fingerprint changed');
    const d: Descriptor = JSON.parse(text);
    if (d.profile !== 'lockstep' || !['1.1', '1.2'].includes(d.version) || d.tickHz !== 10 ||
        (d.world === 'tidelands' ? JSON.stringify(d.terrain) !== JSON.stringify(archipelago)
          : d.terrain.radius !== 50_000 || !!d.terrain.layout) || d.terrain.obstacles.length > 512 ||
        d.validators.length !== 4 || new Set(d.validators).size !== 4) {
      throw Error('Unsupported world');
    }
    const keys = await Promise.all(d.validators.map(key => {
      const raw = unbase64(key);
      if (raw.length !== 32 || base64(raw.buffer) !== key) throw Error('Invalid validator key');
      return crypto.subtle.importKey('raw', raw, 'Ed25519', false, ['verify']);
    }));
    const verifier = new FrameVerifier(d, manifest, keys);
    if (d.terrain.layout) {
      verifier.#venue = await fingerprint(canonical(venueRules));
      verifier.#city = await fingerprint(canonical(coinfall));
      verifier.#civic = await fingerprint(canonical(civic));
    }
    return verifier;
  }

  async verify(packet: Frame | Delta): Promise<Observation | null> {
    if (packet.type === 'delta' && (!this.#data || packet.base !== this.#tick || packet.tick <= packet.base)) {
      throw Error('Missing delta base. Reconnect for a fresh snapshot.');
    }
    const frame: Frame = packet.type === 'delta'
      ? { type: 'frame', data: expand(this.#data, packet.patch), signatures: packet.signatures }
      : packet;
    if (frame.type !== 'frame' || frame.data.length > 131072 || frame.signatures.length > 4) {
      throw Error('Invalid frame');
    }
    const bytes = encode(frame.data);
    const votes = await Promise.all(frame.signatures.map(async ({ index, signature }) => {
      if (!Number.isInteger(index) || !this.#keys[index]) return -1;
      return await crypto.subtle.verify('Ed25519', this.#keys[index], unbase64(signature), bytes)
        ? index : -1;
    }));
    if (new Set(votes.filter(v => v >= 0)).size < 3) throw Error('Insufficient valid signatures');
    const obs: Observation = JSON.parse(frame.data);
    if (obs.manifest !== this.manifest || !Number.isSafeInteger(obs.state.tick)) throw Error('Wrong world');
    if (this.descriptor.version === '1.2' && !/^[0-9a-f]{64}$/.test(obs.saveDigest ?? '')) {
      throw Error('Missing checkpoint digest');
    }
    if (!!obs.state.forest !== !!this.descriptor.terrain.layout) throw Error('Map mismatch');
    if (obs.civicDigest !== undefined && (obs.civicDigest !== this.#civic || !obs.coinfallDigest) ||
        !obs.civicDigest && (obs.state.gardens || Object.values(obs.allowed).some(list=>list.some(a=>a.type==='rebuild')))) {
      throw Error('Unsupported civic rules');
    }
    // Old Tidelands saves and frames have no indoor extension.
    if (obs.venueDigest !== undefined && obs.venueDigest !== this.#venue ||
        obs.coinfallDigest !== undefined && obs.coinfallDigest !== this.#city ||
        obs.state.players.some(p => {
          if (p.survey && !obs.coinfallDigest) return true;
          if (!p.room) return false;
          if (p.room.id === coinfall.id) return !obs.coinfallDigest;
          return !obs.venueDigest || p.room.id !== lounge.id;
        })) {
      throw Error('Unsupported venue');
    }
    if (packet.type === 'delta' && packet.tick !== obs.state.tick) throw Error('Wrong delta tick');
    if (obs.state.tick <= this.#tick) return null;
    this.#data = frame.data;
    this.#tick = obs.state.tick;
    return obs;
  }
}
