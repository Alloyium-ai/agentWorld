import { coinfall } from '../../core/coinfall.ts';
import type { Era } from '../../markets/coinfall.ts';
import { Batch, seeded, type Position, type Random } from './geometry.ts';
import { derelict, works } from './city-life.ts';

type Block = typeof coinfall.blocks[number];
type Plan = { width:number; height:number; prime:boolean; down:boolean; up:boolean;
  site:boolean; close:boolean; color:number; random:Random };

// Coordinates along a wall, above the pavement and out from the wall.
// One indexed batch for the whole building, including the rear and side elevations.
class Elevation {
  private readonly x:number;
  private readonly z:number;
  private readonly batch:Batch;
  private readonly radius:number;

  constructor(batch:Batch, side:number, width:number) {
    this.x=[1,0,-1,0][side];
    this.z=[0,-1,0,1][side];
    this.batch=batch;
    this.radius=width/2;
  }

  at(u:number,y:number,out=0):Position {
    const v=this.radius+out;
    return [this.x*u-this.z*v,y,this.z*u+this.x*v];
  }

  pane(color:number,x:number,y:number,w:number,h:number,out=0) {
    this.batch.face(color,this.at(x-w/2,y-h/2,out),this.at(x+w/2,y-h/2,out),
      this.at(x+w/2,y+h/2,out),this.at(x-w/2,y+h/2,out));
  }

  diamond(color:number,x:number,y:number,w:number,h:number,out=0) {
    this.batch.face(color,this.at(x-w/2,y,out),this.at(x,y-h/2,out),
      this.at(x+w/2,y,out),this.at(x,y+h/2,out));
  }
}

function vault(b:Batch, r:number) {
  // Circular safe, alternating bolts and a six-spoke locking wheel below the feed.
  for (const [i,color] of [0x925133,0xffc560,0x513142,0xb45d28,0x2f1e32].entries()) {
    b.column(color,0,1.54,r+.016+i*.036,[1.45,1.34,1.22,1.04,.96][i],.062,1,24,0,Math.PI/2);
  }
  for (let i=0;i<12;i++) {
    const a=i*Math.PI/6, x=Math.cos(a), y=Math.sin(a);
    b.box(0xffdc76,x*1.13,1.54+y*1.13,r+.138,.098,.118,.07,a);
    if (i%2===0) b.box(0xf0a743,x*.46,1.54+y*.46,r+.215,.82,.116,.081,a);
  }
  b.column(0xffdc77,0,1.54,r+.244,.38,.095,1,12,0,Math.PI/2);
  b.column(0x8c492a,0,1.54,r+.3,.22,.07,1,8,0,Math.PI/2);
}

function heights(b:Batch, plan:Plan) {
  const {width:w,height:h,prime,down,up,close,site,color,random}=plan;
  const r=w/2, brass=down?0x855542:0xd98a40, light=down?0xb57951:0xffed9f;
  b.box(0x312338,0,h/2,0,w-.3,h,w-.3);
  b.box(0x482839,0,1.5,0,w,3,w);
  b.box(brass,0,2.98,0,w+.26,.26,w+.26);
  b.box(light,0,2.86,0,w+.29,.058,w+.29);
  for (let side=0;side<4;side++) {
    const f=new Elevation(b,side,w);
    for (let j=3.76;j<h-.34;j+=1.42) {
      if (!close) {
        const lit=random()>(down ? .88 : up ? .08 : .36);
        f.pane(lit?color:0x694256,0,j,w*.79,.87,-.14);
        continue;
      }
      for (let k=-2;k<=2;k++) {
        const lit=random()>(down ? .88 : up ? .08 : .36);
        const tint=lit ? (random()>.52?color:light) : 0x694256;
        f.pane(tint,k*w*.175,j,w*.128,.97,-.14);
        f.pane(0x663745,k*w*.175,j+.2,w*.129,.063,-.127);
      }
    }
    for (const sign of [-1,1]) {
      const x=sign*(r-.21);
      if (close && sign<0) b.box(0x884537,...f.at(x,h/2,-.21),.4,h,.4);
      f.pane(color,x,h/2,.14,h,close ? -.004 : .006);
      if (close) {
        for (const k of [1,3]) {
          const u=k*w*.0875*sign;
          b.box(0x753a34,...f.at(u,(h+3)/2,-.097),.171,h-3,.171);
          f.pane(brass,u,(h+3)/2,.068,h-3);
        }
        // Lamps and fluted pillars, intentionally inside the footprint below the cornice.
        f.pane(brass,sign*w*.361,1.44,.47,2.88,.014);
        f.pane(0x7b3f35,sign*w*.361,1.44,.24,2.88,.024);
        f.pane(light,sign*w*.361,1.68,.136,1.62,.036);
        f.diamond(color,sign*w*.361,2.43,.33,.44,.046);
      }
    }
    if (!close) continue;
    if (side===0 && prime) {
      vault(b,r);
    } else {
      f.pane(0x241c30,0,1.38,w*.58,2.76,.009);
      for (const s of [-1,1]) {
        f.pane(0x694254,s*.52,1.11,.931,2.21,.022);
        f.pane(brass,s*1.08,1.19,.128,2.38,.028);
        f.pane(light,s*.124,1.04,.052,.47,.029);
        for (let i=1;i<=4;i++) {
          const a=i*.247;
          b.beam(color,f.at(0,2.26,.04),f.at(s*a,2.68,.04),.042);
        }
      }
    }
  }
  if (site) return;
  // Gilded setback crown with an illuminated lantern at its apex.
  const steps=prime?5:3;
  for (let i=0;i<steps;i++) {
    const d=w-i*(w-1.42)/(steps-1);
    b.box(0x804239,0,h+.56+i*1.12,0,d,1.12,d);
    b.box(color,0,h+1+i*1.12,0,d+.07,.17,d+.07);
  }
  const y=h+steps*1.12;
  if (!close) {
    b.column(color,0,y+1.96,0,.94,3.92,0,4);
    return;
  }
  b.column(brass,0,y+.73,0,.94,1.46,.37,8);
  b.column(light,0,y+1.97,0,.32,1.21,.75,8);
  b.column(color,0,y+3,0,.19,1.85,0,6);
}

function spires(b:Batch,plan:Plan) {
  const {width:w,height:h,prime,down,up,close,site,color,random}=plan;
  const mint=down?0x627787:0x76ffea, ice=down?0x8285b5:0xdde7ff, lilac=down?0x61567c:0xb184ff;
  b.box(0x292653,0,1.4,0,w,2.8,w);
  b.box(0x46418a,0,2.83,0,w+.2,.21,w+.2);
  b.box(mint,0,2.72,0,w+.23,.055,w+.23);
  for (let side=0;side<4;side++) {
    const f=new Elevation(b,side,w), mid=2.9+(h-2.9)*.46;
    // Four folded walls, each split into lit and shadowed triangular planes.
    const bottom=f.at(0,2.8,.045), top=f.at(0,h,.045);
    for (const sign of [-1,1]) {
      const low=f.at(sign*w/2,2.8), high=f.at(sign*w/2,h);
      const a=sign<0?low:bottom, c=sign<0?bottom:low;
      const d=sign<0?high:top, e=sign<0?top:high;
      b.face(sign<0?0x393576:0x58579c,a,c,d);
      b.face(sign<0?0x655bb2:0x413580,c,e,d);
      const edge=f.at(sign*w*.47,mid,.077);
      if (close) b.beam(sign<0?color:ice,bottom,edge,.112);
      b.beam(sign<0?ice:lilac,edge,top,.133);
      if (close && sign<0) b.beam(color,low,high,.165);
      if (!site) {
        // Split crystal roof, with a steep off-centre pinnacle.
        const tip:Position=[-.51,h+(prime?9:5),.46];
        b.face(sign<0?0x998cff:0x6756bc,d,e,tip);
        if (sign<0) b.beam(side%2?mint:lilac,high,tip,.077);
      }
      if (!close) continue;
      f.pane(0x393765,sign*w*.34,1.34,w*.24,2.66,.011);
      f.diamond(lilac,sign*w*.34,1.36,w*.221,2.37,.024);
      f.diamond(0x352d72,sign*w*.34,1.36,w*.167,2.14,.036);
      f.diamond(mint,sign*w*.34,1.36,w*.116,1.84,.05);
      b.beam(ice,f.at(sign*1.07,.03,.052),f.at(0,2.66,.052),.09);
      b.beam(color,f.at(sign*1.08,.68,.056),f.at(0,2.66,.056),.076);
    }
    for (let i=3.45;i<h-.54;i+=1.14) {
      const spread=1-Math.abs(i-mid)/((h-2.8)*.56);
      for (const k of close?[-1,0,1]:[0]) {
        const lit=random()>(down ? .86 : up ? .12 : .41);
        f.diamond(lit ? (k===0?ice:mint) : 0x6865ae,k*spread*w*.228,i,spread*w*(close ? .193 : .44),.98,.078);
      }
    }
    f.diamond(ice,0,1.34,.85,1.55,.083);
    f.diamond(0x6555c3,0,1.34,.62,1.16,.097);
    if (!site && close) {
      // Corner blades grow above the wing roofs, never into the avenue.
      const [x,,z]=f.at(w/2-.34,0,-.34);
      b.column(0x766ab8,x,h+.66,z,.48,2.32,.77,4);
      b.column(mint,x,h+2.89,z,.38,2.32,0,4);
    }
  }
  if (site) b.box(0x544697,0,h-.11,0,w,.22,w);
}

function quay(b:Batch,plan:Plan) {
  const { width:w, height:h, prime, down, up, site, color, random, close }=plan;
  const casing=0x1d4559;
  b.box(0x111b32,0,h/2,0,w-.35,h,w-.35);
  b.box(casing,0,1.45,0,w,2.9,w);
  for (const side of [-1,1]) {
    const face=side*(w/2-.12);
    if (!close) {
      for (let j=3.7;j<h-.5;j+=1.27) {
        b.box(j%2.54<1.27?0xce70f9:color,0,j,0,w,.26,w);
      }
      break;
    }
    for (const edge of [-1,1]) {
      b.box(casing,face,h/2,edge*(w/2-.18),.29,h,.4);
      b.box(color,face,h*.54,edge*(w/2-.18),.32,h*.85,.11);
    }
    // Shop fronts, door frames and little illuminated overhangs.
    b.box(0x10182b,0,1.21,side*w/2, w*.81,2.32,.08);
    b.box(0x274869,0,1,side*(w/2+.06),1.5,2,.1);
    b.box(0x91b9ce,0,1,side*(w/2+.12),.065,2,.05);
    for (const s of [-1,1]) b.box(color,s*.87,1,side*(w/2+.08),.07,2.1,.08);
    b.box(0x152338,0,2.47,side*(w/2+.28),w,.28,.68);
    b.box(color,0,2.49,side*(w/2+.64),w,.088,.05);
    // Street-facing shops with inset glazing on the cross streets.
    b.box(0x17233b,side*w/2,1.31,0,.08,2.04,w*.84);
    for (const pane of [-1,0,1]) {
      b.box(pane===0?0x405476:0x30425a,side*(w/2+.05),1.37,pane*w*.26,.04,1.62,w*.23);
      b.box(color,side*(w/2+.09),1.88,pane*w*.26,.06,.075,w*.21);
    }
    b.box(color,side*(w/2+.19),2.53,0,.48,.13,w-.42);
    for (let j=3.7;j<h-.5;j+=1.27) {
      const bright = random() > (down ? .86 : up ? .15 : .44);
      const shade = bright ? (random()>.48 ? color : 0x92c5df) : 0x344867;
      b.box(shade,0,j,face,w-.86,.44,.08);
      b.box(bright?0x96b4df:down?0x252e4b:color,face,j,0,.08,.36,w-.9);
      if (side===1 && j%2.54<1.27) {
        b.box(0x186374,0,j-.36,0,w+.25,.22,w+.25);
        b.box(0xce70f9,0,j-.49,0,w+.35,.08,w+.35);
      }
    }
    for (const m of [-1,1]) {
      b.box(casing,w*.21*m,h/2+1,face,.22,h-2,.18);
      b.box(casing,face,h/2+1,w*.21*m,.18,h-2,.22);
    }
  }
  if (site) return;
  for (let i=0;i<(prime?5:2);i++) {
    const d=w-i*.95;
    b.box(casing,0,h+i*1.25,0,d,1.26,d);
    b.box(color,0,h+.61+i*1.25,0,d+.05,.11,d+.05);
  }
  b.column(0xb8c3eb,0,h+3,0,.09,prime?13:6);
  b.box(0xff5a77,0,h+(prime?9.5:6),0,.25,.32,.25);
}

const styles={
  btc:{build:heights,lit:0xffb542,dim:0xae7144},
  eth:{build:spires,lit:0x9395ff,dim:0x616285},
  sol:{build:quay,lit:0x38ffcf,dim:0x377175}
};

export function highrise(block:Block, era:Era, close:boolean) {
  const b=new Batch(), w=block.width/1000;
  const random=seeded(771+block.x*301+block.z*13);
  const id=block.ward, prime=block.kind==='spire';
  if (id==='lost'||id==='launch') throw Error('Not a city block');
  const style=styles[id];
  const district=coinfall.wards.find(ward=>ward.id===id)!;
  const west=block.x<district.x, north=block.z<district.z;
  const down=era==='Decline'||era==='Blight';
  const up=era==='Growth'||era==='Boom';
  // Retain the landmark spire and the exact same collision footprint.
  if (!prime && (era==='Blight' && (west||north) || down && west && north)) {
    return derelict(w,block.x*101+block.z);
  }
  const site=!prime && up && (west && north || era==='Boom' && !west && !north);
  const color=down && !prime ? style.dim : style.lit;
  const extra={Blight:-4,Decline:-2,Stable:0,Growth:3,Boom:7}[era];
  // Keep the active construction deck and crane in sight from street level.
  const h=prime?19+extra:site?(era==='Growth'?4.5:6.5):Math.max(5,7+Math.floor(random()*10)+extra);
  const plan={width:w,height:h,prime,down,up,site,color,random,close};
  style.build(b,plan);
  if(site) {
    works(b,w,h,color);
    return b.mesh();
  }
  if(down && !prime) {
    for(const sign of [-1,1]) for(const slope of [-1,1]) {
      b.box(0x93715b,0,1.16,sign*(w/2+.19),2.25,.2,.08,slope*.56);
      b.box(0x87695a,sign*(w/2+.19),1.16,0,.09,.19,w-.7,0,0,slope*.3);
    }
  }
  return b.mesh();
}
