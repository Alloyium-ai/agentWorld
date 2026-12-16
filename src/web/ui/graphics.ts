import type { Quality } from '../art/resolution.ts';
import { element } from './display.ts';
import { FrameMeter } from './frame-meter.ts';

// Only local timings and the selected backend are displayed. No device
// identifier or performance sample is transmitted to the game server.
export class Graphics {
  private renderer = element<HTMLSelectElement>('renderer');
  private resolution = element<HTMLSelectElement>('quality');
  private show = element<HTMLInputElement>('showStats');
  private overlay = element('performance');
  private canvas?: HTMLCanvasElement;
  private backend = '';
  private meter = new FrameMeter();
  private firstFrame = true;

  constructor(change: (choice: string) => void) {
    const params = new URLSearchParams(location.search);
    const option = params.get('renderer');
    if (option === 'cpu' || option === 'webgl') this.renderer.value = option;
    const quality = params.get('quality');
    if (quality === 'performance' || quality === 'native') this.resolution.value = quality;
    this.show.checked = params.get('stats') !== '0';
    document.addEventListener('visibilitychange', () => this.meter.reset());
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
    this.meter.reset();
    this.firstFrame = true;
    this.overlay.hidden = !this.show.checked;
    this.overlay.textContent = '— FPS · ' + this.backend;
    element('frameRate').textContent = '—';
    element('bufferSize').textContent = '';
    element('timing').textContent = 'Measuring frame times…';
  }

  measure(time: number, latency: number) {
    if (!this.canvas) return;
    // The first callback includes building the scene and compiling shaders.
    // Start the play clock on the next callback, after that frame is drawn.
    if (this.firstFrame) {
      this.firstFrame = false;
      return;
    }
    const sample = this.meter.sample(time);
    if (!sample) return;
    const { fps, p95 } = sample;
    const size = this.canvas.width + ' × ' + this.canvas.height;
    element('frameRate').textContent = String(fps);
    element('bufferSize').textContent = size;
    element('timing').textContent = 'Frame p95 ' + p95.toFixed(1) + ' ms' +
      (latency ? ' · Last action ' + latency + ' ms' : '');
    this.overlay.textContent = fps + ' FPS · ' + this.backend;
  }
}
