import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { jetstream, jetstreamManager, type JetStreamClient } from '@nats-io/jetstream';
import { TimeoutError, type NatsConnection } from '@nats-io/transport-node';
import { islandDigest, rulesDigest } from '../core/replay.ts';
import { FrameVerifier, type Envelope } from '../net/protocol.ts';
import { bus, serverList, streamName, subjects } from './cluster.ts';
import { VotePublisher } from './votes.ts';
import { attest, checkpointDigest, readIntent, Referee } from './referee.ts';

// A freshly provisioned stream can take longer than one request deadline to
// elect a leader. Only retry the initial read. Never vote without history.
export async function initialSequence(read: () => Promise<{ state: { first_seq:number; last_seq:number } }>) {
  for (let attempt = 1; ; attempt++) {
    try {
      const { state } = await read();
      if (state.first_seq > 1) throw Error('Missing genesis history, refusing to sign');
      return state.last_seq;
    } catch (error) {
      if (!(error instanceof TimeoutError) || attempt >= 3) throw error;
    }
  }
}

// Replicas propose the next batch to the same Raft-replicated stream. A compare-and-set
// precondition admits at most one proposal per position. Only committed entries execute.
export class Replica {
  #nc: NatsConnection;
  #js: JetStreamClient;
  #referee: Referee;
  #pending = new Map<string, Envelope>();
  #index: number;
  #key: KeyObject;
  #subject: ReturnType<typeof subjects>;
  #manifest: string;
  #known = 0;
  #wake?: () => void;

  constructor(nc: NatsConnection, manifest: string, index: number, key: KeyObject,
              referee = new Referee(manifest)) {
    this.#nc = nc;
    this.#js = jetstream(nc, { timeout: 1000 });
    this.#index = index;
    this.#key = key;
    this.#manifest = manifest;
    this.#subject = subjects(manifest);
    this.#referee = referee;
  }

  async #propose(previous: number) {
    // Rotate first proposal duty. Other replicas fill a missing slot after a short delay.
    const delay = 100 + 12 * ((this.#index - previous % 4 + 4) % 4);
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, delay);
      this.#wake = () => { clearTimeout(timer); resolve(); };
    });
    this.#wake = undefined;
    if (this.#known > previous) return;
    const batch = JSON.stringify([...this.#pending.values()].slice(0, 64));
    try {
      const ack = await this.#js.publish(this.#subject.ticks, batch, { expect: { lastSequence: previous } });
      this.#nc.publish(this.#subject.hints, String(ack.seq));
    } catch {
      // A CAS race or lost response is ambiguous. Read the committed slot either way.
    }
  }

  async run() {
    const publisher = new VotePublisher(this.#nc, this.#subject.votes, this.#index);
    this.#nc.subscribe(this.#subject.inputs, {
      callback: (error, msg) => {
        if (error || msg.data.length > 2048 || this.#pending.size >= 128) return;
        try {
          const envelope = msg.json<Envelope>();
          if (readIntent(envelope, this.#manifest, this.#referee.saved)) this.#pending.set(envelope.signature, envelope);
        } catch { /* Ignore corrupt traffic before admission. */ }
      }
    });
    // Notifications reduce latency only. Re-read the exact next committed slot even
    // when no notification arrives, including through a broker leader election.
    this.#nc.subscribe(this.#subject.hints, {
      callback: (error, msg) => {
        if (error) return;
        const seq = Number(msg.string());
        if (!Number.isSafeInteger(seq) || seq <= this.#known) return;
        this.#known = seq;
        this.#wake?.();
      }
    });
    const stream = streamName(this.#manifest);
    const { streams } = await jetstreamManager(this.#nc, { timeout: 1000 });
    const sequence = await initialSequence(() => streams.info(stream));
    this.#known = Math.max(this.#known, sequence);
    const offset = this.#referee.tick; // Each launcher boot creates a fresh RAM stream.
    while (!this.#nc.isClosed()) {
      const previous = this.#referee.tick - offset;
      if (this.#known <= previous) await this.#propose(previous);
      let entry;
      try {
        entry = await streams.getMessage(stream, { seq: previous + 1 });
      } catch {
        // Reconnects and election gaps must never skip a position or sign a proposal.
        this.#known = previous;
        continue;
      }
      if (!entry) {
        this.#known = previous;
        continue;
      }
      if (entry.seq !== previous + 1) throw Error('Missing tick, refusing to sign');
      const batch = entry.json<Envelope[]>();
      const observation = this.#referee.apply(batch);
      const snapshot = this.#referee.checkpoint();
      if (snapshot) observation.saveDigest = checkpointDigest(snapshot);
      const data = JSON.stringify(observation);
      for (const envelope of batch) this.#pending.delete(envelope.signature);
      const vote = { index: this.#index, signature: attest(data, this.#key), data, snapshot };
      publisher.publish(observation.state.tick, vote);
    }
    throw Error('Replication connection closed');
  }
}

if (import.meta.main) {
  const [file, privateKey, bootstrap] = process.argv.slice(2);
  const text = readFileSync(file, 'utf8');
  const { descriptor, manifest } = await FrameVerifier.open(text);
  const key = createPrivateKey(readFileSync(privateKey));
  const pub = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  const index = descriptor.validators.indexOf(pub);
  const islands = descriptor.world === 'tidelands';
  if (index < 0 || descriptor.rulesDigest !== (islands ? islandDigest : rulesDigest)) throw Error('Key or ruleset mismatch');
  const saved = descriptor.version === '1.2';
  if (saved !== !!bootstrap) throw Error('Saved replicas require the local launcher');
  const initial = bootstrap ? JSON.parse(readFileSync(bootstrap, 'utf8')) : undefined;
  const referee = new Referee(manifest, saved, initial, islands);
  const nc = await bus(serverList());
  await new Replica(nc, manifest, index, key, referee).run();
}
