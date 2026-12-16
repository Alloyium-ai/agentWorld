import type { Action, Loot, Player, Point, State, Supply, Terrain } from '../../core/types.ts';
import { allowed } from '../../core/world.ts';

export const items: Supply[] = ['water', 'food', 'medkit'];
export const colors = { water: '#61cfff', food: '#ffb34a', medkit: '#ff7362', shelter: '#69ecc8' };
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export const bearing = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z);

export function meters(from: Point, to: Point) {
  const m = distance(from, to) / 1000;
  return (m < 3 ? m.toFixed(1) : Math.round(m)) + ' m';
}

export function navigate(state: State, player: Player, terrain: Terrain) {
  const missing = items.filter(item => !player.pack[item]);
  const available = state.loot.filter(l => state.tick >= l.availableAt)
    .sort((a, b) => distance(a, player) - distance(b, player));
  const next = available.find(l => !player.pack[l.item]);
  const point = missing.length ? next : terrain.shelter;
  const goal = missing.length ? next?.item : 'shelter';
  const moves = allowed(state, player.id);
  const pickup = available.find(l => moves.some(a => a.type === 'take' && a.target === l.id));
  const interact: Action | undefined = moves.find(a => a.type === 'deliver')
    ?? (pickup && { type: 'take', target: pickup.id });
  const prompt = interact?.type === 'deliver' ? 'Deliver supplies'
    : pickup ? 'Take ' + pickup.item : '';
  const markers: Loot[] = [];
  for (const item of missing) {
    const closest = available.find(l => l.item === item);
    if (closest) markers.push(closest);
  }
  return { point, goal, interact, prompt, missing, markers };
}

export type Route = ReturnType<typeof navigate>;

export function directions(route: Route, player: Player) {
  if (!route.goal || !route.point) return 'Waiting for supplies to restock.';
  const radians = bearing(player, route.point);
  const heading = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][(Math.round(radians * 4 / Math.PI) + 8) % 8];
  return 'Nearest ' + route.goal + ' · ' + meters(player, route.point) + ' ' + heading;
}
