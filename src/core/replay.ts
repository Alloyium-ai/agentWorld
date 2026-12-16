import { archipelago } from './islands.ts';
import { createHash } from 'node:crypto';
import type { Input, State, Step } from './types.ts';
import { genesis, rules, step, terrain } from './world.ts';

// All object keys in the simulation contract are named ASCII fields. Arrays
// retain their order, including order of admission, loot sites and inputs.
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, field) => {
    if (typeof field === 'number' && !Number.isSafeInteger(field)) {
      throw new TypeError('A replay number must be a safe integer');
    }
    if (field && typeof field === 'object' && !Array.isArray(field)) {
      const sorted: Record<string, unknown> = Object.create(null);
      for (const key of Object.keys(field).sort()) sorted[key] = field[key];
      return sorted;
    }
    return field;
  });
}

function digest(value: unknown): string {
  return createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}

export function canonicalState(state: State): string {
  return canonical(state);
}

// Increment the version on semantic changes, even if map and tuning are unchanged.
export const rulesDigest = digest(['agentWorld/survival/3', rules, terrain, genesis()]);

export const islandDigest = digest(['agentWorld/tidelands/1', rules, archipelago, genesis(true)]);

/** Offline replay of already admitted inputs. No transport or wall clock required. */
export class Replay {
  #state: State;
  #hash: string;
  #rules: string;

  constructor(islands = false) {
    this.#state = genesis(islands);
    this.#rules = islands ? islandDigest : rulesDigest;
    this.#hash = digest([this.#rules, this.#state]);
  }

  get hash(): string {
    return this.#hash;
  }

  advance(inputs: Input[], expectedHash?: string): Step {
    const next = step(this.#state, inputs);
    const actual = digest([this.#rules, this.#hash, inputs, next.state, next.results]);
    if (expectedHash !== undefined && expectedHash !== actual) {
      throw new Error(`Replay diverged at tick ${next.state.tick}. Expected ${expectedHash}, got ${actual}`);
    }
    this.#state = next.state;
    this.#hash = actual;
    return structuredClone(next);
  }
}
