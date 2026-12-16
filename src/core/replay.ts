import { venueRules } from './lounge.ts';
import { canonical } from './canonical.ts';
import { archipelago } from './islands.ts';
import { createHash } from 'node:crypto';
import type { Input, State, Step } from './types.ts';
import { genesis, rules, step, terrain } from './world.ts';

function digest(value: unknown): string {
  return createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}

export function canonicalState(state: State): string {
  return canonical(state);
}

// Increment the version on semantic changes, even if map and tuning are unchanged.
export const rulesDigest = digest(['agentWorld/survival/3', rules, terrain, genesis()]);

export const islandDigest = digest(['agentWorld/tidelands/1', rules, archipelago, genesis(true)]);

// Version the optional room extension separately. No legacy action sequence
// changes hash. The first visit binds this extension to the replay chain.
export const venueDigest = digest(venueRules);

/** Offline replay of already admitted inputs. No transport or wall clock required. */
export class Replay {
  #state: State;
  #hash: string;
  #rules: string;
  #venue = false;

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
    const bind = !this.#venue && inputs.some(i => i.type === 'act' && i.action.type === 'visit');
    const bound = bind ? digest([this.#rules, venueDigest]) : this.#rules;
    const actual = digest([bound, this.#hash, inputs, next.state, next.results]);
    if (expectedHash !== undefined && expectedHash !== actual) {
      throw new Error(`Replay diverged at tick ${next.state.tick}. Expected ${expectedHash}, got ${actual}`);
    }
    this.#rules = bound;
    this.#venue ||= bind;
    this.#state = next.state;
    this.#hash = actual;
    return structuredClone(next);
  }
}
