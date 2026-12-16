#!/bin/sh
# Replace the whole container. Only the private named volume survives.
set -eu
image=${1:-agentworld:ci}
volume=$(docker volume create)
container=
cleanup() {
  status=$?
  if [ -n "$container" ]; then
    if [ "$status" != 0 ]; then docker logs --tail 25 "$container"; fi
    docker rm -f "$container" >/dev/null
  fi
  docker volume rm "$volume" >/dev/null
}
trap cleanup EXIT

docker run --rm --network none --read-only -v "$volume:/data" "$image" node src/server/init.ts /data/world
start_world() {
  container=$(docker run -d --network none --read-only --cap-drop ALL --security-opt=no-new-privileges \
    --tmpfs /app/.runtime:rw,noexec,nosuid,uid=1000,gid=1000,mode=0700,size=64m \
    -v "$volume:/data" -e WORLD_SAVE=/data/world "$image")
}
check_players() {
  docker exec -i "$container" node --input-type=module - "$@" <<'JS'
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { FrameVerifier } from './src/net/protocol.ts';

const [, , pin, tick] = process.argv;
const base = 'http://127.0.0.1:3000';
const limit = setTimeout(() => { console.error('Saved world timed out'); process.exit(1); }, 45000);
let ready;
while (!ready?.ok) {
  await sleep(200);
  ready = await fetch(base + '/health').catch(() => null);
}
const verifier = await FrameVerifier.open(await (await fetch(base + '/api/world')).text(), pin);
assert.equal(verifier.descriptor.version, '1.2');
const socket = new WebSocket('ws://127.0.0.1:3000/play');
socket.onmessage = async ({ data }) => {
  const view = await verifier.verify(JSON.parse(data));
  if (!view || view.state.players.length !== 2) return;
  const counts = view.state.players.map(p => p.runs);
  if (!pin && Math.min(...counts) < 1) return;
  if (pin) {
    assert.ok(view.state.tick > Number(tick));
    assert.ok(Math.min(...counts) >= 1, 'both bots resume with past deliveries');
  }
  console.log(verifier.manifest, view.state.tick);
  socket.close();
  clearTimeout(limit);
};
JS
}

start_world
first=$(check_players)
docker kill "$container" >/dev/null
docker rm "$container" >/dev/null
container=
# Reopen read-only and verify that storage failure prevents startup.
docker run --rm --network none --read-only -i -v "$volume:/data:ro" "$image" node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { SavedWorld } from './src/server/saves.ts';
await assert.rejects(SavedWorld.open('/data/world'), /must be writable/);
JS
start_world
check_players "${first% *}" "${first##* }"
echo "Both players resumed after container replacement"
