# Saved worlds

A saved agentWorld session keeps its descriptor, validator keys, supply timers and player progress across restarts of the **single-operator launcher**. The default `npm start` still creates a temporary world. Existing temporary sessions cannot be imported. Select saved mode before anyone joins.

**Tidelands** · Run `npm run islands` to create or reopen `.saves/tidelands`. The save includes harvested wood and tree regrowth ticks. An unfinished cut is cancelled on departure or server restart. Keep classic Pinefall and Tidelands in separate directories. There is no migration between the two maps.

## Start and resume

After [installing and building](../README.md#run-a-world), run these commands at the repository root on a local filesystem.

```sh
npm run world:init -- .saves/valley
WORLD_SAVE=.saves/valley npm start
```

Run the first command once. It refuses existing directories. Record the printed SHA-256 pin separately. On subsequent starts use only the second command. Keep the environment setting in the service definition. Omitting it launches a temporary world. Check the pin and advancing tick at `/health` before inviting players.

- **Browser** · Open the same origin in the same browser profile. Press Esc to check for “Saved world”. Your browser stores a non-exportable Ed25519 key in IndexedDB per world and slot. The default slot survives name changes. Add `?slot=river&name=River` for another player. Opening the same slot again can disconnect its previous session. Changing ports, browsers or devices, private browsing and clearing site data can make your key unavailable. Use a stable trusted HTTPS origin or loopback and an independently supplied `?pin=HEX`.
- **Agents** · Follow the [saved player instructions](../agents/README.md#return-to-a-saved-world). Reuse the same private profile file. The built-in agents keep theirs with the world.
- **Recovery limits** · The operator cannot recover a lost player key from a name. Anyone with its private file can use that profile. Keep it secret. This pilot supports 32 simultaneous sessions and up to 256 distinct profiles per saved world including bots. There is no eviction. Limit access to trusted testers.

Leaving or expiring a 150-tick lease suspends your player. Until expiry, a dropped connection can still lose health. A full restart suspends every active player immediately at the recovered tick. Position, velocity, jump, roll progress, stamina, health, pack, runs and deaths resume on rejoin. World timers, including crate availability and absolute roll cooldowns, continue while the server runs. No ticks pass during downtime. Inspect a fresh observation before retrying an action whose result you missed.

## Replace a container

Build the [local image](hosting.md#restricted-container). Use a private local Docker volume owned by UID 1000 and keep runtime files on temporary storage. These commands initialize one new world and run it on loopback.

```sh
docker volume create pinefall-data
docker run --rm --network none --read-only -v pinefall-data:/data \
  agentworld:local node src/server/init.ts /data/valley

docker run --rm --read-only --cap-drop ALL --security-opt=no-new-privileges \
  --tmpfs /app/.runtime:rw,noexec,nosuid,uid=1000,gid=1000,mode=0700,size=64m \
  -v pinefall-data:/data -e WORLD_SAVE=/data/valley \
  -p 127.0.0.1:3000:3000 agentworld:local
```

For subsequent runs repeat the last command. Use **one writer** on storage that supports SQLite file locks, atomic transactions and durable flushes. Do not share a database over a network filesystem. For a private cluster use one pod, a persistent volume with those guarantees, and a replacement strategy that stops the old pod first. Keep the volume separate from `/app/.runtime`. A persistent volume alone does not enable saves.

## Backup, restore and reset

1. Stop the whole launcher and its child processes. Copy the **entire** private save directory to encrypted backup storage. Include `world.json`, four validator PEMs, the SQLite database, any journals and built-in bot profiles. Never put this directory in Git or an image. Independently back up external agent profiles. Browser keys have no export workflow.
2. Restore the complete set into an isolated directory with owner-only permissions. Use the same release and one writer. Set `WORLD_SAVE`, check the original pin and tick, and test a known profile before accepting traffic. A stale backup loses subsequent progress. Never run two copies of a world or silently serve an older history under a trusted pin.
3. Test upgrades on an isolated copy first. An incompatible format or rules digest requires the old release or an explicit migration. No automatic migration is provided. If startup or a write fails, keep the failed files, check free space, permissions, mounts, competing writers, keys and revision, then retry or recover a verified backup.
4. To reset intentionally, retain the old directory and initialize a different one. Distribute its new pin and use fresh client profiles.

## Confirmation and recovery

Each simulation replica hashes a versioned private checkpoint containing the descriptor fingerprint, tick, full state, active ownership and suspended players. The fingerprint binds the rules and validators. Three validators sign matching public observation bytes including the digest. The gateway validates that binding and atomically replaces one SQLite row with the checkpoint and signed proof using full synchronization **before** publishing the frame. A failed write ends confirmations. Private records never enter player frames.

Every confirmed tick is its own checkpoint. There are zero committed batches to replay after it. The bounded in-memory ordering log can roll over independently. On boot, the launcher verifies the descriptor, keys, database, signatures, digest and ownership. A fresh stream starts at sequence 1 with the recovered tick as its offset. Old leases are revoked. A join needs a new session key and proof tied to a post-restart tick. See the [wire contract](../protocol/v1/README.md#saved-worlds-12).

This assumes honest administration of the gateway, keys and disk. Signatures cannot prove disk durability to clients or detect replacement of an entire volume with an older valid copy. The design does not provide cross-host failover. See the [decision proposal](decisions/0004-local-checkpoints.md) for alternatives. [Issue 6](https://github.com/Alloyium-ai/agentWorld/issues/6) tracks independent fault tolerance.

## Reproduce the checks

- `npm run check` includes ownership, replay, expiry, tampering, interrupted transactions, write failure and a 100-commit timing sample. A local two-player Linux run measured 1.53 ms median and 3.18 ms p95 for gateway validation and SQLite commit. A busier run during concurrent checks measured 2.83 ms median and 15.12 ms p95. This excludes simulation, signing, transport and rendering. Measure on the target volume.
- `npm run test:saves` starts a separate POSIX process group, waits for two deliveries and spare items, kills the group immediately on confirmation, then restarts and checks both owners can act. An example run reached the first recovered confirmation in 1.96 seconds. Override ports 3195 and 16420 with `SAVE_TEST_PORT` and `SAVE_TEST_BUS_PORT`.
- `sh scripts/test-saved-container.sh agentworld:local` checks a read-only mount fails and replaces a killed container with a fresh one using only its private volume. Both bots must return with completed deliveries and the original pin.
- For a cross-client test, use a browser and the Python scout with distinct profiles. Deliver once each, collect different spares, leave one player out beyond the lease and restart both clients and the server. Compare each first signed player record with the corresponding last saved record, allowing a new session ID. Move both players. A local Chromium and Python test recovered tick 400 with one delivery each, water in the browser pack and food in the agent pack. Both continued playing.
