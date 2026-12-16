import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { Scavenger } from '../src/bots/policy.ts';
import { fileProfile } from '../src/bots/profile.ts';
import type { Player, State } from '../src/core/types.ts';
import { PlayerClient } from '../src/net/player.ts';
import { initialize, SavedWorld } from '../src/server/saves.ts';

async function until(predicate: () => boolean | Promise<boolean>, label: string) {
  for (let i = 0; i < 600; i++) {
    if (await predicate()) return;
    await wait(50);
  }
  throw Error('Timed out waiting for ' + label);
}

test('a confirmed pickup and deliveries survive simultaneous loss of every process', {
  timeout: 90000, skip: process.platform === 'win32' && 'Requires POSIX process groups'
}, async t => {
  const root = mkdtempSync(join(tmpdir(), 'pinefall-live-'));
  const dir = join(root, 'world');
  const port = process.env.SAVE_TEST_PORT ?? '3195';
  const origin = new URL('http://127.0.0.1:' + port);
  const clients: PlayerClient[] = [];
  let server: ChildProcess | undefined;
  t.after(async () => {
    for (const c of clients) c.stop();
    if (server?.pid && server.exitCode === null && server.signalCode === null) {
      const done = once(server, 'exit');
      server.kill('SIGTERM');
      await done;
    }
    rmSync(root, { recursive: true, force: true });
  });
  for (const path of ['src', 'protocol']) symlinkSync(resolve(path), join(root, path), 'dir');
  const pin = await initialize(dir);
  async function launch() {
    const start = performance.now();
    server = spawn(process.execPath, ['src/server/start.ts'], {
      detached: true, cwd: root, stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, WORLD_SAVE: dir, HOST: '127.0.0.1', BOTS: '0', PORT: port,
        BUS_PORT: process.env.SAVE_TEST_BUS_PORT ?? '16420' }
    });
    await until(async () => {
      if (server!.exitCode !== null) throw Error('Launcher exited early');
      const health = await fetch(new URL('/health', origin)).catch(() => null);
      if (!health?.ok) return false;
      const data = await health.json() as { manifest: string; tick: number };
      assert.equal(data.manifest, pin);
      t.diagnostic('Ready at tick ' + data.tick + ' after ' + Math.round(performance.now() - start) + ' ms');
      return true;
    }, 'durable confirmation');
  }
  function connect(name: string, kind: Player['kind']) {
    const client = new PlayerClient(origin, name, kind, pin,
      manifest => fileProfile(join(root, name + '.profile'), manifest));
    clients.push(client);
    return client;
  }

  await launch();
  const players = [connect('Aspen', 'human'), connect('Birch', 'agent')];
  let confirmed: State | undefined;
  let crashed: Promise<unknown> | undefined;
  const finished = (p: Player) => p.runs === 1 && Object.values(p.pack).some(n => n > 0);
  for (const c of players) {
    let policy: Scavenger;
    c.onObservation = ({ state }) => {
      if (crashed) return;
      if (state.players.length === 2 && state.players.every(finished)) {
        // Kill only this test's detached group in the first callback seeing the last pickup.
        confirmed = state;
        crashed = once(server!, 'exit');
        process.kill(-server!.pid!, 'SIGKILL');
        return;
      }
      const me = state.players.find(p => p.id === c.selfId)!;
      if (finished(me)) return;
      policy ??= new Scavenger(c.terrain!);
      const move = policy.decide(state, c.selfId);
      if (move) c.send(move);
    };
    c.reconnect();
  }
  await until(() => !!crashed, 'two deliveries and spare pickups');
  await crashed;
  players.forEach(c => c.stop());
  const save = await SavedWorld.open(dir);
  const checkpoint = save.initial!.state;
  save.close();
  assert.ok(checkpoint.tick >= confirmed!.tick);
  assert.deepEqual(checkpoint.loot, confirmed!.loot);
  for (const before of confirmed!.players) {
    const recovered = checkpoint.players.find(p => p.id === before.id)!;
    assert.equal(recovered.runs, 1);
    assert.deepEqual(recovered.pack, before.pack);
  }

  await launch();
  const resumed: Player[] = [];
  const moved = new Set<string>();
  for (const original of checkpoint.players) {
    const c = connect(original.name, original.kind);
    let first = true;
    c.onObservation = ({ state }) => {
      if (first) {
        first = false;
        resumed.push(state.players.find(p => p.id === c.selfId)!);
        c.send({ type: 'move', dx: 0, dz: 100 });
      }
    };
    c.onResult = result => { if (result.status === 'applied') moved.add(original.name); };
    c.reconnect();
  }
  await until(() => moved.size === 2, 'a new action from each resumed client');
  for (const p of resumed) {
    const original = checkpoint.players.find(old => old.name === p.name)!;
    assert.notEqual(p.id, original.id);
    assert.deepEqual(p, { ...original, id: p.id });
  }
})
