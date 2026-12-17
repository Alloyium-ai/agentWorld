import {
  AdditiveBlending, BufferGeometry, Float32BufferAttribute, Mesh, ShaderMaterial, Vector3,
  type PerspectiveCamera
} from 'three';
import type { Surface } from './raster.ts';

type Wisp = { x: number; y: number; z: number; width: number; height: number;
  r: number; g: number; b: number; seed: number; mist: boolean; active: boolean; chase?: number; steady?: boolean };

// Screen-facing soft quads, in metres. The CPU and GPU use the same centres,
// additive colors, falloff and opaque depth test. No full-screen blur pass.
export class Air extends Mesh<BufferGeometry, ShaderMaterial> {
  private wisps: Wisp[] = [];
  private point = new Vector3();
  private time = 0;

  constructor() {
    super(new BufferGeometry(), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `
        attribute vec3 tint;
        varying vec3 light;
        varying vec2 offset;
        void main() {
          offset = uv;
          light = tint;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec3 light;
        varying vec2 offset;
        void main() {
          float t = max(0., 1. - dot(offset, offset));
          gl_FragColor = vec4(light, t*t);
        }`
    }));
    this.frustumCulled = false;
  }

  addLight(x: number, y: number, z: number, size: number, mist = false, jade = false) {
    this.wisps.push({
      x,y,z, width:size, height:mist ? .74 : size,
      r:mist ? 27 : jade ? 14 : 118, g:mist ? 50 : jade ? 102 : 57, b:mist ? 58 : jade ? 86 : 12,
      seed:this.wisps.length * 3.81, mist, active:true
    });
  }

  glow(x:number,y:number,z:number,size:number,rgb:readonly [number,number,number],chase?:number) {
    const [r,g,b]=rgb;
    const w:Wisp={x,y,z,width:size,height:size,r,g,b,seed:0,mist:false,active:true,steady:true,chase};
    this.wisps.push(w);
    return w;
  }

  // Allocate the WebGL batch once, after collecting emitters.
  private allocate() {
    const n = this.wisps.length, indices: number[] = [], uv: number[] = [];
    for (let i=0; i<4*n; i+=4) {
      indices.push(i,i+1,i+2,i,i+2,i+3);
      uv.push(-1,-1, 1,-1, 1,1, -1,1);
    }
    this.geometry.setIndex(indices);
    this.geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    for (const name of ['position','tint']) {
      this.geometry.setAttribute(name, new Float32BufferAttribute(new Float32Array(12*n), 3));
    }
  }

  private place(w: Wisp, camera: PerspectiveCamera) {
    if (!w.active) return 0;
    const t = this.time, s = w.seed;
    const x = w.mist ? w.x + 2.7*Math.sin(.33*t+s) : w.x;
    const y = w.mist ? w.y + .11*Math.cos(t*.65+s) : w.y;
    const depth = -this.point.set(x,y,w.z).applyMatrix4(camera.matrixWorldInverse).z;
    if (w.steady) {
      const d=this.point.length();
      if (depth<1 || d>=34 || Math.abs(this.point.x)>depth/camera.projectionMatrix.elements[0]+w.width ||
          Math.abs(this.point.y)>depth/camera.projectionMatrix.elements[5]+w.height) return 0;
      const beat=w.chase===undefined ? 1 : .18+.82*(.5+.5*Math.cos(t*4-w.chase))**3;
      return beat*Math.min(1,(depth-1)*.43,(34-d)*.17);
    }
    const pulse = w.mist ? .72+.22*Math.sin(t*.77+s) :
      .94+.19*Math.sin(12*t+s)+.14*Math.sin(23*t+2*s);
    const amount = Math.min(1, (depth-.45)/(w.mist ? 4 : 1), (29-depth)*.2);
    return amount > 0 ? pulse * amount : 0;
  }

  animate(camera: PerspectiveCamera, time: number, gpu: boolean) {
    this.time = time;
    if (!gpu || !this.visible) return;
    if (!this.geometry.attributes.position) this.allocate();
    const {position, tint, uv} = this.geometry.attributes;
    let i = 0;
    for (const w of this.wisps) {
      const strength = this.place(w,camera) / 255;
      if (!strength) continue;
      const {x,y,z} = this.point;
      for (let k=0; k<4; k++,i++) {
        this.point.set(x+w.width*uv.getX(i), y+w.height*uv.getY(i), z).applyMatrix4(camera.matrixWorld);
        position.setXYZ(i, this.point.x, this.point.y, this.point.z);
        tint.setXYZ(i, w.r*strength, w.g*strength, w.b*strength);
      }
    }
    position.needsUpdate = tint.needsUpdate = true;
    this.geometry.setDrawRange(0, i/4*6);
  }

  rasterize(camera: PerspectiveCamera, surface: Surface) {
    if (!this.visible) return;
    const { width, height, pixels, depth } = surface;
    const f = camera.projectionMatrix.elements[5] * height / 2;
    for (const w of this.wisps) {
      const strength = this.place(w,camera);
      if (strength<.01) continue;
      const iz = -1/this.point.z, scale = f*iz;
      const cx = width/2 + this.point.x*scale, cy = height/2 - this.point.y*scale;
      const rx = w.width*scale, ry = w.height*scale;
      const endY=Math.min(height,Math.ceil(cy+ry)), inv=1/(rx*rx);
      for (let y=Math.max(0,Math.ceil(cy-ry)); y<endY; y++) {
        const band = 1-((y-cy)/ry)**2;
        const span=rx*Math.sqrt(band), endX=Math.min(width,Math.ceil(cx+span));
        for (let x=Math.max(0,Math.ceil(cx-span)); x<endX; x++) {
          const i = y*width+x;
          if (iz <= depth[i]) continue;
          const a = band-(x-cx)*(x-cx)*inv;
          const c = pixels[i], gain = a*a*strength;
          const r = Math.min(255,(c&255)+gain*w.r), g = Math.min(255,((c>>8)&255)+gain*w.g);
          const b = Math.min(255,((c>>16)&255)+gain*w.b);
          pixels[i] = 0xff000000 | (b<<16) | (g<<8) | r;
        }
      }
    }
  }
}
