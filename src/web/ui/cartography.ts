import { lounge } from '../../core/lounge.ts';
import { coinfall } from '../../core/coinfall.ts';
import { cityAtlas } from './coinfall.ts';
import { chart } from './chart.ts';
import type { Player, Point, State, Terrain } from '../../core/types.ts';
import { bearing, colors, distance, type Route } from './navigation.ts';

const tau = 2 * Math.PI;
type Brush = CanvasRenderingContext2D;

function poly(ctx: Brush, coords: number[], color: string) {
  ctx.beginPath();
  ctx.moveTo(coords[0], coords[1]);
  for (let i = 2; i < coords.length; i += 2) ctx.lineTo(coords[i], coords[i + 1]);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function circle(ctx: Brush, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, tau);
  ctx.fill();
}

// Compass and maps share the same orientation. North is always negative Z.
function drawCompass(yaw: number, course: number | undefined) {
  const canvas = document.getElementById('compass') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const labels = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(2, 2);
  ctx.translate(190, 0);
  ctx.shadowColor = '#10212f';
  ctx.shadowOffsetY = 2;
  ctx.shadowBlur = 7;
  ctx.textAlign = 'center';
  const angle = yaw * 180 / Math.PI;
  const middle = Math.round(angle / 5);
  for (let i = middle - 18; i <= middle + 18; i++) {
    const x = (i * 5 - angle) * 2;
    ctx.globalAlpha = Math.min(1, (190 - Math.abs(x)) / 60);
    ctx.fillStyle = '#fffbed';
    if (i % 9 === 0) {
      const index = ((i / 9) % 8 + 8) % 8;
      ctx.font = index % 2 ? 'bold 12px monospace' : '900 16px Arial';
      ctx.fillText(labels[index], x, 31);
    }
    const h = i % 9 === 0 ? 12 : i % 3 === 0 ? 9 : 5;
    ctx.fillRect(x - 1, 37, 2, h);
  }
  ctx.globalAlpha = 1;
  poly(ctx, [-6, 3, 6, 3, 0, 12], '#ff9c36');
  if (course !== undefined) {
    const delta = Math.atan2(Math.sin(course - yaw), Math.cos(course - yaw)) * 360 / Math.PI;
    const x = Math.min(180, Math.max(-180, delta));
    poly(ctx, [x - 6, 45, x, 39, x + 6, 45, x, 51], '#ffad44');
  }
  ctx.restore();
}

function plot(canvas: HTMLCanvasElement, state: State, me: Player, terrain: Terrain, yaw: number, expanded: boolean) {
  const ctx = canvas.getContext('2d')!;
  const size = expanded ? 400 : 170;
  const radius = expanded ? terrain.radius * 1.04 : 24_000;
  const scale = size / (radius * 2);
  const center = expanded ? { x: 0, z: 0 } : me;
  const x = (p: Point) => (p.x - center.x) * scale;
  const y = (p: Point) => (p.z - center.z) * scale;
  ctx.save();
  ctx.scale(canvas.width / size, canvas.height / size);
  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = '#1c302c';
  ctx.fillRect(-size / 2, -size / 2, size, size);
  const edge = terrain.radius * scale;
  ctx.save();
  ctx.translate(-center.x * scale, -center.z * scale);
  ctx.fillStyle = '#405747';
  ctx.fillRect(-edge, -edge, edge * 2, edge * 2);
  // Pinefall's main street sits just east of the world origin.
  ctx.fillStyle = '#26312e';
  ctx.fillRect(-2_970 * scale, -edge, 6_610 * scale, edge * 2);
  ctx.fillStyle = '#ddab5288';
  for (let z = -edge; z < edge; z += 4_600 * scale) {
    ctx.fillRect(300 * scale, z, 1.2, 2_500 * scale);
  }
  ctx.fillStyle = '#f0e0a517';
  for (let i = -edge; i <= edge; i += 10_000 * scale) {
    ctx.fillRect(-edge, i, 2 * edge, .8);
    ctx.fillRect(i, -edge, .8, 2 * edge);
  }
  ctx.restore();

  for (const o of terrain.obstacles) {
    if (distance(o, center) > radius * 1.6) continue;
    const u = x(o), v = y(o);
    if (o.kind === 'pine') {
      circle(ctx, u, v, 6, '#233f35');
      poly(ctx, [u, v - 4, u - 3, v + 2, u + 3, v + 2], '#829478');
    } else if (o.kind === 'rock') {
      circle(ctx, u, v, 4, '#283a33');
    } else {
      const w = o.width * scale, h = o.depth * scale;
      ctx.fillStyle = '#b4ab87';
      ctx.fillRect(u - w / 2, v - h / 2, w, h);
      ctx.fillStyle = '#7d775a';
      ctx.fillRect(u - w / 2 + 1, v - h / 2 + 1, w - 2, h - 2);
      ctx.fillStyle = '#231d1540';
      ctx.fillRect(u - w / 2 + 1, v, w - 2, h / 2);
    }
  }

  ctx.save();
  ctx.translate(x(me), y(me));
  ctx.rotate(yaw);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 50, -2.12, -.98);
  const cone = ctx.createRadialGradient(0, 0, 0, 0, 0, 50);
  cone.addColorStop(0, '#fff8bf77');
  cone.addColorStop(1, '#fff8bf03');
  ctx.fillStyle = cone;
  ctx.fill();
  ctx.restore();

  for (const l of state.loot) {
    if (l.availableAt > state.tick) continue;
    const u = x(l), v = y(l);
    circle(ctx, u, v, 4.5, '#182827');
    circle(ctx, u, v, 3, colors[l.item]);
  }
  const home = terrain.shelter;
  ctx.save();
  ctx.translate(x(home), y(home));
  circle(ctx, 0, 0, 9, '#132921');
  poly(ctx, [0,-6, 7,0, 5,0, 5,5, 1,5, 1,1, -1,1, -1,5, -5,5, -5,0, -7,0], colors.shelter);
  ctx.restore();
  for (const p of state.players) {
    if (p.id === me.id) continue;
    circle(ctx, x(p), y(p), 5, '#152623');
    circle(ctx, x(p), y(p), 3.5, '#fffef5');
  }
  ctx.translate(x(me), y(me));
  ctx.rotate(yaw);
  poly(ctx, [-7, 8, 0, -11, 7, 8, 0, 5], '#fff4d5');
  poly(ctx, [-4, 5, 0, -6, 4, 5, 0, 3], '#fe8d29');
  ctx.restore();
}

function floorPlan(canvas: HTMLCanvasElement, state: State, player: Player, yaw: number) {
  const ctx = canvas.getContext('2d')!;
  ctx.save();
  ctx.scale(canvas.width/400, canvas.height/400);
  ctx.translate(200,200);
  ctx.fillStyle = '#161223';
  ctx.fillRect(-200,-200,400,400);
  ctx.fillStyle = '#382339';
  const scale = .013;
  ctx.fillRect(-156, lounge.back*scale, 312, (lounge.front-lounge.back)*scale);
  ctx.textAlign = 'center';
  ctx.font = 'bold 17px Arial';
  ctx.fillStyle = '#ffd185';
  ctx.fillText('KAI  /  PMfun', 0,-83);
  const rect = (b: typeof lounge.counter, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect((b.x-b.width/2)*scale, (b.z-b.depth/2)*scale, b.width*scale, b.depth*scale);
  };
  rect(lounge.counter, '#c17e48');
  for (const b of lounge.booths) rect(b, '#984462');
  for (const t of lounge.tables) rect(t, '#227063');
  for (const s of lounge.stools) circle(ctx,s.x*scale,s.z*scale,5,'#ec9b60');
  ctx.fillStyle = '#91f3cc';
  ctx.fillText('EXIT',0,145);
  ctx.fillRect(-21,lounge.exit.z*scale,42,7);
  for (const p of state.players) {
    if (p.room?.id === lounge.id && p.id !== player.id) circle(ctx,p.x*scale,p.z*scale,6,'#fff');
  }
  ctx.translate(player.x*scale,player.z*scale);
  ctx.rotate(yaw);
  poly(ctx, [-10,11,0,-16,10,11,0,7], '#fff4d5');
  poly(ctx, [-6,7,0,-10,6,7,0,3], '#fe8d29');
  ctx.restore();
}

export class Cartography {
  private radar = document.getElementById('radar') as HTMLCanvasElement;
  private atlas = document.getElementById('atlas') as HTMLCanvasElement;
  private lastYaw = NaN;
  private paintedAt = 0;
  private lastTick = -1;
  private showingMap = false;

  update(state: State, player: Player, terrain: Terrain, yaw: number, route: Route, expanded: boolean) {
    // Repaint on each observation. Between ticks only the compass and player
    // arrow can change. Bound their canvas work during rapid camera turns.
    const now = performance.now();
    if (state.tick === this.lastTick && this.showingMap === expanded &&
        (this.lastYaw === yaw || now - this.paintedAt < 1000 / 30)) return;
    this.paintedAt = now;
    this.lastTick = state.tick;
    this.lastYaw = yaw;
    this.showingMap = expanded;
    if (player.room?.id === coinfall.id) {
      cityAtlas(this.radar,state,player,yaw,false);
      if (expanded) cityAtlas(this.atlas,state,player,yaw,true);
      return;
    }
    if (player.room) {
      floorPlan(this.radar, state, player, yaw);
      if (expanded) floorPlan(this.atlas, state, player, yaw);
      return;
    }
    drawCompass(yaw, route.point && bearing(player, route.point));
    if (terrain.layout) {
      chart(this.radar, state, player, terrain, yaw, route, false);
      if (expanded) chart(this.atlas, state, player, terrain, yaw, route, true);
      return;
    }
    plot(this.radar, state, player, terrain, yaw, false);
    if (expanded) plot(this.atlas, state, player, terrain, yaw, true);
  }
}
