import assert from 'node:assert/strict';
import test from 'node:test';
import { Scavenger } from '../src/bots/policy.ts';
import { genesis, step, terrain } from '../src/core/world.ts';
import type { Input } from '../src/core/types.ts';

test('two independent scavengers compete, replan and deliver repeatedly', () => {
  const ids = ['ash', 'fern'];
  const policies = ids.map(() => new Scavenger(terrain));
  let { state } = step(genesis(), ids.map(id => ({ type: 'join', id, name: id, kind: 'agent' })));
  const nextSeq = [1, 1];

  for (let i = 0; i < 1_000; i++) {
    const inputs: Input[] = [];
    for (const [index, id] of ids.entries()) {
      const action = policies[index].decide(state, id);
      if (action) {
        inputs.push({ type: 'act', id, seq: nextSeq[index]++, observedTick: state.tick, action });
      }
    }
    const next = step(state, inputs);
    for (const { status } of next.results) {
      // Another player may take a crate before our request is processed.
      assert(['applied', 'unavailable'].includes(status), status);
    }
    state = next.state;
  }

  for (const player of state.players) {
    assert(player.runs >= 2, player.name + ' must deliver supplies at least twice');
    assert.equal(player.deaths, 0);
  }
});

test('a scavenger waits for its own session and consumes a medkit if critically injured', () => {
  const policy = new Scavenger(terrain);
  const id = 'fern';
  assert.equal(policy.decide(genesis(), id), null);
  const { state } = step(genesis(), [{ type: 'join', id, name: id, kind: 'agent' }]);
  state.players[0].pack.medkit = 1;
  state.players[0].health = 10;
  assert.deepEqual(policy.decide(state, id), { type: 'use', item: 'medkit' });
});

test('a scavenger replans after crossing a different crate with its target supply', () => {
  const id = 'fern';
  const policy = new Scavenger(terrain);
  const { state } = step(genesis(), [{ type: 'join', id, name: id, kind: 'agent' }]);
  // The scout prefers a distant water source and leaves the starter cache alone.
  // A nearer food crate is available as soon as the walk collects the starter water.
  state.loot = [
    { x: 0, z: -1_200, id: 'water0', item: 'water', availableAt: 0 },
    { x: 0, z: -6_000, id: 'water1', item: 'water', availableAt: 0 },
    { x: 0, z: -2_000, id: 'food0', item: 'food', availableAt: 0 }
  ];
  const action = policy.decide(state, id)!;
  assert.equal(action.type, 'move');
  const next = step(state, [{ type: 'act', id, seq: 1, observedTick: state.tick, action }]);
  assert.equal(next.state.players[0].pack.water, 1);
  assert.deepEqual(policy.decide(next.state, id), { type: 'take', target: 'food0' });
});
