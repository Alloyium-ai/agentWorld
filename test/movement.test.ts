import assert from 'node:assert/strict';
import test from 'node:test';
import { allowed, genesis, rules, step, terrain } from '../src/core/world.ts';
import type { Action, Player, State } from '../src/core/types.ts';

const north = { type: 'move', dx: 0, dz: -100 } as const;
const jump = { type: 'jump', power: 'normal', dx: 0, dz: 0 } as const;
const extreme = { ...jump, power: 'extreme' } as const;
const roll = { type: 'roll', dx: 0, dz: -100 } as const;

function spawn(kind: Player['kind'] = 'agent'): State {
  return step(genesis(), [{ type: 'join', id: 'p', name: 'p', kind }]).state;
}

function play(state: State, action: Action, status = 'applied'): State {
  const next = step(state, [{ type: 'act', id: 'p', seq: state.tick, observedTick: state.tick, action }]);
  assert.equal(next.results[0].status, status);
  return next.state;
}

function idle(state: State, ticks = 1): State {
  for (let i = 0; i < ticks; i++) state = step(state, []).state;
  return state;
}

test('walk is backwards compatible, all paces bound diagonal distance for both roles', () => {
  for (const kind of ['human', 'agent'] as const) {
    const start = spawn(kind);
    assert.deepEqual(play(start, north), play(start, { ...north, pace: 'walk' }));
    for (const pace of ['walk', 'run', 'sprint'] as const) {
      const p = play(start, { ...north, pace }).players[0];
      assert.equal(p.dz, -rules.paces[pace]);
      assert.equal(p.pace, pace);
      assert.equal(p.stamina, pace === 'sprint' ? 97 : 100);
      const d = play(start, { ...north, pace, dx: 100 }).players[0];
      assert(d.dx === -d.dz && d.dx ** 2 + d.dz ** 2 <= rules.paces[pace] ** 2);
    }
  }
});

test('bounds, unknown paces and power variants cannot bypass movement validation', () => {
  const state = spawn();
  for (const action of [
    { ...jump, dx: 101 }, { ...jump, power: 'other' }, { ...north, pace: 'fly' },
    { ...roll, dz: 0 }, { ...roll, dx: NaN }, { ...roll, dz: -12.5 }
  ]) {
    const next = play(state, action as Action, 'invalid_action');
    assert.deepEqual(next.players[0], state.players[0]);
  }
});

test('stamina gates actions, recovers during free movement and stays bounded', () => {
  const start = spawn();
  start.players[0].stamina = 3;
  const empty = play(start, { ...north, pace: 'sprint' });
  assert.equal(empty.players[0].stamina, 0);
  for (const action of [jump, extreme, roll, { ...north, pace: 'sprint' } as const]) {
    const failed = play(empty, action, 'exhausted');
    assert.equal(failed.players[0].z, -1_100);
    assert.equal(failed.players[0].stamina, 2);
  }
  const hints = allowed(empty, 'p');
  assert(hints.some(a => a.type === 'move' && a.pace === 'run'));
  assert(!hints.some(a => a.type === 'jump' || a.type === 'roll' ||
    (a.type === 'move' && a.pace === 'sprint')));
  const recovered = play(empty, { ...north, pace: 'run' });
  assert.equal(recovered.players[0].stamina, 2);
  assert.equal(idle(recovered, 80).players[0].stamina, 100);
});

test('jump arcs finish on the ground, accept steering and reject a second takeoff', () => {
  for (const [action, apex, duration, cost] of [[jump, 1_800, 10, 15], [extreme, 4_480, 15, 40]] as const) {
    let state = play(spawn(), { ...action, dx: 100, pace: 'sprint' });
    const p = state.players[0];
    assert.deepEqual([p.x, p.y, p.vy, p.jump, p.stamina],
      [1_100, rules.jumpSpeed[action.power], p.y, action.power, 100 - cost - 3]);
    assert(!allowed(state, 'p').some(a => a.type === 'jump' || a.type === 'roll'));
    state = play(state, jump, 'airborne');
    state = play(state, roll, 'airborne');
    state = play(state, north);
    assert.equal(state.players[0].z, -550);
    const heights = [state.players[0].y];
    while (state.tick < duration + 1) {
      state = idle(state);
      heights.push(state.players[0].y);
    }
    assert.equal(Math.max(...heights), apex);
    assert(heights.slice(0, -1).every(y => y > 0));
    const landed = state.players[0];
    assert.deepEqual([landed.y, landed.vy, landed.grounded, landed.jump], [0, 0, true, null]);
    assert.equal(landed.stamina, p.stamina + 2);
  }
});

test('ground supplies cannot be taken from extreme height', () => {
  const high = idle(play(spawn(), extreme), 2);
  assert(high.players[0].y > terrain.reach);
  assert(!allowed(high, 'p').some(a => a.type === 'take'));
  play(high, { type: 'take', target: 'water0' }, 'out_of_range');
});

test('land on rocks and trucks, walk off, and never cross a tall wall', () => {
  for (const [id, action, height] of [['rock1', jump, 1_500], ['pickup', extreme, 2_300]] as const) {
    const b = terrain.obstacles.find(o => o.id === id)!;
    const start = spawn();
    Object.assign(start.players[0], { x: b.x, z: b.z + b.depth / 2 + rules.playerRadius + 120 });
    play(start, north, 'blocked');
    const rising = idle(play(start, action), 2);
    const landed = idle(play(rising, north), 12);
    assert.deepEqual([landed.players[0].grounded, landed.players[0].y], [true, height]);
    const falling = play(landed, { ...north, dz: 100 });
    assert.equal(falling.players[0].vy, -rules.gravity);
    assert(!falling.players[0].grounded);
    assert.equal(idle(falling, 6).players[0].y, 0);
  }
  const store = terrain.obstacles.find(o => o.id === 'market')!;
  const nearStore = spawn();
  Object.assign(nearStore.players[0], { x: store.x, z: store.z + store.depth / 2 + 500 });
  play(idle(play(nearStore, extreme), 6), { ...north, pace: 'sprint' }, 'blocked');
});

test('roll fixes direction for six ticks, includes the starting tick and enforces cooldown', () => {
  let state = play(spawn('human'), roll);
  assert.equal(state.players[0].rollReadyAt, 17);
  for (let remaining = 6; remaining > 1; remaining--) {
    assert.equal(state.players[0].rollTicks, remaining);
    assert.deepEqual(allowed(state, 'p'), []);
    state = play(state, { ...north, dz: 100 }, 'rolling');
  }
  const p = state.players[0];
  assert.deepEqual([p.z, p.rollTicks, p.stamina], [-5_400, 1, 75]);
  state = play(state, roll, 'cooldown');
  assert.deepEqual([state.players[0].rollTicks, state.players[0].rollDz], [0, 0]);
  state = idle(state, 8);
  assert(allowed(state, 'p').some(a => a.type === 'roll'));
  play(state, roll);
});

test('roll respects walls, normalized directions, health drain and respawn', () => {
  const state = spawn();
  const b = terrain.obstacles.find(o => o.id === 'pickup')!;
  const edge = b.z + b.depth / 2 + rules.playerRadius;
  Object.assign(state.players[0], { x: b.x, z: edge + 1_000 });
  const stopped = idle(play(state, roll), 5);
  assert.equal(stopped.players[0].z, edge + 100);
  const ready = idle(stopped, 10);
  const failed = play(ready, roll, 'blocked');
  assert.equal(failed.players[0].rollTicks, 0);
  const diagonal = idle(play(spawn(), { ...roll, dx: 1, dz: -1 }), 5).players[0];
  assert.equal(diagonal.x, -diagonal.z);
  assert(Math.hypot(diagonal.x, diagonal.z) > 5_300);
  const vulnerable = idle(spawn(), 18);
  vulnerable.players[0].health = 1;
  const reset = play(vulnerable, roll).players[0];
  assert.deepEqual([reset.deaths, reset.rollTicks, reset.z, reset.stamina], [1, 0, 0, 100]);
});
