import type { NatsConnection } from '@nats-io/transport-node';
import { diff, expand, type Patch } from '../net/delta.ts';
import type { Vote } from '../net/protocol.ts';

export type FullVote = Vote & { data: string; snapshot?: string };
export type VotePacket = FullVote | (Vote & { base: number; patch: Patch; checkpoint?: Patch });

// Keep the private recovery bytes on the trusted broker connection. Each
// validator can independently repair a late gateway or dropped NATS message.
export class VotePublisher {
  private last?: FullVote;
  private tick = 0;
  private repaired = -Infinity;
  private send: (packet: VotePacket) => void;

  constructor(nc: NatsConnection, subject: string, index: number) {
    this.send = packet => nc.publish(subject, JSON.stringify(packet));
    nc.subscribe(subject + '.bootstrap.' + index, {
      callback: error => {
        if (error || !this.last || performance.now() - this.repaired < 500) return;
        this.repaired = performance.now();
        this.send(this.last);
      }
    });
  }

  publish(tick: number, vote: FullVote) {
    if (this.last) {
      const checkpoint = this.last.snapshot && vote.snapshot
        ? diff(this.last.snapshot, vote.snapshot) : undefined;
      this.send({ index: vote.index, signature: vote.signature, base: this.tick,
        patch: diff(this.last.data, vote.data), checkpoint });
    } else this.send(vote);
    this.tick = tick;
    this.last = vote;
  }
}

export class VoteReader {
  private latest = new Map<number, { tick: number; vote: FullVote }>();
  private requested = new Map<number, number>();
  private request: (index: number) => void;

  constructor(request: (index: number) => void) {
    this.request = request;
  }

  read(packet: VotePacket): FullVote | undefined {
    if (!('base' in packet)) return packet;
    const { index, signature, base, patch, checkpoint } = packet;
    if (!Number.isInteger(index) || index < 0 || index > 3) return;
    const prev = this.latest.get(index);
    if (!prev || base !== prev.tick) {
      if ((!prev || base > prev.tick) && performance.now() - (this.requested.get(index) ?? -Infinity) >= 500) {
        this.requested.set(index, performance.now());
        this.request(index);
      }
      return;
    }
    const data = expand(prev.vote.data, patch);
    const snapshot = checkpoint && prev.vote.snapshot
      ? expand(prev.vote.snapshot, checkpoint, 524288) : undefined;
    return { index, signature, data, snapshot };
  }

  // Advance each baseline only on authenticated votes, including late fourth
  // votes for an already confirmed tick. These may never overwrite newer ones.
  accept(vote: FullVote, tick: number) {
    if (tick > (this.latest.get(vote.index)?.tick ?? -1)) this.latest.set(vote.index, { tick, vote });
  }
}
