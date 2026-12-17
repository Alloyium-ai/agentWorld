import { createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { NatsConnection } from '@nats-io/transport-node';
import { VenueDirectory } from './venues.ts';
import { MarketBoard } from './pmfun.ts';
import { CoinfallFeed } from './coinfall.ts';
import { coinfall } from '../core/coinfall.ts';
import { civic } from '../core/civic.ts';
import { diff } from '../net/delta.ts';
import { lounge } from '../core/lounge.ts';
import { rules } from '../core/world.ts';
import { fingerprint, type Descriptor, type Frame, type Observation, type Vote } from '../net/protocol.ts';
import type { SavedWorld } from './saves.ts';
import { VoteReader, type FullVote, type VotePacket } from './votes.ts';
import { capacity, checkpointDigest, lease, readIntent } from './referee.ts';
import { bus, serverList, subjects } from './cluster.ts';

const files = new Map([
  ['/', ['public/index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['public/style.css', 'text/css']],
  ['/game.js', ['dist/game.js', 'text/javascript']],
  ['/api/input.schema.json', ['protocol/v1/input.schema.json', 'application/json']]
]);

// Group votes by exact signed bytes. Confirm at most one snapshot for each logical tick.
export class Collector {
  #keys;
  #manifest: string;
  #pending = new Map<string, Map<number, Vote>>();
  tick = 0;
  constructor(world: Descriptor, manifest: string) {
    this.#manifest = manifest;
    this.#keys = world.validators.map(raw => createPublicKey({
      format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(raw, 'base64').toString('base64url') }
    }));
  }

  collect(vote: FullVote, reader?: VoteReader): Frame | null {
    const { data, signature, index, snapshot } = vote;
    const key = this.#keys[index];
    if (!Number.isInteger(index) || !key || typeof data !== 'string' || data.length > 131072 ||
        !verify(null, Buffer.from(data), key, Buffer.from(signature, 'base64'))) return null;
    const obs: Observation = JSON.parse(data);
    if (obs.manifest !== this.#manifest || !Number.isSafeInteger(obs.state.tick)) return null;
    if (obs.saveDigest !== undefined && (!snapshot || checkpointDigest(snapshot) !== obs.saveDigest)) return null;
    if (obs.saveDigest === undefined && snapshot !== undefined) return null;
    reader?.accept(vote, obs.state.tick);
    if (obs.state.tick <= this.tick) return null;
    const group = this.#pending.get(data) ?? new Map<number, Vote>();
    group.set(index, { index, signature });
    this.#pending.set(data, group);
    if (this.#pending.size > 32) this.#pending.delete(this.#pending.keys().next().value!);
    if (group.size < 3) return null;
    this.tick = obs.state.tick;
    this.#pending.delete(data);
    return { type: 'frame', data, signatures: [...group.values()] };
  }
}

export async function serve(nc: NatsConnection, text: string, host: string, port: number,
                            save?: SavedWorld, onFailure?: () => void) {
  const world: Descriptor = JSON.parse(text);
  const manifest = await fingerprint(text);
  if ((world.version === '1.2') !== !!save || (save && save.manifest !== manifest)) {
    throw Error('Saved worlds require the local launcher and matching storage');
  }
  const collector = new Collector(world, manifest);
  collector.tick = save?.initial?.state.tick ?? 0;
  let confirmedTick = collector.tick;
  let failed = false;
  const channel = subjects(manifest);
  let confirmedAt = 0;
  let latest = '';
  let baseline = '';
  const streams = new WeakMap<WebSocket, number>();
  const markets = world.terrain.layout && new MarketBoard();
  const directory = markets && new VenueDirectory();
  const pulse = markets && new CoinfallFeed();
  const protocol = JSON.stringify({
    ...(pulse && { civic, restoration: {
      action:{type:'rebuild',site:'sw'},
      instructions:'Use the offered site at the Launch ring. Three wood turns ruins into a shared greenhouse. Grounded visitors inside it or in the Launch ring skip survival drain while it is active.',
      stage:'Garden when state.gardens[site] > tick. Otherwise phases[(floor(tick / phaseTicks) + lot.offset) % 4].'
    }, coinfall:{ ...coinfall, path:'/api/coinfall', access:'read-only',
      travel:{ type:'visit', destination:coinfall.id }, return:{ type:'visit', destination:'street' },
      mission:'Walk into all five rings on the ground. player.survey records permanent stamps.' } }),
    ...(directory && { venues: { path: '/api/markets', access: 'read-only', time: 'Unix seconds',
      polymarket: ['BTC 5m', 'BTC 15m', 'BTC 1h'], hyperliquid: ['BTC recurring 1d'] } }),
    ...(markets && { lounge, pmfun: { path: '/api/pmfun', location: 'market', chainId: 4663, access: 'read-only' } }),
    deltaSocket: '/play?stream=delta1',
    ...(world.terrain.layout && { map: world.world, harvesting: {
      ...world.terrain.layout.harvest, action: { type: 'take', target: 'log-pine0' },
      instructions: 'Use take on a log- tree within reach. Stand still until harvesting finishes. Depleted IDs in state.forest map to regrowth tick.'
    } }),
    version: world.version, profile: world.profile, descriptor: '/api/world',
    inputSchema: '/api/input.schema.json', webSocket: '/play', capacity, leaseTicks: lease, rules,
    objective: 'Cross supply crates on the ground or take nearby items. Deliver water, food and a medkit at the shelter. Consume items to heal.',
    coordinates: 'Integer mm. North is -Z, up is +Y. Move, jump or roll with integer axes in [-100,100].',
    documentation: 'https://github.com/Alloyium-ai/agentWorld/blob/main/protocol/v1/README.md'
  });
  const server = createServer((req, res) => {
    const path = req.url?.split('?')[0] ?? '';
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' wss: ws:; object-src 'none'; base-uri 'none'");
    if (pulse && path === '/api/coinfall' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      void pulse.load().then(data => res.end(JSON.stringify(data)), () => res.writeHead(503).end('{}'));
      return;
    }
    if (directory && path === '/api/markets' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      void directory.load().then(data => res.end(JSON.stringify(data)), () => res.writeHead(503).end('{}'));
      return;
    }
    if (markets && path === '/api/pmfun' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      void markets.load().then(board => res.end(JSON.stringify(board)), () => res.writeHead(503).end('{}'));
      return;
    }
    if (path === '/api/world' || path === '/api/protocol' || path === '/health') {
      res.setHeader('Content-Type', 'application/json');
      if (path === '/api/world') return res.end(text);
      if (path === '/api/protocol') return res.end(protocol);
      const ready = Date.now() - confirmedAt < 2500;
      return res.writeHead(ready ? 200 : 503).end(JSON.stringify({ ready, tick: confirmedTick, manifest }));
    }
    const file = save && path === '/api/input.schema.json'
      ? ['protocol/v1/input-1.2.schema.json', 'application/json'] : files.get(path);
    if (!file) return res.writeHead(404).end();
    try {
      const bytes = readFileSync(file[0]);
      res.writeHead(200, { 'Content-Type': file[1] }).end(bytes);
    } catch { res.writeHead(503).end('Run npm run build first'); }
  });
  const sockets = new WebSocketServer({
    server, path: '/play', maxPayload: 2048, perMessageDeflate: false,
    verifyClient: (info: { origin: string; req: import("node:http").IncomingMessage }) => {
      if (sockets.clients.size >= 64) return false;
      if (!info.origin) return true;
      try {
        const origin = new URL(info.origin);
        return ['https:', 'http:'].includes(origin.protocol) &&
          (origin.host === info.req.headers.host || origin.hostname === process.env.CODEX_PREVIEW_HOST);
      } catch { return false; }
    }
  });
  sockets.on('connection', (socket, req) => {
    const delta = new URLSearchParams(req.url?.split('?')[1]).get('stream') === 'delta1';
    let id: string | undefined;
    let tokens = 20;
    let last = Date.now();
    socket.on('error', () => socket.terminate());
    const ready = !!latest && last - confirmedAt < 1500;
    if (ready) socket.send(latest);
    if (delta) streams.set(socket, ready ? confirmedTick : -1);
    socket.on('message', (bytes, binary) => {
      const fail = (code: string) => {
        socket.send(JSON.stringify({ type: 'error', code }));
        socket.close(1008, code);
      };
      const now = Date.now();
      tokens = Math.min(20, tokens + (now - last) / 60);
      last = now;
      if (tokens < 1) return fail('rate_limit');
      tokens--;
      if (binary) return fail('malformed');
      try {
        const envelope = JSON.parse(bytes.toString());
        const req = readIntent(envelope, manifest, !!save);
        if (!req || (id && req.input.id !== id) || (!id && req.input.type !== 'join')) {
          return fail('invalid_intent');
        }
        id = req.input.id;
        nc.publish(channel.inputs, JSON.stringify({ data: envelope.data, signature: envelope.signature }));
      } catch { fail('malformed'); }
    });
  });

  const reader = new VoteReader(index => nc.publish(channel.votes + '.bootstrap.' + index));
  nc.subscribe(channel.votes, {
    callback: (error, msg) => {
      if (error || failed) return;
      let vote, frame;
      try {
        vote = reader.read(msg.json<VotePacket>());
        if (!vote) return;
        frame = collector.collect(vote, reader);
      } catch { return; } // Malformed vote.
      if (!frame) return;
      try {
        save?.commit(frame, vote.snapshot);
      } catch (cause) {
        failed = true;
        latest = '';
        confirmedAt = 0;
        console.error('Checkpoint failed, stopping confirmations', cause);
        for (const socket of sockets.clients) socket.terminate();
        onFailure?.();
        return;
      }
      const base = confirmedTick;
      const change = baseline && JSON.stringify({
        type: 'delta', base, tick: collector.tick, patch: diff(baseline, frame.data), signatures: frame.signatures
      });
      baseline = frame.data;
      confirmedTick = collector.tick;
      confirmedAt = Date.now();
      latest = JSON.stringify(frame);
      for (const socket of sockets.clients) {
        if (socket.bufferedAmount > 262144) socket.terminate();
        else if (socket.readyState === WebSocket.OPEN) {
          const sent = streams.get(socket);
          socket.send(change && sent === base ? change : latest);
          if (sent !== undefined) streams.set(socket, confirmedTick);
        }
      }
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });
  console.log('agentWorld listening on %s:%d • manifest %s', host, port, manifest);
  return server;
}

if (import.meta.main) {
  const nc = await bus(serverList());
  await serve(nc, readFileSync(process.argv[2], 'utf8'), process.env.HOST || '127.0.0.1', Number(process.env.PORT || 3000));
}
