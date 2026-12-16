import type { Action, Outcome, Player, State, Terrain } from '../core/types.ts';
import { FrameVerifier, Identity, type Intent, type Observation } from './protocol.ts';

type Pending = { action: Action; seq: number; sent: number };

// A headless agent and the browser differ only in how they select an action.
export class PlayerClient {
  state: State | null = null;
  terrain: Terrain | null = null;
  selfId = '';
  status: 'connecting' | 'verifying' | 'online' | 'offline' = 'connecting';
  detail = '';
  latency = 0;
  onResult: (result: Outcome, action: Action) => void = () => {};
  onObservation: (view: Observation) => void = () => {};
  onStop: (reason: string) => void = () => {};

  #base: URL;
  #name: string;
  #kind: Player['kind'];
  #pin?: string;
  #loadProfile?: (manifest: string) => Promise<Identity>;
  #socket?: WebSocket;
  #verifier?: FrameVerifier;
  #identity?: Identity;
  #lastSent = -1;
  #seq = 0;
  #pending?: Pending;
  #lastSeen = 0;
  #generation = 0;
  #watch?: ReturnType<typeof setInterval>;

  constructor(base: URL, name: string, kind: Player['kind'], pin?: string,
              loadProfile?: (manifest: string) => Promise<Identity>) {
    this.#loadProfile = loadProfile;
    this.#base = base;
    this.#name = name;
    this.#kind = kind;
    this.#pin = pin;
  }

  get saved() { return this.#verifier?.descriptor.version === '1.2'; }

  reconnect() {
    this.#generation++;
    this.#socket?.close();
    clearInterval(this.#watch);
    this.status = 'connecting';
    this.detail = '';
    this.#pending = undefined;
    this.state = null;
    this.#seq = 0;
    this.#lastSent = -1;
    this.#lastSeen = Date.now();
    this.#watch = setInterval(() => {
      if (Date.now() - this.#lastSeen > 6500) this.stop('No verified updates. Reconnect to try again.');
    }, 1000);
    const generation = this.#generation;
    this.#connect(generation).catch(e => { if (generation === this.#generation) this.stop(e.message); });
  }

  async #connect(generation: number) {
    if (!globalThis.crypto?.subtle) throw Error('Use HTTPS or localhost for signed play');
    const res = await fetch(new URL('/api/world', this.#base), {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) throw Error('World unavailable');
    const verifier = await FrameVerifier.open(await res.text(), this.#pin);
    const saved = verifier.descriptor.version === '1.2';
    if (saved && !this.#loadProfile) throw Error('Saved worlds require a player profile');
    const profile = saved ? await this.#loadProfile!(verifier.manifest) : undefined;
    const identity = await Identity.create();
    if (generation !== this.#generation) return;
    this.#pin = verifier.manifest;
    this.#identity = identity;
    this.selfId = identity.id;
    this.#verifier = verifier;
    this.terrain = verifier.descriptor.terrain;
    this.status = 'verifying';
    const url = new URL('/play', this.#base);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = this.#socket = new WebSocket(url);
    let joinedAt = -1;
    let queued = 0;
    let chain = Promise.resolve();
    ws.onclose = () => {
      if (generation === this.#generation) this.stop('Connection closed');
    };
    ws.onmessage = event => {
      if (generation !== this.#generation) return;
      if (++queued > 24 || typeof event.data !== 'string' || event.data.length > 262144) {
        return this.stop('Invalid or delayed stream');
      }
      chain = chain.then(async () => {
        queued--;
        const frame = JSON.parse(event.data);
        if (frame.type === 'error') throw Error('Request rejected');
        const obs = await verifier.verify(frame);
        if (!obs || generation !== this.#generation) return;
        const tick = obs.state.tick;
        this.#lastSeen = Date.now();
        if (!obs.state.players.some(p => p.id === this.selfId)) {
          if (this.status === 'online') return this.stop('Session expired');
          if (joinedAt < 0) {
            joinedAt = tick;
            const proof = await profile?.proof(verifier.manifest, identity.id, tick);
            if (generation !== this.#generation) return;
            this.#transmit({ type: 'join', id: identity.id, name: this.#name, kind: this.#kind, profile: proof }, tick);
          } else if (tick - joinedAt > 30) return this.stop('World full or admission timed out');
          return;
        }

        this.state = obs.state;
        this.status = 'online';
        const pending = this.#pending;
        if (pending) {
          const result = obs.results.find(r => r.id === this.selfId && r.seq === pending.seq);
          if (result) {
            this.#pending = undefined;
            this.latency = Math.round(performance.now() - pending.sent);
            this.onResult(result, pending.action);
          } else if (tick - this.#lastSent > 20) {
            // Never replay an action with unknown status. Fresh input uses a new sequence.
            this.#pending = undefined;
            this.onResult({ id: this.selfId, seq: pending.seq, status: 'unknown' }, pending.action);
          }
        }
        this.onObservation(obs);
        if (tick - this.#lastSent >= 50) this.#transmit({ type: 'ping', id: this.selfId }, tick);
      }).catch(e => { if (generation === this.#generation) this.stop(e.message); });
    };
  }

  #transmit(input: Intent, tick: number) {
    const ws = this.#socket!;
    this.#lastSent = tick;
    this.#identity!.sign({ manifest: this.#verifier!.manifest, tick, input }).then(envelope => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(envelope));
    }).catch(() => { if (ws === this.#socket) this.stop('Signing failed'); });
  }

  send(action: Action): boolean {
    if (!this.state || this.status !== 'online' || this.#pending || this.state.tick <= this.#lastSent) return false;
    const seq = ++this.#seq;
    this.#pending = { action, seq, sent: performance.now() };
    this.#transmit({
      type: 'act', id: this.selfId, seq, observedTick: this.state.tick, action
    }, this.state.tick);
    return true;
  }

  stop(reason = 'Disconnected') {
    this.#generation++;
    this.status = 'offline';
    this.detail = reason;
    clearInterval(this.#watch);
    this.#socket?.close();
    this.onStop(reason);
  }

  async leave() {
    const ws = this.#socket;
    if (this.status === 'online' && ws && this.state) {
      const envelope = await this.#identity!.sign({
        manifest: this.#verifier!.manifest, tick: this.state.tick, input: { type: 'leave', id: this.selfId }
      });
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(envelope));
    }
    this.stop();
  }
}
