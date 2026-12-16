import type { Loot, Obstacle, Point, Supply, Terrain } from './types.ts';

// Map authors use metres. All simulation inputs use integer millimetres.
function mm(value: number): number {
  return Math.round(value * 1_000);
}

function point(x: number, z: number): Point {
  return { x: mm(x), z: mm(z) };
}

function structure(id: string, kind: Obstacle['kind'], x: number, z: number,
                   width: number, depth: number): Obstacle {
  return { id, kind, ...point(x, z), width: mm(width), depth: mm(depth) };
}

const buildings = [
  // Main street, looking north from the shelter.
  structure('market', 'store', -9, -14, 10, 7),
  structure('pickup', 'truck', 5, -8, 2.6, 5),
  structure('lookout', 'cabin', 11, -16, 7, 6),
  structure('relay', 'tower', 7, -28, 4, 4),
  structure('hauler', 'truck', -4.5, -25, 2.6, 5),
  structure('reservoir', 'tank', -13, -23, 4, 4),

  // West farm, east logging camp, southern trail and north ridge.
  structure('farmhouse', 'cabin', -30, -6, 8, 6),
  structure('farm-tank', 'tank', -38, -5, 4, 4),
  structure('mill', 'store', 29, -10, 11, 7),
  structure('mill-truck', 'truck', 23, -3, 2.6, 5),
  structure('lodge', 'cabin', -10, 8, 7, 6),
  structure('clinic', 'cabin', 13, 14, 8, 6),
  structure('station', 'store', -11, 28, 10, 7),
  structure('station-truck', 'truck', 4.5, 31, 2.6, 5),
  structure('ridge', 'cabin', -9, -40, 8, 6),
  structure('ridge-tank', 'tank', 18, -38, 4, 4)
];

function scatter(kind: 'pine' | 'rock', width: number, points: [number, number][]): Obstacle[] {
  return points.map(([x, z], i) => structure(kind + i, kind, x, z, width, width));
}

const trees = scatter('pine', 0.8, [
  [-8, -5], [-15, -8], [-19, -11], [-20, -16], [-9, -20], [-6, -30],
  [8, -3], [11, -5], [17, -12], [16, -23], [11, -26], [5, -34],
  [-21, -28], [-24, -30], [-30, -21], [-32, -16], [-26, -38], [-16, -40],
  [21, -29], [28, -32], [26, -39], [33, -21], [36, -17], [21, -15],
  [-42, -19], [-41, 4], [-36, 10], [-24, 4], [-21, 9], [-14, 3],
  [13, 4], [6, 8], [19, 12], [29, 2], [25, 13], [34, 9], [41, 0],
  [-6, 17], [-10, 19], [-15, 22], [-27, 17], [-32, 25], [-39, 29],
  [16, 22], [10, 26], [31, 18], [39, 27], [26, 31], [32, 36],
  [-25, 34], [-18, 38], [-8, 39], [8, 36], [11, 41], [21, 38]
]);

const boulders = scatter('rock', 2, [
  [-6.5, -4], [-18, -24], [13, -22], [20, -1], [-16, 5], [8, 20],
  [33, -28], [-35, -24], [-24, 28], [24, 22], [-16, -32], [-23, -9],
  [-39, 16], [35, 5], [38, -8], [-28, 13], [-7, 33], [26, -19]
]);

export const terrain: Terrain = {
  radius: mm(50),
  obstacles: [...buildings, ...trees, ...boulders],
  shelter: point(-5, -2),
  reach: mm(2.6),
  spawn: point(0, 0)
};

// Clients can retain the map object. Protect the geometry used by later steps.
for (const obstacle of terrain.obstacles) Object.freeze(obstacle);
Object.freeze(terrain.obstacles);
Object.freeze(terrain.spawn);
Object.freeze(terrain.shelter);
Object.freeze(terrain);

const caches: Record<Supply, [number, number][]> = {
  water: [[1.5, -1.8], [-3, -19], [10, -31], [-35, -2], [23, -11], [7, 11], [-5, 25], [29, 14]],
  food: [[-4, -8], [3, -23], [-8, -35], [-27, -1], [30, -5], [-5, 10], [5, 28], [20, 8]],
  medkit: [[4, -14], [-9, -26], [3, -36], [-21, -6], [20, -9], [3, 7], [-10, 34], [13, 18]]
};

export function placeLoot(): Loot[] {
  const supplies: Supply[] = ['water', 'food', 'medkit'];
  return supplies.flatMap(item => caches[item].map(([x, z], i) => ({
    ...point(x, z), id: item + i, item, availableAt: 0
  })));
}
