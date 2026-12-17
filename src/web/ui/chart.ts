import type { Player, Point, State, Terrain } from '../../core/types.ts';
import { onShore } from '../../core/islands.ts';
import { biomes } from '../art/coast.ts';
import { casinoDoor, colors, type Route } from './navigation.ts';

const shade = { forest: '#5c7854', highland: '#7a9eb0', prairie: '#ab793d', marsh: '#387866' };
const symbol = { forest: '▲', highland: '❄', prairie: '☀', marsh: '≋' };

const atlasCenter = { x: 68_000, z: -68_000 };
const atlasWidth = 280_000;

// Both the CSS size and canvas backing resolution can vary independently.
export function islandAt(u: number, v: number, terrain: Terrain) {
  const x = Math.round(atlasCenter.x + (u - .5) * atlasWidth);
  const z = Math.round(atlasCenter.z + (v - .5) * atlasWidth);
  return terrain.layout?.islands.find(i => onShore(i, x, z));
}

export function chart(canvas: HTMLCanvasElement, state: State, me: Player, terrain: Terrain,
                      yaw: number, route: Route, full: boolean) {
  const map = terrain.layout!;
  const c = canvas.getContext('2d')!;
  const center = full ? atlasCenter : me;
  const s = full ? 480 / atlasWidth : 180 / 52_000;
  const size = full ? 480 : 180;
  const x = (p: Point) => (p.x - center.x) * s;
  const z = (p: Point) => (p.z - center.z) * s;
  const dot = (u: number, v: number, r: number, color: string) => {
    c.fillStyle = color;
    c.beginPath(); c.arc(u, v, r, 0, Math.PI * 2); c.fill();
  };
  c.save();
  c.scale(canvas.width / size, canvas.height / size);
  c.translate(size / 2, size / 2);
  c.fillStyle = '#10384a';
  c.fillRect(-size / 2,-size / 2,size,size);
  c.lineJoin = 'round';
  for (const i of map.islands) {
    c.save();
    c.beginPath();
    for (const p of i.outline) c.lineTo(x(p),z(p));
    c.closePath();
    for (const [width, color] of [[16_000,'#164c59'],[9500,'#21616b'],[4400,'#3d9092'],[1500,'#efd792']] as const) {
      c.lineWidth = width * s; c.strokeStyle = color; c.stroke();
    }
    c.fillStyle = shade[i.climate];
    c.fill();
    c.clip();
    c.fillStyle = '#202f29a6';
    c.fillRect(x(i) - 3100*s,z(i) - i.half*s,6200*s,2*i.half*s);
    c.fillRect(x(i) - i.half*s,z(i) - 2700*s,2*i.half*s,5400*s);
    if (i.plots.length) {
      for (const v of [-16_000,16_000]) c.fillRect(x(i)-32000*s,z(i)+(v-1300)*s,64000*s,2600*s);
    }
    for (const p of i.plots) {
      const w = p.width * s, h = p.depth * s;
      c.fillStyle = '#0f2c304a'; c.strokeStyle = '#ffe3a5cf'; c.lineWidth = .95;
      c.fillRect(x(p)-w/2,z(p)-h/2,w,h);
      c.strokeRect(x(p)-w/2,z(p)-h/2,w,h);
      if (p.use !== 'home') {
        c.fillStyle = '#fff5df'; c.textAlign = 'center'; c.font = 'bold 9px monospace';
        c.fillText(p.use === 'commons' ? 'C' : p.use === 'sawmill' ? 'M' : 'S', x(p), z(p)+3);
      }
    }
    c.restore();
  }
  for (const b of map.bridges) {
    c.save();
    c.translate(x(b), z(b));
    if (b.width > b.depth) c.rotate(Math.PI / 2);
    c.fillStyle = '#563e2d';
    c.fillRect(-3900*s,-12500*s,7800*s,25000*s);
    c.fillStyle = '#e9b066';
    for (let i = -12; i < 12; i += 2) c.fillRect(-3000*s,i*1000*s,6000*s,1550*s);
    c.restore();
  }
  if (full) {
    c.fillStyle = '#fff7d617';
    for (let i = -225; i <= 225; i += 25) {
      c.fillRect(i,-240,.65,480); c.fillRect(-240,i,480,.65);
    }
  }
  for (const o of terrain.obstacles) {
    const u = x(o), v = z(o);
    if (Math.max(Math.abs(u), Math.abs(v)) > size/2+22) continue;
    if (o.kind === 'pine') {
      if (state.forest?.[o.id]) { dot(u,v,1.5,'#986438'); continue; }
      const r = full ? 2.8 : 5;
      c.fillStyle = '#183e32'; c.beginPath();
      c.moveTo(u,v-r); c.lineTo(u+r,v+r); c.lineTo(u-r,v+r); c.fill();
    } else {
      c.fillStyle = o.kind === 'rock' ? '#4d5356' : '#d5bd94';
      c.fillRect(u-o.width*s/2,v-o.depth*s/2,o.width*s,o.depth*s);
    }
  }
  if (route.travel.length) {
    c.strokeStyle = '#ffe396'; c.lineWidth = 2.5; c.setLineDash([5,4]); c.beginPath();
    c.moveTo(x(me),z(me));
    for (const p of route.travel) c.lineTo(x(p),z(p));
    c.stroke(); c.setLineDash([]);
  }
  for (const l of state.loot) {
    if (l.availableAt > state.tick || Math.max(Math.abs(x(l)),Math.abs(z(l))) > size/2+5) continue;
    dot(x(l),z(l),full ? 3.2 : 5, '#14242a');
    dot(x(l),z(l),full ? 2.2 : 3.6, colors[l.item]);
  }
  for (const i of map.islands) {
    const u = x(i.shelter), v = z(i.shelter);
    dot(u,v,7,'#173334');
    c.fillStyle = colors.shelter;
    c.fillRect(u-4,v-1.3,8,2.6); c.fillRect(u-1.3,v-4,2.6,8);
    if (!full) continue;
    const text = symbol[i.climate] + '  ' + i.name;
    const a = x(i), b = z(i) - 68;
    c.font = 'bold 13px Arial, sans-serif'; c.textAlign = 'center';
    const w = c.measureText(text).width + 19;
    c.beginPath(); c.roundRect(a-w/2,b-11,w,22,6);
    c.fillStyle = '#10272af2'; c.fill();
    c.lineWidth = 1; c.strokeStyle = i === route.local ? '#fbad56' : '#fff6d929'; c.stroke();
    c.fillStyle = biomes[i.climate].pin;
    c.fillText(text,a,b+4.4);
  }
  const dx = x(casinoDoor), dz = z(casinoDoor);
  dot(dx, dz, full ? 6 : 9, '#462b73');
  c.fillStyle = '#ffcc6a'; c.textAlign = 'center'; c.font = 'bold ' + (full ? 12 : 16) + 'px Arial';
  c.fillText('♦',dx,dz+4);
  if (full) {
    c.fillStyle = '#fff4dc'; c.textAlign = 'center'; c.font = 'bold 10px monospace';
    c.fillText('50 m',0,222);
    c.fillRect(-25000*s,227,50000*s,2);
    c.fillText('▲ N',0,-221);
  }
  for (const p of state.players) {
    if (p.room || p.id === me.id) continue;
    dot(x(p),z(p),4.5,'#14242a'); dot(x(p),z(p),3,'#fff');
  }
  c.translate(x(me),z(me)); c.rotate(yaw);
  c.beginPath(); c.moveTo(0,-11); c.lineTo(7,8); c.lineTo(0,5); c.lineTo(-7,8); c.closePath();
  c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke(); c.fillStyle = '#fc8424'; c.fill();
  c.restore();
}
