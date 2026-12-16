import {
  BasicShadowMap, WebGLRenderer,
  type Mesh, type Object3D, type PerspectiveCamera, type Scene
} from 'three';

export interface WorldView {
  readonly domElement: HTMLCanvasElement;
  pixelBudget(elapsed: number, dt: number): number;
  resize(width: number, height: number, scale: number): void;
  render(camera: PerspectiveCamera, actors: Iterable<Object3D>, crates: Iterable<Mesh>): void;
  dispose(): void;
}

export function softwareRendering() {
  const choice = new URLSearchParams(location.search).get('renderer');
  if (choice === 'cpu' || choice === 'webgl') return choice === 'cpu';
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const name = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : '';
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|software rasterizer|softpipe/i.test(name);
}

export class GpuView implements WorldView {
  readonly domElement: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly stage: Scene;
  private samples = 0;
  private cost = 0;
  private budget = 2_000_000;

  constructor(canvas: HTMLCanvasElement, stage: Scene) {
    this.domElement = canvas;
    this.stage = stage;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    // Draw opaque objects front to back to avoid shading hidden surfaces.
    this.renderer.setOpaqueSort((a, b) => a.renderOrder - b.renderOrder || a.z - b.z || a.id - b.id);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = BasicShadowMap;
    // Static props cast shadows once. Players and loot have moving contact shadows.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
  }

  pixelBudget(elapsed: number, dt: number) {
    // Ignore startup shader compilation and occasional long stalls.
    if (elapsed > .5 && dt > 0 && dt < .5) {
      this.cost += dt;
      if (++this.samples === 12) {
        const average = this.cost / this.samples;
        const current = this.domElement.width * this.domElement.height;
        if (average > .047 && current > 430_000) this.budget = Math.max(420_000, current * .034 / average);
        if (average < .021 && current > this.budget * .96) this.budget = Math.min(2_000_000, this.budget * 1.25);
        this.cost = this.samples = 0;
      }
    }
    return this.budget;
  }

  resize(width: number, height: number, scale: number) {
    this.renderer.setPixelRatio(scale);
    this.renderer.setSize(width, height, false);
  }

  render(camera: PerspectiveCamera) {
    this.renderer.render(this.stage, camera);
  }

  dispose() {
    this.renderer.dispose();
  }
}
