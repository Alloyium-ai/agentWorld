import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { checkMessage, checkTranscript, descriptor } from './contracts.mjs';

const examples = 'protocol/worlds/examples/';
const fixtures = 'protocol/v0/fixtures/';
const read = name => JSON.parse(readFileSync(fixtures + name + '.json'));
const hosted = descriptor(readFileSync(examples + 'hosted.json'));
const quorum = descriptor(readFileSync(examples + 'quorum.json'));

for (const name of readdirSync(fixtures).filter(name => name.endsWith('.json'))) {
  test('hosted transcript · ' + name, () => {
    checkTranscript(JSON.parse(readFileSync(fixtures + name)), hosted);
  });
}

test('two distinct players see the same shared changes', () => {
  const first = read('shared-world');
  const second = read('second-player');
  assert.notEqual(first[1].self, second[1].self);
  const snapshots = messages => messages.filter(m => m.type === 'observe');
  assert.deepEqual(snapshots(first), snapshots(second));
  assert.deepEqual(first.at(-1).players.map(p => p.ready), [true, true]);
});

test('a hosted exchange cannot represent a quorum world', () => {
  const messages = read('shared-world');
  assert.throws(() => checkTranscript(messages, quorum), /descriptor mismatch in profile/);
  messages[0].profile = 'quorum';
  assert.throws(() => checkMessage(messages[0]));
});

test('the pinned digest covers the exact bytes including whitespace', () => {
  const edited = descriptor(readFileSync(examples + 'hosted.json', 'utf8') + '\n');
  assert.throws(() => checkTranscript(read('shared-world'), edited), /mismatch in manifest/);
});

test('reject ambiguous validator sets and insecure remote gateways', () => {
  const world = JSON.parse(readFileSync(examples + 'quorum.json'));
  for (const override of [
    { validators: undefined }, { validators: world.validators.slice(0, 3) },
    { validators: Array(4).fill(world.validators[0]) }, { profile: 'hosted' },
    { gateways: ['ws://world.example.org/garden'] },
    { gateways: ['wss://example.org:99999/garden'] },
    { gateways: ['wss://example.org/garden?ticket=secret'] }
  ]) {
    assert.throws(() => descriptor(JSON.stringify({ ...world, ...override })));
  }
});

test('reject invalid versions, impersonation, malformed coordinates and hidden fields', () => {
  const [join, , observation, act] = read('shared-world');
  const [player] = observation.players;
  for (const invalid of [
    { ...join, version: '0.2' }, { ...join, ticket: 'short' },
    { ...act, self: 'p2' }, { ...act, action: 'setPosition' }, { ...act, value: 1 },
    { ...act, seq: Number.MAX_SAFE_INTEGER + 1 },
    { ...observation, players: [{ ...player, positionMm: [0, 1] }] },
    { ...observation, players: [{ ...player, positionMm: [0, 1, 0.1] }] },
    { ...observation, players: [{ ...player, privateKey: 'hidden' }] }
  ]) assert.throws(() => checkMessage(invalid));
});

for (const [reason, change] of [
  ['changed world', t => { t[1].world = 'other'; }],
  ['missing self', t => { t[2].players.shift(); }],
  ['duplicate player ID', t => { t[2].players[1].id = 'p1'; }],
  ['unexpected sequence', t => { t[3].seq++; }],
  ['received observation', t => { t[3].observedTick--; }],
  ['only one action', t => { t.splice(4, 0, t[3]); }],
  ['unmatched result', t => { t[4].seq++; }],
  ['incorrect freshness', t => { t[4].status = 'stale'; }],
  ['unexpected ready', t => { t[4].status = 'forbidden'; }],
  ['observation ticks', t => { t[5].tick = t[2].tick; }],
  ['incomplete transcript', t => { t.pop(); }]
]) {
  test('reject ' + reason, () => {
    const transcript = read('shared-world');
    change(transcript);
    assert.throws(() => checkTranscript(transcript), new RegExp(reason));
  });
}

test('exactly 50 ticks old is still fresh and a denial consumes the sequence number', () => {
  const messages = read('slow-client');
  messages[2].tick = messages[3].observedTick = 41;
  messages[4].status = 'forbidden';
  checkTranscript(messages);
  messages[4].status = 'stale';
  assert.throws(() => checkTranscript(messages), /freshness/);
});

test('invalid messages report the field for the correct message type', () => {
  assert.throws(() => checkMessage({ type: 'act' }), /required property 'seq'/);
  assert.throws(() => checkMessage({ type: 'unknown' }), /unknown message type/);
  const invalid = read('shared-world');
  delete invalid[2].players[0].positionMm;
  assert.throws(() => checkTranscript(invalid), /message 3 .*positionMm/);
});
