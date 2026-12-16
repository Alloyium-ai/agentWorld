import assert from 'node:assert/strict';
import test from 'node:test';
import type { Action, Input, Player } from '../src/core/types.ts';
import { allowed, genesis, rules, step } from '../src/core/world.ts';

const join = (id: string, kind: Player['kind']): Input => ({ type: 'join', id, name: id, kind });
const act = (id: string, action: Action, tick = 1): Input =>
  ({ type: 'act', id, seq: tick, observedTick: tick, action });
const east = { type: 'move', dx: 100, dz: 0, pace: 'sprint' } as const;
const take = { type: 'take', target: 'water0' } as const;

function setup(kind: Player['kind'] = 'human', target = 'water0') {
  const { state } = step(genesis(), [join('p', kind)]);
  const loot = state.loot.find(l => l.id === target)!;
  const player = state.players[0];
  player.x = loot.x - 1_200;
  player.z = loot.z;
  return { state, loot, player };
}

test('both roles collect every supply by walking, running or sprinting with no second command', () => {
  for (const kind of ['human', 'agent'] as const) {
    for (const pace of ['walk', 'run', 'sprint'] as const) {
      for (const target of ['water0', 'food0', 'medkit0']) {
        const { state, loot, player } = setup(kind, target);
        const next = step(state, [act('p', { ...east, pace })]);
        assert.deepEqual(next.results, [{ id: 'p', seq: 1, status: 'applied' }]);
        assert.equal(next.state.players[0].pack[loot.item], 1);
        assert.equal(next.state.loot.find(l => l.id === target)!.availableAt, 2 + rules.restockTicks);
        assert.equal(player.pack[loot.item], 0);
        assert.equal(loot.availableAt, 0);
        assert.ok(!allowed(next.state, 'p').some(a => a.type === 'take' && a.target === target));
      }
    }
  }
});

test('the whole stride counts, including exact tangency but excluding a one-millimetre miss', () => {
  for (const offset of [0, 1]) {
    const { state, player, loot } = setup();
    player.x = loot.x - rules.paces.sprint / 2;
    player.z += rules.autoPickupRadius + offset;
    const next = step(state, [act('p', east)]).state;
    for (const p of [player, next.players[0]]) {
      assert.ok(Math.hypot(p.x - loot.x, p.z - loot.z) > rules.autoPickupRadius);
    }
    assert.equal(next.players[0].pack.water, offset ? 0 : 1);
    if (offset) {
      assert.ok(allowed(next, 'p').some(a => a.type === 'take' && a.target === loot.id));
      assert.equal(step(next, [act('p', take, next.tick)]).state.players[0].pack.water, 1);
    }
  }
});

test('the first eligible action wins a contested crate, including manual versus automatic pickup', () => {
  const { state } = step(genesis(), [join('a', 'human'), join('b', 'agent')]);
  for (const p of state.players) {
    p.x = state.loot[0].x - 1_200;
    p.z = state.loot[0].z;
  }
  for (const [winner, loser] of [['a', 'b'], ['b', 'a']]) {
    for (const [first, second] of [[east, east], [take, east], [east, take]] as const) {
      const next = step(state, [act(winner, first), act(loser, second)]);
      assert.equal(next.state.players.find(p => p.id === winner)!.pack.water, 1);
      assert.equal(next.state.players.find(p => p.id === loser)!.pack.water, 0);
      assert.equal(next.results[1].status, second.type === 'move' ? 'applied' : 'unavailable');
    }
  }
  state.players[0].pack.water = rules.maxPack;
  const next = step(state, [act('a', east), act('b', east)]);
  assert.deepEqual(next.state.players.map(p => p.pack.water), [rules.maxPack, 1]);
});

test('idle, blocked, failed and airborne motion leave the crate alone', () => {
  const { state, player, loot } = setup();
  player.x = loot.x;
  const jump = { type: 'jump', power: 'normal', dx: 100, dz: 0 } as const;
  const airborne = step(state, [act('p', jump)]).state;
  const attempts = [
    step(state, []), step(state, [act('p', { ...east, dx: 0 })]),
    step(state, [act('p', jump)]), step(airborne, [act('p', east, 2)])
  ];
  player.stamina = 0;
  attempts.push(step(state, [act('p', east)]));
  player.stamina = 100;
  player.x = loot.x = 50_000;
  attempts.push(step(state, [act('p', east)]));
  for (const next of attempts) {
    assert.equal(next.state.players[0].pack.water, 0);
    assert.equal(next.state.loot[0].availableAt, 0);
  }
});

test('a rolling player collects on later ticks, respecting restock time and departure', () => {
  const { state, player, loot } = setup();
  player.x = loot.x - 2_000;
  loot.availableAt = 4;
  const first = step(state, [act('p', { type: 'roll', dx: 100, dz: 0 })]);
  const second = step(first.state, []);
  assert.equal(second.state.players[0].pack.water, 0);
  const departed = step(second.state, [{ type: 'leave', id: 'p' }]);
  assert.equal(departed.state.loot[0].availableAt, 4);
  const third = step(second.state, []);
  assert.deepEqual(third.results, []);
  assert.equal(third.state.players[0].pack.water, 1);
  assert.equal(third.state.loot[0].availableAt, 4 + rules.restockTicks);
  assert.equal(step(third.state, []).state.players[0].pack.water, 1);
});
