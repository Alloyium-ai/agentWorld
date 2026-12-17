import { Group, MathUtils, type Mesh } from 'three';
import { coinfall } from '../../core/coinfall.ts';
import type { State } from '../../core/types.ts';
import { Batch, release } from './geometry.ts';
import { unpackPart, type PackedProp } from './prop.ts';

const district = coinfall.wards.find(w => w.id === 'lost')!;
export const west = district.x / 1000;
export const center = district.z / 1000;
export const entrance = center - 10;
export const isPillar = (x: number, z: number) => Math.abs(x-west) === 5 && z === entrance;

// Posts sit on the two existing front stones. A leaf pivots north, away
// from the graves. Everyone's confirmed position counts, including bots.
export function opening(state: Pick<State, 'players'>) {
  let distance = Infinity;
  for (const p of state.players) {
    if (p.room?.id !== coinfall.id) continue;
    const dx = Math.max(0, Math.abs(p.x/1000-west)-5);
    const dz = p.z/1000-entrance;
    distance = Math.min(distance, Math.hypot(dx, Math.max(0, -4.25-dz, dz)));
  }
  return (1-MathUtils.smoothstep(distance, 1.8, 9)) * Math.PI/2;
}

function simplified() {
  const b = new Batch();
  const doors = [-1, 1].map(sign => {
    b.box(0x657887, sign*5, 2.85, 0, 1.4, 5.7, .88);
    b.box(0x73f3d2, sign*5, 5.2, 0, .64, .78, .9);
    b.column(0x3d8786, sign*5, 6.36, 0, .68, 1.34, 0, 4);
    b.beam(0x829095, [sign*5,4.9,0], [sign*2.9,6.3,0], .65);
    b.beam(0x829095, [sign*2.9,6.3,0], [0,6.9,0], .65);
    const leaf = new Batch();
    for (let i=0; i<=8; i++) leaf.box(0x293746, -sign*(.1+.5*i), 1.6, 0, .14, 3, .1);
    for (const y of [.46,2.7]) leaf.box(0xc58b47, -sign*2.1, y, 0, 4.16, .12, .14);
    const mesh = leaf.mesh();
    mesh.position.x = sign*4.25;
    return mesh;
  });
  b.box(0x67f4cd, 0, 6.87, 0, 1.22, 1.22, .94, Math.PI/4);
  return [b.mesh(), ...doors];
}

function load(parts: PackedProp) {
  const meshes: Mesh[] = [];
  try {
    if (parts.length !== 3) throw Error('Expected three parts');
    for (const [name, x] of [['Vault',0], ['West',-4.25], ['East',4.25]] as const) {
      const data = parts.find(p => p.name === name);
      if (!data || data.pivot[0] !== x || data.pivot[1] !== 0 || data.pivot[2] !== 0) {
        throw Error('Invalid pivot ' + name);
      }
      const mesh = unpackPart(data, x ? .42 : .83, x ? .42 : .08);
      meshes.push(mesh);
      const { min, max } = mesh.geometry.boundingBox!;
      if (min.y < 0 || max.y > (x ? 4.5 : 8.1) || min.z < -.51 || max.z > .51 ||
          min.x < (x < 0 ? -.2 : x > 0 ? -4.25 : -5.75) ||
          max.x > (x < 0 ? 4.25 : x > 0 ? .2 : 5.75)) throw Error('Outside gate bounds');
    }
    return meshes;
  } catch {
    for (const mesh of meshes) release(mesh);
    return undefined;
  }
}

/** The same pivots animate both LODs. Neither view can block a move. */
export class Ledger extends Group {
  private readonly distant = simplified();
  private readonly near?: Mesh[];
  private angle?: number;

  constructor(parts: PackedProp) {
    super();
    this.position.set(west, 0, entrance);
    this.near = load(parts);
    this.add(...this.distant, ...(this.near ?? []));
  }

  update(state: Pick<State, 'players'>, cameraDistance: number, dt?: number) {
    const selected = cameraDistance < 31 && this.near ? this.near : this.distant;
    const target = opening(state);
    // Interpolate the 10 Hz proximity samples without delaying entry on a
    // first frame or after a camera/LOD switch.
    this.angle = dt === undefined || this.angle === undefined
      ? target : MathUtils.damp(this.angle, target, 19, dt);
    for (const part of this.children) part.visible = false;
    for (const mesh of selected) mesh.visible = true;
    selected[1].rotation.y = this.angle;
    selected[2].rotation.y = -this.angle;
  }
}
