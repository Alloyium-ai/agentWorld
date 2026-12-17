import {
  Box3, CanvasTexture, Color, DirectionalLight, FogExp2, HemisphereLight, Mesh, MeshBasicMaterial,
  PerspectiveCamera, PlaneGeometry, Ray, Scene, SRGBColorSpace, Vector3
} from 'three';
import { coinfall, type Ward } from '../../core/coinfall.ts';
import { civic, phase } from '../../core/civic.ts';
import type { State } from '../../core/types.ts';
import type { Era, Pulse } from '../../markets/coinfall.ts';
import { arcade, marquee, Resident } from './city-life.ts';
import { Avatar } from './actors.ts';
import { Batch, release, seeded } from './geometry.ts';
import { contactShadow, sky } from './landscape.ts';
import { isPillar, west, center } from './ledger.ts';
import { Memorial, memorialFloor } from './memorial.ts';
import { Avenues, pavement, seal } from './avenues.ts';
import { Marker } from './markers.ts';
import districts from './assets/districts.glb';
import { highrise } from './towers.ts';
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
    pavement(c,w.id);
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
    seal(c,w.id);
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
  memorialFloor(c);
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

function billboard(panel:Panel, w:Ward, pulse?:Pulse) {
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
      const strip=w.id==='launch';
      c.fillText(strip && newCoin ? newCoin.symbol+'   +'+newCoin.change.toFixed(1)+'%' :
        strip && newCoin===null?'QUIET MARKET':'SIGNAL OFFLINE',29,154,W-58);
      c.fillStyle=neon; c.font='bold 31px monospace';
      c.fillText(strip?'NEW LISTINGS    /    24H':'WAITING FOR CLOSED HOURS',29,H-38,W-58);
    }
  });
}

export class CityScene {
  readonly camera = new PerspectiveCamera(62,1,.07,180);
  readonly avatars = new Map<string, Avatar>();
  private stage = new Scene();
  private view:GpuView | RasterView;
  private last?:Pulse;
  private memorial: Memorial;
  private avenues=new Avenues();
  private dome?: Mesh;
  private width=0;
  private height=0;
  private ray = new Ray();
  private hit = new Vector3();
  private boxes:Box3[] = [];
  private scenery:Mesh[]=[skyline()];
  private skylineLots:{block:Block; index:number; distant:number; era:Era}[]=[];
  private projects=civic.lots.map((lot,id)=>({
    lot, id, panel:marquee(lot), index:0, stage:phase({tick:0},lot)
  }));
  private walkTime=0;
  private signs = coinfall.wards.filter((w): w is Ward & {id:Exclude<Ward['id'],'lost'>} => w.id!=='lost').map(w => {
    const x=w.x/1000, z=w.z/1000;
    const panel = new Panel(6.68,2.83,x,4.7,z-(w.kind==='city'?7.19:7),0,97);
    const emblem = new Marker(w.id,districts);
    emblem.position.set(x,7.68,z-1);
    const b=new Batch();
    for (const side of [-1,1]) b.box(tones[w.id],side*3.55,3.55,0,.23,7.1,.26);
    const bars = b.mesh();
    bars.position.set(x,w.id==='launch'?3.11:0,z-7.22);
    billboard(panel,w);
    const taxi=w.kind==='city' ? shuttle(tones[w.id]) : undefined;
    const people:Resident[]=[];
    return { w, panel, emblem, bars, taxi, people };
  });

  constructor(world:WorldView, state:State) {
    const floor=streets();
    const meshes=this.scenery;
    this.memorial = new Memorial(this.stage,state,world instanceof GpuView);
    meshes.push(...this.memorial.meshes,...this.avenues.meshes);
    this.stage.add(this.avenues.air);
    for (const p of this.projects) {
      p.stage=phase(state,p.lot);
      this.avenues.illuminate(p.id,p.stage);
      p.index=meshes.push(arcade(p.lot,p.stage,p.panel))-1;
    }
    for (const block of coinfall.blocks) {
      const x=block.x/1000, z=block.z/1000;
      if (block.kind==='tower' || block.kind==='spire') {
        const index=meshes.length;
        for (const close of [true,false]) {
          const mesh=highrise(block,'Stable',close);
          mesh.position.set(x,0,z);
          meshes.push(mesh);
        }
        this.skylineLots.push({block,index,distant:index+1,era:'Stable'});
      }
      const u=block.width/2000+.18,v=block.depth/2000+.18;
      const tall = block.kind!=='stone' || isPillar(x,z) ||
        (Math.abs(x-west)===13 && Math.abs(z-center)>=6);
      this.boxes.push(new Box3(new Vector3(x-u,0,z-v),new Vector3(x+u,tall ? 26 : 2.24,z+v)));
    }
    const sun=new DirectionalLight(0xffe2c3,2.6);
    sun.position.set(25,64,28);
    this.stage.background=new Color(0x352f62);
    if (world instanceof GpuView) {
      this.dome = sky(true);
      this.dome.scale.setScalar(.4);
      this.stage.add(this.dome);
    }
    this.stage.fog=new FogExp2(0x574575,.016);
    const panels=[...this.signs,...this.projects].map(s=>s.panel).concat(this.memorial.panels);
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
    if (this.memorial.update(state)) view.invalidate();
    if (this.last!==pulse) {
      for (const {w,panel} of this.signs) billboard(panel,w,pulse);
      for(const site of this.skylineLots) {
        const district=pulse?.cities.find(c=>c.symbol.toLowerCase()===site.block.ward)?.settlement;
        if(!district || site.era===district.era) continue;
        site.era=district.era;
        if (site.block.kind==='spire') this.avenues.power(site.block.ward,site.era);
        this.replace(site.index,highrise(site.block,site.era,true));
        this.replace(site.distant,highrise(site.block,site.era,false));
      }
      this.last=pulse;
      view.invalidate();
    }
    for(const p of this.projects) {
      const next=phase(state,p.lot);
      if(next===p.stage) continue;
      p.stage=next;
      this.avenues.illuminate(p.id,next);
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
    for (const {index,distant} of this.skylineLots) {
      const near=this.scenery[index];
      const dx=near.position.x-camera.position.x, dz=near.position.z-camera.position.z;
      near.visible=dx*dx+dz*dz<32*32;
      this.scenery[distant].visible=!near.visible && dx*dx+dz*dz<92*92;
    }
    const moving:(Mesh|Resident|Marker)[]=[];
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
      emblem.update(camera.position.distanceTo(emblem.position),time,wave);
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
    this.dome?.position.copy(camera.position);
    this.memorial.animate(camera,state,time,dt,view instanceof GpuView);
    this.avenues.air.animate(camera,time,view instanceof GpuView);
    if (view instanceof GpuView) view.interior(this.stage,camera);
    else view.render(camera,[...avatars.values(),...moving,this.memorial.gate],[],[this.memorial.air,this.avenues.air]);
  }

  dispose() { release(this.stage); }
}
