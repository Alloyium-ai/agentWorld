import { onBridge, onShore, regionAt, shelterAt } from '../../core/islands.ts';
import { lounge } from '../../core/lounge.ts';
import type { Action, Island, Layout, Loot, Player, Point, State, Supply, Terrain } from '../../core/types.ts';
import { allowed } from '../../core/world.ts';

export const casinoDoor = lounge.door;
export const items: Supply[] = ['water', 'food', 'medkit'];
export const colors = { water: '#61cfff', food: '#ffb34a', medkit: '#ff7362', shelter: '#69ecc8' };
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export const bearing = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z);

export function meters(from: Point, to: Point) {
  const m = distance(from, to) / 1000;
  return (m < 3 ? m.toFixed(1) : Math.round(m)) + ' m';
}

export function crossingRoute(map: Layout, me: Point, destination: Island) {
  const here = regionAt(map, me.x, me.z);
  if (!here) return [];
  const entry = map.bridges.find(b => onBridge(b, me.x, me.z));
  const path: Point[] = [];
  if (entry && !onShore(here, me.x, me.z) &&
      (here === destination || (entry.from !== destination.id && entry.to !== destination.id))) {
    path.push({ x: entry.x + Math.sign(here.x - entry.x) * 16_000,
      z: entry.z + Math.sign(here.z - entry.z) * 16_000 });
  }
  const queue = [{ island: here, path }];
  const seen = new Set([here.id]);
  for (const { island, path } of queue) {
    if (island.id === destination.id) return [...path, island.shelter];
    for (const b of map.bridges) {
      if (b.from !== island.id && b.to !== island.id) continue;
      const id = b.from === island.id ? b.to : b.from;
      if (seen.has(id)) continue;
      seen.add(id);
      const next = map.islands.find(i => i.id === id)!;
      const dx = Math.sign(next.x - island.x) * 16_000;
      const dz = Math.sign(next.z - island.z) * 16_000;
      const gate = { x: b.x - dx, z: b.z - dz };
      const crossed = (me.x - gate.x) * dx + (me.z - gate.z) * dz >= 0;
      const linedUp = Math.abs(dx ? me.z - b.z : me.x - b.x) < 2250;
      const approach = island === here && ((crossed && linedUp) || distance(me, gate) < 1800) ? [] : [gate];
      queue.push({ island: next, path: [...path, ...approach, { x: b.x + dx, z: b.z + dz }] });
    }
  }
  return [];
}

export function navigate(state: State, player: Player, terrain: Terrain, selected?: Island) {
  const origin = player.room?.returnTo ?? player;
  const home = shelterAt(terrain, origin);
  const local = terrain.layout && regionAt(terrain.layout, origin.x, origin.z);
  const destination = selected && !onShore(selected, player.x, player.z) ? selected : undefined;
  const travel = destination && terrain.layout ? crossingRoute(terrain.layout, player, destination) : [];
  const missing = items.filter(item => !player.pack[item]);
  const available = player.room ? [] : state.loot.filter(l => state.tick >= l.availableAt && (!local || onShore(local, l.x, l.z)))
    .sort((a, b) => distance(a, player) - distance(b, player));
  const next = available.find(l => !player.pack[l.item]);
  const point = travel[0] ?? (missing.length ? next : home);
  const goal = destination?.name ?? (missing.length ? next?.item : 'shelter');
  const moves = allowed(state, player.id);
  const pickup = available.find(l => moves.some(a => a.type === 'take' && a.target === l.id));
  const harvest = moves.find(a => a.type === 'take' && a.target.startsWith('log-'));
  const interact: Action | undefined = moves.find(a => a.type === 'deliver')
    ?? (pickup && { type: 'take', target: pickup.id }) ?? harvest;
  const casino = moves.some(a => a.type === 'visit' && a.destination === lounge.id);
  const prompt = casino ? 'Enter PMfun casino' : interact?.type === 'deliver' ? 'Deliver supplies'
    : pickup ? 'Take ' + pickup.item : harvest ? 'Cut tree · +' + terrain.layout!.harvest.yield + ' wood' : '';
  const markers: Loot[] = [];
  for (const item of missing) {
    const closest = available.find(l => l.item === item);
    if (closest) markers.push(closest);
  }
  return { point, goal, interact, prompt, casino, missing, markers, local, home, travel, destination };
}

export type Route = ReturnType<typeof navigate>;

export function directions(route: Route, player: Player) {
  if (!route.goal || !route.point) return 'Waiting for supplies to restock.';
  const radians = bearing(player, route.point);
  const heading = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][(Math.round(radians * 4 / Math.PI) + 8) % 8];
  return (route.destination ? 'To ' : 'Nearest ') + route.goal + ' · ' + meters(player, route.point) + ' ' + heading;
}
