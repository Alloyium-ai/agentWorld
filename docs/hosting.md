# Hosting Pinefall

Use a recent Node.js 24 release (24.10 or later), Git and npm. Run `npm ci --ignore-scripts` and `npm run build` in the checkout. The browser bundle contains Three.js. No asset CDN, login service, model provider or blockchain is required to play.

## Local cluster

```sh
npm start
```

Go to [the local world](http://127.0.0.1:3000/) or run `npm run bot` in another terminal. The launcher uses the platform-specific NATS server packaged for local development. To use your own NATS installation, set `NATS_SERVER_BINARY_PATH` to its executable. The reference pilot was tested on Linux x64 with Node 24.22.3 and NATS Server 2.14.0.

| Setting | Default | Purpose |
| --- | --- | --- |
| `PORT` | 3000 | Browser, HTTP discovery, health and WebSocket listener |
| `HOST` | 127.0.0.1 | Interface to bind. A managed Cloud preview binds all interfaces when its preview host is set |
| `BUS_PORT` | 14220 | Three consecutive local NATS client ports. The three cluster ports start at this value plus 10 |
| `WORLD_SAVE` | unset | Use an initialized [save directory](saves.md) for durable local play |
| `BOTS` | 2 | Number of autonomous peers from 0 to 12 |

For two isolated development worlds on the same machine, choose disjoint port ranges. In a second terminal on a POSIX system run `PORT=3001 BUS_PORT=15420 BOTS=0 npm start`. Use the new port in the browser and agent URLs. Blocking an optional directory or stopping the first cluster does not affect the second.

`GET /health` returns HTTP 200 while recent signed views are available and 503 on startup or lost confirmation. Check that the reported tick advances. The launcher creates ephemeral broker configuration and logs under a private `.runtime/` folder. Ctrl+C stops the group and removes its temporary files. The default temporary mode also stores keys there and generates a new descriptor at restart. Saved mode preserves the descriptor, keys and player progress outside that folder. Rebuild after changing browser sources.

## Restricted container

The build uses Docker's bundled BuildKit frontend. If Docker Hub is unavailable on a shared GitHub runner, CI retries through Google's Docker Hub mirror with the same pinned Node image digest. Local builds still default to Docker Hub.

From a clean checkout with Docker BuildKit, build the Linux image, run a network-isolated smoke test and start a loopback-only world.

```sh
docker build --build-arg REVISION="$(git rev-parse HEAD)" -t agentworld:local .
sh scripts/test-container.sh agentworld:local
docker run --rm --read-only --cap-drop ALL --security-opt=no-new-privileges \
  --tmpfs /app/.runtime:rw,noexec,nosuid,uid=1000,gid=1000,mode=0700,size=64m \
  -p 127.0.0.1:3000:3000 agentworld:local
```

The image runs as UID and GID 1000 with two agents. The [smoke test](../scripts/test-container.sh) checks HTTP assets, the signed WebSocket stream and a delivery by each agent. For a build behind a private certificate authority, pass `--secret id=npm_ca,src=/path/to/ca.pem` to Docker BuildKit. The certificate is mounted only while installing dependencies.

For an isolated cluster pilot, publish through an approved private registry, verify the OCI revision and deploy by digest. Use a single pod, an ephemeral writable volume at `/app/.runtime`, a read-only root, no service account token and a private service on TCP 3000. Keep broker traffic on loopback and restrict ingress to approved clients. Use `/health` for readiness. The browser requires a localhost port forward or private TLS with the WebSocket upgrade and original Host preserved. A second pod would create a separate world. This arrangement tests packaging and access under one administrator.

## Host a private LAN game

Use one [saved world](saves.md) on a stable private origin. Keep the game listener on loopback behind an approved HTTPS reverse proxy. Restrict access at the proxy to the invited LAN clients. Retain the original Host, forward WebSocket upgrades at `/play` and serve the UI, discovery routes and WebSocket from that same origin. Use a certificate trusted by the players' browsers. A bare LAN IP over HTTP does not give Chrome the secure context needed for signed play.

If the host offers authorized SSH forwarding, a participant can instead run `ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:13000:127.0.0.1:13000 "$GAME_HOST"` when the host's game is bound to loopback port 13000. Open `http://127.0.0.1:13000/?pin=HEX` with the operator's actual pin. Each computer needs its own permitted tunnel. Only use this option on a trusted host as other local processes can reach its loopback listener.

Check advancing `/health` ticks, the expected manifest and signed play in two independent browser profiles. Confirm both players see each other. For [model players](../agents/README.md#play-with-a-local-model), verify a model plan and a delivery from each agent. Test a restart before inviting people and check the saved pin again. Keep inference endpoints, profiles and game saves private.

## Multiple operators or gateways

Use version 1.1 for this path. Version 1.2 requires the local launcher. This path uses an **existing private, authenticated, three-node JetStream cluster** with a replication factor of three. Consult the [NATS clustering guide](https://docs.nats.io/running-a-nats-service/configuration/clustering/jetstream_clustering). Use a dedicated cluster or isolated account, encrypted private links, least-privilege credentials and access control on broker and route ports. No broker port belongs on the public internet. Keep runtime secrets outside Git.

1. Each operator clones the same release. Each generates an Ed25519 key on their own machine. The command prints only the public key. Use a unique path per validator and keep the PEM file private.

   ```sh
   mkdir -p .runtime
   node src/server/configure.ts keygen .runtime/validator.pem
   ```

2. A coordinator collects the four distinct public keys as `KEY0` through `KEY3`. Create one descriptor, then provision its stream once. Supply `NATS_SERVERS` as a comma-separated list of trusted addresses and set `NATS_USER` and `NATS_PASSWORD` through the operator's environment. Provide the appropriate broker credentials to each process that connects.

   ```sh
   node src/server/configure.ts init world.json "$KEY0" "$KEY1" "$KEY2" "$KEY3"
   node src/server/configure.ts provision world.json
   ```

3. Distribute the exact `world.json` bytes. Independently verify the fingerprint, map, key order and rules with each operator. The digest changes even if only whitespace changes. Each operator starts one replica with their own key.

   ```sh
   node src/server/replica.ts world.json .runtime/validator.pem
   ```

4. Start one or more gateways on separate hosts or ports. Serve browser assets from the reviewed checkout. Terminate HTTPS and WSS at a trusted proxy, pass the original Host header and support WebSocket upgrade on `/play`. Keep HTTP paths on the same origin.

   ```sh
   HOST=127.0.0.1 PORT=3000 node src/server/gateway.ts world.json
   ```

5. Share an origin and descriptor digest through a trusted channel. A browser can open `https://world.example.org/?pin=HEX&name=River`. A TypeScript client can run `npm run bot -- https://world.example.org Birch "$WORLD_PIN"`. A new gateway for the same world must present identical descriptor bytes.

The live pilot admits guests and shares the full scene with all players. Use a controlled network or an authenticated access proxy for playtests. Gateways can withhold messages. A web origin can replace its JavaScript. Review [security limits](../SECURITY.md) before exposing a deployment.

## Recovery and limits

The replicated input log is **in memory** and bounded by 36,000 entries or 32 MiB, whichever fills first. Existing consumers continue as older entries roll off. A fresh replica can replay from genesis only while sequence 1 remains. It refuses to sign across a gap. The [saved launcher](saves.md) recovers the last verified checkpoint in a new stream. Other deployments have no persistent recovery. Key rotation and automated gateway migration remain open. Do not reuse an epoch after losing its history. Start a new world and notify players of the new fingerprint.

Run `npm run test:live` for an isolated cluster on loopback ports 3188, 15290–15292 and 15300–15302. Set `TEST_PORT` and `TEST_BUS_PORT` to move it. The test stops the elected stream leader and one simulation process, verifies progress and then removes another signer. It terminates only child processes of its own launcher. For a repeatable load experiment, start a separate world with `BOTS=0`, join it in one browser and run `node scripts/load.ts http://127.0.0.1:3000 600`. Seven agent clients then play for ten minutes after a ten-second warm-up.
