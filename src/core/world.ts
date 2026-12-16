import { placeLoot, terrain } from './map.ts';
import type { Action, Input, Loot, Outcome, Player, Point, State, Step, Supply } from './types.ts';

export { terrain };
export const rules = {
  hz: 10,
  speed: 550,
  playerRadius: 380,
  maxAge: 50,
  maxPack: 3,
  restockTicks: 150,
  drainTicks: 20,
  recovery: { water: 20, food: 30, medkit: 50 },
  deliveryHealth: 25
} as const;
Object.freeze(rules.recovery);
Object.freeze(rules);

const supplies: Supply[] = ['water', 'food', 'medkit'];
const blockers = terrain.obstacles.map(({ x, z, width, depth }) => ({
  x, z, halfX: width / 2 + rules.playerRadius, halfZ: depth / 2 + rules.playerRadius
}));

function walkable(x: number, z: number): boolean {
  return Math.abs(x) <= terrain.radius && Math.abs(z) <= terrain.radius &&
    !blockers.some(b => Math.abs(x - b.x) <= b.halfX && Math.abs(z - b.z) <= b.halfZ);
}

function distanceSquared(a: Point, b: Point): number {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
}

function near(a: Point, b: Point): boolean {
  return distanceSquared(a, b) <= terrain.reach ** 2;
}

type Context = { state: State; player: Player };
type Request<K extends Action['type']> = Extract<Action, { type: K }>;
type Status = 'applied' | 'invalid_action' | 'blocked' | 'unavailable' | 'out_of_range' |
  'pack_full' | 'missing_supply' | 'full_health' | 'incomplete_pack';

// Each action owns its discovery hints and its authoritative validation.
// Hints can expire between observation and execution.
abstract class ActionRule<K extends Action['type']> {
  abstract readonly type: K;
  abstract choices(context: Context): Request<K>[];
  protected abstract apply(context: Context, action: Request<K>): Status;

  private handles(action: Action): action is Request<K> {
    return action.type === this.type;
  }

  execute(context: Context, action: Action): Status {
    return this.handles(action) ? this.apply(context, action) : 'invalid_action';
  }
}

class Move extends ActionRule<'move'> {
  readonly type = 'move';

  choices({ player }: Context): Request<'move'>[] {
    // One concrete example of a continuous action, even next to a wall.
    for (const [dx, dz] of [[0, -100], [100, 0], [0, 100], [-100, 0]]) {
      if (walkable(player.x + dx * rules.speed / 100, player.z + dz * rules.speed / 100)) {
        return [{ type: this.type, dx, dz }];
      }
    }
    return [];
  }

  protected apply({ player }: Context, { dx, dz }: Request<'move'>): Status {
    if (!Number.isInteger(dx) || !Number.isInteger(dz) || Math.abs(dx) > 100 || Math.abs(dz) > 100) {
      return 'invalid_action';
    }

    // An axis step is shorter than even the narrowest padded obstacle.
    // Slide along walls, resolving X before Z on every replica.
    const scale = Math.max(100, Math.ceil(Math.sqrt(dx * dx + dz * dz)));
    const x = player.x + Math.trunc(dx * rules.speed / scale);
    const z = player.z + Math.trunc(dz * rules.speed / scale);
    const nextX = walkable(x, player.z) ? x : player.x;
    const nextZ = walkable(nextX, z) ? z : player.z;
    player.dx = nextX - player.x;
    player.dz = nextZ - player.z;
    player.x = nextX;
    player.z = nextZ;
    return player.dx || player.dz || (!dx && !dz) ? 'applied' : 'blocked';
  }
}

class Take extends ActionRule<'take'> {
  readonly type = 'take';

  private check({ state, player }: Context, loot: Loot): Status {
    if (loot.availableAt > state.tick) return 'unavailable';
    if (!near(player, loot)) return 'out_of_range';
    if (player.pack[loot.item] >= rules.maxPack) return 'pack_full';
    return 'applied';
  }

  choices(context: Context): Request<'take'>[] {
    return context.state.loot.filter(loot => this.check(context, loot) === 'applied')
      .map(loot => ({ type: this.type, target: loot.id }));
  }

  protected apply(context: Context, { target }: Request<'take'>): Status {
    const loot = context.state.loot.find(entry => entry.id === target);
    if (!loot) return 'unavailable';
    const status = this.check(context, loot);
    if (status === 'applied') {
      context.player.pack[loot.item]++;
      loot.availableAt = context.state.tick + rules.restockTicks;
    }
    return status;
  }
}

class Use extends ActionRule<'use'> {
  readonly type = 'use';

  private check(player: Player, item: Supply): Status {
    if (!supplies.includes(item)) return 'invalid_action';
    if (!player.pack[item]) return 'missing_supply';
    return player.health < 100 ? 'applied' : 'full_health';
  }

  choices({ player }: Context): Request<'use'>[] {
    return supplies.filter(item => this.check(player, item) === 'applied')
      .map(item => ({ type: this.type, item }));
  }

  protected apply({ player }: Context, { item }: Request<'use'>): Status {
    const status = this.check(player, item);
    if (status === 'applied') {
      player.pack[item]--;
      player.health = Math.min(100, player.health + rules.recovery[item]);
    }
    return status;
  }
}

class Deliver extends ActionRule<'deliver'> {
  readonly type = 'deliver';

  private check(player: Player): Status {
    if (!near(player, terrain.shelter)) return 'out_of_range';
    return supplies.every(item => player.pack[item] > 0) ? 'applied' : 'incomplete_pack';
  }

  choices({ player }: Context): Request<'deliver'>[] {
    return this.check(player) === 'applied' ? [{ type: this.type }] : [];
  }

  protected apply({ player }: Context): Status {
    const status = this.check(player);
    if (status === 'applied') {
      for (const item of supplies) player.pack[item]--;
      player.runs++;
      player.health = Math.min(100, player.health + rules.deliveryHealth);
    }
    return status;
  }
}

// A missing implementation for a new action is a compile-time error.
const actions = {
  move: new Move(), take: new Take(), use: new Use(), deliver: new Deliver()
} satisfies { [K in Action['type']]: ActionRule<K> };
const actionRules = Object.values(actions);

export function allowed(state: State, id: string): Action[] {
  const player = state.players.find(p => p.id === id);
  if (!player) return [];
  return actionRules.flatMap<Action>(rule => rule.choices({ player, state }));
}

export function genesis(): State {
  return { tick: 0, players: [], loot: placeLoot() };
}

// Prefer the origin, then nearby open spots. Players never obstruct one another.
const spawnPads = Array.from({ length: 7 }, (_, row) =>
  [0, 1_500, -1_500, 3_000, -3_000].map(x => ({
    x: terrain.spawn.x + x, z: terrain.spawn.z + row * 1_500
  }))
).flat().filter(p => walkable(p.x, p.z));

function spawn(players: Player[], identity: Pick<Player, 'id' | 'name' | 'kind'>): Player {
  const position = spawnPads.find(pad =>
    players.every(other => other.id === identity.id || distanceSquared(other, pad) > 1_000 ** 2)
  ) ?? terrain.spawn;
  const { id, name, kind } = identity;
  return {
    ...position, id, name, kind, dx: 0, dz: 0, health: 100,
    pack: { water: 0, food: 0, medkit: 0 }, runs: 0, deaths: 0
  };
}

function act(state: State, input: Extract<Input, { type: 'act' }>, seen: Set<string>): string {
  const player = state.players.find(p => p.id === input.id);
  if (!player) return 'missing_player';
  if (seen.has(input.id)) return 'rate_limit';
  seen.add(input.id);
  const age = state.tick - input.observedTick;
  if (!Number.isSafeInteger(input.observedTick) || input.observedTick < 0 ||
      age <= 0 || age > rules.maxAge) return 'stale';
  const rule = actionRules.find(rule => rule.type === input.action.type);
  return rule ? rule.execute({ state, player }, input.action) : 'invalid_action';
}

export function step(previous: State, inputs: Input[]): Step {
  const state: State = {
    tick: previous.tick + 1,
    players: previous.players.map(p => ({ ...p, pack: { ...p.pack }, dx: 0, dz: 0 })),
    loot: previous.loot.map(loot => ({ ...loot }))
  };
  const results: Outcome[] = [];
  const seen = new Set<string>();
  for (const input of inputs) {
    switch (input.type) {
      case 'join':
        if (!state.players.some(p => p.id === input.id)) state.players.push(spawn(state.players, input));
        break;
      case 'leave':
        state.players = state.players.filter(p => p.id !== input.id);
        break;
      case 'act':
        results.push({ id: input.id, seq: input.seq, status: act(state, input, seen) });
        break;
    }
  }

  if (state.tick % rules.drainTicks === 0) {
    for (const player of state.players) {
      if (!previous.players.some(p => p.id === player.id)) continue;
      if (--player.health > 0) continue;
      const reset = spawn(state.players, player);
      Object.assign(player, reset, { deaths: player.deaths + 1, runs: player.runs });
    }
  }
  return { state, results };
}
