import {
  Box3, CanvasTexture, Color, DirectionalLight, FogExp2, HemisphereLight, Mesh, MeshBasicMaterial,
  PerspectiveCamera, PlaneGeometry, Ray, Scene, SRGBColorSpace, Vector3
} from 'three';
import { coinfall, type Ward } from '../../core/coinfall.ts';
import { civic, phase, ruinedLot } from '../../core/civic.ts';
import type { State } from '../../core/types.ts';
import type { Era, Pulse } from '../../markets/coinfall.ts';
import { arcade, derelict, marquee, Resident, works } from './city-life.ts';
import { Avatar } from './actors.ts';
import { Batch, release, seeded } from './geometry.ts';
import { contactShadow } from './landscape.ts';
import { Panel } from './panel.ts';
import { RasterView } from './raster.ts';
import { GpuView, type WorldView } from './view.ts';

type Block = typeof coinfall.blocks[number];
const tau = Math.PI*2;
const tones = { btc:0xffb542, eth:0x9395ff, sol:0x38ffcf, lost:0xa2c1b5, launch:0xff48ce };
export const accent = (id:Ward['id']) => '#'+tones[id].toString(16);
const money = new Intl.NumberFormat('en-US',{ style:'currency',currency:'USD',maximumFractionDigits:2 });

function streets() {
  const map = document.createElement('canvas');
  map.width = map.height = 2048;
  const c = map.getContext('2d')!;
  c.translate(1024,1024);
  c.scale(16,16);
  c.fillStyle='#13182c';
  c.fillRect(-64,-64,128,128);
  c.fillStyle='#222940';
  c.fillRect(-54,-35,108,70);
  c.fillStyle='#253338';
  c.fillRect(-54,3,35,32);
  for (let j=-35;j<36;j+=2) for (let i=-54;i<54;i+=2) {
    c.fillStyle=(i+j)%4 ? '#ffffff09' : '#090d1630';
    c.fillRect(i,j,1.96,1.96);
  }
  const road = (x:number,z:number,angle:number,length:number) => {
    c.save();
    c.translate(x,z); c.rotate(angle);
    c.fillStyle='#111929';
    c.fillRect(-3.55,-length/2,7.1,length);
    for (const side of [-1,1]) {
      c.fillStyle='#576282';
      c.fillRect(3.52*side-.065,-length/2,.13,length);
      c.fillStyle='#ccb79b';
      for (let i=-length/2;i<length/2;i+=3) c.fillRect(side*.12-.045,i,.09,1.4);
      c.fillStyle='#3d526f';
      c.fillRect(side*2.84,-length/2,.06,length);
    }
    c.restore();
  };
  road(0,0,Math.PI/2,108);
  for (const x of [-36,0,36]) road(x,0,0,70);
  for (const w of coinfall.wards) {
    const x=w.x/1000, z=w.z/1000, color=accent(w.id);
    if (x) road(x,z,Math.PI/2,34);
    c.save(); c.translate(x,z);
    for (let i=0;i<4;i++) {
      c.rotate(Math.PI/2);
      c.fillStyle='#c9cdec7a';
      for (let a=-2.7;a<=2.8;a+=.6) c.fillRect(a-.15,5.3,.32,1.15);
      for (const side of [-1,1]) {
        c.fillStyle=color;
        c.fillRect(side*3.18,4,.08,8);
        c.fillStyle=color+'50';
        c.fillRect(side*3.18-.15,4,.3,8);
      }
    }
    const glow=c.createRadialGradient(0,0,1,0,0,9);
    glow.addColorStop(0,color+'86'); glow.addColorStop(1,color+'00');
    c.fillStyle=glow; c.fillRect(-9,-9,18,18);
    c.fillStyle='#141b31';
    c.beginPath(); c.arc(0,0,4.6,0,tau); c.fill();
    for (const r of [3.2,3.55,4.52]) {
      c.beginPath(); c.strokeStyle=color; c.lineWidth=r===3.2 ? .24 : .075;
      if (r===3.55) c.setLineDash([.12,.4]);
      c.arc(0,0,r,0,tau); c.stroke(); c.setLineDash([]);
    }
    c.fillStyle=color; c.textAlign='center'; c.textBaseline='middle';
    c.font='900 1.55px Arial'; c.fillText(w.id.toUpperCase(),0,0,5);
    c.restore();
  }
  for (const b of coinfall.blocks) {
    const x=b.x/1000,z=b.z/1000;
    const r=b.width/1000*.95;
    const shade=c.createRadialGradient(x,z,.2,x,z,r);
    shade.addColorStop(0,'#030617'); shade.addColorStop(1,'#03061700');
    c.fillStyle=shade; c.fillRect(x-r,z-r,r*2,r*2);
  }
  const t=new CanvasTexture(map);
  t.colorSpace=SRGBColorSpace; t.anisotropy=4;
  const floor=new Mesh(new PlaneGeometry(128,128),new MeshBasicMaterial({map:t}));
  floor.geometry.computeBoundingBox();
  floor.rotation.x=-Math.PI/2;
  return floor;
}

function skyline() {
  const b=new Batch(), random=seeded(419);
  for (let side=0;side<4;side++) {
    const v=side%2===0, limit=v ? 55 : 36;
    for (let i=-limit;i<limit;i+=3.75) {
      const n=(side<2?1:-1)*((v?42:62)+random()*7);
      const x=v?i:n,z=v?n:i,h=4+random()**2*21;
      b.box(0x343251,x,h/2,z,3.6,h,4);
      b.box(0x433d68,x,h+.6,z,2,1.2,2);
      b.box(random()>.5?0x6ed8fe:0xfd858e,x,h-.5,z,3.63,.12,4.04);
      if (h>11) b.column(0x706485,x,h+2,z,.1,3);
    }
  }
  for (const sign of [-1,1]) {
    b.box(0x17263a,0,.45,sign*35.2,108,.9,.4);
    b.box(0x958bb7,0,.93,sign*35.2,108,.06,.42);
    b.box(0x17263a,sign*54.2,.45,0,.4,.9,70);
    b.box(0x958bb7,sign*54.2,.93,0,.42,.06,70);
  }
  return b.mesh();
}

function highrise(block:Block, era:Era) {
  const b=new Batch(), w=block.width/1000;
  const random=seeded(771+block.x*301+block.z*13);
  const id=block.ward, prime=block.kind==='spire';
  const district=coinfall.wards.find(ward=>ward.id===id)!;
  const west=block.x<district.x, north=block.z<district.z;
  const down=era==='Decline'||era==='Blight';
  const up=era==='Growth'||era==='Boom';
  // Retain the landmark spire and the exact same collision footprint.
  if (!prime && (era==='Blight' && (west||north) || down && west && north)) {
    return derelict(w,block.x*101+block.z);
  }
  const site=!prime && up && (west && north || era==='Boom' && !west && !north);
  const color=down && !prime ? (id==='btc'?0xae7144:id==='eth'?0x616285:0x377175) : tones[id];
  const extra={Blight:-4,Decline:-2,Stable:0,Growth:3,Boom:7}[era];
  // Keep the active construction deck and crane in sight from street level.
  const h=prime?19+extra:site?(era==='Growth'?4.5:6.5):Math.max(5,7+Math.floor(random()*10)+extra);
  const casing=id==='btc'?0x493548:id==='eth'?0x3b4271:0x1d4559;
  b.box(0x111b32,0,h/2,0,w-.35,h,w-.35);
  b.box(casing,0,1.45,0,w,2.9,w);
  for (const side of [-1,1]) {
    const face=side*(w/2-.12);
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
      if (id==='sol' && j%2.54<1.27) {
        b.box(0x186374,0,j-.36,0,w+.25,.22,w+.25);
        b.box(0xce70f9,0,j-.49,0,w+.35,.08,w+.35);
      }
    }
    for (const m of [-1,1]) {
      b.box(casing,w*.21*m,h/2+1,face,.22,h-2,.18);
      b.box(casing,face,h/2+1,w*.21*m,.18,h-2,.22);
      if (id==='btc') {
        b.box(0xcf9150,w*.35*m,h/2+1,face,.13,h-2,.19);
        b.box(0xcf9150,face,h/2+1,w*.35*m,.19,h-2,.13);
      }
    }
    if (id==='eth') for (const k of [-1,1]) {
      b.beam(0x8187fc,[0,2.8,face],[k*w*.44,h*.55,face],.15);
      b.beam(0xb9bcff,[0,h,face],[k*w*.44,h*.55,face],.15);
    }
  }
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
  for (let i=0;i<(prime?5:2);i++) {
    const d=w-i*.95;
    b.box(casing,0,h+i*1.25,0,d,1.26,d);
    b.box(color,0,h+.61+i*1.25,0,d+.05,.11,d+.05);
  }
  b.column(0xb8c3eb,0,h+3,0,.09,prime?13:6);
  if (id==='eth') b.column(0x777bd0,0,h+(prime?8:4),0,w*.53,6,0,4,0,0,Math.PI/4);
  b.box(0xff5a77,0,h+(prime?9.5:6),0,.25,.32,.25);
  return b.mesh();
}

function ruins() {
  const b = new Batch(), rng=seeded(127);
  for (const r of coinfall.blocks.filter(b=>b.kind==='stone')) {
    const x=r.x/1000,z=r.z/1000, h=.84+rng()*.9;
    const stone = rng()<.5 ? 0x75868b : 0x546575;
    b.box(0x394550,x,.15,z,1.65,.3,1.02);
    b.box(stone,x,h*.5+.23,z,1.18,h,.54,rng()*.19-.1);
    b.box(stone,x,h+.22,z,.89,.4,.5,Math.PI/4);
    b.box(0x263545,x,h*.6+.21,z, .74,.4,.59);
    b.box(0xb7ccc1,x,h*.6+.21,z, .42,.05,.6);
    b.column(0xf9cf85,x+.43,.41,z+.36,.066,.24);
    b.rock(0xffb33d,x+.43,.59,z+.36,.05,.12,.05);
  }
  for (const sign of [-1,1]) for (const z of [8,27]) {
    const x=-36+sign*13;
    b.beam(0x4b4652,[x,0,z],[x+.36,4.8,z],.43);
    for(const s of [-1,1]) {
      b.beam(0x4b4652,[x+.23,2.4,z],[x+2*s,4,z+s],.22);
      b.beam(0x4b4652,[x+2*s,4,z+s],[x+1.9*s,5,z+s],.15);
      b.beam(0x4b4652,[x+.32,4,z],[x+s,6.2,z-.27],.17);
    }
  }
  return b.mesh();
}

// Each district has a floating sculptural marker above its survey ring.
function token(id:Ward['id']) {
  const b=new Batch();
  if (id==='btc') {
    for (const [color,r,d] of [[0xce6a16,1.83,.36],[0xffc44b,1.79,.39],[0xf38b16,1.59,.42]]) {
      b.column(color,0,0,0,r,d,1,40,0,Math.PI/2);
    }
    for (const side of [-1,1]) {
      const z=.227*side;
      for (const x of [-.28,.18]) b.box(0xfff2b5,x,0,z,.14,2.33,.06);
      for (const y of [-.81,0,.81]) b.box(0xfff3c9,0,y,z,1.21,.18,.07);
      b.box(0xfff3c9,-.39,0,z,.23,1.75,.07);
      for (const y of [-.406,.406]) {
        b.box(0xfff3c9,.6,y,z,.24,.65,.07);
        for (const s of [-1,1]) b.box(0xfff3c9,.5,y+.29*s,z,.22,.35,.07,.72*s);
      }
      for (let i=0;i<28;i++) {
        const a=tau*i/28;
        b.box(0xffdc79,1.46*Math.sin(a),1.46*Math.cos(a),z,.036,.135,.055,-a);
      }
    }
  } else if (id==='eth') {
    b.column(0x9ea4ff,0,1,0,1.52,2,0,4);
    b.column(0x7463da,0,-1,0,1.52,1.6,0,4,Math.PI);
  } else if (id==='sol') {
    for (const [i,color] of [0xaf48ff,0x56c6ff,0x27ffbd].entries()) {
      b.box(color,0,i*.83-.83,0,3.15,.54,.33,(i===1?-1:1)*.15);
    }
  } else if (id==='launch') {
    for (const r of [1,1.65]) for (let i=0;i<4;i++) {
      const a=i*Math.PI/2;
      b.box(r===1?0x00fbef:0xff54cb,r*Math.cos(a),r*Math.sin(a),0,.16,r*2,.28,a);
    }
  } else {
    b.box(0x607381,0,0,0,2.1,2.65,.35);
    b.box(0xb8d5ca,0,.4,0,1.23,.2,.46);
    b.box(0xb8d5ca,0,.15,0,.2,1.49,.46);
  }
  return b.mesh();
}

function shuttle(tint:number) {
  const b=new Batch();
  b.box(0x202340,0,0,0,1.14,.48,2.3);
  b.box(0xb5c1e1,0,.36,0,.98,.32,1.75);
  b.box(0x18475c,0,.37,0,1,.24,1.85);
  for (const side of [-1,1]) {
    b.box(tint,.58*side,.05,0,.07,.14,2.16);
    b.box(0xfff4ce,.33*side,0,-1.17,.33,.16,.06);
    b.box(0xf8518e,.33*side,0,1.17,.27,.13,.06);
    for (const end of [-1,1]) b.column(tint,.48*side,-.28,.78*end,.21,.1);
  }
  return b.mesh();
}

function billboard(panel:Panel, w:Ward, pulse?:Pulse, memorial?:string) {
  const stat = pulse?.cities.find(c => c.symbol.toLowerCase()===w.id);
  const neon = accent(w.id);
  const newCoin = pulse?.launch;
  panel.paint((c,W,H)=>{
    c.fillStyle='#0c1022'; c.fillRect(0,0,W,H);
    c.lineWidth=6; c.strokeStyle=neon; c.strokeRect(4,4,W-8,H-8);
    c.fillStyle=neon; c.textAlign='left'; c.font='bold 43px Arial';
    c.fillText(w.name.toUpperCase(),29,62,W-64);
    c.fillStyle='#ffffff'; c.font='bold 54px Arial';
    if (stat) {
      c.fillText(stat.symbol+'   '+money.format(stat.close),29,125,W*.64);
      c.textAlign='right'; c.fillStyle=neon; c.font='bold 36px Arial';
      c.fillText(stat.health+' HP',W-27,125);
      const values=stat.closes, high=Math.max(...values), low=Math.min(...values);
      c.lineWidth=7; c.beginPath();
      values.forEach((v,i)=>c.lineTo(30+i*(W-60)/(values.length-1),H-62-(v-low)/Math.max(.000001,high-low)*64));
      c.stroke();
      c.textAlign='left'; c.font='bold 23px monospace';
      c.fillText('24H '+(stat.change>0?'+':'')+stat.change.toFixed(2)+'%   /   '+
        (stat.settlement?.era.toUpperCase() ?? 'USD'),29,H-21);
    } else {
      const grave=w.id==='lost', strip=w.id==='launch';
      c.fillText(grave?(memorial?'IN MEMORY OF':'NEW ROOTS'):strip && newCoin ? newCoin.symbol+'   +'+newCoin.change.toFixed(1)+'%' :
        strip && newCoin===null?'QUIET MARKET':'SIGNAL OFFLINE',29,154,W-58);
      c.fillStyle=neon; c.font='bold 31px monospace';
      c.fillText(grave?(memorial?.toUpperCase() ?? 'GREENHOUSE OPEN'):strip?'NEW LISTINGS    /    24H':'WAITING FOR CLOSED HOURS',29,H-38,W-58);
    }
  });
}

export class CityScene {
  readonly camera = new PerspectiveCamera(62,1,.07,180);
  readonly avatars = new Map<string, Avatar>();
  private stage = new Scene();
  private view:GpuView | RasterView;
  private last?:Pulse;
  private memorial?:string;
  private width=0;
  private height=0;
  private ray = new Ray();
  private hit = new Vector3();
  private boxes:Box3[] = [];
  private scenery:Mesh[]=[skyline(),ruins()];
  private skylineLots:{block:Block; index:number; era:Era}[]=[];
  private projects=civic.lots.map(lot=>({
    lot, panel:marquee(lot), index:0, stage:phase({tick:0},lot)
  }));
  private walkTime=0;
  private signs = coinfall.wards.map(w => {
    const x=w.x/1000, z=w.z/1000;
    const panel = new Panel(6.68,2.83,x,4.7,z-(w.kind==='city'?7.19:7),0,97);
    const emblem = token(w.id);
    const b=new Batch();
    for (const side of [-1,1]) b.box(tones[w.id],side*3.55,3.55,0,.23,7.1,.26);
    const bars = b.mesh();
    bars.position.set(x,0,z-7.22);
    billboard(panel,w);
    const taxi=w.kind==='city' ? shuttle(tones[w.id]) : undefined;
    const people:Resident[]=[];
    return { w, panel, emblem, bars, taxi, people };
  });

  constructor(world:WorldView, state:State) {
    const floor=streets();
    const meshes=this.scenery;
    for (const p of this.projects) {
      p.stage=phase(state,p.lot);
      p.index=meshes.push(arcade(p.lot,p.stage,p.panel))-1;
    }
    for (const block of coinfall.blocks) {
      const x=block.x/1000, z=block.z/1000;
      if (block.kind==='tower' || block.kind==='spire') {
        const mesh=highrise(block,'Stable');
        mesh.position.set(x,0,z);
        mesh.userData.range=65;
        this.skylineLots.push({block,index:meshes.push(mesh)-1,era:'Stable'});
      }
      const u=block.width/2000+.18,v=block.depth/2000+.18;
      this.boxes.push(new Box3(new Vector3(x-u,0,z-v),new Vector3(x+u,block.kind==='stone'?1.8:26,z+v)));
    }
    const sun=new DirectionalLight(0xffe2c3,2.6);
    sun.position.set(25,64,28);
    this.stage.background=new Color(0x352f62);
    this.stage.fog=new FogExp2(0x574575,.016);
    const panels=[...this.signs,...this.projects].map(s=>s.panel);
    this.stage.add(sun,new HemisphereLight(0xf5eaff,0x8d86cd,2.1),floor,...meshes,...panels);
    for (const {emblem,bars,taxi} of this.signs) {
      this.stage.add(emblem,bars);
      if (taxi) this.stage.add(taxi);
    }
    this.view = world instanceof GpuView ? world :
      new RasterView(world.domElement,floor,floor.material.map!.image as HTMLCanvasElement,meshes,panels,true);
  }

  // The CPU and GPU views share this list. Swap only the affected lots on
  // transitions, disposing old GPU buffers and evicting the cached backdrop.
  private replace(index:number,mesh:Mesh) {
    const old=this.scenery[index];
    mesh.position.copy(old.position);
    mesh.userData.range=old.userData.range;
    mesh.updateMatrixWorld();
    mesh.geometry.computeBoundingSphere();
    this.stage.remove(old);
    release(old);
    this.stage.add(mesh);
    this.scenery[index]=mesh;
    this.view.invalidate();
  }

  render(state:State,id:string,yaw:number,pitch:number,dt:number,time:number,pulse?:Pulse) {
    const {camera,view,avatars}=this;
    const {width,height}=view.domElement;
    if (this.width!==width || this.height!==height) {
      this.width=width;
      this.height=height;
      if (view instanceof RasterView) view.resize(width,height,1);
      camera.aspect=width/height;
      camera.fov=Math.min(91,Math.max(62,2*Math.atan(.48/camera.aspect)*180/Math.PI));
      camera.updateProjectionMatrix();
    }
    const memorial=ruinedLot(state)?.name;
    if (this.last!==pulse || this.memorial!==memorial) {
      for (const {w,panel} of this.signs) billboard(panel,w,pulse,memorial);
      this.memorial=memorial;
      for(const site of this.skylineLots) {
        const district=pulse?.cities.find(c=>c.symbol.toLowerCase()===site.block.ward)?.settlement;
        if(!district || site.era===district.era) continue;
        site.era=district.era;
        this.replace(site.index,highrise(site.block,site.era));
      }
      this.last=pulse;
      view.invalidate();
    }
    for(const p of this.projects) {
      const next=phase(state,p.lot);
      if(next===p.stage) continue;
      p.stage=next;
      this.replace(p.index,arcade(p.lot,next,p.panel));
    }
    for (const [key,actor] of avatars) {
      if (state.players.some(p=>p.id===key && p.room?.id===coinfall.id)) continue;
      avatars.delete(key); this.stage.remove(actor); release(actor);
    }
    for (const p of state.players) {
      if (p.room?.id!==coinfall.id) continue;
      let actor=avatars.get(p.id);
      if (!actor) {
        actor=new Avatar(p,contactShadow()); avatars.set(p.id,actor); this.stage.add(actor);
      }
      actor.update(p,state.tick,dt,time);
    }
    const self=avatars.get(id)!;
    const tilt=Math.max(-.22,Math.min(1.1,pitch-.29));
    const arm=this.ray;
    arm.origin.copy(self.position); arm.origin.y+=1.52;
    arm.direction.set(-Math.sin(yaw)*Math.cos(tilt),Math.sin(tilt),Math.cos(yaw)*Math.cos(tilt));
    let distance=5.3;
    for (const box of this.boxes) {
      if (arm.intersectBox(box,this.hit)) distance=Math.min(distance,arm.origin.distanceTo(this.hit)-.18);
    }
    self.visible=distance>1.28;
    arm.at(self.visible ? distance : 0,camera.position);
    camera.rotation.set(-tilt+.075,-yaw,0,'YXZ');
    const moving:(Mesh|Resident)[]=[];
    this.walkTime=Math.min(state.tick/10+.1,Math.max(state.tick/10,this.walkTime+dt));
    for (const { w, emblem, bars, taxi, people } of this.signs) {
      const stats=pulse?.cities.find(c=>c.symbol.toLowerCase()===w.id);
      if(taxi) {
        const count=Math.min(10,stats?.settlement?.residents ?? (people.length || 6));
        while(people.length<count) {
          const person=new Resident(w.x/1000,w.z/1000,people.length,tones[w.id]);
          people.push(person);
          this.stage.add(person);
        }
        if(stats?.settlement) while(people.length>count) {
          const gone=people.pop()!;
          this.stage.remove(gone);
          release(gone);
        }
        for(const person of people) {
          person.walk(this.walkTime);
          person.visible=camera.position.distanceToSquared(person.position)<38*38;
          if(person.visible) moving.push(person);
        }
      }
      const speed=stats ? .55+Math.min(3,stats.activity) : w.id==='launch' && pulse?.launch ? 3 : .7;
      const wave=time*speed;
      emblem.position.set(w.x/1000,7.68+Math.sin(wave)*.24,w.z/1000-1);
      emblem.rotation.y=w.id==='eth'?time*.7:.32*Math.sin(wave*.65);
      if (w.id==='launch') emblem.rotation.z=wave*.48;
      bars.scale.y=stats ? .28+stats.health/100*1.92 :
        w.id==='launch' && pulse?.launch ? 1.12+.66*Math.sin(wave) : .42;
      moving.push(emblem,bars);
      if (taxi) {
        taxi.visible=!!stats;
        const angle=wave*.43;
        taxi.position.set(w.x/1000+4.8*Math.cos(angle),3.05+.14*Math.sin(wave),w.z/1000+1-6*Math.sin(angle));
        taxi.rotation.y=Math.atan2(4.8*Math.sin(angle),6*Math.cos(angle));
        moving.push(taxi);
      }
    }
    if (view instanceof GpuView) view.interior(this.stage,camera);
    else view.render(camera,[...avatars.values(),...moving],[]);
  }

  dispose() { release(this.stage); }
}
