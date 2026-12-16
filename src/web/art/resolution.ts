export type Quality = 'adaptive' | 'native' | 'performance';

const hd = 1280 * 720;
const fullHD = 1920 * 1080;
const quadHD = 2560 * 1440;
const ultraHD = 3840 * 2160;

// Scale only after a sustained change in frame time. Frequent resizes themselves
// cost frames, particularly on high-DPI displays with multisampling enabled.
export class Resolution {
  private pixels = fullHD;
  private samples = 0;
  private seconds = 0;
  private fastWindows = 0;
  private mode: Quality = 'adaptive';

  budget(quality: Quality, elapsed: number, dt: number, current: number) {
    if (this.mode !== quality) {
      this.mode = quality;
      this.pixels = quality === 'performance' ? hd : fullHD;
      this.samples = this.seconds = this.fastWindows = 0;
    }
    if (quality === 'native') return ultraHD;
    if (elapsed < 1 || dt <= 0 || dt > .25) return this.pixels;
    this.samples++;
    this.seconds += dt;
    if (this.seconds < .8 || this.samples < 8) return this.pixels;
    const mean = this.seconds / this.samples;
    this.samples = this.seconds = 0;
    const floor = quality === 'performance' ? 420_000 : hd;
    const ceiling = quality === 'performance' ? hd : quadHD;
    if (mean > .022 && current > floor * 1.02) {
      this.pixels = Math.max(floor, Math.floor(current * Math.max(.6, .018 / mean)));
    }
    this.fastWindows = mean < .018 && current >= this.pixels * .98 ? this.fastWindows + 1 : 0;
    if (this.fastWindows >= 3) {
      this.pixels = Math.min(ceiling, Math.round(this.pixels * 1.2));
      this.fastWindows = 0;
    }
    return this.pixels;
  }
}
