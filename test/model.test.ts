import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { ChatPlanner, ModelPlayer, type Planner } from '../src/bots/model.ts';
import { Scavenger, type Strategy } from '../src/bots/policy.ts';
import { genesis, step, terrain } from '../src/core/world.ts';

const strategy: Strategy = { priority: ['food', 'medkit', 'water'], pace: 'run' };
const situation = { health: 70, stamina: 80, supplies: [] };
function world() {
  const { state } = step(genesis(), [{ type: 'join', id: 'fern', name: 'SecretName', kind: 'agent' }]);
  state.loot = [
    { x: 0, z: -500, item: 'water', id: 'water1', availableAt: 0 },
    { x: 0, z: -1200, item: 'food', id: 'food1', availableAt: 0 }
  ];
  return state;
}

test('operator must configure a protected endpoint, remote plaintext and URL secrets are rejected', () => {
  assert.throws(() => new ChatPlanner({}));
  assert.throws(() => new ChatPlanner({
    LLM_URL: 'https://example.org/', LLM_MODEL: 'mock', LLM_MAX_TOKENS: '100000'
  }));
  for (const url of ['http://example.org/', 'https://a:b@example.org/', 'https://example.org/?secret=1', 'file:///tmp/test']) {
    assert.throws(() => new ChatPlanner({ LLM_URL: url, LLM_MODEL: 'local' }));
  }
});

test('the completion client accepts only bounded valid strategies and refuses redirects', async t => {
  let requests = 0;
  const server = createServer(async (req, res) => {
    requests++;
    let body = '';
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body);
    assert.equal(request.model, 'mock');
    assert.equal(request.max_tokens, 128);
    assert.equal(req.url, '/v1/chat/completions');
    assert.deepEqual(JSON.parse(request.messages[1].content), situation);
    if (requests === 2) return res.writeHead(307, { location: '/' }).end();
    if (requests === 3) return res.end(' '.repeat(20_000));
    if (requests === 4) return res.writeHead(429).end();
    const content = JSON.stringify(requests === 5 ? { ...strategy, priority: ['food', 'food', 'food'] } :
      requests === 6 ? { ...strategy, pace: 'teleport' } : strategy);
    const message = requests === 8 ? { reasoning_content: content } : { content };
    res.end(JSON.stringify({ choices: [{ message, finish_reason: requests === 7 ? 'length' : 'stop' }] }));
  });
  server.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const provider = new ChatPlanner({
    LLM_URL: 'http://127.0.0.1:' + address.port + '/v1/chat/completions', LLM_MODEL: 'mock'
  });
  assert.deepEqual(await provider.plan(situation), strategy);
  for (let i = 0; i < 7; i++) await assert.rejects(() => provider.plan(situation));
  assert.equal(requests, 8);
});

test('slow inference never blocks or repeats requests, active strategy changes targets and expires', async () => {
  const state = world();
  let release!: (strategy: Strategy) => void;
  const answer = new Promise<Strategy>(resolve => { release = resolve; });
  const logs: string[] = [];
  let calls = 0;
  const planner: Planner = {
    plan(data) {
      calls++;
      assert.deepEqual(Object.keys(data).sort(), ['health', 'stamina', 'supplies']);
      assert.ok(!JSON.stringify(data).includes('SecretName'));
      return answer;
    }
  };
  const agent = new ModelPlayer(new Scavenger(terrain), planner, message => logs.push(message));
  for (let i = 0; i < 10; i++) {
    state.tick++;
    assert.deepEqual(agent.decide(state, 'fern'), { type: 'take', target: 'water1' });
  }
  release(strategy);
  await setImmediate();
  assert.deepEqual(agent.decide(state, 'fern'), { type: 'take', target: 'food1' });
  assert.equal(calls, 1);
  assert.match(logs[0], /model plan/);
  state.tick += 501;
  assert.deepEqual(agent.decide(state, 'fern'), { type: 'take', target: 'water1' });
  assert.equal(calls, 1);
});

test('failed inference uses local policy without logging error details or issuing immediate retries', async () => {
  const state = world();
  const logs: string[] = [];
  let calls = 0;
  const agent = new ModelPlayer(new Scavenger(terrain),
    { async plan() { calls++; throw Error('private response'); } }, message => logs.push(message));
  agent.decide(state, 'fern');
  await setImmediate();
  state.tick++;
  assert.deepEqual(agent.decide(state, 'fern'), { type: 'take', target: 'water1' });
  assert.equal(calls, 1);
  assert.equal(logs.length, 1);
  assert.doesNotMatch(logs[0], /private response/);
});
