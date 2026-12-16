import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { lounge } from '../../core/lounge.ts';
import { Batch, seeded } from './geometry.ts';
import { Panel } from './panel.ts';
import { Tickers } from './tickers.ts';

const brass=0xcd8641, trim=0xffc775, light=0xffedbb, mint=0x68ffda;
const wood=0x673335, plum=0x33192c, walnut=0x451e22, black=0x141225;
const felt=0x086357, velvet=0x992c4c, navy=0x20203b;
const pi = Math.PI;

function carpet() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1536;
  const c=canvas.getContext('2d')!;
  c.translate(768,768); c.scale(64,64);
  c.fillStyle='#201829'; c.fillRect(-12,-12,24,24);
  c.save(); c.rotate(pi/4);
  for (let i=-17; i<17; i++) for (let j=-17; j<17; j++) {
    c.fillStyle=(i+j)%2?'#261d32':'#322036'; c.fillRect(i+.012,j+.012,.976,.976);
    c.strokeStyle='#81505b77'; c.lineWidth=.012; c.strokeRect(i+.09,j+.09,.82,.82);
    c.fillStyle='#a0644e'; c.fillRect(i-.045,j-.045,.09,.09);
  }
  c.restore();
  const pool = (x:number,z:number,w:number,d:number,color:string) => {
    c.save(); c.translate(x,z); c.scale(w,d);
    const g=c.createRadialGradient(0,0,0,0,0,1);
    g.addColorStop(0,color); g.addColorStop(1,color.slice(0,7)+'00');
    c.fillStyle=g; c.fillRect(-1,-1,2,2); c.restore();
  };
  c.fillStyle='#361c33'; c.fillRect(-2,-3,4,14);
  for (let z=-2; z<11; z+=.63) {
    c.strokeStyle='#87455c77'; c.lineWidth=.025;
    for (const x of [-1.24,0,1.24]) {
      c.beginPath(); c.moveTo(x-.62,z); c.lineTo(x,z-.315); c.lineTo(x+.62,z); c.lineTo(x,z+.315); c.closePath(); c.stroke();
    }
  }
  for (const k of [-1,1]) {
    c.fillStyle='#df994f'; c.fillRect(k*2,-3,.041,14);
    c.fillStyle='#955443'; c.fillRect(k*1.86,-3,.017,14);
    pool(k*6,2.8,4.1,4.2,'#cf682044');
    pool(k*6,2.8,2.84,2.29,'#070411fa');
    pool(k*10,2,2.8,7,'#db2c683c');
    pool(k*10,3,1.6,5,'#080410dc');
  }
  pool(0,-3.8,10,4,'#1dd4b448');
  for (const {x,z} of lounge.stools) pool(x/1000,z/1000,.82,.67,'#070414ed');
  const t=new CanvasTexture(canvas); t.colorSpace=SRGBColorSpace; t.anisotropy=4;
  const floor=new Mesh(new PlaneGeometry(24,24),new MeshBasicMaterial({map:t}));
  floor.rotation.x=-pi/2;
  floor.geometry.computeBoundingBox();
  return floor;
}

function pendant(a: Batch, glow: Batch, x:number, y:number, z:number, mount=8.7) {
  a.column(brass,x,(mount+y)/2,z,.028,mount-y);
  a.column(brass,x,y+.42,z,.12,.20);
  a.column(0x9f5031,x,y+.17,z,.44,.37,.45,10);
  glow.column(trim,x,y,z,.45,.09,1,10);
  glow.column(light,x,y-.14,z,.24,.26,1,10);
  a.column(brass,x,y-.27,z,.25,.06,1,10);
}

function stool(a: Batch,x:number,z:number) {
  a.column(black,x,.06,z,.355,.12);
  a.column(brass,x,.136,z,.29,.055);
  a.column(black,x,.46,z,.085,.62);
  a.column(brass,x,.44,z,.226,.04);
  a.column(brass,x,.736,z,.36,.112);
  a.column(velvet,x,.85,z,.368,.15);
  a.column(0xd1465d,x,.938,z,.315,.04);
}

function table(a: Batch, x:number,z:number) {
  a.column(black,x,.12,z,1.26,.24,.83,10);
  a.column(brass,x,.23,z,1.10,.08,1,10);
  a.column(walnut,x,.62,z,.67,.78,1.55,10);
  a.column(brass,x,1.00,z,1.55,.12,1,12);
  a.column(walnut,x,1.12,z,1.64,.22,1,12);
  a.column(trim,x,1.24,z,1.49,.04,1,12);
  a.column(felt,x,1.26,z,1.435,.04,1,12);
  a.column(0x12806a,x,1.284,z,1.05,.015,1,12);
  for (let i=0;i<5;i++) {
    const u=x+(i-2)*.225;
    a.box(0xfff4d4,u,1.31,z,.198,.022,.294);
    a.box(i%2?0x291d37:0xdd2239,u,1.327,z,.085,.012,.085,0,pi/4);
    a.box(black,u-.06,1.327,z-.10,.022,.012,.032);
  }
  for (let i=0;i<7;i++) {
    const u=x+Math.cos(i*2.21)*.83, v=z+Math.sin(i*2.21)*.86;
    const colors=[0xea3647,0x273d97,0xe5a62c];
    const h=.08+.044*(i%4);
    a.column(colors[i%3],u,1.3+h/2,v,.091,h);
    a.column(0xf7eec9,u,1.3+h*.62,v,.093,.019);
    a.column(0xffdfb2,u,1.306+h,v,.046,.022);
  }
  for (const k of [-1,1]) stool(a,x+1.79*k,z);
}

function bartender(a: Batch, glow: Batch, x: number) {
  const z=-5.09;
  a.box(black,x,1.19,z,.59,.8,.38);
  a.box(brass,x,1.36,z+.202,.047,.56,.025);
  a.box(0x364154,x,1.84,z,.59,.52,.47);
  a.box(black,x,1.84,z+.232,.51,.28,.066);
  for (const k of [-1,1]) {
    glow.box(mint,x+k*.126,1.85,z+.27,.088,.10,.023);
    a.box(0xdd4146,x+.063*k,1.536,z+.22,.12,.09,.045,k*.25);
    a.box(0xdad2b9,x+.378*k,1.35,z,.15,.35,.22);
    a.box(black,x+.378*k,1.262,z+.249,.17,.135,.40);
    a.box(brass,x+.378*k,1.273,z+.475,.16,.152,.16);
  }
  a.column(black,x,2.12,z,.45,.07);
  a.column(black,x,2.25,z,.313,.24,.87);
  a.column(brass,x,2.174,z,.304,.055);
}

function backBar(a: Batch, glow: Batch) {
  const rng=seeded(137);
  const {x,width,depth,z}=lounge.counter;
  const w=width/1000, d=depth/1000, q=z/1000;
  a.box(black,x,.57,q,w,1.14,d);
  for (let i=-7;i<=7;i++) {
    a.box(wood,i,.62,q+d/2,.93,.89,.08);
    a.box(walnut,i,.63,q+d/2+.045,.76,.66,.045);
    glow.box(0xf2a454,i,.64,q+d/2+.078,.14,.14,.02,pi/4);
  }
  a.box(brass,x,1.13,q,w+.2,.08,d+.29);
  a.box(0x291824,x,1.21,q,w+.3,.12,d+.34);
  glow.box(mint,x,1.04,q+d/2+.05,w,.042,.048);
  a.box(brass,x,.23,q+.8,w,.05,.05);
  for (const seat of lounge.stools) stool(a,seat.x/1000,seat.z/1000);
  for (const k of [-1,1]) {
    a.box(plum,k*5.7,1.5,-6.99,10.6,3.3,.42);
    for (let j=0;j<3;j++) {
      const y=1.29+j*.59;
      a.box(brass,k*5.6,y,-6.5,10.5,.094,.59);
      glow.box(j===1?0xff8166:trim,k*5.6,y+.081,-6.66,10.5,.046,.066);
      for (let i=0;i<29;i++) {
        const u=k*(.61+.353*i);
        const h=.2+rng()*.15;
        const tint=[0x3ea991,0x227965,0xb74c35,0xdb863d,0x6256ab,0x4296b3][Math.floor(rng()*6)];
        a.box(tint,u,y+.07+h/2,-6.51,.159,h,.16);
        a.box(tint,u,y+.13+h,-6.51,.085,.14,.09);
        a.box(i%2?0xe7c492:0xfff7e9,u,y+.062+h/2,-6.422,.147,h*.39,.026);
      }
    }
    for (let i=0;i<=5;i++) a.box(walnut,k*(.4+i*2.1),2.1,-6.36,.12,2.1,.2);
    for (const u of [1.8,4.9]) {
      a.column(0xecc6a5,k*u,1.44,q,.11,.34,.85);
      a.column(0x9a442d,k*u,1.613,q,.079,.02);
    }
    bartender(a,glow,k*3.1);
    a.box(black,k*9.77,.75,-4.5,4.7,1.5,1.2);
    a.box(brass,k*9.77,1.52,-4.5,4.7,.08,1.33);
    for (const u of [8.35,9.29,10.26,11.24]) {
      a.box(velvet,k*u,.77,-3.88,.82,1.27,.15);
      glow.box(goldColor,k*u,.76,-3.775,.25,.25,.03,pi/4);
    }
  }
  // Wall brackets keep the screens clear from the entire approach.
  for (const u of [-6.7,-4,-1.36,1.36,4,6.7]) {
    a.box(brass,u,3.02,-5.66,.075,.07,1.69);
    pendant(a,glow,u,2.48,-4.92,3.02);
  }
}

const goldColor=0xffbf56;
function room(a:Batch, glow:Batch) {
  a.box(0x160f22,0,8.8,0,25,.4,22);
  a.box(0x26162e,0,4.2,-8.8,25,9,.3);
  a.box(0x321b30,0,4.2,9.75,25,9,.3);
  for (const side of [-1,1]) {
    a.box(0x27182e,12.1*side,4,0,.3,10,21);
    for (let i=-3;i<5;i++) {
      const z=i*2.17;
      a.box(walnut,11.9*side,4.2,z,.34,8.6,.34);
      a.box(brass,11.7*side,4.2,z,.033,8.6,.05);
      a.box(plum,side*6,8.49,z,12,.32,.4);
      glow.box(0xfdb872,side*6,8.3,z,12,.034,.06);
      a.box(0x70304d,11.93*side,4.1,z+1.08,.11,3.55,1.86);
      glow.box(i%2?0x9f71ec:0xfe8775,11.84*side,4.1,z+1.08,.065,1.51,.18);
    }
    for (const y of [1.68,2.04,6.35,7.88]) {
      a.box(brass,11.8*side,y,0,.27,.12,20);
      glow.box(trim,11.65*side,y,0,.035,.056,20);
      a.box(brass,side*7,y,9.48,10,.1,.2);
    }
    for (let j=0;j<4;j++) {
      const x=side*(3.15+j*2.45);
      a.box(walnut,x,4.13,9.5,2.07,4,.27);
      a.box(black,x,4.13,9.3,1.84,3.7,.16);
      glow.box(j%2?mint:trim,x,4.13,9.18,.71,.71,.12,pi/4);
    }
    for (const z of [-2.44, 6.33]) {
      a.column(black,side*11.33,4.27,z,.43,8.54);
      for (const y of [.22,2.14,7.31,8.32]) a.column(brass,side*11.33,y,z,.55,.2);
    }
    for (const z of [-.84,1.79,4.42]) {
      a.box(walnut,side*11.3,.37,z,1.31,.74,2.59);
      a.box(velvet,side*11.07,.77,z,1.22,.22,2.49);
      a.box(velvet,side*11.59,1.24,z,.26,1.33,2.49);
      a.column(brass,side*10.08,.57,z,.12,1.16);
      a.column(wood,side*10.08,1.15,z,.704,.14);
      glow.column(trim,side*10.08,1.4,z,.135,.38);
      pendant(a,glow,side*10.2,3.33,z);
    }
    for (const z of [1.75,5.87]) pendant(a,glow,side*6,z < 3 ? 6.05 : 5,z);
    a.box(brass,1.63*side,2.31,9.38,.14,4.62,.36);
    a.box(wood,.815*side,2,9.41,1.59,4,.23);
    a.box(black,.815*side,2.5,9.25,1.18,1.64,.07);
    a.box(brass,.27*side,1.56,9.17,.07,.77,.15);
  }
  for (const t of lounge.tables) table(a,t.x/1000,t.z/1000);
  backBar(a,glow);
}

// The brass frames follow the angle of each real display.
function frame(a:Batch, glow:Batch, screen:Panel) {
  const {width:w,height:h}=screen.geometry.parameters;
  const {x,y,z}=screen.position, r=screen.rotation.y;
  const layer=(b:Batch,color:number,pad:number,d:number,back:number) =>
    b.box(color,x-Math.sin(r)*back,y,z-Math.cos(r)*back,w+pad,h+pad,d,0,r);
  layer(a,black,.51,.39,.322);
  layer(a,brass,.39,.15,.14);
  layer(glow,trim,.247,.04,.053);
  layer(a,black,.18,.02,.022);
}

function marquee() {
  const sign = new Panel(9.7,.87,0,7.96,-5.67);
  sign.paint((c,w,h) => {
    c.fillStyle = '#160f22';
    c.fillRect(0,0,w,h);
    c.textBaseline = 'middle';
    c.font = 'bold 76px Arial, sans-serif';
    c.textAlign = 'right';
    c.shadowBlur = 14;
    c.fillStyle = c.shadowColor = '#ffca77';
    c.fillText('K A I',w/2-48,h/2+4);
    c.textAlign = 'left';
    c.fillStyle = c.shadowColor = '#68ffda';
    c.fillText('pmfun',w/2+40,h/2);
    c.fillStyle = c.shadowColor = '#ff7996';
    c.translate(w/2,h/2);
    c.beginPath();
    c.moveTo(0,-33); c.lineTo(21,0); c.lineTo(0,33); c.lineTo(-21,0);
    c.fill();
    c.fillStyle = c.shadowColor = '#ffe196';
    for (const k of [-1,1]) {
      for (const i of [-1,0,1]) c.fillRect(k*310,i*14-2,k*(211-32*Math.abs(i)),4);
    }
  });
  return sign;
}

export function casinoArt() {
  const a = new Batch(), glow = new Batch(), tickers = new Tickers();
  room(a,glow);
  const exit = new Panel(3.3,.85,0,4.46,9.12,pi);
  exit.paint((c,w,h)=>{
    c.fillStyle='#092332'; c.fillRect(0,0,w,h);
    c.fillStyle='#76ffcb'; c.font='bold 45px Arial'; c.textAlign='center'; c.textBaseline='middle';
    c.fillText('EXIT   /   PINEFALL',w/2,h/2,w-30);
  });
  const panels=[...tickers.panels,marquee(),exit];
  for (const p of panels) frame(a,glow,p);
  const shell=a.mesh(), lamps=glow.mesh();
  lamps.material.emissive.setRGB(.48,.32,.18);
  return {floor:carpet(),panels,tickers,meshes:[shell,lamps]};
}
