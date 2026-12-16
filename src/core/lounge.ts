import type { Point } from './types.ts';

// Static room geometry in millimetres. The v1 doorway is an additive signed
// action on Tidelands. The original streets, loot, spawn and save pin stay put.
const box = (x: number, z: number, width: number, depth: number) =>
  Object.freeze({ x, z, width, depth });

export const lounge = Object.freeze({
  id: 'kai-v1' as const,
  door: Object.freeze({ x: -9000, z: -9600 }), reach: 2850,
  arrival: Object.freeze({ x: 0, z: 3900 }),
  // Prefer a clear view of the bar on arrival, even for a group joining together.
  arrivals: Object.freeze([3900, 2550, 1200, -150, -1500, 5250].flatMap(z =>
    [0,-1500,1500,-3000,3000].map(x => Object.freeze({ x, z })))),
  exit: Object.freeze({ x: 0, z: 8900 }),
  halfWidth: 12000, back: -8700, front: 9600,
  counter: box(0, -4520, 14800, 1150),
  stools: Object.freeze([-6,-4,-2,0,2,4,6].map(x => box(x * 1000, -3100, 690, 690))),
  tables: Object.freeze([-1,1].map(k => box(k * 5990, 2730, 4140, 3290))),
  booths: Object.freeze([-1,1].map(k => box(k * 10700, 1800, 2600, 7900))),
  partitions: Object.freeze([box(0,-6640,24000,3000), box(0,-4520,24000,1150)])
});

export const venueRules = Object.freeze(['agentWorld/visit/1', lounge]);

export const furnishings = Object.freeze([
  ...lounge.partitions, ...lounge.stools, ...lounge.tables, ...lounge.booths
]);

export function atDoor(point: Point) {
  return (point.x - lounge.door.x) ** 2 + (point.z - lounge.door.z) ** 2 <= lounge.reach ** 2;
}

export function insideRoom(x: number, z: number, radius: number) {
  return Math.abs(x) <= lounge.halfWidth - radius && z <= lounge.front - radius &&
    z >= lounge.back + radius && !furnishings.some(box =>
      Math.abs(x - box.x) <= box.width / 2 + radius && Math.abs(z - box.z) <= box.depth / 2 + radius);
}
