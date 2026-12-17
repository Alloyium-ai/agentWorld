import { archipelago, islandLoot, layout, shelterAt, timber } from './islands.ts';
import { coinfall, survey } from './coinfall.ts';
import { activeGardens, atLaunch, civic, ruinedLot, shelterUntil } from './civic.ts';
import { atDoor, lounge } from './lounge.ts';
import { placeLoot, terrain } from './map.ts';
import {
  exampleDirection, finishTick, motion, rollStep, startTick, stride, validDirection, walkable
} from './motion.ts';
import type { Action, Input, Loot, Outcome, Pace, Player, Point, State, Step, Supply } from './types.ts';

export { terrain };
export const rules = {
  hz: 10,
  ...motion,
  maxAge: 50,
  maxPack: 3,
  autoPickupRadius: 850,
  restockTicks: 150,
  drainTicks: 20,
  recovery: { water: 20, food: 30, medkit: 50 },
  deliveryHealth: 25
} as const;
Object.freeze(rules.recovery);
Object.freeze(rules);

const supplies: Supply[] = ['water', 'food', 'medkit'];
function distanceSquared(a: Point, b: Point): number {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
}

function near(a: Player, b: Point): boolean {
  return distanceSquared(a, b) + a.y ** 2 <= terrain.reach ** 2;
}

type Context = { state: State; player: Player };
type Request<K extends Action['type']> = Extract<Action, { type: K }>;
type Status = 'applied' | 'invalid_action' | 'blocked' | 'unavailable' | 'out_of_range' |
  'pack_full' | 'missing_supply' | 'full_health' | 'incomplete_pack' | 'exhausted' | 'airborne' | 'cooldown';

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

function strideCost(action: Request<'move' | 'jump'>): number {
  return action.pace === 'sprint' && (action.dx || action.dz) ? rules.stamina.sprint : 0;
}

function validStride(action: Request<'move' | 'jump'>): boolean {
  return validDirection(action) && (action.pace === undefined ||
    action.pace === 'walk' || action.pace === 'run' || action.pace === 'sprint');
}

const paces: Pace[] = ['walk', 'run', 'sprint'];

class Move extends ActionRule<'move'> {
  readonly type = 'move';

  choices({ player }: Context): Request<'move'>[] {
    const hints: Request<'move'>[] = [];
    for (const pace of paces) {
      if (pace === 'sprint' && player.stamina < rules.stamina.sprint) continue;
      const direction = exampleDirection(player, rules.paces[pace]);
      if (direction) hints.push({ type: this.type, ...direction, pace });
    }
    return hints;
  }

  protected apply({ player }: Context, action: Request<'move'>): Status {
    if (!validStride(action)) return 'invalid_action';
    if (!action.dx && !action.dz) return 'applied';
    const cost = strideCost(action);
    if (player.stamina < cost) return 'exhausted';
    if (!stride(player, action, action.pace ?? 'walk')) return 'blocked';
    player.stamina -= cost;
    return 'applied';
  }
}

class Jump extends ActionRule<'jump'> {
  readonly type = 'jump';

  choices({ player }: Context): Request<'jump'>[] {
    if (!player.grounded) return [];
    return (['normal', 'extreme'] as const)
      .filter(power => player.stamina >= rules.stamina[power])
      .map(power => ({ type: this.type, power, dx: 0, dz: 0 }));
  }

  protected apply({ player }: Context, action: Request<'jump'>): Status {
    const { power } = action;
    if (!validStride(action) || (power !== 'normal' && power !== 'extreme')) return 'invalid_action';
    if (!player.grounded) return 'airborne';
    const cost = rules.stamina[power] + strideCost(action);
    if (player.stamina < cost) return 'exhausted';
    player.stamina -= cost;
    player.jump = power;
    // finishTick subtracts gravity before applying the first displacement.
    player.vy = rules.jumpSpeed[power] + rules.gravity;
    stride(player, action, action.pace ?? 'walk');
    return 'applied';
  }
}

class Roll extends ActionRule<'roll'> {
  readonly type = 'roll';

  choices({ player, state }: Context): Request<'roll'>[] {
    if (!player.grounded || player.stamina < rules.stamina.roll ||
        player.rollReadyAt > state.tick + 1) return [];
    const direction = exampleDirection(player, rules.rollSpeed);
    return direction ? [{ type: this.type, ...direction }] : [];
  }

  protected apply({ player, state }: Context, action: Request<'roll'>): Status {
    const { dx, dz } = action;
    if (!validDirection(action) || (!dx && !dz)) return 'invalid_action';
    if (!player.grounded) return 'airborne';
    if (state.tick < player.rollReadyAt) return 'cooldown';
    if (player.stamina < rules.stamina.roll) return 'exhausted';
    if (!rollStep(player, dx, dz)) return 'blocked';
    player.stamina -= rules.stamina.roll;
    player.rollTicks = rules.rollDuration;
    player.rollDx = dx;
    player.rollDz = dz;
    player.rollReadyAt = state.tick + rules.rollCooldown;
    return 'applied';
  }
}

// Squared distance from a supply to the player's actual horizontal path.
// Test both endpoints and the interior so a fast stride cannot skip a crate.
// The caller bounds the distance by interaction reach before the products.
function crossesSupply({ x, z, dx, dz }: Player, loot: Loot): boolean {
  const rx = loot.x - (x - dx);
  const rz = loot.z - (z - dz);
  const length2 = dx * dx + dz * dz;
  const along = rx * dx + rz * dz;
  const radius2 = rules.autoPickupRadius ** 2;
  if (along <= 0) return rx * rx + rz * rz <= radius2;
  if (along >= length2) return (rx - dx) ** 2 + (rz - dz) ** 2 <= radius2;
  return (rx * dz - rz * dx) ** 2 <= radius2 * length2;
}

const forestry = layout.harvest;
function treeStatus({ state, player }: Context, id: string): Status {
  const tree = timber.get(id);
  if (!tree || !state.forest || player.wood === undefined) return 'unavailable';
  if (state.forest[id] > state.tick) return 'unavailable';
  if (!near(player, tree)) return 'out_of_range';
  if (!player.grounded || player.y) return 'airborne';
  return player.wood + forestry.yield > forestry.capacity ? 'pack_full' : 'applied';
}

// Work is interruptible. Simultaneous completions resolve in signed roster order.
function work(state: State) {
  if (!state.forest) return;
  for (const [id, ready] of Object.entries(state.forest)) if (ready <= state.tick) delete state.forest[id];
  for (const player of state.players) {
    const job = player.harvesting;
    if (!job) continue;
    if (player.dx || player.dz || treeStatus({ state, player }, job.target) !== 'applied') {
      delete player.harvesting;
    } else if (state.tick >= job.finish) {
      player.wood! += forestry.yield;
      state.forest[job.target] = state.tick + forestry.regrowTicks;
      delete player.harvesting;
    }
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
    if (context.player.room) return [];
    const choices: Request<'take'>[] = context.state.loot.filter(loot => this.check(context, loot) === 'applied')
      .map(loot => ({ type: this.type, target: loot.id }));
    if (context.state.forest && !context.player.harvesting) {
      for (const tree of timber.values()) {
        if (near(context.player, tree) && treeStatus(context, tree.id) === 'applied') {
          choices.push({ type: this.type, target: tree.id });
        }
      }
    }
    return choices;
  }

  private collect({ state, player }: Context, loot: Loot) {
    player.pack[loot.item]++;
    loot.availableAt = state.tick + rules.restockTicks;
  }

  onGroundMove(context: Context) {
    const { state, player } = context;
    if (player.room || !player.grounded || player.y !== 0 || (!player.dx && !player.dz)) return;
    for (const loot of state.loot) {
      if (this.check(context, loot) === 'applied' && crossesSupply(player, loot)) {
        this.collect(context, loot);
      }
    }
  }

  protected apply(context: Context, { target }: Request<'take'>): Status {
    if (context.player.room) return 'unavailable';
    if (context.state.forest && target.startsWith('log-')) {
      if (context.player.harvesting) return 'unavailable';
      const status = treeStatus(context, target);
      if (status === 'applied') context.player.harvesting = { target, finish: context.state.tick + forestry.workTicks };
      return status;
    }
    const loot = context.state.loot.find(entry => entry.id === target);
    if (!loot) return 'unavailable';
    const status = this.check(context, loot);
    if (status === 'applied') this.collect(context, loot);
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

class Visit extends ActionRule<'visit'> {
  readonly type = 'visit';

  choices({ player }: Context): Request<'visit'>[] {
    if (player.wood === undefined || !player.grounded || player.y || player.harvesting) return [];
    if (player.room) return [{ type: 'visit', destination: 'street' }];
    const trips: Request<'visit'>[] = [];
    if (atDoor(player)) trips.push({ type:this.type, destination:lounge.id });
    trips.push({ type:this.type, destination:coinfall.id });
    return trips;
  }

  protected apply(context: Context, { destination }: Request<'visit'>): Status {
    const { player } = context;
    if (!this.choices(context).some(offer => offer.destination === destination)) return 'unavailable';
    if (player.room) {
      Object.assign(player, player.room.returnTo);
      delete player.room;
    } else {
      if (destination === 'street') return 'unavailable';
      player.room = { id:destination, returnTo:{ x:player.x, z:player.z } };
      const pads = destination === coinfall.id ? coinfall.arrivals : lounge.arrivals;
      const spot = pads.find(pad => context.state.players.every(other =>
        other.room?.id !== destination || other.id === player.id || distanceSquared(other, pad) > 1_000 ** 2));
      Object.assign(player, spot ?? pads[0]);
    }
    return 'applied';
  }
}

class Rebuild extends ActionRule<'rebuild'> {
  readonly type = 'rebuild';

  choices({ state, player }:Context): Request<'rebuild'>[] {
    if (!state.forest || !atLaunch(player) || (player.wood ?? 0)<civic.wood) return [];
    const lot=ruinedLot(state);
    return lot ? [{ type:this.type, site:lot.id }] : [];
  }

  protected apply(context:Context, {site}:Request<'rebuild'>):Status {
    // Recheck both the phase and the site after earlier intents in this tick.
    if (!this.choices(context).some(offer=>offer.site===site)) return 'unavailable';
    const {player,state}=context;
    player.wood!-=civic.wood;
    (state.gardens ??= {})[site]=state.tick+civic.gardenTicks;
    return 'applied';
  }
}

class Deliver extends ActionRule<'deliver'> {
  readonly type = 'deliver';

  private check(player: Player): Status {
    if (player.room) return 'unavailable';
    if (!near(player, player.wood === undefined ? terrain.shelter : shelterAt(archipelago, player))) return 'out_of_range';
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
  move: new Move(), jump: new Jump(), roll: new Roll(),
  visit: new Visit(), take: new Take(), use: new Use(), deliver: new Deliver(), rebuild: new Rebuild()
} satisfies { [K in Action['type']]: ActionRule<K> };
const actionRules = Object.values(actions);

export function allowed(state: State, id: string): Action[] {
  const player = state.players.find(p => p.id === id);
  if (!player || player.rollTicks > 1) return [];
  return actionRules.flatMap<Action>(rule => rule.choices({ player, state }));
}

export function genesis(islands = false): State {
  if (islands) return { tick: 0, players: [], loot: islandLoot(), forest: {} };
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
    players.every(other => other.room || other.id === identity.id || distanceSquared(other, pad) > 1_000 ** 2)
  ) ?? terrain.spawn;
  const { id, name, kind } = identity;
  return {
    ...position, id, name, kind, dx: 0, dz: 0, health: 100,
    y: 0, vy: 0, grounded: true, jump: null, pace: 'walk', stamina: rules.stamina.max,
    rollTicks: 0, rollDx: 0, rollDz: 0, rollReadyAt: 0,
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
  if (player.rollTicks > 0) return 'rolling';
  const rule = actionRules.find(rule => rule.type === input.action.type);
  if (!rule) return 'invalid_action';
  const context = { state, player };
  const status = rule.execute(context, input.action);
  if (status === 'applied' && (input.action.type === 'move' || input.action.type === 'roll')) {
    actions.take.onGroundMove(context);
  }
  return status;
}

export function step(previous: State, inputs: Input[]): Step {
  const state: State = {
    tick: previous.tick + 1,
    ...(previous.forest && { forest: { ...previous.forest } }),
    players: previous.players.map(startTick),
    loot: previous.loot.map(loot => ({ ...loot }))
  };
  const gardens=activeGardens(previous,state.tick);
  if (gardens) state.gardens=gardens;
  // Continuing rolls move in roster order before new actions. A departing
  // player must not consume a crate on the tick its lease ends.
  for (const player of state.players) {
    if (player.rollTicks > 0 && !inputs.some(i => i.type === 'leave' && i.id === player.id)) {
      actions.take.onGroundMove({ state, player });
    }
  }
  const results: Outcome[] = [];
  const seen = new Set<string>();
  for (const input of inputs) {
    switch (input.type) {
      case 'join':
        if (!state.players.some(p => p.id === input.id)) {
          const player = spawn(state.players, input);
          if (state.forest) player.wood = 0;
          state.players.push(player);
        }
        break;
      case 'leave':
        state.players = state.players.filter(p => p.id !== input.id);
        break;
      case 'act':
        results.push({ id: input.id, seq: input.seq, status: act(state, input, seen) });
        break;
    }
  }

  for (const player of state.players) {
    finishTick(player);
    survey(player);
  }
  work(state);
  if (state.tick % rules.drainTicks === 0) {
    for (const player of state.players) {
      if (!previous.players.some(p => p.id === player.id)) continue;
      if (shelterUntil(state,player) || --player.health > 0) continue;
      const reset = spawn(state.players, player);
      if (state.forest) { player.wood = 0; delete player.harvesting; delete player.room; }
      Object.assign(player, reset, { deaths: player.deaths + 1, runs: player.runs });
    }
  }
  return { state, results };
}
