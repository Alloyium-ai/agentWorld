import { Group, Mesh } from 'three';
import type { Lot, Phase } from '../../core/civic.ts';
import { Batch, seeded } from './geometry.ts';
import { contactShadow } from './landscape.ts';
import { Panel } from './panel.ts';

// Residents follow the sidewalks on the world clock. They share no inventory,
// collision or name tags with connected players.
export class Resident extends Group {
  private legs:Mesh[]=[];
  private arms:Mesh[]=[];
  private side:number;
  private offset:number;
  private lane:number;
  private front:number;
  private back:number;

  constructor(x:number,z:number,index:number,color:number) {
    super();
    this.side=index%2 ? 1 : -1;
    this.offset=Math.floor(index/2)*8.9+(this.side>0?4:0);
    this.lane=x+this.side*4.83;
    this.front=z-8.2;
    this.back=z+13.2;
    const coat=[0xebe1cc,0x7ca5dc,0xf58875,0x71baa1,0xb499fd][index%5];
    const ink=0x1b2134, b=new Batch();
    b.box(coat,0,.85,0,.49,.59,.33);
    b.box(ink,0,.64,0,.51,.08,.36);
    b.box(0x303950,0,.89,.225,.37,.46,.19);
    b.box(color,0,.94,.327,.31,.07,.018);
    b.box(ink,0,1.36,0,.51,.43,.425);
    b.box(0x41516a,0,1.34,-.22,.45,.21,.04);
    for(const s of [-1,1]) {
      b.box(0xf3fff9,s*.095,1.34,-.25,.06,.09,.02);
      const leg=new Batch(),arm=new Batch();
      leg.box(0x2b3551,0,-.25,0,.18,.5,.21);
      leg.box(ink,0,-.49,-.04,.2,.14,.31);
      leg.box(coat,0,-.535,-.04,.205,.04,.315);
      arm.box(coat,0,-.17,0,.14,.41,.23);
      arm.box(ink,0,-.43,0,.145,.18,.21);
      const l=leg.mesh(), a=arm.mesh();
      l.position.set(s*.126,.56,0);
      a.position.set(s*.325,1.085,0);
      this.legs.push(l); this.arms.push(a); this.add(l,a);
    }
    b.box(index%3?color:0xffcb66,0,1.59,0,.55,.14,.47);
    b.box(index%3?coat:0xffcb66,0,1.53,-.07,.59,.06,.61);
    this.add(b.mesh(),contactShadow());
  }

  walk(seconds:number) {
    const length=this.back-this.front;
    const d=(seconds*1.48+this.offset)%(2*length);
    const going=d<length;
    const z=this.front+(going?d:2*length-d);
    // Round both ends of the loop so walkers pass on separate lanes.
    const angle=Math.min(1,Math.min(d%length,length-d%length)/.85)*Math.PI/2;
    const hand=going?1:-1;
    this.position.set(this.lane+hand*.48*Math.sin(angle),0,z);
    this.rotation.y=Math.atan2(-Math.cos(angle)*(z>this.front+length/2?-1:1),-hand*Math.sin(angle));
    const step=Math.sin((seconds*1.48+this.offset)*5.05)*.55;
    for(let i=0;i<2;i++) {
      this.legs[i].rotation.x=i?step:-step;
      this.arms[i].rotation.x=i?-step:step;
    }
  }
}

export function works(b:Batch,width:number,base:number,color:number) {
  const steel=0x91a4ba, yellow=0xffbc49, r=width/2-.46;
  for(let i=0;i<3;i++) {
    const y=base+i*1.26;
    b.box(0x435471,0,y,0,width-.45,.18,width-.45);
    for(const x of [-r,r]) for(const z of [-r,r]) b.box(steel,x,y+.64,z,.13,1.35,.13);
    for(const s of [-1,1]) b.beam(color,[-r,y,s*r],[r,y+1.26,s*r],.095);
  }
  // A lattice crane with a cab, hoist, cargo and warning beacon.
  const x=1.36, top=base+7.1;
  for(const a of [-.37,.37]) b.box(yellow,x+a,base+3.55,0,.13,7.1,.5);
  for(let i=0;i<7;i++) {
    const flip=i%2?1:-1;
    b.beam(yellow,[x-.37*flip,base+i,0],[x+.37*flip,base+i+1,0],.1);
  }
  b.box(yellow,0,top,0,9.6,.34,.56);
  b.box(0x334561,4,top-.5,0,1.2,.83,.9);
  b.box(0xc5fbff,x-.45,top-.74,.2,1.05,.94,.92);
  b.beam(steel,[-4.7,top,0],[x,top+1.55,0],.09);
  b.beam(steel,[4.4,top,0],[x,top+1.55,0],.09);
  b.box(0xff6161,x,top+1.6,0,.19,.23,.19);
  b.box(steel,-3.65,top-1.66,0,.05,3.3,.05);
  b.box(yellow,-3.65,top-3.3,0,1.45,.58,1.03);
}

export function derelict(width:number,seed:number) {
  const b=new Batch(), rand=seeded(seed), r=width/2;
  b.box(0x222940,0,.67,0,width,1.34,width);
  for(const side of [-1,1]) {
    for(const x of [-r+.35,0,r-.35]) {
      const h=1+rand()*6;
      b.box(0x55596a,x,1+h/2,side*(r-.33),.56,h,.56);
      b.box(0x8b6259,x,1+h,side*(r-.33),.085,2.2,.1);
    }
    b.beam(0x595165,[-r,2,side*r],[r,4,side*r],.36);
    b.box(0xd6884d,side*r,1.2,0,.09,.24,width-.4);
    for(let i=-2;i<=2;i++) b.box(0x403342,side*(r+.05),1.2,i*.85,.08,.32,.28,0,0,.45);
  }
  for(let i=0;i<14;i++) b.rock(i%2?0x73737e:0x514962,(rand()-.5)*(width-1),
    1+rand()*1.4,(rand()-.5)*(width-1),.8,rand()+.4,.8,rand()*3);
  b.box(0x453e58,.3,3.75,-.58,width-.57,.44,width*.6,.31,.17,.26);
  return b.mesh();
}

export const phaseColors:Record<Phase,string>={
  Neon:'#ff58db', Fading:'#ffbb70', Vacant:'#a6acbf', Ruins:'#f28779', Garden:'#7bffbe'
};

export function marquee(lot:Lot) {
  const side=lot.x<36000?1:-1;
  return new Panel(5.82,1.25,lot.x/1000+4.24*side,3.52,lot.z/1000,side*Math.PI/2,76);
}

export function arcade(lot:Lot,phase:Phase,panel:Panel) {
  const b=new Batch(), rand=seeded(lot.x+lot.z);
  const green=phase==='Garden', dead=phase==='Ruins', empty=phase==='Vacant';
  const h=green?4.9:dead?2:empty?6:phase==='Fading'?9:13;
  for(const x of [-4,4]) for(const z of [-3.5,3.5]) {
    const height=dead?h+rand()*2:h;
    b.box(green?0x356753:0x403553,x,height/2,z,.57,height,.57);
    b.box(green?0x7bffbe:dead||empty?0x836564:0xff4bd5,x,height/2,z,.59,height,.18);
    if(dead) {
      for(let i=0;i<5;i++) b.rock(i%2?0x91695e:0x71617a,x+rand()-.5,rand()*.55,z+rand()-.5,.5,.6,.52);
      b.beam(0x685e79,[x,height,z],[x*.34,3.1,z],.22);
    }
    if(green) {
      b.box(0x9e6e45,x,.39,z,1,.78,1);
      for(let i=0;i<7;i++) b.rock(i%2?0x53d878:0x319966,x+rand()-.5,.75+rand(),z+rand()-.5,.42,.61,.43);
      b.box(0xffe4a6,x,2.58,z,.69,.55,.69);
    }
  }
  // Keep the ground floor open, including during reconstruction.
  if(green) {
    for(const side of [-1,1]) {
      b.box(0x298475,side*2,5.48,0,4.35,.17,7.65,-side*.34);
      b.box(0x98fcc0,side*4,4.83,0,.23,.22,7.68);
      for(const z of [-3.6,-1.8,0,1.8,3.6]) b.beam(0xb2edcf,[0,6.33,z],[side*4.2,4.83,z],.16);
      for(const x of [-2,-1,0,1,2]) {
        b.box(0x68a651,x,4.38,side*3.5,.19,1.15,.15);
        b.rock(0x6ddb62,x,4.03,side*3.5,.29,.37,.24);
      }
    }
  } else if(!dead) for(let y=3;y<h+1;y+=1.45) {
    const tint=empty?0x635971:phase==='Fading' && y>4?0x845371:y===3?0xffcb32:y%3>1.5?0xff3da5:0x3beaff;
    for(const k of [-1,1]) {
      if(!empty || k>0) b.box(tint,0,y,3.5*k,8.5,.16,.28);
      b.box(tint,4*k,y,0,.28,.16,7.4);
    }
  }
  b.box(0x27243c,lot.x<36000?4:-4,3.52,0,.26,1.39,7.4);
  panel.paint((c,w,h)=>{
    c.fillStyle='#101529'; c.fillRect(0,0,w,h);
    c.textAlign='center'; c.fillStyle=phaseColors[phase]; c.font='bold 37px Arial';
    c.fillText(lot.name.toUpperCase(),w/2,40,w-15);
    c.fillStyle='#f0f3ff'; c.font='bold 25px monospace';
    c.fillText(green?'COMMUNITY GREENHOUSE':phase.toUpperCase(),w/2,77);
  });
  const mesh=b.mesh();
  mesh.position.set(lot.x/1000,0,lot.z/1000);
  return mesh;
}
