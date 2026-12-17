import type { Air } from './air.ts';
import type { Panel } from './panel.ts';
import type { WorldView } from './view.ts';
import {
  Frustum,
  Matrix4,
  Mesh,
  type Material,
  type MeshLambertMaterial,
  type Object3D,
  type PerspectiveCamera,
  Vector3
} from 'three';

// Opaque pixels use the native byte order of an RGBA ImageData buffer.
const rgba = (r: number, g: number, b: number) => (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
const fog = rgba(255, 230, 189);
function mix(a: number, b: number, t: number) {
  const q = Math.min(256, Math.max(0, t * 256)) | 0;
  const rb = (a & 0xff00ff) * (256 - q) + (b & 0xff00ff) * q;
  const g = (a & 0x00ff00) * (256 - q) + (b & 0x00ff00) * q;
  return (0xff000000 | ((rb >>> 8) & 0xff00ff) | ((g >>> 8) & 0x00ff00)) >>> 0;
}

const gamma = Uint8Array.from({ length: 2048 }, (_, n) =>
  Math.min(255, Math.round(255 * (n < 4 ? (n * 12.92) / 1024 : 1.055 * Math.pow(n / 1024, 1 / 2.4) - 0.055)))
);
function channel(linear: number) {
  return gamma[Math.max(0, Math.min(2047, (linear * 1024) | 0))];
}

type Vertex = { x: number; y: number; w: number };
function intersection(a: Vertex, b: Vertex, near: number): Vertex {
  const t = (near - a.w) / (b.w - a.w);
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), w: near };
}

/** Rasterize flat-shaded facets using screen-space scanlines and reciprocal depth.
 * This is also the depth test for animated meshes against cached scenery. */
export class Surface {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint32Array;
  readonly depth: Float32Array;

  constructor(width: number, height: number, buffer?: ArrayBufferLike) {
    this.width = width;
    this.height = height;
    this.pixels = buffer ? new Uint32Array(buffer) : new Uint32Array(width * height);
    this.depth = new Float32Array(width * height);
  }

  triangle(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    color: number
  ) {
    // Pixel centres are integers. Left/top inclusive, right/bottom exclusive.
    if (ay > by) {
      const x = ax,
        y = ay,
        z = az;
      ax = bx;
      ay = by;
      az = bz;
      bx = x;
      by = y;
      bz = z;
    }
    if (ay > cy) {
      const x = ax,
        y = ay,
        z = az;
      ax = cx;
      ay = cy;
      az = cz;
      cx = x;
      cy = y;
      cz = z;
    }
    if (by > cy) {
      const x = bx,
        y = by,
        z = bz;
      bx = cx;
      by = cy;
      bz = cz;
      cx = x;
      cy = y;
      cz = z;
    }
    const top = Math.max(0, Math.ceil(ay));
    const bottom = Math.min(this.height, Math.ceil(cy));
    if (top >= bottom) return;
    const span = cy - ay;
    const area = (bx - ax) * span - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-7) return;
    const dzdx = ((bz - az) * span - (cz - az) * (by - ay)) / area;
    const long = (cx - ax) / span;
    const dzdy = (cz - az) / span;
    const ab = by > ay ? (bx - ax) / (by - ay) : 0;
    const bc = cy > by ? (cx - bx) / (cy - by) : 0;
    const { pixels, depth, width } = this;
    for (let y = top; y < bottom; y++) {
      const x = ax + (y - ay) * long;
      const other = y < by ? ax + (y - ay) * ab : bx + (y - by) * bc;
      const left = Math.max(0, Math.ceil(Math.min(x, other)));
      const right = Math.min(width, Math.ceil(Math.max(x, other)));
      let z = az + (y - ay) * dzdy + (left - x) * dzdx;
      const end = y * width + right;
      for (let p = y * width + left; p < end; p++, z += dzdx) {
        if (z > depth[p]) {
          depth[p] = z;
          pixels[p] = color;
        }
      }
    }
  }
}

type Faces = {
  position: ArrayLike<number>;
  normals: ArrayLike<number>;
  colors: ArrayLike<number>;
  index: ArrayLike<number>;
  projected: Float32Array;
  shades: Uint32Array;
};

function prepare(mesh: Mesh): Faces {
  const geometry = mesh.geometry;
  const position = geometry.attributes.position.array;
  return {
    position,
    normals: geometry.attributes.normal.array,
    colors: geometry.attributes.color.array,
    index: geometry.index!.array,
    projected: new Float32Array(position.length),
    shades: new Uint32Array(geometry.index!.count / 3)
  };
}

function shade(faces: Faces, i: number, matrix: Matrix4, glow: boolean) {
  const n = faces.normals,
    m = matrix.elements;
  const x = n[i],
    y = n[i + 1],
    z = n[i + 2];
  const nx = m[0] * x + m[4] * y + m[8] * z;
  const ny = m[1] * x + m[5] * y + m[9] * z;
  const nz = m[2] * x + m[6] * y + m[10] * z;
  const sun = Math.max(0, 0.632 * nx + 0.74 * ny + 0.235 * nz);
  const c = faces.colors;
  return rgba(
    channel(c[i] * (0.479 + 0.135 * ny + 0.917 * sun) + (glow ? 0.49 : 0)),
    channel(c[i + 1] * (0.455 + 0.093 * ny + 0.689 * sun) + (glow ? 0.38 : 0)),
    channel(c[i + 2] * (0.413 + 0.072 * ny + 0.332 * sun) + (glow ? 0.297 : 0))
  );
}

// Project sun-facing triangles once onto the ground map. Use one nonzero
// fill per landmark so overlapping roof facets cannot darken each other.
function bakeShadows(texture: HTMLCanvasElement, meshes: Mesh[], scale: number) {
  const ctx = texture.getContext('2d')!;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, texture.width / 2, texture.height / 2);
  ctx.fillStyle = '#13243361';
  for (const mesh of meshes) {
    if (!mesh.castShadow) continue;
    const pos = mesh.geometry.attributes.position;
    const index = mesh.geometry.index!.array;
    const points = new Float32Array(pos.count * 2);
    const v = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      points[i * 2] = v.x - (v.y * 70) / 82;
      points[i * 2 + 1] = v.z - (v.y * 26) / 82;
    }
    ctx.beginPath();
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i] * 2,
        b = index[i + 1] * 2,
        c = index[i + 2] * 2;
      const x = points[a],
        y = points[a + 1];
      if ((points[b] - x) * (points[c + 1] - y) >= (points[b + 1] - y) * (points[c] - x)) continue;
      ctx.moveTo(x, y);
      ctx.lineTo(points[b], points[b + 1]);
      ctx.lineTo(points[c], points[c + 1]);
      ctx.closePath();
    }
    ctx.fill();
  }
  ctx.restore();
}

/** CPU fallback for software GL. Uses the same indexed meshes, animated joints,
 * camera, level geometry, texture and occlusion decisions as WebGL. */
export class RasterView implements WorldView {
  readonly domElement: HTMLCanvasElement;
  private context: CanvasRenderingContext2D;
  private image!: ImageData;
  private scene!: Surface;
  private current!: Surface;
  private view = new Matrix4();
  private last = new Matrix4();
  private mvp = new Matrix4();
  private frustum = new Frustum();
  private cache = new WeakMap<Mesh, Faces>();
  private sun = new Vector3();
  private floor: Uint32Array;
  private distantFloor: Uint32Array;
  private side: number;
  private scale: number;
  private near = 0;
  private staticMeshes: Mesh[];
  private panels: Panel[];
  private night: boolean;

  constructor(canvas: HTMLCanvasElement, floor: Mesh, texture: HTMLCanvasElement, staticMeshes: Mesh[], panels: Panel[] = [], night=false) {
    this.night = night;
    this.panels = panels;
    this.domElement = canvas;
    this.context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
    this.staticMeshes = staticMeshes;
    this.side = texture.width;
    this.scale = this.side / floor.geometry.boundingBox!.max.x / 2;
    for (const mesh of staticMeshes) {
      mesh.geometry.computeBoundingSphere();
      mesh.updateMatrixWorld();
    }
    bakeShadows(texture, staticMeshes, this.scale);
    const data = texture.getContext('2d')!.getImageData(0, 0, this.side, this.side);
    this.floor = new Uint32Array(data.data.buffer);
    this.distantFloor = this.floor.map((color) => mix(color, night ? rgba(74,58,98) : fog, 0.28));
  }

  pixelBudget() {
    // 800 × 450 at 16:9. The HUD and input coordinates stay at native resolution.
    return 360_000;
  }

  invalidate() { this.last.identity(); }

  dispose() {
    this.domElement.width = this.domElement.height = 0;
  }

  resize(cssWidth: number, cssHeight: number, scale: number) {
    const width = Math.max(1, Math.floor(cssWidth * scale));
    const height = Math.max(1, Math.floor(cssHeight * scale));
    this.domElement.width = width;
    this.domElement.height = height;
    this.image = this.context.createImageData(width, height);
    this.current = new Surface(width, height, this.image.data.buffer);
    this.scene = new Surface(width, height);
    this.last.identity();
  }

  render(camera: PerspectiveCamera, actors: Iterable<Object3D>, crates: Iterable<Mesh>, air: readonly Air[] = []) {
    this.near = camera.near;
    camera.updateMatrixWorld();
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // The backdrop includes depth. Moving objects can pass behind walls even
    // when no part of the static map has changed since the previous frame.
    if (!this.last.equals(this.view)) {
      this.last.copy(this.view);
      this.frustum.setFromProjectionMatrix(this.view);
      this.background(camera);
      for (const mesh of this.staticMeshes) {
        if (!mesh.visible || !this.frustum.intersectsObject(mesh)) continue;
        if (
          mesh.userData.range &&
          mesh.geometry.boundingSphere!.distanceToPoint(camera.position) > mesh.userData.range
        )
          continue;
        this.mesh(mesh, this.scene, false);
      }
      for (const panel of this.panels) {
        if (this.frustum.intersectsObject(panel)) panel.rasterize(camera, this.scene);
      }
    }
    const out = this.current;
    out.pixels.set(this.scene.pixels);
    out.depth.set(this.scene.depth);
    for (const crate of crates) {
      if (!crate.visible) continue;
      crate.updateMatrixWorld();
      if (this.frustum.intersectsObject(crate)) {
        this.shadow(crate.children[0] as Mesh);
        this.mesh(crate, out, false);
      }
    }
    for (const actor of actors) {
      actor.updateMatrixWorld();
      actor.traverseVisible((object) => {
        if (object instanceof Mesh && this.frustum.intersectsObject(object)) {
          if (object.geometry.attributes.color) this.mesh(object, out, true);
          else this.shadow(object);
        }
      });
    }
    for (const batch of air) batch.rasterize(camera, out);
    this.context.putImageData(this.image, 0, 0);
  }

  private mesh(mesh: Mesh, out: Surface, dynamic: boolean) {
    let f = this.cache.get(mesh);
    if (!f) this.cache.set(mesh, (f = prepare(mesh)));
    const { position: pos, projected: v, shades, index } = f;
    const m = this.mvp.multiplyMatrices(this.view, mesh.matrixWorld).elements;
    const w = out.width / 2,
      h = out.height / 2;
    const near = this.near;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i],
        y = pos[i + 1],
        z = pos[i + 2];
      const d = m[3] * x + m[7] * y + m[11] * z + m[15];
      const u = (m[0] * x + m[4] * y + m[8] * z + m[12]) * w;
      const b = -(m[1] * x + m[5] * y + m[9] * z + m[13]) * h;
      v[i] = d < near ? u : u / d + w - 0.5;
      v[i + 1] = d < near ? b : b / d + h - 0.5;
      v[i + 2] = d < near ? d - near : 1 / d;
    }
    const material = mesh.material as MeshLambertMaterial;
    const haze = material.fog;
    const glow = material.emissive.r > 0;
    for (let j = 0, k = 0; j < index.length; j += 3, k++) {
      const a = index[j] * 3,
        b = index[j + 1] * 3,
        c = index[j + 2] * 3;
      const az = v[a + 2],
        bz = v[b + 2],
        cz = v[c + 2];
      if (az <= 0 || bz <= 0 || cz <= 0) {
        // The horizon is always distant. Facets that straddle the camera
        // plane on that ring lie completely outside the horizontal view.
        if (!haze) continue;
        if (az > 0 || bz > 0 || cz > 0) this.clip(out, v, a, b, c, near, shade(f, a, mesh.matrixWorld, glow));
        continue;
      }
      const ax = v[a],
        ay = v[a + 1],
        bx = v[b],
        by = v[b + 1],
        cx = v[c],
        cy = v[c + 1];
      if (
        (bx - ax) * (cy - ay) >= (by - ay) * (cx - ax) ||
        Math.min(ax, bx, cx) >= out.width ||
        Math.max(ax, bx, cx) < 0 ||
        Math.min(ay, by, cy) >= out.height ||
        Math.max(ay, by, cy) < 0
      )
        continue;
      let color = shades[k];
      if (dynamic || !color) color = shades[k] = shade(f, a, mesh.matrixWorld, glow);
      if (haze) {
        const distance = 3 / (az + bz + cz);
        color = this.night ? mix(color,rgba(87,69,117),1-Math.exp(-.000256*distance*distance))
          : mix(color, fog, 1 - Math.exp(-0.000144 * distance * distance));
      }
      out.triangle(ax, ay, az, bx, by, bz, cx, cy, cz, color);
    }
  }

  private clip(out: Surface, v: Float32Array, a: number, b: number, c: number, near: number, color: number) {
    const w = out.width / 2 - 0.5,
      h = out.height / 2 - 0.5;
    const vertices = [a, b, c].map((i) => {
      const d = v[i + 2];
      return d <= 0
        ? { x: v[i], y: v[i + 1], w: near + d }
        : { x: (v[i] - w) / d, y: (v[i + 1] - h) / d, w: 1 / d };
    });
    const clipped: Vertex[] = [];
    let prev = vertices[2];
    for (const p of vertices) {
      if (p.w < near !== prev.w < near) clipped.push(intersection(prev, p, near));
      if (p.w >= near) clipped.push(p);
      prev = p;
    }
    for (let i = 2; i < clipped.length; i++) {
      const [u, v, t] = [clipped[0], clipped[i - 1], clipped[i]];
      const ax = u.x / u.w + w,
        ay = u.y / u.w + h;
      const bx = v.x / v.w + w,
        by = v.y / v.w + h;
      const cx = t.x / t.w + w,
        cy = t.y / t.w + h;
      if ((bx - ax) * (cy - ay) < (by - ay) * (cx - ax)) {
        out.triangle(ax, ay, 1 / u.w, bx, by, 1 / v.w, cx, cy, 1 / t.w, color);
      }
    }
  }

  private shadow(mesh: Mesh) {
    const m = this.mvp.multiplyMatrices(this.view, mesh.matrixWorld).elements;
    const { width, height, pixels, depth } = this.current;
    if (m[15] < 0.1) return;
    const z = 1 / m[15];
    const cx = ((1 + m[12] * z) * width) / 2,
      cy = ((1 - m[13] * z) * height) / 2;
    const rx = height * z * mesh.scale.x,
      ry = rx * Math.max(0.09, Math.abs(m[5]) * 0.42);
    const bottom = Math.min(height, Math.ceil(cy + ry)),
      right = Math.min(width, Math.ceil(cx + rx));
    const alpha = (mesh.material as Material).opacity * 0.57;
    for (let y = Math.max(0, Math.floor(cy - ry)); y < bottom; y++) {
      const row = 1 - ((y - cy) / ry) ** 2;
      for (let x = Math.max(0, Math.floor(cx - rx)); x < right; x++) {
        const p = y * width + x;
        const t = row - ((x - cx) / rx) ** 2;
        if (t > 0 && depth[p] < z * 1.18) pixels[p] = mix(pixels[p], rgba(14, 28, 36), t * t * alpha);
      }
    }
  }

  private background(camera: PerspectiveCamera) {
    const { width, height, pixels, depth } = this.scene;
    const m = camera.matrixWorld.elements;
    const f = camera.projectionMatrix.elements[5] * height * 0.5;
    if (this.night) this.sun.set(-.52,.32,1);
    else this.sun.set(.438,.188,-1);
    this.sun.multiplyScalar(100).add(camera.position).project(camera);
    const sunX = ((this.sun.x + 1) * width) / 2,
      sunY = ((1 - this.sun.y) * height) / 2;
    const radius = f * (this.night ? .059 : .049);
    const side = this.side;
    const s = this.scale;
    depth.fill(0);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      const off = (height * 0.5 - y - 0.5) / f;
      const slope = m[5] * off - m[9];
      const d = -m[13] / slope;
      const light = Math.max(0, 1 - Math.abs(slope) * 5);
      const sky = this.night ? mix(rgba(32,28,78),rgba(199,106,138),Math.max(0,1-Math.abs(slope)*2.6))
        : mix(rgba(76, 157, 213), rgba(255, 225, 178), light);
      if (!(d > 0 && d < 170)) pixels.fill(sky, row, row + width);
      if (d > 0 && d < 170) {
        // The orbit camera has no roll, so every pixel in a ground scanline has
        // the same depth. Advance the texture coordinates by a constant vector.
        const z = 1 / d;
        const dx = (m[0] * s * d) / f,
          dz = (m[2] * s * d) / f;
        let u = side / 2 + (m[12] + d * (m[4] * off - m[8])) * s - (dx * (width - 1)) / 2;
        let v = side / 2 + (m[14] + d * (m[6] * off - m[10])) * s - (dz * (width - 1)) / 2;
        const texture = d < 35 ? this.floor : this.distantFloor;
        const end = row + width;
        const lastU = u + dx * (width - 1),
          lastV = v + dz * (width - 1);
        if (Math.min(u, v, lastU, lastV) >= 0 && Math.max(u, v, lastU, lastV) < side) {
          depth.fill(z, row, end);
          for (let i = row; i < end; i++, u += dx, v += dz) {
            pixels[i] = texture[(v | 0) * side + (u | 0)];
          }
        } else {
          for (let i = row; i < end; i++, u += dx, v += dz) {
            if (u < 0 || v < 0 || u >= side || v >= side) {
              pixels[i] = sky;
              continue;
            }
            pixels[i] = texture[(v | 0) * side + (u | 0)];
            depth[i] = z;
          }
        }
      } else if (this.sun.z < 1 && Math.abs(y - sunY) < radius * 5) {
        const stop = Math.min(width, Math.ceil(sunX + radius * 5));
        for (let x = Math.max(0, Math.floor(sunX - radius * 5)); x < stop; x++) {
          const r = ((x - sunX) ** 2 + (y - sunY) ** 2) / (radius * radius);
          const glow = this.night ? .5/(1+r*.24)-.071 : .7/(1+r*.1)-.2;
          pixels[row + x] = mix(sky, this.night ? rgba(255, 239, 198) : rgba(255, 252, 205), r <= 1 ? 1 : Math.max(0,glow));
        }
      }
    }
  }
}
