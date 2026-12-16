import { terrain } from './map.ts';
import type { Pace, Player } from './types.ts';

const paces = Object.freeze({ walk: 550, run: 780, sprint: 1_100 });

export const motion = Object.freeze({
  speed: paces.walk,
  paces,
  playerRadius: 380,
  stamina: Object.freeze({ max: 100, regen: 2, sprint: 3, normal: 15, extreme: 40, roll: 25 }),
  gravity: 160,
  jumpSpeed: Object.freeze({ normal: 680, extreme: 1_120 }),
  platforms: Object.freeze({ rock: 1_500, truck: 2_300 }),
  rollDuration: 6,
  rollSpeed: 900,
  rollCooldown: 15
});

const blockers = terrain.obstacles.map(({ x, z, kind, width, depth }) => ({
  x, z, halfX: width / 2 + motion.playerRadius, halfZ: depth / 2 + motion.playerRadius,
  height: kind === 'rock' || kind === 'truck' ? motion.platforms[kind] : Infinity
}));

// Only rocks and trucks support landing. Tall structures and the map boundary
// block horizontal movement at every altitude. Ground level is zero.
export function floorAt(x: number, z: number): number {
  if (Math.abs(x) > terrain.radius || Math.abs(z) > terrain.radius) return Infinity;
  let floor = 0;
  for (const b of blockers) {
    if (Math.abs(x - b.x) <= b.halfX && Math.abs(z - b.z) <= b.halfZ) {
      floor = Math.max(floor, b.height);
    }
  }
  return floor;
}

export function walkable(x: number, z: number, y = 0): boolean {
  return floorAt(x, z) <= y;
}

type Direction = { dx: number; dz: number };

export function validDirection({ dx, dz }: Direction): boolean {
  return Number.isInteger(dx) && Number.isInteger(dz) && Math.abs(dx) <= 100 && Math.abs(dz) <= 100;
}

export function exampleDirection(player: Player, speed: number): Direction | undefined {
  for (const [dx, dz] of [[0, -100], [100, 0], [0, 100], [-100, 0]]) {
    if (walkable(player.x + dx * speed / 100, player.z + dz * speed / 100, player.y)) {
      return { dx, dz };
    }
  }
}

// Every axis step is shorter than even the narrowest padded obstacle.
// Resolve X before Z so diagonal motion can slide along a blocked axis.
function translate(player: Player, dx: number, dz: number, speed: number, scale: number): boolean {
  const x = player.x + Math.trunc(dx * speed / scale);
  const z = player.z + Math.trunc(dz * speed / scale);
  const nextX = walkable(x, player.z, player.y) ? x : player.x;
  const nextZ = walkable(nextX, z, player.y) ? z : player.z;
  player.dx = nextX - player.x;
  player.dz = nextZ - player.z;
  player.x = nextX;
  player.z = nextZ;
  return player.dx !== 0 || player.dz !== 0;
}

export function stride(player: Player, { dx, dz }: Direction, pace: Pace): boolean {
  const scale = Math.max(100, Math.ceil(Math.sqrt(dx * dx + dz * dz)));
  if (!translate(player, dx, dz, paces[pace], scale)) return false;
  player.pace = pace;
  return true;
}

export function rollStep(player: Player, dx: number, dz: number): boolean {
  // Unlike a joystick-controlled stride, a roll always uses full speed.
  // Callers reject the zero vector before committing the direction.
  return translate(player, dx, dz, motion.rollSpeed, Math.sqrt(dx * dx + dz * dz));
}

export function startTick(previous: Player): Player {
  const player: Player = {
    ...previous, pack: { ...previous.pack }, dx: 0, dz: 0, pace: 'walk'
  };
  if (player.rollTicks > 0) {
    player.rollTicks--;
    if (player.rollTicks > 0) rollStep(player, player.rollDx, player.rollDz);
    else player.rollDx = player.rollDz = 0;
  }
  return player;
}

// Integrate vertically after horizontal movement so falling feet collide
// with the highest supporting surface under their new horizontal position.
export function finishTick(player: Player): void {
  const floor = floorAt(player.x, player.z);
  player.vy -= motion.gravity;
  player.y += player.vy;
  player.grounded = player.y <= floor;
  if (player.grounded) {
    player.y = floor;
    player.vy = 0;
    player.jump = null;
    if (player.rollTicks === 0 && player.pace !== 'sprint') {
      player.stamina = Math.min(motion.stamina.max, player.stamina + motion.stamina.regen);
    }
  }
}
