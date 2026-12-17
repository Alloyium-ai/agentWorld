import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insideRoom, lounge } from '../src/core/lounge.ts';
import { Replay } from '../src/core/replay.ts';
import { allowed, genesis, rules, step } from '../src/core/world.ts';
import type { Action, Input, State } from '../src/core/types.ts';

const enter: Action = { type: 'visit', destination: lounge.id };
const exit: Action = { type: 'visit', destination: 'street' };
const join = (id: string): Input => ({ type: 'join', id, name: id, kind: id === 'a' ? 'agent' : 'human' });
const act = (tick: number, action: Action, id = 'a'): Input =>
  ({ type: 'act', id, observedTick: tick, seq: tick+1, action });
const play = (s: State, action: Action) => step(s, [act(s.tick, action)]);

function atMarket() {
  const s = step(genesis(true), [join('a'), join('b')]).state;
  for (const p of s.players) Object.assign(p, { x: -8800, z: -8800 });
  return s;
}

test('only a grounded visitor at the Tidelands door can enter, once per trip', () => {
  for (const islands of [true,false]) {
    const s = step(genesis(islands), [join('a')]).state;
    assert.equal(play(s,enter).results[0].status, 'unavailable');
    Object.assign(s.players[0], lounge.door);
    assert.equal(allowed(s,'a').some(a => a.type === 'visit'), islands);
  }
  const s = atMarket();
  assert.equal(play(s,exit).results[0].status, 'unavailable');
  const jumping = play(s,{ type:'jump', dx:0, dz:0, power:'normal' }).state;
  assert.equal(play(jumping,enter).results[0].status, 'unavailable');
  const inside = play(s,enter).state;
  assert.equal(play(inside,enter).results[0].status, 'unavailable');
  assert.deepEqual(allowed(inside,'a').filter(a => a.type === 'visit'), [exit]);
  assert.deepEqual(inside.players[0].room, { id: lounge.id, returnTo: { x:-8800, z:-8800 } });
  assert.equal(inside.players[1].room, undefined);
  const resumed = play(inside,exit).state.players[0];
  assert.deepEqual(resumed,s.players[0]);
});

test('agents and humans share the aisle, but never pick up, cut or deliver on the island from inside', () => {
  const s = atMarket();
  for (const pad of lounge.arrivals) assert.ok(insideRoom(pad.x,pad.z,rules.playerRadius));
  const both = step(s,[act(s.tick,enter),act(s.tick,enter,'b')]).state;
  const [agent,human] = both.players;
  assert.equal(agent.room!.id,human.room!.id);
  assert.notEqual(agent.x,human.x);
  Object.assign(both.loot[0], { x:0, z:3350, availableAt:0 });
  const moved = play(both,{ type:'move', dx:0, dz:-100 }).state;
  assert.equal(moved.players[0].z,3350);
  assert.deepEqual(moved.loot,both.loot);
  assert.deepEqual(moved.players[1],human);
  assert.equal(allowed(moved,'a').some(a => a.type === 'take'),false);
  for (const target of [moved.loot[0].id,'log-pine0']) {
    assert.equal(play(moved,{type:'take',target}).results[0].status,'unavailable');
  }
  assert.equal(play(moved,{ type:'deliver' }).results[0].status,'unavailable');
  moved.tick = rules.drainTicks - 1;
  moved.players[0].health = 1;
  const respawn = step(moved,[]).state.players[0];
  assert.equal(respawn.room,undefined);
  assert.equal(respawn.deaths,1);
});

test('table, stool, counter and exit walls block strides, rolls and extreme jumps', () => {
  for (const [x,z,dx,dz] of [[3500,2700,100,0],[0,-2300,0,-100],[1000,-3500,0,-100],[0,9160,0,100]]) {
    const s: State = play(atMarket(),enter).state;
    Object.assign(s.players[0], { x,z });
    assert.ok(insideRoom(x,z,rules.playerRadius));
    const attempts: Action[] = [{type:'move',dx,dz,pace:'sprint'}, {type:'roll',dx,dz},
      {type:'jump',power:'extreme',dx,dz,pace:'sprint'}];
    for (const action of attempts) {
      let next: State = play(s,action).state;
      for (let i=0; i<16; i++) next = step(next,[]).state;
      const p=next.players[0];
      assert.deepEqual([p.x,p.y,p.z],[x,0,z]);
      assert.equal(p.grounded,true);
    }
  }
});

test('replay from spawn through the market and back agrees at every tick', () => {
  const first = new Replay(true), copy = new Replay(true);
  let tick = 0;
  const run = (input: Input) => {
    const expected = first.advance([input]);
    const actual = copy.advance([input],first.hash);
    assert.deepEqual(actual,expected);
    tick = actual.state.tick;
    return actual.state.players[0];
  };
  run(join('a'));
  for (let i=0;i<32;i++) run(act(tick,{type:'move',dx:i<16?0:-100,dz:i<16?-100:0}));
  assert.equal(run(act(tick,enter)).room?.id,lounge.id);
  run(act(tick,{type:'move',dx:100,dz:0}));
  const p = run(act(tick,exit));
  assert.deepEqual([p.x,p.z,p.room],[-8800,-8800,undefined]);
});
