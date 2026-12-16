import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PlayerClient } from '../src/net/player.ts';
import { Scavenger } from '../src/bots/policy.ts';

async function until(condition: () => boolean | Promise<boolean>, label: string, seconds = 20) {
  const start = Date.now();
  while (Date.now() < start + seconds * 1000) {
    if (await condition()) return;
    await wait(100);
  }
  throw Error('Timed out waiting for ' + label);
}

test('real cluster, concurrent players, loss of broker and referees', { timeout: 90000 }, async t => {
  const port = process.env.TEST_PORT ?? '3188';
  const origin = new URL('http://127.0.0.1:' + port);
  const server = spawn(process.execPath, ['src/server/start.ts'], {
    env: {
      ...process.env, PORT: port, HOST: '127.0.0.1', BOTS: '0',
      BUS_PORT: process.env.TEST_BUS_PORT ?? '15290'
    }
  });
  const log: string[] = [];
  let leader: number | undefined;
  const pids = new Map<string, number>();
  server.stdout.on('data', data => {
    const current = /Stream leader node([0-2])/.exec(data.toString());
    if (current) leader = Number(current[1]);
    for (const match of data.toString().matchAll(/(broker-\d|replica-\d) pid=(\d+)/g)) {
      pids.set(match[1], Number(match[2]));
    }
  });
  server.stderr.on('data', data => {
    log.push(data.toString());
    if (log.length > 20) log.shift();
  });
  const players = [new PlayerClient(origin, 'Sage', 'human'), new PlayerClient(origin, 'Fern', 'agent')];
  let verified = false;
  t.after(async () => {
    players.forEach(p => p.stop());
    if (server.exitCode === null) {
      const exited = once(server, 'exit');
      server.kill('SIGTERM');
      await exited;
    }
    if (!verified) console.error(log.join('').slice(-1500));
  });
  const stop = (role: string) => {
    assert(server.exitCode === null && pids.has(role));
    process.kill(pids.get(role)!, 'SIGTERM');
  };
  const health = async () => {
    const res = await fetch(new URL('/health', origin));
    return await res.json() as { ready: boolean; tick: number };
  };
  await until(async () => {
    if (server.exitCode !== null) throw Error('Server failed to start');
    return pids.size === 7 && (await health()).ready;
  }, 'signed frames');

  // A bad peer must not interrupt the stream or mutate game state.
  for (const invalid of ['{', 'x'.repeat(2049), JSON.stringify({ data: '{}', signature: 'forged' })]) {
    const socket = new WebSocket('ws://127.0.0.1:' + port + '/play');
    await once(socket, 'open');
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(3000) });
    socket.send(invalid);
    const [code] = await closed;
    assert([1006, 1008, 1009].includes(code));
  }
  const latencies: number[] = [];
  for (const client of players) {
    let policy: Scavenger;
    client.onObservation = obs => {
      policy ??= new Scavenger(client.terrain!);
      const action = policy.decide(obs.state, client.selfId);
      if (action) client.send(action);
    };
    client.onResult = () => latencies.push(client.latency);
    client.reconnect();
  }
  await until(() => players.every(p => p.state?.players.length === 2), 'both players');
  await until(() => players.every(p => p.state?.players.every(other => other.runs > 0)), 'two deliveries', 35);
  latencies.sort((a, b) => a - b);
  t.diagnostic('Two deliveries, ' + latencies.length + ' results, p95 ' +
    latencies[Math.floor(latencies.length * .95)] + ' ms to verified result');
  const tick = (await health()).tick;
  assert.notEqual(leader, undefined);
  const failed = Number(process.env.TEST_BROKER ?? leader);
  t.diagnostic('Initial stream leader ' + leader + ', stopping broker ' + failed);
  stop('broker-' + failed);
  stop('replica-' + failed);
  await until(async () => (await health()).tick >= tick + 20, 'progress after two failures', 20);
  assert(players.every(p => p.state && p.state.tick > tick && p.status === 'online'));
  stop('replica-3');
  await until(async () => !(await health()).ready, 'halted confirmation');
  const halted = (await health()).tick;
  await wait(700);
  assert.equal((await health()).tick, halted);
  verified = true;
  t.diagnostic('Advanced past ' + tick + ' with one broker and one referee gone. Halted at ' + halted);
});
