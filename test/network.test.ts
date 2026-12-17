import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { Identity, FrameVerifier, fingerprint, type Frame, type Intent } from '../src/net/protocol.ts';
import { diff, expand } from '../src/net/delta.ts';
import type { Delta } from '../src/net/protocol.ts';
import { TimeoutError } from '@nats-io/transport-node';
import { initialSequence } from '../src/server/replica.ts';
import { VoteReader } from '../src/server/votes.ts';
import { describe } from '../src/server/cluster.ts';
import { Collector } from '../src/server/gateway.ts';
import { attest, lease, readIntent, Referee } from '../src/server/referee.ts';

const keys = Array.from({ length: 4 }, () => generateKeyPairSync('ed25519'));
const world = describe(keys.map(k => k.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64')));
const descriptor = JSON.stringify(world);
const manifest = await fingerprint(descriptor);
function signedFrame(data: string): Frame {
  return {
    type: 'frame', data,
    signatures: keys.slice(0, 3).map(({ privateKey }, index) => ({ index, signature: attest(data, privateKey) }))
  };
}

test('the gateway and client independently require three distinct signatures on the same tick', async () => {
  const verifier = await FrameVerifier.open(descriptor, manifest);
  const collector = new Collector(world, manifest);
  const referee = new Referee(manifest);
  const data = JSON.stringify(referee.apply([]));
  const frame = signedFrame(data);
  const [a, b, c] = frame.signatures;
  const other = JSON.stringify(referee.apply([]));
  for (const vote of [a, b, b]) assert.equal(collector.collect({ data, ...vote }), null);
  assert.equal(collector.collect({ data: other, ...c }), null);
  assert.equal(collector.collect({ data: other, ...signedFrame(other).signatures[2] }), null);
  assert.deepEqual(collector.collect({ data, ...c }), frame);
  await assert.rejects(verifier.verify({ ...frame, signatures: [a, b, b] }), /signatures/);
  await assert.rejects(verifier.verify({ ...frame, data: other }), /signatures/);
  await assert.rejects(verifier.verify(signedFrame(JSON.stringify({ manifest: 'wrong' }))), /Wrong world/);
  assert.equal((await verifier.verify(signedFrame(other)))?.state.tick, 2);
  assert.equal(await verifier.verify(frame), null);
  assert.equal(await verifier.verify(signedFrame(other)), null);
});

test('delta authentication survives changing rosters, rejects tampering and recovers from a snapshot', async () => {
  const verifier = await FrameVerifier.open(descriptor);
  const ref = new Referee(manifest);
  const start = signedFrame(JSON.stringify(ref.apply([])));
  const id = await Identity.create();
  const admission = await id.sign({ manifest, tick: 1, input: { type: 'join', id: id.id, name: 'Ren', kind: 'agent' } });
  const joined = signedFrame(JSON.stringify(ref.apply([admission])));
  const delta: Delta = { type: 'delta', base: 1, tick: 2, patch: diff(start.data, joined.data), signatures: joined.signatures };
  await assert.rejects(verifier.verify(delta), /base/);
  await verifier.verify(start);
  await assert.rejects(verifier.verify({ ...delta, patch: [...delta.patch, ' '] }), /signatures/);
  await assert.rejects(verifier.verify({ ...delta, tick: 4 }), /tick/);
  assert.deepEqual(await verifier.verify(delta), JSON.parse(joined.data));
  await assert.rejects(verifier.verify(delta), /base/);
  const quiet = signedFrame(JSON.stringify(ref.apply([])));
  assert.ok(JSON.stringify(diff(joined.data, quiet.data)).length < quiet.data.length / 4);
  assert.deepEqual(await verifier.verify(quiet), JSON.parse(quiet.data));
  await assert.rejects(verifier.verify({ type: 'delta', base: 3, tick: 4,
    patch: diff(quiet.data, JSON.stringify(ref.apply([]))), signatures: [] }), /signatures/);
});

test('delta operations reproduce exact bytes with bounded copy ranges', () => {
  for (const text of ['', '123', '𐐷', 'a'.repeat(100), JSON.stringify(world)]) {
    for (let i = 0; i <= text.length; i += Math.max(1, Math.floor(text.length / 50))) {
      const other = text.slice(0, i) + 'changed' + text.slice(i + (i % 9));
      assert.equal(expand(text, diff(text, other)), other);
    }
  }
  for (const op of [[-1, 1], [0, 4], [0, 0], [0.5, 1]]) {
    assert.throws(() => expand('abc', [op as [number, number]]), /range/);
  }
  assert.throws(() => expand('abcdef', [[0,6],[0,6]], 10), /Oversized/);
});

test('a late vote reader requests one repair and resumes only from an authenticated baseline', () => {
  const requests: number[] = [];
  const reader = new VoteReader(i => requests.push(i));
  const collector = new Collector(world, manifest);
  const ref = new Referee(manifest);
  const first = signedFrame(JSON.stringify(ref.apply([])));
  const next = signedFrame(JSON.stringify(ref.apply([])));
  const packet = { base: 1, ...next.signatures[0], patch: diff(first.data, next.data) };
  assert.equal(reader.read(packet), undefined);
  assert.equal(reader.read(packet), undefined);
  assert.deepEqual(requests, [0]);
  collector.collect({ ...first.signatures[0], data: first.data + ' ' }, reader);
  assert.equal(reader.read(packet), undefined);
  collector.collect({ ...first.signatures[0], data: first.data }, reader);
  assert.equal(reader.read(packet)?.data, next.data);
  collector.collect(reader.read(packet)!, reader);
  assert.equal(reader.read(packet), undefined);
});

test('world verification fails closed for duplicate keys, changed pins and downgrades', async () => {
  await assert.rejects(FrameVerifier.open(descriptor + ' ', manifest), /fingerprint/);
  await assert.rejects(FrameVerifier.open(JSON.stringify({ ...world, profile: 'hosted' })));
  await assert.rejects(FrameVerifier.open(JSON.stringify({ ...world, version: '1.0' })), /Unsupported world/);
  await assert.rejects(FrameVerifier.open(JSON.stringify({ ...world, validators: Array(4).fill(world.validators[0]) })));
});

test('signatures bind commands to the key, world, arguments and freshness', async () => {
  const player = await Identity.create();
  const impostor = await Identity.create();
  const req = { manifest, tick: 0, input: { type: 'join', id: player.id, name: 'Cedar', kind: 'agent' } } as const;
  const join = await player.sign(req);
  assert.deepEqual(readIntent(join, manifest), req);
  assert.equal(readIntent(join, 'wrong'), null);
  assert.equal(readIntent({ ...join, data: join.data.replace('Cedar', 'Reed') }, manifest), null);
  assert.equal(readIntent(await impostor.sign(req), manifest), null);
  const spoof = { ...req.input, health: 200 };
  assert.equal(readIntent(await player.sign({ ...req, input: spoof }), manifest), null);
  const referee = new Referee(manifest);
  for (let i = 0; i < 51; i++) referee.apply([]);
  assert.equal(referee.apply([join]).state.players.length, 0);
});

test('a dropped session expires and duplicate actions cannot take supplies twice', async () => {
  const player = await Identity.create();
  const id = player.id;
  const referee = new Referee(manifest);
  const send = (input: Intent) => player.sign({ manifest, tick: referee.tick, input });
  const join = await send({ type: 'join', id, name: 'Birch', kind: 'human' });
  referee.apply([join]);
  const take = await send({ type: 'act', id, observedTick: 1, seq: 1, action: { type: 'take', target: 'water0' } });
  const obs = referee.apply([take, take]);
  assert.equal(obs.results.length, 1);
  assert.equal(obs.results[0].status, 'applied');
  assert.equal(obs.state.players[0].pack.water, 1);
  assert.equal(referee.apply([take]).results.length, 0);
  for (let i = 0; i < lease; i++) referee.apply([]);
  assert.equal(referee.apply([join, take]).state.players.length, 0);
});

test('an earlier join cannot bring a departed player back', async () => {
  const player = await Identity.create();
  const id = player.id;
  const ref = new Referee(manifest);
  const join = await player.sign({ manifest, tick: 0, input: { type: 'join', id, name: 'Ash', kind: 'human' } });
  ref.apply([join]);
  ref.apply([await player.sign({ manifest, tick: 1, input: { type: 'leave', id } })]);
  assert.equal(ref.apply([join]).state.players.length, 0);
});

test('signed movement allows old walking commands and rejects forged physics and invalid maneuvers', async () => {
  const player = await Identity.create();
  const check = async (action: unknown) => {
    const input = { type: 'act', id: player.id, seq: 1, observedTick: 1, action } as Intent;
    return readIntent(await player.sign({ manifest, tick: 1, input }), manifest);
  };
  const move = { type: 'move', dx: 0, dz: -100 };
  const jump = { type: 'jump', dx: 0, dz: 0, power: 'normal' };
  const roll = { type: 'roll', dx: -100, dz: 0 };
  for (const action of [move, { ...move, pace: 'run' }, { ...move, pace: 'sprint' },
    jump, { ...jump, power: 'extreme', dx: 50, pace: 'run' }, roll]) {
    assert(await check(action), JSON.stringify(action));
  }
  for (const action of [{ ...move, pace: 'turbo' }, { ...move, dx: 101 }, { ...move, y: 800 },
    { ...jump, power: 'flight' }, { ...jump, vy: 12 }, { ...jump, dz: .25 },
    { ...roll, dx: 0 }, { ...roll, pace: 'run' }, { ...roll, stamina: 100 }]) {
    assert.equal(await check(action), null, JSON.stringify(action));
  }
});

test('Tidelands accepts pre-venue frames and rejects a differently defined room even with three votes', async () => {
  const islands = describe(world.validators, 'tidelands');
  const verifier = await FrameVerifier.open(JSON.stringify(islands));
  const ref = new Referee(verifier.manifest, false, undefined, true);
  const legacy = ref.apply([]);
  delete legacy.venueDigest;
  delete legacy.coinfallDigest;
  delete legacy.civicDigest;
  assert.ok(await verifier.verify(signedFrame(JSON.stringify(legacy))));
  const current = ref.apply([]);
  assert.match(current.venueDigest!,/^[0-9a-f]{64}$/);
  assert.match(current.coinfallDigest!,/^[0-9a-f]{64}$/);
  assert.match(current.civicDigest!,/^[0-9a-f]{64}$/);
  const custom = (data:object) => verifier.verify(signedFrame(JSON.stringify({ ...current, ...data })));
  await assert.rejects(custom({ civicDigest:'0'.repeat(64) }), /civic/);
  await assert.rejects(custom({ civicDigest:undefined, state:{ ...current.state, gardens:{nw:500} } }), /civic/);
  await assert.rejects(custom({ civicDigest:undefined, allowed:{ a:[{type:'rebuild',site:'nw'}] } }), /civic/);
  await assert.rejects(verifier.verify(signedFrame(JSON.stringify({ ...current, coinfallDigest:'0'.repeat(64) }))), /venue/);
  await assert.rejects(verifier.verify(signedFrame(JSON.stringify({ ...current, venueDigest: 'f'.repeat(64) }))), /venue/);
  assert.ok(await verifier.verify(signedFrame(JSON.stringify(current))));
});

test('signed visit accepts only an explicit venue or street destination', async () => {
  const player = await Identity.create();
  const visit = async (destination: string) => player.sign({ manifest, tick:1, input:{
    type:'act', id:player.id, seq:1, observedTick:1, action:{ type:'visit', destination:destination as 'street' }
  } });
  for (const saved of [true,false]) {
    assert.ok(readIntent(await visit('kai-v1'),manifest,saved));
    const rebuild = async (site:string) => player.sign({manifest,tick:1,input:{
      type:'act',id:player.id,seq:1,observedTick:1,action:{type:'rebuild',site:site as 'nw'}
    }});
    assert.ok(readIntent(await rebuild('nw'),manifest,saved));
    assert.equal(readIntent(await rebuild('not-a-site'),manifest,saved),null);
    assert.ok(readIntent(await visit('coinfall-v1'),manifest,saved));
    assert.ok(readIntent(await visit('street'),manifest,saved));
    assert.equal(readIntent(await visit('arbitrary'),manifest,saved),null);
  }
});

test('startup tolerates a slow stream read but fails closed on timeouts and missing genesis', async () => {
  let reads = 0;
  const head = await initialSequence(async () => {
    if (++reads === 1) throw new TimeoutError();
    return { state:{ first_seq:1, last_seq:7 } };
  });
  assert.equal(head,7);
  assert.equal(reads,2);
  reads = 0;
  await assert.rejects(initialSequence(async () => { reads++; throw new TimeoutError(); }), TimeoutError);
  assert.equal(reads,3);
  reads = 0;
  await assert.rejects(initialSequence(async () => {
    reads++;
    return { state:{ first_seq:2, last_seq:7 } };
  }), /Missing genesis/);
  assert.equal(reads,1);
});
