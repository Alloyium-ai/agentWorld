import { terrain, placeLoot } from './map.ts';
import type { Bridge, Island, Layout, Loot, Obstacle, Plot, Point, Supply, Terrain } from './types.ts';

// Every client uses the same integer shoreline. The land owns the ends of
// the bridges, and each half of a span belongs to its nearer island.
export function onShore(i: Island, x: number, z: number) {
  const dx = Math.abs(x - i.x), dz = Math.abs(z - i.z);
  if (dx > i.half || dz > i.half) return false;
  if (dx <= 36_000 && dz <= 36_000) return true;
  // Half-open ray crossings avoid double-counting vertices. An exact
  // point on an edge belongs to land. All products fit safe integers.
  let inside = false;
  let a = i.outline.at(-1)!;
  for (const b of i.outline) {
    const cross = (x - a.x) * (b.z - a.z) - (z - a.z) * (b.x - a.x);
    if (!cross && (x - a.x) * (x - b.x) <= 0 && (z - a.z) * (z - b.z) <= 0) return true;
    if ((a.z > z) !== (b.z > z) && (cross < 0) === (b.z > a.z)) inside = !inside;
    a = b;
  }
  return inside;
}

export function onBridge(b: Bridge, x: number, z: number) {
  return Math.abs(x - b.x) * 2 <= b.width && Math.abs(z - b.z) * 2 <= b.depth;
}

export function regionAt(map: Layout, x: number, z: number) {
  const land = map.islands.find(i => onShore(i, x, z));
  if (land) return land;
  const b = map.bridges.find(b => onBridge(b, x, z));
  if (!b) return;
  const a = map.islands.find(i => i.id === b.from)!;
  return (x - b.x) * (a.x - b.x) + (z - b.z) * (a.z - b.z) >= 0
    ? a : map.islands.find(i => i.id === b.to);
}

export function shelterAt(t: Terrain, p: Point) {
  return t.layout && regionAt(t.layout, p.x, p.z)?.shelter || t.shelter;
}

function shoreline(x: number, z: number, cut: number) {
  // Shape coves around a broad interior and four level crossing approaches.
  const outline: Point[] = [];
  let seed = cut + 7319;
  const roll = (n: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
  for (let side = 0; side < 4; side++) {
    const edge = (u: number, v: number) => {
      for (let i = 0; i < side; i++) [u, v] = [-v, u];
      outline.push({ x: x + 1000 * u, z: z + 1000 * v });
    };
    const end = 56 - cut / 1000;
    edge(-end + roll(5), -52 - roll(5));
    edge(-22, -45 - roll(11));
    edge(-13, -49 - roll(8));
    edge(-5, -56); edge(5, -56);
    edge(14, -47 - roll(10));
    edge(24, -48 - roll(9));
    edge(end + roll(3), -52 - roll(5));
    edge(39 + roll(7), -40 - roll(6));
  }
  return outline;
}

function island(id: string, name: string, climate: Island['climate'], x: number, z: number, cut: number): Island {
  const plots: Plot[] = [];
  const lot = (use: Plot['use'], u: number, v: number, w: number, d: number) =>
    plots.push({ use, x: x + u * 1000, z: z + v * 1000, width: w * 1000, depth: d * 1000 });
  if (id !== 'pinefall') {
    for (const v of [-24, 24]) for (const u of [-26, -12, 12, 26]) lot('home', u, v, 9, 10);
    lot('commons', 15, -9, 16, 10);
    lot('storehouse', -17, -10, 14, 10);
    lot('sawmill', 18, 10, 16, 10);
  }
  return { id, name, climate, x, z, half: 56_000, cut, outline: shoreline(x, z, cut), plots, shelter: { x: x - 5000, z: z - 2000 } };
}

const pine = island('pinefall', 'Pinefall', 'forest', 0, 0, 19_000);
const frost = island('frost', 'Frostholm', 'highland', 0, -136_000, 26_000);
const sun = island('sun', 'Sunbreak', 'prairie', 136_000, 0, 16_000);
const salt = island('salt', 'Saltwick', 'marsh', 136_000, -136_000, 22_000);
function span(from: Island, to: Island): Bridge {
  return {
    id: from.id + '-' + to.id, from: from.id, to: to.id,
    x: (from.x + to.x) / 2, z: (from.z + to.z) / 2,
    width: from.x === to.x ? 6000 : 24_000, depth: from.x === to.x ? 24_000 : 6000
  };
}

export const layout: Layout = {
  version: 1, seed: 7319, islands: [pine, frost, sun, salt],
  bridges: [span(pine, frost), span(pine, sun), span(frost, salt), span(sun, salt)],
  harvest: { capacity: 24, yield: 3, workTicks: 10, regrowTicks: 600 }
};

// Keep Pinefall's streets intact. Clear the east trail and mark the working trees.
const obstacles: Obstacle[] = terrain.obstacles.map(o => ({
  ...o, ...(o.x > 12_000 && Math.abs(o.z) <= 2_000 ? { z: 4_000 } : {}),
  id: o.kind === 'pine' ? 'log-' + o.id : o.id
}));
const caches: Loot[] = placeLoot();

function populate(i: Island, trees: number, counts: [number, number, number]) {
  let seed = layout.seed + i.cut;
  const draw = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const prop = (kind: Obstacle['kind'], id: string, x: number, z: number, width: number, depth = width) =>
    obstacles.push({ kind, id: (kind === 'pine' ? 'log-' : '') + i.id + '-' + id,
      x: x + i.x, z: z + i.z, width, depth });
  prop('tower', 'beacon', -10_000, 10_000, 4000);
  prop('cabin', 'inn', -23_000, 10_000, 8000, 6000);
  prop('tank', 'cistern', 36_000, -10_000, 4000);
  prop('store', 'depot', -37_000, -9000, 9000, 7000);
  prop('truck', 'truck', 9000, 36_000, 2600, 5000);
  prop('pine', 'near', -6500, 4600, 800);
  const spots = [[3,-4],[-4,5],[5,6],[-5,-13],[6,-17],[6,18],[-18,4],
    [24,-3],[32,6],[-32,5],[-8,34],[-36,-19],[35,18],[23,34],[-23,-34]];
  let index = 0;
  for (const [j, item] of (['water','food','medkit'] as Supply[]).entries()) {
    for (let n = 0; n < counts[j]; n++) {
      const [u, v] = spots[index++];
      caches.push({ id: i.id + '-' + item + n, item, x: i.x + u * 1000, z: i.z + v * 1000, availableAt: 0 });
    }
  }
  // Tree belts leave a clear crossing, a central square and two rows of lots.
  for (let n = 0; n < trees + 12; n++) {
    for (let attempt = 0; ; attempt++) {
      if (attempt > 1000) throw Error('No free forest site');
      const u = (draw() % 101 - 50) * 1000, v = (draw() % 101 - 50) * 1000;
      const x = i.x + u, z = i.z + v;
      if (Math.max(Math.abs(u), Math.abs(v)) < 36_000 || Math.min(Math.abs(u), Math.abs(v)) < 5000 ||
          Math.abs(u) + Math.abs(v) > 2 * i.half - i.cut - 5000 ||
          !onShore(i, x + Math.sign(u) * 2500, z + Math.sign(v) * 2500) ||
          obstacles.some(o => Math.abs(x - o.x) < o.width / 2 + 3200 && Math.abs(z - o.z) < o.depth / 2 + 3200) ||
          caches.some(c => Math.hypot(c.x - x, c.z - z) < 4000)) continue;
      if (n < trees) prop('pine', String(n), u, v, 800);
      else prop('rock', 'stone' + n, u, v, 2000);
      break;
    }
  }
}
populate(frost, 34, [3, 2, 6]);
populate(sun, 16, [2, 7, 3]);
populate(salt, 44, [7, 3, 2]);

function freeze<T extends object>(value: T): T {
  for (const child of Object.values(value)) if (child && typeof child === 'object') freeze(child);
  return Object.freeze(value);
}

export const archipelago: Terrain = freeze({ ...terrain, radius: 192_000, layout, obstacles });
export const islandLoot = () => caches.map(c => ({ ...c }));
const trees = new Map(obstacles.filter(o => o.kind === 'pine').map(o => [o.id, o]));
export const timber: ReadonlyMap<string, Obstacle> = trees;
