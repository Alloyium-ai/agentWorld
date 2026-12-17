import { closestWard, coinfall } from '../../core/coinfall.ts';
import type { Player, State } from '../../core/types.ts';
import { recent, type Pulse } from '../../markets/coinfall.ts';
import { accent } from '../art/coinfall.ts';

const node=(id:string)=>document.getElementById(id)!;
const price=(n:number)=>'$'+n.toLocaleString('en-US',{ maximumFractionDigits:2 });
const change=(n:number)=>(n>0?'+':'')+n.toFixed(1)+'%';
const utc=(t:number)=>new Date(t*1000).toISOString().slice(11,16)+' UTC';

export class CityGuide {
  private data?:Pulse;
  private timer?:number;
  private version=0;
  private key='';
  private rendered?: Pulse;

  get pulse() { return recent(this.data,Date.now()/1000); }

  setInside(inside:boolean) {
    if (inside===(this.timer!==undefined)) return;
    const version=++this.version;
    clearInterval(this.timer);
    this.timer=undefined;
    this.data=undefined;
    this.key='';
    if (!inside) return;
    const refresh=async () => {
      try {
        const response=await fetch('/api/coinfall',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
        if (!response.ok) return;
        const data:Pulse=await response.json();
        if (this.version===version) this.data=data;
      } catch { /* the last snapshot expires even during an outage */ }
    };
    this.timer=window.setInterval(refresh,60000);
    void refresh();
  }

  update(me:Player) {
    const ward=closestWard(me), stamps=me.survey ?? [], pulse=this.pulse;
    const key=ward.id+stamps.join(',');
    if (key===this.key && this.rendered===pulse) return;
    this.rendered=pulse; this.key=key;
    const city=pulse?.cities.find(c=>c.symbol.toLowerCase()===ward.id);
    const launch=pulse?.launch;
    const lost=ward.kind==='cemetery', strip=ward.kind==='strip';
    node('cityHud').style.setProperty('--city',accent(ward.id));
    node('district').textContent=ward.name;
    node('districtScore').textContent=city ? city.symbol+' · '+city.health+' / 100 HP' :
      lost?'Memorial grounds':strip && launch ? launch.symbol+'  '+change(launch.change) :
      strip && launch===null?'Quiet market':'Feed unavailable';
    node('cityBar').hidden=!city;
    if (city) node('cityBar').firstElementChild!.setAttribute('style','width:'+city.health+'%');
    node('cityStat').textContent=city ? price(city.close)+'   ·   '+change(city.change)+'  24h' :
      lost?'Fictional fallen coins':strip?'New USD listings · 24h':'Waiting for hourly prices';
    node('survey').textContent=stamps.length===5 ? '✓ All 5 districts surveyed' :
      'Survey '+stamps.length+'/5   ·   '+(stamps.includes(ward.id)?'Ring scanned':'Enter the ring');
    const panel=node('cityGuide');
    panel.replaceChildren();
    for (const w of coinfall.wards) {
      const entry=document.createElement('div'), name=document.createElement('strong'), stats=document.createElement('span');
      entry.style.setProperty('--city',accent(w.id));
      name.textContent=(stamps.includes(w.id)?'✓ ':'')+w.name+(ward.id===w.id?'  • You':'');
      const c=pulse?.cities.find(v=>v.symbol.toLowerCase()===w.id);
      stats.textContent=c ? c.symbol+'  '+c.health+' HP  ·  '+change(c.change)+' 24h\nSMA20 '+price(c.sma20)+
        '  ·  EMA9 '+price(c.ema9)+'\nRSI14 '+c.rsi14.toFixed(1)+'  ·  Vol '+c.activity.toFixed(2)+'×  ·  '+utc(c.asOf) :
        w.kind==='cemetery' ? 'A graveyard for fictional coins that went silent.' :
        w.kind==='city' ? 'Hourly data unavailable' :
        launch ? launch.symbol+'  '+change(launch.change)+' 24h  ·  Listed '+new Date(launch.listed*1000).toISOString().slice(0,10) :
        launch===null ? 'No new listing up 5% in the sample.' : 'Listing data unavailable';
      entry.append(name,stats); panel.append(entry);
    }
  }
}

export function cityAtlas(canvas:HTMLCanvasElement,state:State,me:Player,yaw:number,large:boolean) {
  const c=canvas.getContext('2d')!;
  c.save(); c.scale(canvas.width/400,canvas.height/400); c.translate(200,200);
  c.fillStyle='#101429'; c.fillRect(-200,-200,400,400);
  c.fillStyle='#2d3250'; c.fillRect(-189,-122,378,244);
  c.fillStyle='#121624';
  for (const x of [-126,0,126]) c.fillRect(x-12,-122,24,244);
  c.fillRect(-189,-12,378,24);
  c.fillStyle='#536181';
  for (const b of coinfall.blocks) c.fillRect((b.x-b.width/2)*.0035,(b.z-b.depth/2)*.0035,b.width*.0035,b.depth*.0035);
  c.textAlign='center';
  if (large) {
    c.fillStyle='#d5d9ff'; c.font='bold 15px monospace';
    c.fillText('C O I N F A L L    /    N ↑',0,-158);
    c.fillText('SURVEY   '+(me.survey?.length ?? 0)+' / 5',0,163);
  }
  for (const w of coinfall.wards) {
    const x=w.x*.0035,z=w.z*.0035, color=accent(w.id);
    c.fillStyle=color; c.strokeStyle=color; c.lineWidth=3;
    c.beginPath(); c.arc(x,z,large?12:17,0,Math.PI*2);
    if (me.survey?.includes(w.id)) c.fill(); else c.stroke();
    c.font=large?'bold 14px Arial':'bold 26px Arial';
    const name=w.id.toUpperCase(), size=c.measureText(name).width+12;
    c.fillStyle='#101429ed'; c.fillRect(x-size/2,z-46,size,large?24:27);
    c.fillStyle=color; c.fillText(name,x,z-26);
  }
  for (const p of state.players) {
    if (p.room?.id!==coinfall.id || p.id===me.id) continue;
    c.beginPath(); c.arc(p.x*.0035,p.z*.0035,6,0,Math.PI*2);
    c.fillStyle='#92dfff'; c.fill();
  }
  c.translate(me.x*.0035,me.z*.0035); c.rotate(yaw);
  c.beginPath(); c.moveTo(0,-17); c.lineTo(11,12); c.lineTo(0,7); c.lineTo(-11,12); c.closePath();
  c.strokeStyle='#101421'; c.lineWidth=4; c.stroke(); c.fillStyle='white'; c.fill();
  c.restore();
}
