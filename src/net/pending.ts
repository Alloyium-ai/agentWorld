import type { Action, Outcome } from '../core/types.ts';

type Pending = { action: Action; seq: number; tick: number; sent: number };

// Each sampled move is a distinct request for one observed tick. Never resend a
// missed input. Keep interactions and maneuvers exclusive until their result.
export class PendingActions {
  private queue: Pending[] = [];

  reset() { this.queue.length = 0; }

  admit(request: Pending, streamMoves: boolean) {
    if (this.queue.length) {
      if (!streamMoves || request.action.type !== 'move' || this.queue.length >= 3 ||
          this.queue.some(p => p.action.type !== 'move' || p.tick >= request.tick)) return false;
    }
    this.queue.push(request);
    return true;
  }

  settle(id: string, tick: number, results: Outcome[], report: (p: Pending, result: Outcome) => void) {
    // A higher signed result retires a missing lower sequence. The referee
    // rejects late arrivals for all sequences it has already passed.
    while (this.queue.length) {
      const pending = this.queue[0];
      const result = results.find(r => r.id === id && r.seq === pending.seq);
      if (!result && tick - pending.tick <= 20 &&
          !results.some(r => r.id === id && r.seq > pending.seq)) break;
      this.queue.shift();
      report(pending, result ?? { id, seq: pending.seq, status: 'unknown' });
    }
  }
}
