import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Ajv from 'ajv/dist/2020.js';

const ajv = new Ajv({ strict: true });
const readSchema = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const isWorld = ajv.compile(readSchema('../protocol/worlds/world.schema.json'));
ajv.addSchema(readSchema('../protocol/v0/message.schema.json'), 'message');
const isMessage = ajv.getSchema('message');
const byType = new Map(isMessage.schema.oneOf.map(({ $ref }) => {
  const branch = ajv.getSchema('message' + $ref);
  return [branch.schema.properties.type.const, branch];
}));

export function descriptor(bytes) {
  const world = JSON.parse(bytes);
  assert(isWorld(world), ajv.errorsText(isWorld.errors));
  for (const endpoint of world.gateways) {
    const url = new URL(endpoint);
    assert.equal(url.href, endpoint, 'use a canonical gateway URL');
    assert(url.hostname.split('.').every(label => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(label)),
      'invalid gateway hostname');
  }
  const manifest = createHash('sha256').update(bytes).digest('hex');
  return { world: world.world, profile: world.profile, manifest };
}

export function checkMessage(message) {
  if (isMessage(message)) return;
  // Report the relevant branch instead of diagnostics for unrelated message types.
  const branch = byType.get(message?.type);
  if (!branch) assert.fail('missing or unknown message type');
  branch(message);
  assert.fail(ajv.errorsText(branch.errors));
}

// One complete 0.1 example as seen by one client. No clock, sockets or simulation.
export function checkTranscript(messages, expected) {
  assert(Array.isArray(messages) && messages.length > 1, 'expected a join and a response');
  for (const [index, message] of messages.entries()) {
    try {
      checkMessage(message);
    } catch (error) {
      throw new Error('message ' + (index + 1) + ' — ' + error.message);
    }
  }

  const [join, welcome, ...events] = messages;
  assert.equal(join.type, 'join', 'first message must be join');
  for (const key of ['world', 'profile', 'manifest']) {
    if (expected) assert.equal(join[key], expected[key], 'descriptor mismatch in ' + key);
    if (welcome.type === 'welcome') assert.equal(welcome[key], join[key], 'welcome changed ' + key);
  }
  if (welcome.type === 'error') {
    assert.equal(events.length, 0, 'error ends a session');
    return;
  }
  assert.equal(welcome.type, 'welcome', 'expected welcome or error');

  let tick = -1;
  let seq = 1;
  let pending;
  let result;
  let ready = false;
  const seen = new Set();

  for (const [index, event] of events.entries()) {
    if (event.type === 'error') {
      assert.equal(index, events.length - 1, 'error ends a session');
      return;
    }
    if (result) assert.equal(event.type, 'observe', 'result requires a snapshot');
    switch (event.type) {
      case 'observe': {
        assert(event.tick > tick, 'observation ticks must increase');
        if (result) assert.equal(event.tick, result.tick, 'missing result tick');
        const players = new Map(event.players.map(player => [player.id, player]));
        assert.equal(players.size, event.players.length, 'duplicate player ID');
        assert(players.has(welcome.self), 'snapshot missing self');
        assert.equal(players.get(welcome.self).ready, ready, 'unexpected ready state');
        tick = event.tick;
        seen.add(tick);
        result = undefined;
        break;
      }
      case 'act':
        assert(!pending, 'only one action may be pending');
        assert.equal(event.seq, seq, 'unexpected sequence number');
        assert(seen.has(event.observedTick), 'action must reference a received observation');
        pending = event;
        break;
      case 'result': {
        assert(pending && event.seq === pending.seq, 'unmatched result');
        assert(event.tick > tick, 'result must follow the latest observation');
        const stale = event.tick - pending.observedTick > 50;
        assert.equal(event.status === 'stale', stale, 'incorrect freshness decision');
        if (event.status === 'applied') ready = pending.value;
        pending = undefined;
        seq++;
        result = event;
        break;
      }
      default:
        assert.fail('unexpected message after welcome');
    }
  }

  assert(tick >= 0 && !pending && !result, 'incomplete transcript');
}
