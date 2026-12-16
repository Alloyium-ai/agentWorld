// World coordinates use integer millimetres. +Y is up and north is -Z.
export type Point = { x: number; z: number };
export type Supply = 'water' | 'food' | 'medkit';
export type Loot = Point & { id: string; item: Supply; availableAt: number };
export type Obstacle = Point & {
  id: string;
  kind: 'cabin' | 'store' | 'truck' | 'pine' | 'rock' | 'tower' | 'tank';
  width: number; depth: number;
};
export type Terrain = {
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
};
export type State = { tick: number; players: Player[]; loot: Loot[] };
export type Action =
  | { type: 'move'; dx: number; dz: number; pace?: Pace }
  | { type: 'jump'; power: JumpPower; dx: number; dz: number; pace?: Pace }
  | { type: 'roll'; dx: number; dz: number }
  | { type: 'take'; target: string }
  | { type: 'deliver' }
  | { type: 'use'; item: Supply };
export type Input =
  | { type: 'join'; id: string; name: string; kind: Player['kind'] }
  | { type: 'leave'; id: string }
  | { type: 'act'; id: string; seq: number; observedTick: number; action: Action };
export type Outcome = { id: string; seq: number; status: string };
export type Step = { state: State; results: Outcome[] };
