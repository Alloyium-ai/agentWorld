import type { Mesh } from 'three';
import { coinfall, type Ward } from '../../core/coinfall.ts';
import { civic, type Phase } from '../../core/civic.ts';
import type { Era } from '../../markets/coinfall.ts';
import { Air } from './air.ts';
import { Batch } from './geometry.ts';

type District = 'btc'|'eth'|'launch';
const inlay = { btc:'#ffba62', eth:'#74ffe9', launch:'#fe5eda' };
const backdrop = { btc:'#ab6322', eth:'#6253d7', launch:'#bb227c' };

// Draw into the existing road texture once. Keep the centre lane, crossings,
// scan radius and tramway intact. Pavement lighting costs no extra world draws.
export function pavement(c:CanvasRenderingContext2D, id:Ward['id']) {
  if (id==='lost'||id==='sol') return;
  const length=id==='btc'?31:15;
  c.save();
  for (const side of [-1,1]) {
    c.save();
    c.scale(side,1);
    for (let i=-length;i<length;i+=2) {
      if (Math.abs(i+1)<5) continue;
      const z=i+1;
      c.fillStyle=id==='btc'?'#37273a':id==='eth'?'#29294f':'#321d49';
      c.fillRect(3.6,i,3.4,1.95);
      c.strokeStyle=inlay[id]+'94'; c.lineWidth=.078;
      c.beginPath();
      if (id==='btc') {
        for (const dx of [4.06,4.4,4.74,5.08,5.42,5.76]) {
          c.moveTo(6.66,z); c.lineTo(dx,z+(dx-4.74)*.84);
        }
      } else if (id==='eth') {
        c.moveTo(4,z); c.lineTo(5.17,z-.87); c.lineTo(6.47,z);
        c.lineTo(5.17,z+.87); c.closePath();
      } else {
        c.strokeStyle=z%4===0?'#5afffd':'#ff6dc7';
        c.lineWidth=.21;
        c.moveTo(4.26,z+.55); c.lineTo(4.96,z-.55); c.lineTo(5.66,z+.55);
      }
      c.stroke();
    }
    // Soft spill from the facades, with narrow broken reflections on the road.
    for (let z=-length+4;z<=length;z+=8) {
      if (Math.abs(z)<4) continue;
      const g=c.createRadialGradient(5.5,z,.3,5.5,z,5.5);
      g.addColorStop(0,backdrop[id]+'bc'); g.addColorStop(1,backdrop[id]+'00');
      c.fillStyle=g; c.fillRect(0,z-5.5,11,11);
    }
    for (let i=-length;i<length;i+=.25) {
      if (Math.abs(i)<4.5) continue;
      c.fillStyle=inlay[id]+'16';
      c.fillRect(1.8+Math.cos(i*28)*.42,i,1.81,.068);
    }
    c.restore();
  }
  c.restore();
}

export function seal(c:CanvasRenderingContext2D,id:Ward['id']) {
  if (id==='lost'||id==='sol') return;
  c.save();
  c.fillStyle=inlay[id]+'4d';
  c.strokeStyle=inlay[id]+'92';
  c.lineWidth=.061;
  for (let i=0;i<24;i++) {
    c.rotate(Math.PI/12);
    if (id==='btc') {
      c.beginPath(); c.moveTo(-.23,4.33); c.lineTo(0,3.69); c.lineTo(.23,4.33); c.fill();
    } else if (id==='eth') {
      c.beginPath(); c.moveTo(-.48,4.04); c.lineTo(0,3.66); c.lineTo(.48,4.04);
      c.lineTo(0,4.41); c.closePath(); c.stroke();
    } else {
      c.fillStyle=i%2?'#6ffbfa':'#ff54d6';
      c.fillRect(-.3,4.02,.6,.13);
    }
  }
  c.restore();
}

function bezel(id:District) {
  const b=new Batch(), btc=id==='btc', strip=id==='launch';
  const trim=btc?0xffbb54:strip?0xff36bd:0xb8b2ff;
  const light=btc?0xffebac:0x65f9fe;
  // The board is at z=-7.19 m (-7 m on the Strip). Keep trim clear of its face.
  b.box(0x20172e,0,4.7,-7.355,7.14,3.15,.24);
  for (const s of [-1,1]) {
    b.box(trim,0,4.7+s*1.54,-7.186,7.27,.119,.14);
    b.box(light,0,4.7+s*1.64,-7.22,5.9,.065,.16);
    b.box(trim,s*3.42,4.7,-7.161,.111,3.14,.15);
    if (strip) {
      // An overhead marquee supported by the existing post frames.
      b.beam(0x34315b,[s*3.51,3.19,-7.3],[s*6,6.25,-7.3],.31);
      b.beam(trim,[s*3.51,3.19,-7.07],[s*6,6.25,-7.07],.105);
      for (let n=0;n<3;n++) {
        const x=s*(3.95+n*.72);
        for (const k of [-1,1]) b.beam(n%2?trim:light,[x,4.7,-6.97],[x+s*.48,4.7+k*.68,-6.97],.123);
      }
      continue;
    }
    b.box(0x201730,s*3.23,9.38,-7.29,.45,6.38,.22);
    b.box(trim,s*3.23,9.43,-7.15,.094,6.05,.091);
    if (btc) {
      for (let n=0;n<5;n++) {
        const x=s*(2.8-n*.39),y=12.59+n*.48;
        b.box(n%2?trim:light,x,y,-7.15,.23,.95,.14);
        b.beam(trim,[x,y+.43,-7.18],[x-s*.39,y+.89,-7.18],.08);
      }
    } else {
      b.beam(trim,[s*3.23,12.49,-7.18],[0,15.36,-7.18],.17);
      b.beam(light,[s*3.23,12.09,-7.18],[0,14.96,-7.18],.065);
      b.box(light,s*3.23,8.19,-7.12,.46,.46,.15,Math.PI/4);
    }
  }
  if (!strip) {
    b.box(0x181632,0,9.48,-7.31,6.23,6.64,.106);
    b.face(0x181632,[-3.19,12.47,-7.24],[3.19,12.47,-7.24],[0,15.39,-7.24]);
    if (btc) {
      for (let i=0;i<32;i++) {
        const a=i*Math.PI/16, x=Math.cos(a), y=Math.sin(a);
        b.beam(i%4?0xa86a39:light,[2.61*x,9.45+2.61*y,-7.16],[3*x,9.45+3*y,-7.16],.092);
      }
    }
  }
  return b.mesh();
}

const neon=[100,12,62] as const, cyan=[9,73,100] as const;
const colors={ btc:[94,46,7],eth:[49,32,108],launch:neon } as const;

// One depth-tested light batch for all three districts. Phase changes switch
// existing emitters so repeated rebuilds never accumulate lamps.
export class Avenues {
  readonly meshes:Mesh[]=[];
  readonly air=new Air();
  private readonly windows:Record<'btc'|'eth', {active:boolean}[]>={btc:[],eth:[]};
  private readonly lots=civic.lots.map(lot=>{
    const x=lot.x/1000+(lot.x<36000?4.76:-4.76), z=lot.z/1000;
    const bulbs=Array.from({length:9},(_,i)=>this.air.glow(x,4.34,z+(i-4)*.77,1.24,
      i%2?cyan:neon,i*.68));
    const lamps=[-1,1].map(s=>this.air.glow(x,2.53,z+s*3.48,1.61,[28,84,39]));
    return (phase:Phase)=>{
      bulbs.forEach((b,i)=>b.active=phase==='Neon'||(phase==='Fading' && i%3===0));
      for (const lamp of lamps) lamp.active=phase==='Garden';
    };
  });

  constructor() {
    for (const w of coinfall.wards) {
      const id=w.id;
      if (id==='lost'||id==='sol') continue;
      const x=w.x/1000,z=w.z/1000;
      const frame=bezel(id);
      frame.position.set(x,0,z);
      this.meshes.push(frame);
      this.air.glow(x,7.67,z-1,3.86,colors[id]);
      for (const s of [-1,1]) {
        this.air.glow(x+s*3.37,6.18,z-6.94,1.59,colors[id]);
        if (id==='launch') continue;
        for (const offset of [-11,0,11]) {
          if (offset===0 && id==='btc') continue;
          for (const k of [-1,1]) {
            const lamp=this.air.glow(x+s*6.79,1.72,z+offset+k*2.08,1.91,id==='eth'?cyan:colors[id]);
            this.windows[id].push(lamp);
          }
        }
      }
    }
  }

  power(id:Ward['id'],era:Era) {
    if (id!=='btc' && id!=='eth') return;
    for (const lamp of this.windows[id]) lamp.active=era!=='Blight' && era!=='Decline';
  }

  illuminate(index:number,phase:Phase) { this.lots[index](phase); }
}
