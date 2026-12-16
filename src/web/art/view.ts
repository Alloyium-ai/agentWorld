import {
  BasicShadowMap, WebGLRenderer,
  type Mesh, type Object3D, type PerspectiveCamera, type Scene
} from 'three';
import { Resolution, type Quality } from './resolution.ts';

export interface WorldView {
  readonly domElement: HTMLCanvasElement;
  pixelBudget(elapsed: number, dt: number, quality: Quality): number;
  resize(width: number, height: number, scale: number): void;
  render(camera: PerspectiveCamera, actors: Iterable<Object3D>, crates: Iterable<Mesh>): void;
  invalidate(): void;
  dispose(): void;
}

function softwareGL(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const name = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : '';
  return /swiftshader|llvmpipe|lavapipe|software rasterizer|softpipe|microsoft basic render/i.test(name);
}

export function softwareRendering(choice: string) {
  if (choice === 'cpu') return true;
  // Match the real context request on dual-GPU systems.
  const gl = document.createElement('canvas').getContext('webgl2', {
    powerPreference: 'high-performance', antialias: true
  });
  if (!gl) return true;
  const fallback = choice !== 'webgl' && softwareGL(gl);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return fallback;
}

export class GpuView implements WorldView {
  readonly domElement: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly stage: Scene;
  private readonly resolution = new Resolution();

  constructor(canvas: HTMLCanvasElement, stage: Scene) {
    this.domElement = canvas;
    this.stage = stage;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    if (softwareGL(this.renderer.getContext())) canvas.dataset.softwareGl = 'true';
    // Draw opaque objects front to back to avoid shading hidden surfaces.
    this.renderer.setOpaqueSort((a, b) => a.renderOrder - b.renderOrder || a.z - b.z || a.id - b.id);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = BasicShadowMap;
    // Static props cast shadows once. Players and loot have moving contact shadows.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
  }

  pixelBudget(elapsed: number, dt: number, quality: Quality) {
    const budget = this.resolution.budget(quality, elapsed, dt, this.domElement.width * this.domElement.height);
    // An explicit WebGL request can still land on SwiftShader. Automatic
    // selection would use the dedicated CPU path instead.
    return this.domElement.dataset.softwareGl && quality !== 'native' ? Math.min(budget, 420_000) : budget;
  }

  resize(width: number, height: number, scale: number) {
    this.renderer.setDrawingBufferSize(width, height, scale);
  }

  render(camera: PerspectiveCamera) {
    this.renderer.render(this.stage, camera);
  }

  interior(stage: Scene, camera: PerspectiveCamera) {
    this.renderer.render(stage, camera);
  }

  invalidate() { this.renderer.shadowMap.needsUpdate = true; }

  dispose() {
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
