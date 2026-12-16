import type { Quality } from '../art/resolution.ts';
import { element } from './display.ts';

// Only local timings and the selected backend are displayed. No device
// identifier or performance sample is transmitted to the game server.
export class Graphics {
  private renderer = element<HTMLSelectElement>('renderer');
  private resolution = element<HTMLSelectElement>('quality');
  private show = element<HTMLInputElement>('showStats');
  private overlay = element('performance');
  private canvas?: HTMLCanvasElement;
  private backend = '';
  private previous = 0;
  private total = 0;
  private intervals: number[] = [];

  constructor(change: (choice: string) => void) {
    const params = new URLSearchParams(location.search);
    const option = params.get('renderer');
    if (option === 'cpu' || option === 'webgl') this.renderer.value = option;
    const quality = params.get('quality');
    if (quality === 'performance' || quality === 'native') this.resolution.value = quality;
    this.show.checked = params.get('stats') === '1';
    this.show.onchange = () => { this.overlay.hidden = !this.show.checked; };
    window.addEventListener('keydown', event => {
      if (event.code === 'KeyP' && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey &&
          !(event.target instanceof HTMLSelectElement)) this.show.click();
    });
    let current = this.choice;
    this.renderer.onchange = () => {
      try {
        change(this.choice);
        current = this.choice;
      } catch {
        this.renderer.value = current;
        element('renderHelp').textContent = 'Could not switch renderers. Your current view is still active.';
      }
    };
  }

  get choice() { return this.renderer.value; }
  get quality() { return this.resolution.value as Quality; }

  attach(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const cpu = canvas.dataset.renderer === 'cpu';
    const software = canvas.dataset.softwareGl === 'true';
    this.backend = cpu ? 'CPU' : software ? 'Software WebGL 2' : 'WebGL 2';
    element('backend').textContent = this.backend;
    element('qualityRow').hidden = cpu;
    element('renderHelp').textContent = cpu
      ? 'CPU mode uses reduced detail. For sharper graphics try WebGL 2 with browser graphics acceleration enabled.'
      : software
        ? 'Your browser reports software rendering. Try Automatic or enable graphics acceleration in your browser.'
        : 'Adaptive balances detail and frame time. Native favors sharpness. Performance draws fewer pixels.';
    this.previous = this.total = this.intervals.length = 0;
    this.overlay.hidden = !this.show.checked;
    this.overlay.textContent = this.backend;
    element('frameRate').textContent = '—';
    element('bufferSize').textContent = '';
    element('timing').textContent = 'Measuring frame times…';
  }

  measure(time: number, latency: number) {
    if (!this.canvas) return;
    const dt = this.previous ? time - this.previous : 0;
    this.previous = time;
    if (dt <= 0 || dt > 1000) {
      this.total = this.intervals.length = 0;
      return;
    }
    this.total += dt;
    this.intervals.push(dt);
    if (this.total < 1000) return;
    const fps = Math.round(1000 * this.intervals.length / this.total);
    this.intervals.sort((a, b) => a - b);
    const p95 = this.intervals[Math.ceil(.95 * this.intervals.length) - 1];
    const size = this.canvas.width + ' × ' + this.canvas.height;
    element('frameRate').textContent = String(fps);
    element('bufferSize').textContent = size;
    element('timing').textContent = 'Frame p95 ' + p95.toFixed(1) + ' ms' +
      (latency ? ' · Last action ' + latency + ' ms' : '');
    this.overlay.textContent = fps + ' FPS · ' + this.backend;
    this.total = this.intervals.length = 0;
  }
}
