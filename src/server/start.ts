import { fork, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { getBinaryPath } from '@eplightning/nats-server';
import { bus, describe, provision } from './cluster.ts';
import { createValidator } from './configure.ts';
import type { SavedWorld } from './saves.ts';
import { serve } from './gateway.ts';
import { fingerprint } from '../net/protocol.ts';

// One-command, single-machine pilot. Each validator runs in its own process.
// For separate machines run the gateway and replicas against an operator-managed cluster.
mkdirSync('.runtime', { recursive: true });
const root = mkdtempSync(resolve('.runtime', 'pinefall-'));
const children: ChildProcess[] = [];
const port = Number(process.env.PORT || 3000);
const base = Number(process.env.BUS_PORT || 14220);
const servers = [0, 1, 2].map(i => '127.0.0.1:' + (base + i));
const auth = { NATS_USER: 'pilot', NATS_PASSWORD: randomBytes(24).toString('hex') };
const env = { ...process.env, ...auth, NATS_SERVERS: servers.join(',') };
let save: SavedWorld | undefined;
let stopping = false;
function shutdown(code: number) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
  setTimeout(() => {
    save?.close();
    rmSync(root, { recursive: true, force: true });
    process.exit(code);
  }, 600);
}
process.on('SIGTERM', () => shutdown(0));
process.on('SIGINT', () => shutdown(0));
function track(child: ChildProcess, role: string) {
  children.push(child);
  child.on('error', error => { console.error(role, error); shutdown(1); });
  console.log('%s pid=%d', role, child.pid);
  child.on('exit', (code, signal) => {
    if (!stopping) console.warn('%s stopped (%s)', role, signal ?? code);
  });
}

async function launch() {
  const dir = process.env.WORLD_SAVE;
  if (dir !== undefined) {
    if (!dir.trim()) throw Error('Set WORLD_SAVE to an initialized directory or unset it');
    const { SavedWorld } = await import('./saves.ts');
    save = await SavedWorld.open(dir);
    console.log('Recovered world at tick', save.initial?.state.tick ?? 0);
  }
  const binary = await getBinaryPath();
  const routes = servers.map((_, i) => 'nats://127.0.0.1:' + (base + 10 + i));
  for (let i = 0; i < 3; i++) {
    const path = resolve(root, 'server' + i + '.conf');
    writeFileSync(path, [
      'listen: "' + servers[i] + '"',
      'server_name: "node' + i + '"',
      'authorization { user: "' + auth.NATS_USER + '", password: "' + auth.NATS_PASSWORD + '" }',
      'jetstream { store_dir: ' + JSON.stringify(resolve(root, 'js' + i)) + ', max_memory_store: 64MB }',
      'cluster { name: "pinefall", listen: "127.0.0.1:' + (base + 10 + i) + '", routes: ' +
        JSON.stringify(routes.filter((_, n) => n !== i)) + ' }'
    ].join('\n'), { mode: 0o600 });
    const log = resolve(root, 'broker' + i + '.log');
    const broker = spawn(binary, ['-c', path, '-l', log], { stdio: ['ignore', 'ignore', 'inherit'] });
    track(broker, 'broker-' + i);
  }
  const text = save?.text ?? JSON.stringify(describe(
    Array.from({ length: 4 }, (_, i) => createValidator(resolve(root, i + '.pem'))), process.env.WORLD_MAP
  ));
  const snapshot = resolve(root, 'bootstrap.json');
  if (save) writeFileSync(snapshot, JSON.stringify(save.initial ?? null), { mode: 0o600 });
  const manifest = await fingerprint(text);
  const file = resolve(root, 'world.json');
  writeFileSync(file, text);
  Object.assign(process.env, auth);
  let connection;
  for (let attempt = 0; ; attempt++) {
    await wait(400);
    let nc;
    try {
      nc = await bus(servers);
      const leader = await provision(nc, manifest);
      console.log('Stream leader', leader);
      connection = nc;
      break;
    } catch (e) {
      if (nc) await nc.close();
      if (attempt >= 15 || children.some(c => c.exitCode !== null)) throw e;
    }
  }
  const host = process.env.HOST || (process.env.CODEX_PREVIEW_HOST ? '0.0.0.0' : '127.0.0.1');
  await serve(connection, text, host, port, save, () => shutdown(1));
  for (let i = 0; i < 4; i++) {
    track(fork('src/server/replica.ts', [file, resolve(dir ?? root, i + '.pem'), ...(save ? [snapshot] : [])], { env }), 'replica-' + i);
  }
  const destinations = JSON.parse(text).world === 'tidelands' ? ['pinefall','frost','sun','salt'] : [];
  const bots = Number(process.env.BOTS ?? 2);
  for (let i = 0; i < Math.min(12, bots); i++) {
    const name = ['Cedar', 'Flint', 'Ember', 'Reed'][i] ?? 'Scout' + i;
    const args = ['http://127.0.0.1:' + port, name, manifest];
    if (dir) args.push(resolve(dir, 'bot-' + i + '.profile'));
    const playerEnv = destinations.length ?
      { ...process.env, AGENT_ISLAND: destinations[i % destinations.length] } : process.env;
    track(fork('src/bots/run.ts', args, { env: playerEnv }), 'bot-' + i);
  }
}
launch().catch(error => { console.error(error); shutdown(1); });
