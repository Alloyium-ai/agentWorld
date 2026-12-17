import { regionAt, shelterAt } from '../core/islands.ts';
import { coinfall } from '../core/coinfall.ts';
import { atLaunch, civic, ruinedLot } from '../core/civic.ts';
import { motion } from '../core/motion.ts';
import type { Action, Loot, Player, Point, State, Supply, Terrain } from '../core/types.ts';

const supplies: Supply[] = ['medkit', 'food', 'water'];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const cell = 1_000;

// Allow room for the player's radius and the axis-by-axis movement of one step.
const clearance = 750;

type Streets = Pick<Terrain,'layout'|'radius'|'reach'> & {
  obstacles:readonly (Point & {width:number; depth:number})[];
  halfDepth?:number;
};

class TrailMap {
  private readonly terrain: Streets;
  private readonly width: number;
  private readonly open: Uint8Array;

  constructor(terrain: Streets) {
    if (!(terrain.radius > 0 && terrain.radius <= 192_000)) throw new RangeError('Unsupported map size');
    this.terrain = terrain;
    this.width = Math.floor(2 * terrain.radius / cell) + 1;
    this.open = new Uint8Array(this.width ** 2);
    for (let i = 0; i < this.open.length; i++) {
      const { x, z } = this.point(i);
      if (terrain.halfDepth && (Math.abs(z)+clearance>=terrain.halfDepth || Math.abs(x)+clearance>=terrain.radius)) continue;
      const map = terrain.layout;
      if (map && (!regionAt(map, x - 1000, z) || !regionAt(map, x + 1000, z) ||
          !regionAt(map, x, z - 1000) || !regionAt(map, x, z + 1000))) continue;
      this.open[i] = Number(!terrain.obstacles.some(box =>
        Math.abs(x - box.x) <= box.width / 2 + clearance &&
        Math.abs(z - box.z) <= box.depth / 2 + clearance));
    }
  }

  private point(index: number): Point {
    return {
      x: (index % this.width) * cell - this.terrain.radius,
      z: Math.floor(index / this.width) * cell - this.terrain.radius
    };
  }

  // Breadth first search ends at interaction range, even if the target is solid.
  route(from: Point, target: Point): Point[] | null {
    const column = (n: number) => Math.round((n + this.terrain.radius) / cell);
    const start = column(from.x) + this.width * column(from.z);
    const previous = new Int32Array(this.open.length).fill(-1);
    previous[start] = start;
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const index = queue[i];
      if (distance(this.point(index), target) <= this.terrain.reach - 100) {
        const path = [];
        for (let j = index; j !== start; j = previous[j]) path.push(this.point(j));
        if (!path.length) path.push(this.point(start));
        return path;
      }

      const x = index % this.width;
      const neighbors = [index - this.width, index + this.width];
      if (x > 0) neighbors.push(index - 1);
      if (x + 1 < this.width) neighbors.push(index + 1);
      for (const next of neighbors) {
        if (this.open[next] && previous[next] === -1) {
          previous[next] = index;
          queue.push(next);
        }
      }
    }
    return null;
  }

  // Clip the line against each padded box to skip unnecessary grid turns.
  clear(from: Point, to: Point): boolean {
    // A clear line to the opposite shore may still pass over water. Near
    // the railings require clearance for axis-separated diagonal strides.
    const map = this.terrain.layout;
    if (map) {
      const steps = Math.ceil(distance(from, to) / 500);
      for (let i = 1; i < steps; i++) {
        const x = from.x + (to.x - from.x) * i / steps;
        const z = from.z + (to.z - from.z) * i / steps;
        if (!regionAt(map, x - 850, z) || !regionAt(map, x + 850, z) ||
            !regionAt(map, x, z - 850) || !regionAt(map, x, z + 850)) return false;
      }
    }
    return !this.terrain.obstacles.some(box => {
      let enter = 0;
      let exit = 1;
      for (const axis of ['x', 'z'] as const) {
        const half = (axis === 'x' ? box.width : box.depth) / 2 + clearance;
        const delta = to[axis] - from[axis];
        const offset = box[axis] - from[axis];
        if (!delta) {
          if (Math.abs(offset) > half) return false;
          continue;
        }
        const lo = (offset - half) / delta;
        const hi = (offset + half) / delta;
        enter = Math.max(enter, Math.min(lo, hi));
        exit = Math.min(exit, Math.max(lo, hi));
        if (enter > exit) return false;
      }
      return true;
    });
  }
}

type Trip = { goal: Point; pickup?: Loot; path: Point[] };

export interface Policy {
  decide(state: State, selfId: string): Action | null;
}

function cityStreets() {
  return new TrailMap({ radius:coinfall.halfWidth, halfDepth:coinfall.halfDepth,
    obstacles:coinfall.blocks, reach:coinfall.scanRadius-750 });
}

class Runner {
  private target?:Point;
  private path:Point[]=[];

  towards(p:Player,goal:Point,trails:TrailMap):Action {
    if (this.target!==goal || !this.path.length || !trails.clear(p,this.path.at(-1)!)) {
      this.target=goal;
      this.path=trails.route(p,goal) ?? [];
    }
    while (this.path.length && distance(p,this.path.at(-1)!)<100) this.path.pop();
    const visible=this.path.findIndex(point=>trails.clear(p,point));
    if (visible>=0) this.path.length=visible+1;
    const next=this.path.at(-1) ?? goal;
    const scale=100/Math.max(distance(p,next),motion.paces.run);
    return { type:'move',pace:'run',dx:Math.round((next.x-p.x)*scale),dz:Math.round((next.z-p.z)*scale) };
  }
}

/** One tree funds one greenhouse. Never spend timber in the survey policy. */
export class Builder implements Policy {
  private runner=new Runner();
  private launch=coinfall.wards.find(w=>w.id===civic.ring)!;
  private city=cityStreets();
  private island:TrailMap;
  private terrain:Terrain;

  constructor(terrain:Terrain) {
    this.terrain=terrain;
    this.island=new TrailMap(terrain);
  }

  decide(state:State,selfId:string): Action | null {
    const p=state.players.find(player=>player.id===selfId), site=ruinedLot(state);
    if (!site || !p || !state.forest || p.wood===undefined || !p.grounded || p.harvesting || p.rollTicks) return null;
    if (p.room && (p.wood<civic.wood || p.room.id!==coinfall.id)) return {type:'visit',destination:'street'};
    if (p.wood<civic.wood) {
      const trees=this.terrain.obstacles.filter(b=>b.kind==='pine' && !(state.forest![b.id]>state.tick));
      const tree=trees.sort((a,b)=>distance(a,p)-distance(b,p))[0];
      if (!tree) return null;
      return distance(tree,p)<=this.terrain.reach ? {type:'take',target:tree.id} :
        this.runner.towards(p,tree,this.island);
    }
    if (!p.room) return {type:'visit',destination:coinfall.id};
    return atLaunch(p) ? {type:'rebuild',site:site.id} : this.runner.towards(p,this.launch,this.city);
  }
}

export class Surveyor implements Policy {
  private trails=cityStreets();
  private runner=new Runner();
  private target?:typeof coinfall.wards[number];

  decide(state: State, selfId: string): Action | null {
    const p=state.players.find(other=>other.id===selfId);
    if (!p || p.wood===undefined || !p.grounded || p.harvesting || p.rollTicks) return null;
    const remaining=coinfall.wards.filter(w=>!p.survey?.includes(w.id));
    if (p.room?.id!==coinfall.id || !remaining.length) {
      this.target=undefined;
      if (p.room) return { type:'visit',destination:'street' };
      return remaining.length ? { type:'visit',destination:coinfall.id } : null;
    }
    if (!this.target || !remaining.includes(this.target)) {
      const nearest=remaining.sort((a,b)=>distance(a,p)-distance(b,p))[0];
      this.target=nearest;
    }
    return this.runner.towards(p,this.target,this.trails);
  }
}

export type Strategy = { priority: Supply[]; pace: 'run' | 'sprint' };

/** Headless policy. Use one instance per player and feed it confirmed observations. */
export class Scavenger implements Policy {
  private strategy?: Strategy;
  private readonly terrain: Terrain;
  private readonly trails: TrailMap;
  private trip: Trip | undefined;
  private destination?: Point;
  private assigned?: string;
  private deaths = 0;
  private sprinting = false;

  constructor(terrain: Terrain, island?: string) {
    this.terrain = terrain;
    if (island) {
      this.assigned = island;
      this.destination = terrain.layout?.islands.find(i => i.id === island)?.shelter;
      if (!this.destination) throw Error('Unknown destination island');
    }
    this.trails = new TrailMap(terrain);
  }

  private plan(player: Player, available: Loot[]): Trip | undefined {
    if (this.destination) {
      const goal = this.destination;
      if (distance(player, goal) > this.terrain.reach) {
        const path = this.trails.route(player, goal);
        if (path) return { goal, path };
      }
      this.destination = undefined;
    }
    if (supplies.every(item => player.pack[item] > 0)) {
      const goal = shelterAt(this.terrain, player);
      const path = this.trails.route(player, goal);
      return path ? { goal, path } : undefined;
    }

    // Leave the easiest finds around spawn to new arrivals where possible.
    const cost = (loot: Loot) => (this.strategy?.priority.indexOf(loot.item) ?? 0) * 1_000_000 +
      distance(player, loot) +
      (loot.id.endsWith('0') ? 100_000 : 0);
    const map = this.terrain.layout;
    const local = map && regionAt(map, player.x, player.z);
    const targets = available.filter(loot => player.pack[loot.item] === 0 &&
      (!map || regionAt(map, loot.x, loot.z) === local));
    for (const pickup of targets.sort((a, b) => cost(a) - cost(b))) {
      const path = this.trails.route(player, pickup);
      if (path) return { goal: pickup, pickup, path };
    }
  }

  decide(state: State, selfId: string, strategy?: Strategy): Action | null {
    if (strategy !== this.strategy) {
      this.strategy = strategy;
      this.trip = undefined;
    }
    const player = state.players.find(p => p.id === selfId);
    if (!player || player.rollTicks > 1) return null;
    if (player.room) return player.grounded ? { type: 'visit', destination: 'street' } : null;
    if (player.health <= 35) {
      const item = supplies.find(item => player.pack[item] > 0);
      if (item) {
        this.trip = undefined;
        return { type: 'use', item };
      }
    }

    const available = state.loot.filter(loot => loot.availableAt <= state.tick);
    const target = this.trip?.pickup;
    // Crossing another crate en route may already have filled this need.
    if (player.deaths !== this.deaths ||
        (target && (player.pack[target.item] > 0 || !available.some(l => l.id === target.id)))) {
      this.trip = undefined;
    }
    if (player.deaths !== this.deaths && this.assigned) {
      this.destination = this.terrain.layout?.islands.find(i => i.id === this.assigned)?.shelter;
    }
    this.deaths = player.deaths;
    this.trip ??= this.plan(player, available);
    if (!this.trip) return null;

    const { goal, pickup, path } = this.trip;
    if (distance(player, goal) <= this.terrain.reach) {
      this.trip = undefined;
      if (goal === this.destination) {
        this.destination = undefined;
        return null;
      }
      return pickup ? { type: 'take', target: pickup.id } : { type: 'deliver' };
    }

    // Paths are stored backwards. Walk towards the furthest visible waypoint.
    while (path.length && distance(player, path.at(-1)!) < 80) path.pop();
    const visible = path.findIndex(point => this.trails.clear(player, point));
    if (visible >= 0) path.length = visible + 1;
    const point = path.at(-1) ?? goal;
    const remaining = distance(player, point);
    // Burst across open stretches. Keep enough stamina to dodge and slow down at turns.
    this.sprinting = this.strategy?.pace !== 'run' && remaining >= 4 * cell && player.stamina >= (this.sprinting
      ? motion.stamina.roll + motion.stamina.sprint : 80);
    const pace = this.sprinting ? 'sprint' : remaining >= cell ? 'run' : 'walk';
    const scale = 100 / Math.max(motion.paces[pace], remaining);
    return {
      type: 'move', pace,
      dx: Math.round((point.x - player.x) * scale),
      dz: Math.round((point.z - player.z) * scale)
    };
  }
}
