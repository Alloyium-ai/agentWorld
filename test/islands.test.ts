import { test } from 'node:test';
import assert from 'node:assert/strict';
import { archipelago, islandLoot, layout, onShore, regionAt, timber } from '../src/core/islands.ts';
import { walkable } from '../src/core/motion.ts';
import { Replay, islandDigest, rulesDigest } from '../src/core/replay.ts';
import { allowed, genesis, step, terrain } from '../src/core/world.ts';
import type { Action, Input, State } from '../src/core/types.ts';
import { Scavenger } from '../src/bots/policy.ts';
import { describe } from '../src/server/cluster.ts';
import { FrameVerifier, Identity } from '../src/net/protocol.ts';
import { islandAt } from '../src/web/ui/chart.ts';
import { crossingRoute } from '../src/web/ui/navigation.ts';

const join = (id: string, kind: 'agent' | 'human' = 'agent'): Input => ({ id, kind, type: 'join', name: id });
const act = (id: string, tick: number, action: Action): Input =>
  ({ type: 'act', id, seq: tick + 1, observedTick: tick, action });
const play = (s: State, action: Action) => step(s, [act('a', s.tick, action)]);

test('world descriptors preserve Pinefall and reject altered island geometry', async () => {
  const keys = await Promise.all(Array.from({ length: 4 }, async () => (await Identity.create()).id));
  const classic = describe(keys);
  assert.deepEqual(classic.terrain, terrain);
  assert.equal(classic.rulesDigest, rulesDigest);
  assert.equal(genesis().forest, undefined);
  assert.ok(await FrameVerifier.open(JSON.stringify(classic)));
  const expanded = describe(keys, 'tidelands');
  assert.equal(expanded.rulesDigest, islandDigest);
  const text = JSON.stringify(expanded);
  assert.ok(text.length < 65536);
  assert.ok(await FrameVerifier.open(text));
  const bad = JSON.parse(text);
  bad.terrain.layout.bridges[0].width++;
  await assert.rejects(FrameVerifier.open(JSON.stringify(bad)), /Unsupported/);
  assert.notEqual(new Replay().hash, new Replay(true).hash);
  const a = new Replay(true), b = new Replay(true);
  b.advance([join('a')]);
  a.advance([join('a')], b.hash);
  for (let tick = 1; tick < 230; tick++) {
    const inputs = [act('a', tick, { type: 'move', dx: 0, dz: -100, pace: 'run' })];
    b.advance(inputs);
    a.advance(inputs, b.hash);
  }
});

test('the atlas projects each island to a clickable destination and leaves water unselected', () => {
  for (const island of layout.islands) {
    assert.equal(islandAt((island.x - 68_000) / 280_000 + .5, (island.z + 68_000) / 280_000 + .5, archipelago), island);
  }
  assert.equal(islandAt(.5, .5, archipelago), undefined);
  assert.equal(islandAt(.25, .75, terrain), undefined);
});

test('bridge edges are inclusive, midpoint belongs to from, unsupported water blocks every maneuver', () => {
  for (const bridge of layout.bridges) {
    const a = layout.islands.find(i => i.id === bridge.from)!;
    const b = layout.islands.find(i => i.id === bridge.to)!;
    const dx = Math.sign(b.x - a.x), dz = Math.sign(b.z - a.z);
    const { x, z } = bridge;
    assert.equal(regionAt(layout, x, z), a);
    assert.equal(regionAt(layout, x + dx, z + dz), b);
    assert.equal(regionAt(layout, x + 3000*dz, z + 3000*dx), a);
    assert.equal(regionAt(layout, x + 3001*dz, z + 3001*dx), undefined);
    for (const direction of [1, -1]) {
      const s = step(genesis(true), [join('a', 'human')]).state;
      Object.assign(s.players[0], { x: x - dx*direction*15_000, z: z - dz*direction*15_000, wood: 6 });
      s.players[0].pack.water = 1;
      let current = s;
      for (let i = 0; i < 43; i++) {
        current = play(current, { type: 'move', dx: dx*direction*100, dz: dz*direction*100,
          pace: i < 19 ? 'sprint' : 'walk' }).state;
      }
      const p = current.players[0];
      assert.ok(onShore(direction > 0 ? b : a, p.x, p.z));
      assert.equal(p.wood, 6);
      assert.equal(p.pack.water, 1);
    }
  }
  const s = step(genesis(true), [join('a')]).state;
  Object.assign(s.players[0], { x: 3000, z: -68_000 });
  const right = { dx: 100, dz: 0 };
  for (const action of [{ type: 'move', pace: 'sprint', ...right },
    { type: 'roll', ...right }, { type: 'jump', power: 'extreme', ...right }] as const) {
    assert.equal(play(s, action).state.players[0].x, 3000);
  }
  assert.equal(crossingRoute(layout, s.players[0], layout.islands[3])[0].x, 0);
});

test('settlement plots, resource sites and landings remain usable on every island', () => {
  const sites = islandLoot();
  const all = [...sites, ...archipelago.obstacles];
  assert.equal(new Set(all.map(o => o.id)).size, all.length);
  for (const o of all) assert.ok(regionAt(layout, o.x, o.z), o.id);
  for (const c of sites) assert.ok(walkable(c.x, c.z, 0, true), c.id);
  for (const i of layout.islands) {
    for (const p of i.outline) assert.ok(onShore(i, p.x, p.z));
    const local = sites.filter(s => onShore(i, s.x, s.z));
    assert.equal(new Set(local.map(l => l.item)).size, 3);
    assert.ok([...timber.values()].some(t => onShore(i, t.x, t.z)));
    assert.ok(walkable(i.shelter.x, i.shelter.z, 0, true));
    if (i.id === 'pinefall') continue;
    assert.equal(i.plots.filter(p => p.use === 'home').length, 8);
    assert.equal(new Set(i.plots.map(p => p.use)).size, 4);
    for (const p of i.plots) {
      for (const q of [...i.plots, ...archipelago.obstacles, ...sites]) {
        if (q === p) continue;
        const w = 'width' in q ? q.width : 0;
        const h = 'depth' in q ? q.depth : 0;
        assert.ok(Math.abs(q.x-p.x)*2 > p.width+w || Math.abs(q.z-p.z)*2 > p.depth+h, i.name + ' ' + p.use);
      }
    }
  }
});

test('harvesting is interruptible, finite, exclusive and separate from supplies', () => {
  const s = step(genesis(true), [join('a'),join('b','human')]).state;
  const tree = timber.get('log-pine0')!;
  const take: Action = { type: 'take', target: tree.id };
  assert.equal(play(s, take).results[0].status, 'out_of_range');
  assert.equal(play(s, { type: 'take', target: 'log-missing' }).results[0].status, 'unavailable');
  for (const p of s.players) {
    p.x = tree.x; p.z = tree.z + 1500;
    assert.ok(walkable(p.x, p.z, 0, true));
    assert.ok(allowed(s,p.id).some(a => a.type === 'take' && a.target === tree.id));
  }
  const start = step(s, [act('a',1,take),act('b',1,take),act('a',1,take)]);
  assert.deepEqual(start.results.map(r => r.status), ['applied','applied','rate_limit']);
  assert.equal(play(start.state, { type: 'move', dx: -100, dz: 0 }).state.players[0].harvesting, undefined);
  let current = start.state;
  for (let j = 0; j < layout.harvest.workTicks; j++) current = step(current, []).state;
  assert.deepEqual(current.players.map(p => p.wood), [3,0]);
  assert.equal(current.players[0].pack.water, 0);
  assert.equal(play(current, take).results[0].status, 'unavailable');
  assert.equal(s.players[0].wood, 0);
  assert.equal(walkable(tree.x, tree.z, 0, true), false);
  current.tick += layout.harvest.regrowTicks;
  assert.equal(step(current,[act('a',1,take)]).results[0].status, 'stale');
  assert.equal(play(current, take).results[0].status, 'applied');
  current.players[0].wood = layout.harvest.capacity;
  assert.equal(play(current, take).results[0].status, 'pack_full');
});

test('eight independent players navigate the bridges and deliver on all four shores', () => {
  const targets = layout.islands.flatMap(i => [i,i]);
  const policies = targets.map(i => new Scavenger(archipelago, i.id));
  let { state } = step(genesis(true), targets.map((_, i) => join('p' + i)));
  for (let j = 0; j < 650; j++) {
    const batch: Input[] = [];
    for (const [i,p] of state.players.entries()) {
      const action = policies[i].decide(state, p.id);
      if (action) batch.push(act(p.id,state.tick,action));
    }
    state = step(state,batch).state;
  }
  for (const [i,p] of state.players.entries()) {
    assert.ok(p.runs > 0, p.id);
    assert.equal(regionAt(layout, p.x, p.z), targets[i]);
  }
});
