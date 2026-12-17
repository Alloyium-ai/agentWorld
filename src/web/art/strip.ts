import type { Lot, Phase } from '../../core/civic.ts';
import { Batch, seeded, type Position, type Random } from './geometry.ts';

const pink=0xff389e, blue=0x32faff, gold=0xffcc4a, ink=0x2a1a45;
const paint={
  nw:[blue,pink], ne:[gold,0x9074ff], se:[pink,blue], sw:[0xff7958,gold]
};

function crest(b:Batch, lot:Lot, side:number, color:number, trim:number) {
  // Readable from the street and through the empty frame from behind.
  const at=(u:number,v:number):Position=>[side*4.12,6.05+v,side*u];
  const line=(a:number,c:number,d:number,e:number,tint=color,r=.147)=>
    b.beam(tint,at(a,c),at(d,e),r);
  if (lot.id==='nw') {
    for (const s of [-1,1]) {
      line(0,1.38,s*1.51,-1.06);
      line(0,.61,s*.93,-1.06,trim);
    }
    line(-1.55,-1.06,1.55,-1.06);
  } else if (lot.id==='ne') {
    for (let i=0;i<13;i++) {
      const a=-1.11+i*.41, d=a+.41;
      line(1.16*Math.cos(a),1.16*Math.sin(a),1.16*Math.cos(d),1.16*Math.sin(d));
    }
    line(.47,.69,.47,-.69,trim);
    line(-.18,0,1.12,0,trim);
  } else if (lot.id==='se') {
    line(-.73,1.42,.48,.13,color,.36);
    line(.53,.14,-.48,-.08,trim,.28);
    line(-.48,-.08,.76,-1.23,color,.34);
  } else {
    for (let i=0;i<10;i++) {
      const a=i*Math.PI/10, d=a+Math.PI/10;
      line(1.37*Math.cos(a),1.37*Math.sin(a)-.43,1.37*Math.cos(d),1.37*Math.sin(d)-.43);
      if (i>0) line(1.58*Math.cos(a),1.58*Math.sin(a)-.43,1.87*Math.cos(a),1.87*Math.sin(a)-.43,trim,.09);
    }
    for (let i=0;i<3;i++) line(-1.5+i*.19,-.45-i*.29,1.5-i*.19,-.45-i*.29,trim,.112);
  }
  for (const s of [-1,1]) for (let i=0;i<3;i++) {
    const u=s*(2.14+.39*i);
    b.box(i===1?color:trim,side*4,5.69,u,.24,2.22-.48*i,.15);
  }
}

function marqueeLights(b:Batch,lot:Lot,side:number,fading:boolean) {
  const [neon,accent]=paint[lot.id];
  const color=fading?0xc47b68:neon, trim=fading?0x854565:accent;
  const h=fading?8.8:11.8;
  for (const s of [-1,1]) {
    // Deep stepped canopy, glass strips and cantilever braces.
    b.box(ink,s*4,4.34,0,1.29,.42,7.86);
    b.box(color,s*4,4.53,0,1.37,.096,7.94);
    b.box(trim,s*4,4.14,0,1.36,.086,7.94);
    b.box(ink,0,4.34,s*3.5,7.98,.42,.87);
    b.box(color,0,4.5,s*3.5,8,.094,.92);
    b.box(trim,0,4.16,s*3.5,8,.08,.92);
    for (const k of [-1,1]) {
      b.beam(trim,[s*4,4.62,k*3.5],[s*1.38,h,k*3.5],.126);
      b.beam(color,[s*4,h,k*3.5],[s*2.43,h+1.37,k*2.2],.14);
      b.box(trim,s*4,h+.41,k*3.5,.14,2.33,.16);
    }
    for (let i=0;i<3;i++) {
      const y=h-.41*i;
      b.box(i===1?trim:color,0,y,3.5*s,8.5,.124,.2);
      b.box(i===1?trim:color,4*s,y,0,.2,.124,7.4);
    }
    b.box(trim,s*2.43,h+1.4,0,.12,.12,4.98);
    b.box(color,0,h+1.4,s*2.43,4.98,.12,.12);
  }
  for (let i=-4;i<=4;i++) {
    b.box(fading && i%3 ? 0x674565:0xffedbe,side*4.65,4.34,i*.77,.11,.205,.23,0,0,Math.PI/4);
  }
  crest(b,lot,side,color,trim);
}

function greenhouse(b:Batch, random:Random) {
  // Open barrel vault. The hanging plants and fruit stop above head height.
  for (let i=0;i<8;i++) {
    const a=i*Math.PI/8, d=a+Math.PI/8;
    const x=4.15*Math.cos(a), y=4.66+2.44*Math.sin(a);
    const u=4.15*Math.cos(d), v=4.66+2.44*Math.sin(d);
    b.box(i%2?0x298975:0x286866,(x+u)/2,(y+v)/2,0,Math.hypot(u-x,v-y)+.04,.09,7.58,Math.atan2(v-y,u-x));
    for (const z of [-3.79,-1.85,0,1.85,3.79]) b.beam(0xa8ffd2,[x,y,z],[u,v,z],.123);
  }
  for (const side of [-1,1]) {
    b.box(0x8edcb6,side*4,4.63,0,.41,.245,7.81);
    for (let i=0;i<9;i++) {
      const x=(i-4)*.79, z=side*3.55;
      const length=.5+1.1*random();
      b.box(0x579d56,x,4.79-length/2,z,.058,length,.056);
      for (let j=0;j<3;j++) {
        const y=4.73-length*j/3;
        b.rock(j%2?0x4dde75:0x74be51,x+(j%2 ? .12 : -.12),y,z,.26,.27,.18,j);
      }
      b.rock(i%2?0xff9952:0xffda4e,x,4.81-length,z,.14,.19,.14);
    }
    for (let i=0;i<12;i++) {
      const z=(i-5.5)*.6;
      b.rock(i%2?0x319953:0x63cd60,side*4.07,4.61+random()*.41,z,.52,.36,.46,i);
      b.rock(i%3?0xffbd34:0xff77b9,side*4.38,4.74+.21*random(),z,.164,.18,.16);
    }
  }
}

export function frontage(lot:Lot,phase:Phase) {
  const b=new Batch(), rand=seeded(lot.x+lot.z);
  const side=lot.x<36000?1:-1;
  const green=phase==='Garden', dead=phase==='Ruins', empty=phase==='Vacant';
  const h=green?4.9:dead?2:empty?6:phase==='Fading'?8.8:11.8;
  const tint=green?0x7bffbe:dead||empty?0x836564:phase==='Fading'?0xc47b68:paint[lot.id][0];
  for (const x of [-4,4]) for (const z of [-3.5,3.5]) {
    const height=dead?h+rand()*2:h;
    b.box(green?0x356753:0x403553,x,height/2,z,.57,height,.57);
    b.box(tint,x,height/2,z,.59,height,.18);
    b.box(tint,x,height/2,z,.13,height,.59);
    b.box(ink,x,.27,z,.6,.54,.6);
    if (dead) {
      for (let i=0;i<6;i++) b.rock(i%2?0x91695e:0x71617a,x+rand()-.5,rand()*.55,z+rand()-.5,.5,.6,.52);
      b.beam(0x685e79,[x,height,z],[x*.34,3.1,z],.22);
      b.beam(0xaa7757,[x,height,z],[x+.18,height+rand()*1.2,z+.17],.081);
    } else if (green) {
      b.box(0x9e6e45,x,.39,z,.65,.78,.65);
      for (let i=0;i<6;i++) b.rock(i%2?0x53d878:0x319966,x+rand()-.5,.75+rand(),z+rand()-.5,.42,.61,.43);
      b.box(0xffe4a6,x,2.58,z,.69,.55,.69);
    } else if (!empty) {
      for (let j=0;j<3;j++) b.box(j%2?tint:ink,x,2.53-j*.17,z,.71,.14,.71);
    }
  }
  if (green) greenhouse(b,rand);
  else if (dead || empty) {
    for (const s of [-1,1]) {
      if (empty) {
        b.beam(0x675778,[s*4,5.96,-3.5],[s*4,5.96,3.5],.28);
        b.beam(0x675778,[-4,5.96,s*3.5],[4,5.96,s*3.5],.28);
        b.beam(0x685679,[s*4,3.06,-3.5],[s*4,5.96,3.5],.14);
      } else {
        b.beam(0x836579,[side*4,3.82,s*3.5],[side*4.33,4.68,s*2.03],.19);
        b.beam(0xdf8166,[side*4,3.04,s*3.5],[side*4.24,2.62,s*1.24],.13);
      }
      for (let i=-2;i<=2;i++) b.box(i%2?ink:0xe79051,side*4.01,1.43+i*.18,s*3.5,.6,.18,.6);
    }
  } else marqueeLights(b,lot,side,phase==='Fading');
  b.box(ink,side*4,3.52,0,.26,1.39,7.4);
  const mesh=b.mesh();
  mesh.position.set(lot.x/1000,0,lot.z/1000);
  return mesh;
}
