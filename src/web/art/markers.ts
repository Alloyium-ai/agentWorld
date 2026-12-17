import { Group, type Mesh } from 'three';
import type { Ward } from '../../core/coinfall.ts';
import { Batch, release } from './geometry.ts';
import { unpackPart, type PackedProp } from './prop.ts';

type District = Exclude<Ward['id'],'lost'>;
const names = { btc:'Mint', eth:'Aether', launch:'Comet' };

function simplified(id:District) {
  const b = new Batch();
  if (id==='btc') {
    b.column(0xffc44b,0,0,0,1.83,.39,1,24,0,Math.PI/2);
    b.column(0xb75510,0,0,0,1.57,.42,1,24,0,Math.PI/2);
    for (const x of [-.28,.18]) b.box(0xfff2b5,x,0,0,.14,2.33,.5);
    for (const y of [-.81,0,.81]) b.box(0xfff3c9,0,y,0,1.21,.18,.51);
    b.box(0xfff3c9,-.39,0,0,.23,1.75,.55);
    for (const y of [-.406,.406]) b.box(0xfff3c9,.57,y,0,.24,.76,.49);
  } else if (id==='eth') {
    b.column(0x9ea4ff,0,1.15,0,1.45,1.9,0,4);
    b.column(0x7463da,0,-1,0,1.45,2,0,4,Math.PI);
  } else if (id==='sol') {
    for (const [i,color] of [0xaf48ff,0x56c6ff,0x27ffbd].entries()) {
      b.box(color,0,i*.83-.83,0,3.15,.54,.33,(i===1?-1:1)*.15);
    }
  } else {
    b.column(0xcef7ff,0,.09,0,.61,1.68,1,6);
    b.column(0xff309a,0,1.46,0,.64,1.11,0,6);
    b.column(0xffb029,0,-1.39,0,.44,1.29,0,5,Math.PI);
    for (const s of [-1,1]) b.box(0xff309a,s*.76,-.48,0,.36,1.26,.38,s*.28);
  }
  return b.mesh();
}

function detailed(parts:PackedProp, id:District) {
  if (id==='sol') return;
  const part=parts.find(p=>p.name===names[id]);
  if (!part || !Array.isArray(part.pivot) || part.pivot.length!==3 || part.pivot.some(v=>v!==0)) return;
  try {
    const mesh=unpackPart(part,.37,id==='btc' ? .27 : .1);
    const {min,max}=mesh.geometry.boundingBox!;
    if (min.y < -2.15 || max.y > 2.15 || min.y > -1.8 || max.y < 1.8 ||
        min.x < -2.1 || max.x > 2.1 || min.z < -1.5 || max.z > 1.5) {
      release(mesh);
      return;
    }
    return mesh;
  } catch {
    return;
  }
}

/** Exactly one draw per marker. A damaged part affects only its district. */
export class Marker extends Group {
  private readonly near?: Mesh;
  private readonly far: Mesh;
  private readonly district: District;

  constructor(id:District, parts:PackedProp) {
    super();
    this.district=id;
    this.far=simplified(id);
    this.near=detailed(parts,id);
    this.add(this.far);
    if (this.near) this.add(this.near);
  }

  update(distance:number, time:number, wave:number) {
    if (this.near) {
      this.near.visible=distance<34;
      this.far.visible=!this.near.visible;
    }
    this.position.y=7.68+Math.sin(wave)*.24;
    this.rotation.y=this.district==='eth' ? time*.7+.46 : .32*Math.sin(wave*.65);
    if (this.district==='launch') this.rotation.z=-.48+.14*Math.sin(wave);
  }
}
