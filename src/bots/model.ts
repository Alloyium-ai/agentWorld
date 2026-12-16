import { readFileSync } from 'node:fs';
import type { State, Supply } from '../core/types.ts';
import { Scavenger, type Policy, type Strategy } from './policy.ts';

const items: Supply[] = ['water', 'food', 'medkit'];
type Situation = {
  health: number;
  stamina: number;
  supplies: { item: Supply; carried: number; nearestMetres: number | null }[];
};

export interface Planner {
  plan(situation: Situation): Promise<Strategy>;
}

const instruction = 'Plan a supply run. The shelter needs one water, food and medkit. Prioritize missing ' +
  'supplies. Sprint saves time but uses stamina. Return only JSON with priority (all three items in ' +
  'preferred order) and pace (run or sprint). Example {"priority":["water","food","medkit"],"pace":"run"}';

function parsePlan(text: string): Strategy {
  const { priority, pace } = JSON.parse(text);
  if (!Array.isArray(priority) || priority.length !== 3 || !items.every(item => priority.includes(item)) ||
      (pace !== 'run' && pace !== 'sprint')) throw Error('Invalid strategy');
  return { priority, pace };
}

async function completion(response: Response): Promise<Strategy> {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw Error('No completion');
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(16_384);
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.length > bytes.length) throw Error('Completion too large');
      bytes.set(value, size);
      size += value.length;
    }
  } finally {
    await reader.cancel();
  }
  const result = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
  const choice = result.choices[0];
  if ((choice.finish_reason !== undefined && choice.finish_reason !== 'stop') ||
      typeof choice.message?.content !== 'string') throw Error('Incomplete completion');
  return parsePlan(choice.message.content);
}

// The operator sets the single inference endpoint. No field from a world or
// completion can choose a URL, invoke a tool, or reach the player's signing key.
export class ChatPlanner implements Planner {
  private endpoint: URL;
  private model: string;
  private keyFile?: string;
  private tokenLimit: number;

  constructor(env: NodeJS.ProcessEnv) {
    const { LLM_URL, LLM_MODEL, LLM_KEY_FILE } = env;
    if (!LLM_URL || !LLM_MODEL) throw Error('Set LLM_URL and LLM_MODEL for the model player');
    const url = URL.parse(LLM_URL);
    if (!url || url.username || url.password || url.search || url.hash ||
        !(url.protocol === 'https:' || (url.protocol === 'http:' &&
          ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) {
      throw Error('Use a trusted HTTPS or loopback completion endpoint without URL credentials');
    }
    this.tokenLimit = Number(env.LLM_MAX_TOKENS ?? 128);
    if (!Number.isInteger(this.tokenLimit) || this.tokenLimit < 64 || this.tokenLimit > 512) {
      throw Error('LLM_MAX_TOKENS must be an integer from 64 to 512');
    }
    this.endpoint = url;
    this.model = LLM_MODEL;
    this.keyFile = LLM_KEY_FILE;
  }

  async plan(situation: Situation) {
    const headers = new Headers({ 'content-type': 'application/json' });
    if (this.keyFile) {
      const token = readFileSync(this.keyFile, 'utf8').trim();
      if (!token) throw Error('Missing inference credential');
      headers.set('authorization', 'Bearer ' + token);
    }
    const response = await fetch(this.endpoint, {
      method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        model: this.model, stream: false, max_tokens: this.tokenLimit,
        messages: [
          { role: 'system', content: instruction },
          { role: 'user', content: JSON.stringify(situation) }
        ]
      })
    });
    return completion(response);
  }
}

type Decision = { tick: number; id: string; deaths: number; strategy: Strategy };

// The LLM chooses priorities and pace. The ordinary scavenger still chooses
// each action from the newest verified observation, including during inference.
export class ModelPlayer implements Policy {
  private navigator: Scavenger;
  private planner: Planner;
  private report: (message: string) => void;
  private pending = false;
  private next = 0;
  private decision?: Decision;
  private active?: Strategy;

  constructor(navigator: Scavenger, planner: Planner, report: (message: string) => void) {
    this.navigator = navigator;
    this.planner = planner;
    this.report = report;
  }

  decide(state: State, selfId: string) {
    const me = state.players.find(p => p.id === selfId);
    if (!me) return null;
    const now = performance.now();
    const d = this.decision;
    if (d && (d.id !== selfId || d.deaths !== me.deaths || state.tick < d.tick || state.tick - d.tick > 500)) {
      this.decision = undefined;
    }
    const current = this.decision?.strategy;
    if (current !== this.active) {
      this.report(current ? 'model plan at tick ' + state.tick + ' · ' + current.priority.join(', ') + ' · ' + current.pace
        : 'using local navigation');
      this.active = current;
    }
    if (!this.pending && now >= this.next) {
      this.next = now + 31_000;
      this.pending = true;
      const { tick } = state;
      const { deaths, health, stamina } = me;
      const supplies = items.map(item => {
        let nearest = Infinity;
        for (const loot of state.loot) {
          if (loot.item === item && loot.availableAt <= tick) {
            nearest = Math.min(nearest, Math.hypot(me.x - loot.x, me.z - loot.z));
          }
        }
        return { item, carried: me.pack[item], nearestMetres: Number.isFinite(nearest) ? Math.round(nearest / 1000) : null };
      });
      this.planner.plan({ health, stamina, supplies }).then(strategy => {
        this.decision = { tick, id: selfId, deaths, strategy };
      }).catch(() => {
        this.decision = undefined;
        this.report('model unavailable or invalid response, continuing locally');
      }).finally(() => { this.pending = false; });
    }
    return this.navigator.decide(state, selfId, this.active);
  }
}
