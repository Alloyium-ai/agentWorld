#!/bin/sh
# Exercise the production image with no external network, privileges or persistent files.
set -eu
container=$(docker run --detach --network none --read-only --cap-drop ALL \
  --security-opt=no-new-privileges --memory 1g --cpus 2 \
  --tmpfs /app/.runtime:rw,noexec,nosuid,uid=1000,gid=1000,mode=0700,size=64m \
  "${1:-agentworld:ci}")
cleanup() {
  if [ "$?" != 0 ]; then docker logs --tail 40 "$container"; fi
  docker stop --timeout 5 "$container" >/dev/null
  docker rm "$container" >/dev/null
}
trap cleanup EXIT

docker exec -i "$container" node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { FrameVerifier } from './src/net/protocol.ts';

assert.equal(process.getuid(), 1000);
const base = 'http://127.0.0.1:3000';
const limit = setTimeout(() => { console.error('Pilot timed out'); process.exit(1); }, 60000);
let ready;
while (!ready?.ok) {
  await sleep(250);
  ready = await fetch(base + '/health').catch(() => null);
}
const { manifest, tick } = await ready.json();
for (const path of ['/', '/style.css', '/game.js', '/api/input.schema.json', '/api/protocol']) {
  const response = await fetch(base + path);
  assert(response.ok && (await response.text()).length > 0, path);
}
const verifier = await FrameVerifier.open(await (await fetch(base + '/api/world')).text(), manifest);
const socket = new WebSocket('ws://127.0.0.1:3000/play');
socket.onmessage = async ({ data }) => {
  const view = await verifier.verify(JSON.parse(data));
  if (!view || view.state.tick <= tick) return;
  const agents = view.state.players.filter(p => p.kind === 'agent' && p.runs > 0);
  if (agents.length !== 2) return;
  console.log('Both agents delivered at or before verified tick', view.state.tick);
  socket.close();
  clearTimeout(limit);
};
JS
