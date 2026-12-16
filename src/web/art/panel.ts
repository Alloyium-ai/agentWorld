import { CanvasTexture, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace,
  Vector3, type PerspectiveCamera } from 'three';
import type { Surface } from './raster.ts';

// A physical display in the scene. Both backends use exactly the same canvas.
// Cache the CPU image until its content changes, even while the camera turns.
export class Panel extends Mesh<PlaneGeometry, MeshBasicMaterial> {
  readonly ctx: CanvasRenderingContext2D;
  private pixels?: Uint32Array;
  private readonly transform = new Matrix4();
  private readonly corner = new Vector3();

  constructor(w: number, h: number, x: number, y: number, z: number, yaw = 0, density = 116) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w*density);
    canvas.height = Math.round(h*density);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    super(new PlaneGeometry(w,h), new MeshBasicMaterial({ map }));
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.position.set(x,y,z);
    this.rotation.y = yaw;
    this.updateMatrixWorld();
  }

  paint(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
    const c = this.ctx;
    c.save();
    draw(c, c.canvas.width, c.canvas.height);
    c.restore();
    this.material.map!.needsUpdate = true;
    this.pixels = undefined;
  }

  // Transform camera rays into this panel's local space, intersect z=0
  // and compare reciprocal depths against the bar, fixtures and walls.
  rasterize(camera: PerspectiveCamera, surface: Surface) {
    const {width: w, height: h, pixels, depth} = surface;
    const {width, height} = this.geometry.parameters;
    const {width: cols, height: rows} = this.ctx.canvas;
    const m = this.transform.copy(this.matrixWorld).invert().multiply(camera.matrixWorld).elements;
    if (m[14] <= 0) return;
    let x0=w, y0=h, x1=0, y1=0;
    for (const x of [-width/2,width/2]) for (const y of [-height/2,height/2]) {
      const p = this.corner.set(x,y,0).applyMatrix4(this.matrixWorld).project(camera);
      if (p.z > 1 || p.z < -1) { x0=y0=0; x1=w; y1=h; continue; }
      x0=Math.min(x0, Math.floor((1+p.x)*w/2)); x1=Math.max(x1, Math.ceil((1+p.x)*w/2));
      y0=Math.min(y0, Math.floor((1-p.y)*h/2)); y1=Math.max(y1, Math.ceil((1-p.y)*h/2));
    }
    x0=Math.max(0,x0); y0=Math.max(0,y0); x1=Math.min(w,x1); y1=Math.min(h,y1);
    if (x0>=x1 || y0>=y1) return;
    const image = this.pixels ??= new Uint32Array(this.ctx.getImageData(0,0,cols,rows).data.buffer);
    const f = 2/(h*camera.projectionMatrix.elements[5]);
    const u0 = (x0+.5-w/2)*f;
    for (let y=y0; y<y1; y++) {
      const v = (h/2-y-.5)*f;
      let rx=m[0]*u0+m[4]*v-m[8], ry=m[1]*u0+m[5]*v-m[9], rz=m[2]*u0+m[6]*v-m[10];
      for (let p=y*w+x0, end=y*w+x1; p<end; p++,rx+=m[0]*f,ry+=m[1]*f,rz+=m[2]*f) {
        const iz = -rz/m[14];
        if (iz <= depth[p] || iz >= 1/camera.near) continue;
        const a = (m[12]+rx/iz)/width+.5, b = .5-(m[13]+ry/iz)/height;
        if (a>=0 && a<1 && b>=0 && b<1) {
          pixels[p]=image[(b*rows|0)*cols+(a*cols|0)];
          depth[p]=iz;
        }
      }
    }
  }
}
