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
