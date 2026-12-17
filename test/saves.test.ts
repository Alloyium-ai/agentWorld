import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createPrivateKey } from 'node:crypto';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NatsConnection } from '@nats-io/transport-node';
import { serve } from '../src/server/gateway.ts';
import { DatabaseSync } from 'node:sqlite';
import { Identity, type Envelope, type Frame, type Observation } from '../src/net/protocol.ts';
import { fileProfile } from '../src/bots/profile.ts';
import { attest, checkpointDigest, lease, readIntent, Referee } from '../src/server/referee.ts';
import { initialize, SavedWorld } from '../src/server/saves.ts';
import { archipelago, layout } from '../src/core/islands.ts';
import { Builder } from '../src/bots/policy.ts';
import type { Action } from '../src/core/types.ts';
import { allowed, rules } from '../src/core/world.ts';

const world = 'a'.repeat(64);
function temp(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'pinefall-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return join(root, 'save');
}

async function admission(player: Identity, owner: Identity, tick: number, manifest = world) {
  const profile = await owner.proof(manifest, player.id, tick);
  return player.sign({ manifest, tick, input: { type: 'join', name: 'Ash', kind: 'human', id: player.id, profile } });
}

function take(player: Identity, tick: number, manifest = world) {
  return player.sign({ manifest, tick, input: {
    type: 'act', id: player.id, seq: 1, observedTick: tick, action: { type: 'take', target: 'water0' }
  } });
}

function certify(dir: string, obs: Observation, snapshot: string): Frame {
  const data = JSON.stringify({ ...obs, saveDigest: checkpointDigest(snapshot) });
  return { type: 'frame', data, signatures: [0, 1, 2].map(index => ({
    index, signature: attest(data, createPrivateKey(readFileSync(join(dir, index + '.pem'))))
  })) };
}

test('saved admission requires both signatures bound to one world, session and tick', async t => {
  const file = temp(t);
  const owner = await fileProfile(file, world);
  assert.equal((await fileProfile(file, world)).id, owner.id);
  await assert.rejects(fileProfile(file, 'b'.repeat(64)), /another world/);
  const player = await Identity.create();
  const imposter = await Identity.create();
  const join = await admission(player, owner, 1);
  assert.ok(readIntent(join, world, true));
  assert.equal(readIntent(join, world), null);
  const { input } = JSON.parse(join.data);
  for (const [signer, tick, domain] of [[imposter, 1, world], [player, 2, world],
    [player, 1, 'b'.repeat(64)]] as const) {
    const forged = await signer.sign({ manifest: domain, tick, input: { ...input, id: signer.id } });
    assert.equal(readIntent(forged, domain, true), null);
  }
  delete input.profile;
  const guest = await player.sign({ manifest: world, tick: 1, input });
  assert.equal(readIntent(guest, world, true), null);
  assert.ok(readIntent(guest, world));
});

test('leave, same-name stranger, lease expiry and takeover preserve exactly one pack', async () => {
  const [owner, first, second, other, third, fourth] = await Promise.all(
    Array.from({ length: 6 }, () => Identity.create())
  );
  const ref = new Referee(world, true);
  const enter = (player: Identity) => admission(player, owner, ref.tick);
  ref.apply([await enter(first)]);
  const leave = await first.sign({ manifest: world, tick: ref.tick, input: { type: 'leave', id: first.id } });
  const pickup = await take(first, ref.tick);
  assert.equal(ref.apply([pickup, leave, await enter(second)]).state.players[0].pack.water, 1);
  assert.equal(ref.apply([leave]).state.players.length, 0);
  const joined = ref.apply([await admission(other, other, ref.tick), await enter(second)]);
  assert.deepEqual(joined.state.players.map(p => p.pack.water), [0, 1]);
  const replace = ref.apply([await enter(third), pickup, await take(second, ref.tick)]);
  assert.equal(replace.results.length, 0);
  assert.deepEqual(replace.state.players.map(p => p.id), [other.id, third.id]);
  for (let i = 0; i < lease; i++) ref.apply([]);
  assert.equal(ref.apply([]).state.players.length, 0);
  const frozen = JSON.parse(ref.checkpoint()!).offline;
  for (let i = 0; i < 200; i++) ref.apply([]);
  assert.deepEqual(JSON.parse(ref.checkpoint()!).offline, frozen);
  const resumed = ref.apply([await enter(fourth)]).state.players[0];
  assert.equal(resumed.pack.water, 1);
  assert.ok(resumed.health < 100);
});

test('a saved island restores the same forest clock and raw wood exactly once', async t => {
  const dir = temp(t);
  const manifest = await initialize(dir, 'tidelands');
  const save = await SavedWorld.open(dir);
  const [owner, player, next] = await Promise.all([Identity.create(), Identity.create(), Identity.create()]);
  const ref = new Referee(manifest, true, undefined, true);
  ref.apply([await admission(player, owner, 0, manifest)]);
  const act = async (action: Action) => {
    const tick = ref.tick;
    const envelope = await player.sign({ manifest, tick, input: {
      type: 'act', id: player.id, seq: tick, observedTick: tick, action
    } });
    assert.equal(ref.apply([envelope]).results[0].status, 'applied');
    return envelope;
  };
  for (let n = 0; n < 16; n++) await act({ type: 'move', dx: -100, dz: 0 });
  for (let n = 0; n < 6; n++) await act({ type: 'move', dx: 0, dz: -100 });
  const target = 'log-pine0';
  const harvest = await act({ type: 'take', target });
  for (let n = 1; n < layout.harvest.workTicks; n++) ref.apply([]);
  const obs = ref.apply([harvest]);
  assert.equal(obs.state.players[0].wood, layout.harvest.yield);
  assert.equal(obs.state.forest![target], ref.tick + layout.harvest.regrowTicks);
  const raw = ref.checkpoint()!;
  save.commit(certify(dir, obs, raw), raw);
  save.close();

  const restored = await SavedWorld.open(dir);
  assert.throws(() => new Referee(manifest, true, restored.initial), /Wrong checkpoint map/);
  const copy = new Referee(manifest, true, restored.initial, true);
  restored.close();
  copy.apply([]);
  const view = copy.apply([await admission(next, owner, copy.tick, manifest), harvest]);
  assert.deepEqual(view.state.players, [{ ...obs.state.players[0], id: next.id }]);
  assert.deepEqual(view.state.forest, obs.state.forest);
  assert.equal(view.allowed[next.id].some(a => a.type === 'take' && a.target === target), false);
});

test('recover from just the signed checkpoint, preserving loot and rejecting pre-boot commands', async t => {
  const dir = temp(t);
  const manifest = await initialize(dir);
  await assert.rejects(initialize(dir), /EEXIST/);
  const save = await SavedWorld.open(dir);
  assert.equal(save.manifest, manifest);
  await assert.rejects(SavedWorld.open(dir), /locked/);
  const [owner, player, next] = await Promise.all([Identity.create(), Identity.create(), Identity.create()]);
  const ref = new Referee(manifest, true);
  const join = await admission(player, owner, 0, manifest);
  ref.apply([join]);
  const pickup = await take(player, ref.tick, manifest);
  const obs = ref.apply([pickup]);
  const raw = ref.checkpoint()!;
  const proof = certify(dir, obs, raw);
  assert.throws(() => save.commit(proof, raw + ' '), /digest/);
  save.commit(proof, raw);
  assert.throws(() => save.commit(proof, raw), /stale/);
  save.close();

  const restored = await SavedWorld.open(dir);
  assert.deepEqual(restored.initial, JSON.parse(raw));
  const copy = new Referee(manifest, true, restored.initial);
  restored.close();
  assert.equal(copy.apply([join, pickup, await admission(next, owner, copy.tick, manifest)]).state.players.length, 0);
  const result = copy.apply([await admission(next, owner, copy.tick, manifest), pickup]);
  assert.deepEqual(result.state.players, [{ ...obs.state.players[0], id: next.id }]);
  assert.deepEqual(result.state.loot, obs.state.loot);
  const available = () => allowed(view.state, next.id).some(a => a.type === 'take' && a.target === 'water0');
  let view = result;
  while (view.state.tick < obs.state.tick + rules.restockTicks) {
    assert.equal(available(), false);
    view = copy.apply([]);
  }
  assert.equal(available(), true);
});

test('missing, incompatible or damaged saves and interrupted writes fail safely', async t => {
  const dir = temp(t);
  const manifest = await initialize(dir);
  const dbFile = join(dir, 'checkpoint.sqlite');
  const descriptor = join(dir, 'world.json');
  const text = readFileSync(descriptor, 'utf8');
  const ref = new Referee(manifest, true);
  const obs = ref.apply([]);
  const raw = ref.checkpoint()!;
  const proof = certify(dir, obs, raw);
  const store = await SavedWorld.open(dir);
  store.commit(proof, raw);
  store.close();
  writeFileSync(descriptor, JSON.stringify({ ...JSON.parse(text), rulesDigest: 'bad' }));
  await assert.rejects(SavedWorld.open(dir), /Incompatible/);
  writeFileSync(descriptor, text);
  renameSync(dbFile, dbFile + '.bak');
  await assert.rejects(SavedWorld.open(dir), /ENOENT/);
  renameSync(dbFile + '.bak', dbFile);
  const db = new DatabaseSync(dbFile);
  db.exec('BEGIN; UPDATE head SET snapshot=NULL');
  db.close(); // No commit. The original head must remain readable.
  const previous = await SavedWorld.open(dir);
  assert.equal(previous.initial?.state.tick, 1);
  previous.close();
  for (const [query, reason] of [
    ["UPDATE head SET snapshot='{}'", /digest/],
    ['UPDATE head SET snapshot=NULL', /Incomplete/],
    ['UPDATE head SET tick=2', /tick mismatch/],
    [`UPDATE head SET proof=json_set(proof, '$.signatures', json_array())`, /signatures/],
    ["UPDATE head SET manifest='wrong'", /foreign/]
  ] as const) {
    const db = new DatabaseSync(dbFile);
    db.prepare('UPDATE head SET tick=1, snapshot=?, proof=?').run(raw, JSON.stringify(proof));
    db.exec(query);
    db.close();
    await assert.rejects(SavedWorld.open(dir), reason);
  }
});

test('a failed checkpoint stops confirmations and health never claims an unsaved tick', async t => {
  const dir = temp(t);
  const manifest = await initialize(dir);
  const save = await SavedWorld.open(dir);
  const ref = new Referee(manifest, true);
  let receive!: (error: null, message: { json: () => unknown }) => void;
  const bus = { subscribe(_channel: string, options: { callback: typeof receive }) {
    receive = options.callback;
  } } as unknown as NatsConnection;
  let failures = 0;
  const server = await serve(bus, save.text, '127.0.0.1', 0, save, () => failures++);
  t.after(() => { server.close(); });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const url = 'http://127.0.0.1:' + addr.port + '/health';
  const tick = () => {
    const obs = ref.apply([]);
    const snapshot = ref.checkpoint()!;
    const frame = certify(dir, obs, snapshot);
    for (const vote of frame.signatures) {
      receive(null, { json: () => ({ ...vote, data: frame.data, snapshot }) });
    }
  };
  tick();
  assert.equal((await fetch(url)).status, 200);
  save.close(); // Force the next SQLite write to fail.
  const log = t.mock.method(console, 'error', () => {});
  tick();
  tick();
  assert.equal(log.mock.callCount(), 1);
  assert.equal(failures, 1);
  const health = await fetch(url);
  assert.equal(health.status, 503);
  assert.deepEqual(await health.json(), { ready: false, tick: 1, manifest });
  const reopened = await SavedWorld.open(dir);
  assert.equal(reopened.initial?.state.tick, 1);
  reopened.close();
});

test('after 36,000 ticks a checkpoint alone reproduces uninterrupted suspended-player outcomes', async () => {
  const run = new Referee(world, true);
  const [player, owner, next] = await Promise.all([Identity.create(), Identity.create(), Identity.create()]);
  for (let i = 0; i < 36_000; i++) run.apply([]);
  run.apply([await admission(player, owner, run.tick)]);
  run.apply([await take(player, run.tick)]);
  run.apply([await player.sign({ manifest: world, tick: run.tick, input: { type: 'leave', id: player.id } })]);
  const resumed = new Referee(world, true, JSON.parse(run.checkpoint()!));
  function compare(batch: Envelope[]) {
    assert.deepEqual(run.apply(batch), resumed.apply(batch));
    assert.equal(run.checkpoint(), resumed.checkpoint());
  }
  compare([]);
  compare([await admission(next, owner, run.tick)]);
  compare([await take(next, run.tick)]);
  for (let i = 0; i < rules.restockTicks; i++) compare([]);
});

test('measure synchronous commit cost for a two-player world', async t => {
  const dir = temp(t);
  const manifest = await initialize(dir);
  const save = await SavedWorld.open(dir);
  const ref = new Referee(manifest, true);
  const players = await Promise.all([Identity.create(), Identity.create()]);
  ref.apply(await Promise.all(players.map(p => admission(p, p, 0, manifest))));
  const samples = [];
  for (let i = 0; i < 100; i++) {
    const obs = ref.apply([]);
    const raw = ref.checkpoint()!;
    const frame = certify(dir, obs, raw);
    const before = performance.now();
    save.commit(frame, raw);
    samples.push(performance.now() - before);
  }
  save.close();
  samples.sort((a, b) => a - b);
  t.diagnostic('100 commits, ms p50 ' + samples[49].toFixed(2) + ', p95 ' + samples[94].toFixed(2));
  const restored = await SavedWorld.open(dir);
  assert.equal(restored.initial?.state.tick, ref.tick);
  restored.close();
});

test('an earned greenhouse survives a certified restart and is visible to a new player',async t=>{
  const dir=temp(t),manifest=await initialize(dir,'tidelands');
  const [owner,first,visitor]=await Promise.all([Identity.create(),Identity.create(),Identity.create()]);
  const ref=new Referee(manifest,true,undefined,true), builder=new Builder(archipelago);
  let obs=ref.apply([await admission(first,owner,0,manifest)]);
  while (!obs.state.gardens && ref.tick<135) {
    const tick=ref.tick, action=builder.decide(obs.state,first.id);
    obs=ref.apply(action ? [await first.sign({manifest,tick,input:{
      type:'act',id:first.id,seq:tick,observedTick:tick,action
    }})] : []);
  }
  assert.ok(obs.state.gardens?.sw);
  const save=await SavedWorld.open(dir),raw=ref.checkpoint()!;
  save.commit(certify(dir,obs,raw),raw);
  save.close();
  const restored=await SavedWorld.open(dir);
  const copy=new Referee(manifest,true,restored.initial,true);
  restored.close();
  copy.apply([]);
  const fresh=copy.apply([await admission(visitor,visitor,copy.tick,manifest)]);
  assert.equal(fresh.state.players[0].id,visitor.id);
  assert.deepEqual(fresh.state.gardens,obs.state.gardens);
});

for (const destination of ['kai-v1','coinfall-v1'] as const) test('restart restores the visit, pack and return location for '+destination, async t => {
  const dir = temp(t);
  const manifest = await initialize(dir, 'tidelands');
  const [owner, first, second] = await Promise.all([Identity.create(),Identity.create(),Identity.create()]);
  const command = async (ref: Referee, player: Identity, action: Action) => {
    const tick = ref.tick;
    const message = await player.sign({manifest, tick, input:{
      type:'act', id:player.id, seq:tick, observedTick:tick, action
    }});
    const obs=ref.apply([message]);
    assert.equal(obs.results[0].status,'applied');
    return obs;
  };
  const ref = new Referee(manifest,true,undefined,true);
  ref.apply([await admission(first,owner,0,manifest)]);
  for (let i=0;i<32;i++) await command(ref,first,{type:'move',dx:i<16?0:-100,dz:i<16?-100:0});
  await command(ref,first,{type:'visit',destination});
  if (destination==='coinfall-v1') {
    for (let i=0;i<22;i++) await command(ref,first,{type:'move',dx:0,dz:-100});
  }
  const inside = await command(ref,first,{type:'move',dx:100,dz:0});
  const save = await SavedWorld.open(dir);
  const raw = ref.checkpoint()!;
  save.commit(certify(dir,inside,raw),raw);
  save.close();
  const restored = await SavedWorld.open(dir);
  const copy = new Referee(manifest,true,restored.initial,true);
  restored.close();
  copy.apply([]);
  const joined = copy.apply([await admission(second,owner,copy.tick,manifest)]);
  assert.deepEqual(joined.state.players,[{ ...inside.state.players[0],id:second.id }]);
  const street = (await command(copy,second,{type:'visit',destination:'street'})).state.players[0];
  assert.deepEqual([street.x,street.z,street.room],[-8800,-8800,undefined]);
  assert.deepEqual(street.pack,inside.state.players[0].pack);
  if (destination==='coinfall-v1') assert.deepEqual(street.survey,['btc']);
});
