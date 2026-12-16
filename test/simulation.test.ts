import assert from 'node:assert/strict';
import test from 'node:test';
import { Replay, canonicalState, rulesDigest } from '../src/core/replay.ts';
import type { Action, Input, State } from '../src/core/types.ts';
import { allowed, genesis, rules, step, terrain } from '../src/core/world.ts';

const join = (id: string, kind: 'agent' | 'human' = 'agent'): Input =>
  ({ type: 'join', id, name: id, kind });

const act = (observedTick: number, action: Action, id = 'p', seq = observedTick): Input =>
  ({ type: 'act', id, seq, observedTick, action });

function play(state: State, action: Action, expected = 'applied'): State {
  const next = step(state, [act(state.tick, action)]);
  assert.equal(next.results[0].status, expected);
  return next.state;
}

const water: Action = { type: 'take', target: 'water0' };
const north: Action = { type: 'move', dx: 0, dz: -100 };

test('both roles can complete the same supply run from an empty pack', () => {
  for (const kind of ['human', 'agent'] as const) {
    let state = step(genesis(), [join('p', kind)]).state;
    const move = (count: number, dx: number, dz: number) => {
      for (let i = 0; i < count; i++) state = play(state, { type: 'move', dx, dz });
    };
    const interact = (action: Action) => {
      assert(allowed(state, 'p').some(a => JSON.stringify(action) === JSON.stringify(a)));
      state = play(state, action);
    };

    interact(water);
    move(5, -100, 0);
    move(13, 0, -100);
    interact({ type: 'take', target: 'food0' });
    move(8, 100, 0);
    move(12, 0, -100);
    interact({ type: 'take', target: 'medkit0' });
    state = play(state, { type: 'deliver' }, 'out_of_range');
    move(21, 0, 100);
    move(8, -100, 0);
    interact({ type: 'deliver' });
    assert.equal(state.players[0].runs, 1);
    assert.equal(state.players[0].health, 100);
    assert.deepEqual(state.players[0].pack, { water: 0, food: 0, medkit: 0 });
    play(state, { type: 'deliver' }, 'incomplete_pack');
  }
});

test('ordered contention grants one pickup, without mutating previous snapshots', () => {
  const initial = step(genesis(), [join('p', 'human'), join('q')]).state;
  const copy = structuredClone(initial);
  for (const [winner, loser] of [['p', 'q'], ['q', 'p']]) {
    const { state, results } = step(initial, [act(1, water, winner), act(1, water, loser)]);
    assert.deepEqual(results, [
      { id: winner, seq: 1, status: 'applied' },
      { id: loser, seq: 1, status: 'unavailable' }
    ]);
    assert.equal(state.players.find(p => p.id === winner)?.pack.water, 1);
    assert.equal(state.players.find(p => p.id === loser)?.pack.water, 0);
    assert.equal(state.loot[0].availableAt, 2 + rules.restockTicks);
    assert.deepEqual(initial, copy);
  }
});

test('restock, pack limits and use are checked at the processing tick', () => {
  const first = play(step(genesis(), [join('p')]).state, water);
  play(first, { type: 'use', item: 'water' }, 'full_health');
  play(first, { type: 'use', item: 'food' }, 'missing_supply');
  play(first, { type: 'take', target: 'medkit0' }, 'out_of_range');
  play(first, { type: 'take', target: 'unknown' }, 'unavailable');
  const before = { ...first, tick: first.loot[0].availableAt - 2 };
  const waiting = play(before, water, 'unavailable');
  const restocked = play(waiting, water);
  assert.equal(restocked.players[0].pack.water, 2);
  const third = play({ ...restocked, tick: restocked.loot[0].availableAt }, water);
  const full = play({ ...third, tick: third.loot[0].availableAt }, water, 'pack_full');
  full.players[0].health = 40;
  const healed = play(full, { type: 'use', item: 'water' });
  assert.equal(healed.players[0].health, 60);
  assert.equal(healed.players[0].pack.water, 2);
  const capped = play({ ...healed, players: [{ ...healed.players[0], health: 99 }] },
    { type: 'use', item: 'water' });
  assert.equal(capped.players[0].health, 100);
});

test('freshness and per-tick budgets are independent per session', () => {
  const initial = step({ ...genesis(), tick: 49 }, [join('p'), join('q')]).state;
  const { state, results } = step(initial, [act(0, north), act(50, north), act(1, north, 'q')]);
  assert.deepEqual(results.map(r => r.status), ['stale', 'rate_limit', 'applied']);
  assert.equal(state.players[0].z, 0);
  assert.equal(state.players[1].z, -550);
  assert.equal(step(state, [act(52, north)]).results[0].status, 'stale');
  const recovered = play(state, north);
  assert.equal(recovered.players[0].z, -550);
  const disconnected = step(recovered, [{ type: 'leave', id: 'p' }, act(52, north)]);
  assert.equal(disconnected.results[0].status, 'missing_player');
  assert.deepEqual(allowed(disconnected.state, 'p'), []);
});

test('movement is bounded, resolves axis collisions and has no momentum', () => {
  const state = step(genesis(), [join('p')]).state;
  for (const dx of [0.1, 101, -101, Infinity, NaN]) {
    play(state, { type: 'move', dx, dz: 0 }, 'invalid_action');
  }
  const diagonal = play(state, { type: 'move', dx: -100, dz: 100 });
  const { dx, dz } = diagonal.players[0];
  assert.equal(dx, -dz);
  assert(dx * dx + dz * dz <= rules.speed ** 2);
  const stopped = step(diagonal, []).state.players[0];
  assert.deepEqual([stopped.x, stopped.z, stopped.dx, stopped.dz], [dx, dz, 0, 0]);

  const player = state.players[0];
  player.z = -terrain.radius;
  play(state, north, 'blocked');
  const wall = terrain.obstacles[0];
  player.x = wall.x + wall.width / 2 + rules.playerRadius + 1;
  player.z = wall.z;
  const slide = play(state, { type: 'move', dx: -100, dz: 100 }).players[0];
  assert.equal(slide.x, player.x);
  assert(slide.z > player.z);
  assert.equal(slide.dx, 0);
});

test('survival drains health and respawns with empty supplies, keeping delivered runs', () => {
  let state = step({ ...genesis(), tick: 19 }, [join('p')]).state;
  assert.equal(state.players[0].health, 100);
  state = play(state, water);
  state.players[0].runs = 2;
  while (state.tick < 2020) state = step(state, []).state;
  const player = state.players[0];
  assert.deepEqual([player.health, player.deaths, player.runs, player.pack.water], [100, 1, 2, 0]);
  assert.deepEqual([player.x, player.z], [terrain.spawn.x, terrain.spawn.z]);
});

test('all supply and shelter centres are clear and the supported spawn pads are distinct', () => {
  const roster = Array.from({ length: 32 }, (_, i) => join('p' + i));
  const state = step(genesis(), roster).state;
  assert.equal(new Set(state.players.map(p => [p.x, p.z].join())).size, roster.length);
  for (const p of [...state.loot, ...state.players, terrain.shelter]) {
    assert(Math.max(Math.abs(p.x), Math.abs(p.z)) <= terrain.radius);
    for (const b of terrain.obstacles) {
      assert(Math.abs(p.x - b.x) > b.width / 2 + rules.playerRadius ||
        Math.abs(p.z - b.z) > b.depth / 2 + rules.playerRadius, b.id);
    }
  }
});

test('canonical keys, pinned genesis and exact divergence detection', () => {
  const initial = genesis();
  assert.equal(canonicalState(initial), canonicalState({ loot: initial.loot, players: [], tick: 0 }));
  assert.equal(rulesDigest, 'eb47a026e9dbfd7f85cdedeb4b8efb93aa7d84e1b642656afe111ec3ad04ab6d');
  const first = new Replay();
  assert.equal(first.hash, '1ff55657e1e954bb380ae09ab320922c3228a0127accbbbccd5ef4a6f4e9c19c');
  const second = new Replay();
  const joined = first.advance([join('p')]);
  assert.equal(first.hash, '1551d67261d60e8b94b3c9dcebaa03f2645e505c074fcf2a5378ae7530a5b5d7');
  joined.state.players[0].health = 0; // Never allow a caller to mutate replay history.
  second.advance([join('p')], first.hash);
  first.advance([act(1, water)]);
  assert.equal(first.hash, 'ed9aadbc5c4cf22a4a322c95917fda74d3ab952fcfc260a24bcc06cf97c6ee01');
  assert.throws(() => second.advance([act(1, north)], first.hash), /diverged at tick 2/);
  second.advance([act(1, water)], first.hash);
});

function replayBatch(tick: number): Input[] {
  return Array.from({ length: 8 }, (_, i) => {
    const id = 'runner' + i;
    if (tick === 1) return join(id, i === 0 ? 'human' : 'agent');
    const phase = (tick + 13 * i) % 100;
    const direction = Math.floor(phase / 25);
    const dx = [0, 100, 0, -100][direction];
    const dz = [-100, 0, 100, 0][direction];
    let action: Action;
    switch (phase) {
      case 2: action = water; break;
      case 9: action = { type: 'use', item: 'water' }; break;
      case 14: action = { type: 'jump', power: 'normal', dx, dz }; break;
      case 27: action = { type: 'roll', dx, dz }; break;
      case 45: action = { type: 'jump', power: 'extreme', dx, dz }; break;
      case 90: action = { type: 'deliver' }; break;
      default:
        action = { type: 'move', dx, dz, pace: phase < 30 ? 'walk' : phase < 80 ? 'run' : 'sprint' };
    }
    return act(tick - 1, action, id);
  });
}

test('SIM-1 · 10,000 ordered ticks, eight players and a digest comparison at each step', t => {
  const first = new Replay();
  const second = new Replay();
  let state = genesis();
  const times: number[] = [];
  for (let tick = 1; tick <= 10_000; tick++) {
    const inputs = replayBatch(tick);
    first.advance(inputs);
    second.advance(inputs, first.hash);
    const before = performance.now();
    state = step(state, inputs).state;
    times.push(performance.now() - before);
  }
  times.sort((a, b) => a - b);
  t.diagnostic(`Core p50 ${times[4999].toFixed(4)} ms, p95 ${times[9499].toFixed(4)} ms, p99 ${times[9899].toFixed(4)} ms`);
  assert.equal(second.hash, 'b943560a7cac052fa664736da7fe7cdd7ab49fbd122c9b1c2936ac41239027fb');
});
