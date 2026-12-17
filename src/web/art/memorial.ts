import { MeshStandardMaterial, type Mesh, PointLight, type PerspectiveCamera, type Scene } from 'three';
import { civic, phase, ruinedLot, type Lot, type Phase } from '../../core/civic.ts';
import { coinfall } from '../../core/coinfall.ts';
import type { State } from '../../core/types.ts';
import { Air } from './air.ts';
import ledger from './assets/last-ledger.glb';
import { Batch, seeded, type Position, type Random } from './geometry.ts';
import { center, entrance, isPillar, Ledger, west } from './ledger.ts';
import { Panel } from './panel.ts';

const bronze = 0xd18d52, slate = 0x38445a, jade = 0x75f6ce;
const stones = coinfall.blocks.filter(b => b.kind === 'stone');
const lamps = (x: number, z: number) => [x + .5, z + (z > center ? -.32 : .32)] as const;

// Local pools of light, contact shadows and a worn slate processional path.
// Paint once into the same map sampled by the CPU and WebGL views.
export function memorialFloor(c: CanvasRenderingContext2D) {
  const rng = seeded(703);
  c.save();
  const pool = (x: number, z: number, r: number, color: string) => {
    const gradient = c.createRadialGradient(x,z,0,x,z,r);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, color.slice(0,7)+'00');
    c.fillStyle = gradient;
    c.fillRect(x-r,z-r,2*r,2*r);
  };
  for (let row=0; row<43; row++) for (let i=0; i<8; i++) {
    const x = west+(i-4)*.86, z = 4+row*.66;
    if (Math.hypot(x+.43-west,z+.33-center) < 5 || Math.abs(z-center)<3.5) continue;
    c.fillStyle = ['#242f44','#202939','#2a3647','#263345'][Math.floor(rng()*4)];
    c.fillRect(x,z,.82,.62);
    if (rng() < .32) {
      c.fillStyle='#6c949268';
      c.fillRect(x+.05,z+.04,.35*rng(),.055);
    }
  }
  for (const s of [-1,1]) {
    for (const start of [4,23]) {
      c.fillStyle='#b38754';
      c.fillRect(west+s*3.33,start,.08,9);
      c.fillStyle='#4fb49f';
      c.fillRect(west+s*3.15,start,.06,9);
    }
    pool(west+5*s,entrance,4,'#31ecbe67');
    for (let i=0;i<1050;i++) {
      const x=west+s*(3.7+rng()*12), z=5+rng()*26;
      if (Math.abs(z-center)<3.6) continue;
      c.fillStyle = i%3 ? '#59775957' : '#09192396';
      c.fillRect(x,z,.04+rng()*.19,.035+rng()*.13);
    }
  }
  for (const stone of stones) {
    const x = stone.x/1000, z = stone.z/1000;
    pool(x-.46,z-.35,1.6,'#03091ade');
    if (!isPillar(x,z)) pool(...lamps(x,z), 1.3, '#ff973c8d');
  }
  c.restore();
}

function ivy(b: Batch, x: number, y: number, z: number, length: number, rng: Random) {
  for (let i=0; i<length; i++) {
    const side = i%2 ? 1 : -1;
    b.box(i%3 ? 0x337462 : 0x579674, x+side*.054, y-i*.145, z,
      .14, .175, .056, side*.66, rng()*.62);
    x += (rng()-.5)*.15;
  }
}

// Forks taper toward broken tips. Trunks and broken colonnades occupy existing
// outer stone footprints, leaving the spaces between the rows walkable.
function thicket(b: Batch, fine: Batch, x: number, z: number, rng: Random) {
  const wood=0x433a4a;
  const limb = (a: Position, tilt: number, size: number, level: number) => {
    const end: Position = [a[0]+size*Math.sin(tilt), a[1]+size*Math.cos(tilt), a[2]+size*(rng()-.5)*.56];
    (level>1 ? b : fine).beam(level>1 ? wood : 0x655668, a, end, .046*2**level);
    if (level) {
      const sign = rng()>.5 ? 1 : -1;
      limb(end, tilt+sign*(.32+rng()*.69), size*.73, level-1);
      limb(end, tilt-sign*(.19+rng()*.39), size*.82, level-1);
    }
  };
  b.column(wood,x,1.26,z,.43,2.52,.53,6);
  limb([x,2.34,z],rng()*.65-.325,2.24+rng()*.85,3);
  limb([x,1.61,z],x<west ? .95 : -.95,1.63,2);
  ivy(fine,x+.12,2.7,z+.32,13,rng);
}

function relic(b: Batch, detail: Batch, x: number, z: number, sign: number, rng: Random) {
  const h = 3.1+rng()*1.8;
  b.box(slate,x,.34,z,1.47,.68,.89);
  b.column(0x637480,x,h/2,z,.46,h,.87,8);
  for (const y of [.77, h-.32, h]) b.box(0x98a6a2,x,y,z,1,.19,.9);
  for (let i=0; i<4; i++) {
    const a=i*.29;
    b.box(i%2?0x596778:0x859599,x-sign*2*(1-Math.cos(a)),h+.28+2*Math.sin(a),z,
      .72,.55,.8,sign*a);
  }
  ivy(detail,x-sign*.69,h+1.96,z+.44,9,rng);
  ivy(detail,x+.11,h+.18,z-.49,7,rng);
}

function marker(b: Batch, detail: Batch, x: number, z: number, i: number, rng: Random) {
  const color = [0x6c788b,0x718484,0x54546e,0x8d93a1,0x60757f][i%5];
  const h = 1 + rng()*.46;
  b.box(slate,x,.13,z,1.5,.26,.9);
  b.box(color,x,.3,z,1.29,.12,.81);
  b.box(color,x,.33+h/2,z,1,h,.43,(rng()-.5)*.1);
  const top = h+.33;
  switch (i%4) {
    case 0:
      b.column(color,x,top-.04,z,.496,.42,1,10,0,Math.PI/2);
      break;
    case 1:
      b.box(slate,x,top,z,1.13,.15,.55);
      b.column(color,x,top+.31,z,.63,.49,0,4,0,0,Math.PI/4);
      break;
    case 2:
      b.box(color,x,top-.03,z,.68,.68,.41,Math.PI/4);
      detail.box(bronze,x,top+.13,z,.19,.19,.43,Math.PI/4);
      break;
    case 3:
      b.box(slate,x,top,z,1.08,.16,.54,.08);
      b.box(color,x-.27,top+.19,z,.55,.26,.44,-.32);
      break;
  }
  const y=top-.49;
  b.box(0x202a40,x,y,z,.81,.83,.48);
  const trim = [bronze,0xa1c1c4,0xb7a2df,0x77c9b9][i%4];
  // Broken coin, stacked blocks, crossed ledger or a fading price chart.
  if (i%4===0) {
    detail.column(trim,x,y+.08,z,.219,.52,1,8,0,Math.PI/2);
    detail.box(slate,x,y+.08,z,.12,.33,.53,.37);
  } else if (i%4===1) {
    for (const t of [-1,1]) detail.box(trim,x+t*.115,y+.1,z,.207,.207,.51,Math.PI/4);
  } else if (i%4===2) {
    for (const t of [-1,1]) detail.box(trim,x,y+.08,z,.072,.47,.51,t*.78);
  } else {
    for (let j=0; j<4; j++) detail.box(trim,x-.183+j*.122,y+.13-j*.04,z,.078,.39-j*.08,.51);
  }
  detail.box(trim,x,y-.222,z,.48,.038,.505);
  if (i%2) ivy(detail,x-.44,top+.04,z+.26,6,rng);
}

// Four named memorials mirror the signed Launch Strip cycle. Each stands on one
// of the four inner stones facing the ring. Crumbling layers are swapped on phase changes.
function inscription(panel: Panel, lot: Lot, stage: Phase) {
  panel.paint((c,w,h) => {
    const trim = stage === 'Garden' ? '#8effcf' : stage === 'Ruins' ? '#ffc779' : '#b2bfca';
    c.fillStyle = '#202537'; c.fillRect(0,0,w,h);
    c.strokeStyle = trim; c.lineWidth=4; c.strokeRect(4,4,w-8,h-8);
    c.textAlign='center'; c.fillStyle='#ffedcd'; c.font='bold 32px serif';
    c.fillText(lot.name.toUpperCase(),w/2,h*.46,w*.91);
    c.fillStyle = trim; c.font='bold 21px monospace';
    c.fillText(stage === 'Garden' ? 'RESTORED' : stage.toUpperCase(),w/2,h*.77,w*.87);
  });
}

function shrine(lot: Lot) {
  const x = west + (lot.id.endsWith('w') ? -5 : 5);
  const sign = lot.id.startsWith('n') ? 1 : -1;
  const z = center - sign*6;
  const panel = new Panel(1.06,.53,x,.91,z+sign*.311,sign===1 ? 0 : Math.PI,245);
  const pieces = [0,1,2,3,4].map(i => {
    const b = new Batch();
    if (i===4) {
      ivy(b,x-.49,2,z+sign*.33,8,seeded(14));
      ivy(b,x+.45,2,z+sign*.34,5,seeded(41));
      b.box(jade,x,2.19,z,.33,.33,.29,Math.PI/4);
    } else {
      b.box(i===2 ? 0x596575 : 0x89909a,x,.19,z,1.5,.38,.9);
      b.box(0x556078,x,.86,z,1.26,1.06,.61);
      b.box(bronze,x,1.33,z,1.37,.08,.65);
      for (let j=0; j<4; j++) {
        const dx = x+(j-1.5)*.312;
        const h = .47 - (j<i ? .096*(i-j) : 0);
        b.box(0x8596a0,dx,1.36+h/2,z,.308,h,.61,j<i ? -.11 : 0);
        if (j<i) b.rock(slate,dx,.37,z+sign*.34,.124,.114,.11);
      }
      if (!i) b.box(0xbbc7be,x,1.91,z,1.4,.16,.71);
      if (i<2) b.box(0x67beb1,x,1.63,z,.19,.19,.64,Math.PI/4);
    }
    return b.mesh();
  });
  let last: Phase | undefined;
  return {panel, meshes:pieces, update(state: State) {
    const next = phase(state,lot);
    if (last===next) return false;
    last=next;
    pieces.forEach((mesh,i) => mesh.visible = next==='Garden' ? i===0 || i===4 : i===civic.phases.indexOf(next));
    inscription(panel,lot,next);
    return true;
  }};
}

export class Memorial {
  readonly air = new Air();
  readonly gate = new Ledger(ledger);
  readonly shrines = civic.lots.map(shrine);
  readonly signs = [-1,1].map(s => new Panel(5.64,1.22,west,5.18,entrance+s*.147,s>0?0:Math.PI,121));
  readonly panels = [...this.signs, ...this.shrines.map(s=>s.panel)];
  private readonly light = new PointLight(0x64ffce, 6, 7);
  private detail: Mesh[];
  readonly meshes: Mesh[];

  constructor(stage: Scene, state: State, gpu: boolean) {
    const b = new Batch(), detail = new Batch(), flames = new Batch(), rng = seeded(151);
    b.box(0x152134,west,5.18,entrance,5.74,1.29,.28);
    for (const sign of [-1,1]) {
      b.box(bronze,west+sign*2.11,5.99,entrance,.073,.72,.084);
      b.box(bronze,west+sign*2.86,5.18,entrance,.09,1.35,.31);
      ivy(detail,west+sign*5.48,3.86,entrance-.422,9,rng);
      ivy(detail,west+sign*4.58,4.42,entrance+.422,7,rng);
      for (const side of [-1,1]) {
        this.air.addLight(west+sign*5,5.23,entrance+side*.51,1.45,false,true);
      }
    }
    for (const [i,r] of stones.entries()) {
      const x=r.x/1000, z=r.z/1000, dx=Math.abs(x-west), dz=Math.abs(z-center);
      if (isPillar(x,z)) continue;
      if (dx===13 && dz===6) thicket(b,detail,x,z,rng);
      else if (dx===13 && dz===10) relic(b,detail,x,z,Math.sign(x-west),rng);
      else if (dx!==5 || dz!==6) marker(b,detail,x,z,i,rng);
      const [cx,cz] = lamps(x,z);
      const y = dx===13 && dz===10 ? .69 : dx===13 && dz===6 ? .02 : .37;
      for (let j=0; j<2; j++) {
        const h = j ? .185 : .33, u=cx-j*.176;
        detail.column(0xffc171,u,y+h/2,cz,.064,h,1,5);
        flames.rock(0xffe99a,u,y+h+.079,cz,.058,.132,.058);
      }
      this.air.addLight(cx,y+.41,cz,.59);
      for (let j=0; j<6; j++) {
        const u = x+(rng()-.5)*1.55;
        detail.box(j%2?0x436b61:0x647552,u,.14,z-.472,.08,.12+rng()*.37,.067,rng()-.5);
      }
    }
    for (let i=0;i<18;i++) {
      const sign = i%2 ? 1 : -1;
      this.air.addLight(west+sign*(4+rng()*9),.26,5+rng()*26,3+rng()*3,true);
    }
    const flame = flames.mesh();
    flame.material.emissive.setHex(0xff9c30);
    this.detail = [detail.mesh(),flame];
    const main: Mesh = b.mesh();
    if (gpu) {
      if (!Array.isArray(main.material)) main.material.dispose();
      const stone = new MeshStandardMaterial({vertexColors:true,roughness:.92});
      this.light.position.set(west,4.7,entrance-1);
      stage.add(this.light);
      main.material = stone;
    }
    this.meshes = [main, ...this.detail, ...this.shrines.flatMap(s=>s.meshes)];
    stage.add(this.gate,this.air);
    this.update(state);
  }

  update(state: State) {
    let dirty = false;
    for (const shrine of this.shrines) if (shrine.update(state)) dirty=true;
    if (dirty) {
      const fallen = ruinedLot(state);
      for (const panel of this.signs) panel.paint((c,w,h)=>{
        c.fillStyle='#151f32'; c.fillRect(0,0,w,h);
        c.strokeStyle='#dbad6f'; c.lineWidth=6; c.strokeRect(4,4,w-8,h-8);
        c.strokeStyle='#70868a'; c.lineWidth=2; c.strokeRect(12,12,w-24,h-24);
        c.textAlign='center'; c.fillStyle='#a3ffdf'; c.font='bold 66px serif';
        c.fillText('L O S T   K E Y S',w/2,81,w*.89);
        c.font='bold 33px monospace'; c.fillStyle='#ffdb9d';
        c.fillText(fallen ? 'IN MEMORY OF  ·  '+fallen.name.toUpperCase() : '✦  NEW ROOTS  ✦',
          w/2,124,w*.9);
      });
    }
    return dirty;
  }

  animate(camera: PerspectiveCamera, state: State, time: number, dt: number, gpu: boolean) {
    camera.updateMatrixWorld();
    const p = camera.position;
    const distance = Math.hypot(p.x-west,p.z-center);
    this.gate.update(state,Math.hypot(p.x-west,p.z-entrance),dt);
    this.air.visible = distance < 32;
    for (const mesh of this.detail) mesh.visible = distance < 32;
    this.air.animate(camera,time,gpu);
    this.light.intensity = 7 + .84*Math.sin(3.8*time);
  }
}
