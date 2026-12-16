import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { jetstream, type JetStreamClient } from '@nats-io/jetstream';
import type { NatsConnection } from '@nats-io/transport-node';
import { rulesDigest } from '../core/replay.ts';
import { fingerprint, type Descriptor, type Envelope } from '../net/protocol.ts';
import { bus, serverList, streamName, subjects } from './cluster.ts';
import { attest, readIntent, Referee } from './referee.ts';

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
  #timer?: NodeJS.Timeout;

  constructor(nc: NatsConnection, manifest: string, index: number, key: KeyObject) {
    this.#nc = nc;
    this.#js = jetstream(nc, { timeout: 1000 });
    this.#index = index;
    this.#key = key;
    this.#manifest = manifest;
    this.#subject = subjects(manifest);
    this.#referee = new Referee(manifest);
  }

  #schedule() {
    clearTimeout(this.#timer);
    const previous = this.#referee.tick;
    // Rotate first proposal duty. Another replica fills the slot if the first is absent.
    const delay = 100 + 12 * ((this.#index - previous % 4 + 4) % 4);
    this.#timer = setTimeout(async () => {
      const batch = JSON.stringify([...this.#pending.values()].slice(0, 64));
      try {
        await this.#js.publish(this.#subject.ticks, batch, { expect: { lastSequence: previous } });
      } catch {
        // A lost race or interrupted broker connection must never advance local state.
        if (this.#referee.tick === previous) this.#schedule();
      }
    }, delay);
  }

  async run() {
    this.#nc.subscribe(this.#subject.inputs, {
      callback: (error, msg) => {
        if (error || msg.data.length > 2048 || this.#pending.size >= 128) return;
        try {
          const envelope = msg.json<Envelope>();
          if (readIntent(envelope, this.#manifest)) this.#pending.set(envelope.signature, envelope);
        } catch { /* Ignore corrupt traffic before admission. */ }
      }
    });
    const consumer = await this.#js.consumers.get(streamName(this.#manifest));
    const commits = await consumer.consume();
    this.#schedule();
    for await (const entry of commits) {
      if (entry.seq <= this.#referee.tick) continue;
      if (entry.seq !== this.#referee.tick + 1) throw Error('Missing tick, refusing to sign');
      const batch = entry.json<Envelope[]>();
      const data = JSON.stringify(this.#referee.apply(batch));
      for (const envelope of batch) this.#pending.delete(envelope.signature);
      const vote = { index: this.#index, signature: attest(data, this.#key), data };
      this.#nc.publish(this.#subject.votes, JSON.stringify(vote));
      this.#schedule();
    }
    throw Error('Commit stream ended');
  }
}

if (import.meta.main) {
  const [file, privateKey] = process.argv.slice(2);
  const text = readFileSync(file, 'utf8');
  const descriptor: Descriptor = JSON.parse(text);
  const key = createPrivateKey(readFileSync(privateKey));
  const pub = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  const index = descriptor.validators.indexOf(pub);
  if (index < 0 || descriptor.rulesDigest !== rulesDigest) throw Error('Key or ruleset mismatch');
  const nc = await bus(serverList());
  await new Replica(nc, await fingerprint(text), index, key).run();
}
