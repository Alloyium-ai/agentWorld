import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { Identity, FrameVerifier, fingerprint, type Frame, type Intent } from '../src/net/protocol.ts';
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
