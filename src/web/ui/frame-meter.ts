// Sample the display clock, independently of the world's tick rate. Report
// four times a second, with a rolling second of intervals to damp jitter.
export class FrameMeter {
  private previous?: number;
  private intervals: number[] = [];
  private total = 0;
  private sinceReport = 0;

  reset() {
    this.previous = undefined;
    this.total = this.sinceReport = this.intervals.length = 0;
  }

  sample(time: number) {
    const last = this.previous;
    this.previous = time;
    if (last === undefined || time <= last) return;
    const dt = time - last;
    this.intervals.push(dt);
    this.total += dt;
    this.sinceReport += dt;
    if (this.sinceReport < 250) return;
    this.sinceReport = 0;
    let first = 0;
    while (this.total - this.intervals[first] >= 1000) this.total -= this.intervals[first++];
    if (first) this.intervals.splice(0, first);
    const sorted = this.intervals.slice().sort((a, b) => a - b);
    return {
      fps: Math.round(1000 * sorted.length / this.total),
      p95: sorted[Math.ceil(.95 * sorted.length) - 1]
    };
  }
}
