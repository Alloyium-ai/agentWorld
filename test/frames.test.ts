import test from 'node:test';
import assert from 'node:assert/strict';
import { genesis, step } from '../src/core/world.ts';
import { PendingActions } from '../src/net/pending.ts';
import { MotionTrack } from '../src/web/art/motion-track.ts';
import { Resolution } from '../src/web/art/resolution.ts';
import { FrameMeter } from '../src/web/ui/frame-meter.ts';

const move = { type: 'move', dx: 0, dz: -100, pace: 'run' } as const;
const take = { type: 'take', target: 'water0' } as const;
const request = (seq: number) => ({ seq, tick: seq, action: move, sent: 100 * seq });
const result = (seq: number) => ({ seq, id: 'a', status: 'applied' });

test('movement streaming remains bounded, opt-in and isolated from other actions', () => {
  const window = new PendingActions();
  assert.ok(window.admit(request(1), false));
  assert.ok(!window.admit(request(2), false));
  assert.ok(!window.admit({ ...request(2), tick: 1 }, true));
  assert.ok(window.admit(request(2), true));
  assert.ok(!window.admit({ ...request(3), action: take }, true));
  assert.ok(window.admit(request(3), true));
  assert.ok(!window.admit(request(4), true));
  const acknowledgments: number[] = [];
  window.settle('a', 4, [result(1), result(2), { ...result(3), id: 'b' }], (p, r) => {
    assert.equal(r.seq, p.seq);
    acknowledgments.push(r.seq);
  });
  assert.deepEqual(acknowledgments, [1, 2]);
  assert.ok(!window.admit({ ...request(4), action: take }, true));
  window.settle('a', 5, [result(3)], (_, r) => acknowledgments.push(r.seq));
  assert.deepEqual(acknowledgments, [1, 2, 3]);
  assert.ok(window.admit({ ...request(6), action: take }, false));
  assert.ok(!window.admit(request(7), true));
  window.reset();
  assert.ok(window.admit(request(1), false));
});

test('gaps and timeouts retire unconfirmed moves without replay', () => {
  const pending = new PendingActions();
  for (const i of [1, 2, 3]) assert.ok(pending.admit(request(i), true));
  const statuses: string[] = [];
  pending.settle('a', 4, [result(2)], (_, r) => statuses.push(r.status));
  assert.deepEqual(statuses, ['unknown', 'applied']);
  pending.settle('a', 23, [result(1)], () => assert.fail());
  pending.settle('a', 24, [], (_, r) => statuses.push(r.status));
  assert.deepEqual(statuses, ['unknown', 'applied', 'unknown']);
  assert.ok(pending.admit(request(25), true));
});

const player = step(genesis(), [{ type: 'join', id: 'a', name: 'Ash', kind: 'human' }]).state.players[0];
const running = (tick: number) => ({ ...player, z: -780 * tick, dz: -780 });
const position = (t: MotionTrack) => t.from.z + (t.to.z - t.from.z) * t.fraction;

test('verified motion stays continuous through jitter and stops at the last confirmed position', () => {
  const track = new MotionTrack();
  const frameTime = 1 / 120;
  let tick = 0;
  let last = 0;
  let pauses = 0;
  // Confirmations alternate between early and late arrival, averaging 100 ms.
  for (let i = 0; i < 360; i++) {
    if (i >= (tick + 1) * 12 + (tick % 2 === 0 ? 2 : -2)) tick++;
    const current = running(tick);
    track.update(current, tick, frameTime);
    const z = position(track);
    assert.ok(z <= last && z >= current.z);
    if (i > 70 && z === last) pauses++;
    last = z;
  }
  assert.equal(pauses, 0);
  for (let i = 0; i < 100; i++) track.update(running(tick), tick, frameTime);
  assert.equal(position(track), running(tick).z);
  track.update({ ...player, deaths: 1 }, tick + 1, frameTime);
  assert.equal(position(track), player.z);
  track.update({ ...player, deaths: 1, z: 1234 }, tick + 10, frameTime);
  assert.equal(position(track), 1234);
});

test('adaptive resolution ignores short stalls, has bounded tiers and recovers slowly', () => {
  const resolution = new Resolution();
  const hd = 1280 * 720;
  let pixels = 1920 * 1080;
  assert.equal(resolution.budget('adaptive', .5, .1, pixels), pixels);
  assert.equal(resolution.budget('adaptive', 2, .1, pixels), pixels);
  for (let i = 0; i < 120; i++) pixels = resolution.budget('adaptive', 3, .04, pixels);
  assert.equal(pixels, hd);
  for (let i = 0; i < 100; i++) pixels = resolution.budget('adaptive', 4, .01, pixels);
  assert.equal(pixels, hd);
  for (let i = 0; i < 200; i++) pixels = resolution.budget('adaptive', 5, .01, pixels);
  assert.ok(pixels > hd && pixels <= 2560 * 1440);
  assert.equal(resolution.budget('native', 6, .1, pixels), 3840 * 2160);
  for (let i = 0; i < 100; i++) pixels = resolution.budget('performance', 7, .04, pixels);
  assert.equal(pixels, 420_000);
});

test('FPS follows the rolling display interval, updates during play and resets after switching views', () => {
  const meter = new FrameMeter();
  for (let t = 0; t < 250; t += 10) assert.equal(meter.sample(t), undefined);
  assert.deepEqual(meter.sample(250), { fps: 100, p95: 10 });
  for (let t = 275; t < 1250; t += 25) meter.sample(t);
  assert.deepEqual(meter.sample(1250), { fps: 40, p95: 25 });
  assert.deepEqual(meter.sample(2500), { fps: 1, p95: 1250 });
  meter.reset();
  assert.equal(meter.sample(10000), undefined);
  assert.equal(meter.sample(10000), undefined);
  for (let t = 10010; t <= 10200; t += 10) meter.sample(t);
  assert.deepEqual(meter.sample(10250), { fps: 84, p95: 10 });
});
