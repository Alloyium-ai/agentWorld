import type { Gardens, Lot } from './civic.ts';

// World coordinates use integer millimetres. +Y is up and north is -Z.
export type Point = { x: number; z: number };
export type Supply = 'water' | 'food' | 'medkit';
export type Loot = Point & { id: string; item: Supply; availableAt: number };
export type Obstacle = Point & {
  id: string;
  kind: 'cabin' | 'store' | 'truck' | 'pine' | 'rock' | 'tower' | 'tank';
  width: number; depth: number;
};
export type Plot = Point & {
  use: 'home' | 'sawmill' | 'storehouse' | 'commons'; width: number; depth: number;
};
export type Island = Point & {
  id: string; name: string; climate: 'forest' | 'highland' | 'prairie' | 'marsh';
  half: number; cut: number; outline: Point[]; shelter: Point; plots: Plot[];
};
export type Bridge = Point & { id: string; from: string; to: string; width: number; depth: number };
export type Layout = {
  version: 1; seed: number; islands: Island[]; bridges: Bridge[];
  harvest: { capacity: number; yield: number; workTicks: number; regrowTicks: number };
};
export type Terrain = {
  layout?: Layout;
  radius: number;
  obstacles: Obstacle[];
  shelter: Point;
  reach: number;
  spawn: Point;
};
export type Pace = 'walk' | 'run' | 'sprint';
export type JumpPower = 'normal' | 'extreme';
export type Player = Point & {
  id: string; name: string; kind: 'human' | 'agent';
  dx: number; dz: number;
  y: number; vy: number; grounded: boolean; jump: JumpPower | null;
  pace: Pace; stamina: number;
  rollTicks: number; rollDx: number; rollDz: number; rollReadyAt: number;
  health: number;
  pack: Record<Supply, number>;
  runs: number; deaths: number;
  room?: { id: 'kai-v1' | 'coinfall-v1'; returnTo: Point };
  survey?: string[];
  wood?: number; harvesting?: { target: string; finish: number };
};
export type State = { forest?: Record<string, number>; gardens?: Gardens; tick: number; players: Player[]; loot: Loot[] };
export type Action =
  | { type: 'move'; dx: number; dz: number; pace?: Pace }
  | { type: 'jump'; power: JumpPower; dx: number; dz: number; pace?: Pace }
  | { type: 'roll'; dx: number; dz: number }
  | { type: 'take'; target: string }
  | { type: 'visit'; destination: 'kai-v1' | 'coinfall-v1' | 'street' }
  | { type: 'deliver' }
  | { type: 'rebuild'; site: Lot['id'] }
  | { type: 'use'; item: Supply };
export type Input =
  | { type: 'join'; id: string; name: string; kind: Player['kind'] }
  | { type: 'leave'; id: string }
  | { type: 'act'; id: string; seq: number; observedTick: number; action: Action };
export type Outcome = { id: string; seq: number; status: string };
export type Step = { state: State; results: Outcome[] };
