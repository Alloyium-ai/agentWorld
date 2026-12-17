import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute,
  IcosahedronGeometry, Matrix3, Matrix4, Mesh, MeshLambertMaterial, Object3D, Quaternion, Vector3
} from 'three';

export type Position = [number, number, number];
export type Random = () => number;

// Cosmetic randomness stays reproducible and never touches the simulation.
export function seeded(seed: number): Random {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const cube = new BoxGeometry();
const boulder = new IcosahedronGeometry();
const cylinders = new Map<string, BufferGeometry>();
const up = new Vector3(0, 1, 0);

/** Bake small props into a single indexed draw per independently moving part.
 * All modelling uses metres and a common linear vertex colour palette. */
export class Batch {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly indices: number[] = [];
  private readonly colors: number[] = [];
  private readonly transform = new Matrix4();
  private readonly normal = new Matrix3();
  private readonly rotation = new Quaternion();
  private readonly angles = new Euler();
  private readonly v = new Vector3();
  private readonly color = new Color();

  box(hex: number, x: number, y: number, z: number, w: number, h: number, d: number,
      roll = 0, yaw = 0, pitch = 0) {
    this.rotation.setFromEuler(this.angles.set(pitch, yaw, roll, 'YXZ'));
    this.add(cube, hex, x, y, z, w, h, d);
  }

  beam(hex: number, a: Position, b: Position, size: number) {
    const [x, y, z] = a;
    const [u, v, w] = b;
    this.v.set(u - x, v - y, w - z);
    const length = this.v.length();
    this.rotation.setFromUnitVectors(up, this.v.normalize());
    this.add(cube, hex, (x + u) / 2, (y + v) / 2, (z + w) / 2, size, length, size);
  }

  column(hex: number, x: number, y: number, z: number, radius: number, h: number,
      top = 1, sides = 8, roll = 0, pitch = 0, yaw = 0) {
    const key = top + ':' + sides;
    let geometry = cylinders.get(key);
    if (!geometry) {
      // Split shared side vertices so each low-poly facet catches the light independently.
      geometry = new CylinderGeometry(top, 1, 1, sides).toNonIndexed();
      geometry.computeVertexNormals();
      cylinders.set(key, geometry);
    }
    this.rotation.setFromEuler(this.angles.set(pitch, yaw, roll, 'YXZ'));
    this.add(geometry, hex, x, y, z, radius, h, radius);
  }

  rock(hex: number, x: number, y: number, z: number, rx: number, ry: number, rz: number,
      yaw = 0) {
    this.rotation.setFromEuler(this.angles.set(0, yaw, 0));
    this.add(boulder, hex, x, y, z, rx, ry, rz);
  }

  // Flat-shaded triangle or convex, coplanar quad, wound counterclockwise
  // from the visible side. Facade inlays need only their outward face.
  face(hex: number, a: Position, b: Position, c: Position, d?: Position) {
    const base = this.positions.length / 3;
    const normal = new Vector3().fromArray(b).sub(this.v.fromArray(a))
      .cross(new Vector3().fromArray(c).sub(this.v)).normalize();
    const color = this.color.setHex(hex);
    for (const p of d ? [a,b,c,d] : [a,b,c]) {
      this.positions.push(...p);
      this.normals.push(normal.x,normal.y,normal.z);
      this.colors.push(color.r,color.g,color.b);
    }
    this.indices.push(base,base+1,base+2);
    if (d) this.indices.push(base,base+2,base+3);
  }

  mesh() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    geometry.computeBoundingBox();
    return new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true }));
  }

  private add(shape: BufferGeometry, hex: number, x: number, y: number, z: number,
      sx: number, sy: number, sz: number) {
    const base = this.positions.length / 3;
    const pos = shape.getAttribute('position');
    const norm = shape.getAttribute('normal');
    const { r, g, b } = this.color.setHex(hex);
    this.transform.makeRotationFromQuaternion(this.rotation)
      .scale(this.v.set(sx, sy, sz)).setPosition(x, y, z);
    this.normal.getNormalMatrix(this.transform);
    for (let i = 0; i < pos.count; i++) {
      this.v.fromBufferAttribute(pos, i).applyMatrix4(this.transform);
      this.positions.push(this.v.x, this.v.y, this.v.z);
      this.v.fromBufferAttribute(norm, i).applyNormalMatrix(this.normal);
      this.normals.push(this.v.x, this.v.y, this.v.z);
      this.colors.push(r, g, b);
      if (!shape.index) this.indices.push(base + i);
    }
    if (shape.index) {
      for (let i = 0; i < shape.index.count; i++) this.indices.push(base + shape.index.getX(i));
    }
  }
}

export function release(root: Object3D) {
  root.traverse(object => {
    if (object instanceof Mesh) {
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        material.map?.dispose();
        material.dispose();
      }
    }
  });
}
