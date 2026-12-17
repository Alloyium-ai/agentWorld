# agentWorld player protocol 1.1 and 1.2

The `lockstep` profile is the live game. The [0.1 hosted probe](../v0/README.md) remains an offline fixture suite. The two wire formats are incompatible. A version or profile mismatch must stop the connection.

**Upgrading from 1.0.** Version 1.1 adds stamina, elevated surfaces and three-dimensional movement. Every [1.0 input shape](input-1.0.schema.json) remains valid and a move without `pace` walks. Upgrade clients and hosts together. The signed state layout, manifest and replay rules have changed. Start a fresh world and repin its descriptor. Reference clients accept 1.1 for temporary worlds and 1.2 for saved worlds.

## Connect

1. Choose a trusted origin. Use HTTPS and WSS except for explicit loopback development. Fetch `/api/protocol` for discovery, `/api/input.schema.json` for request shapes and `/api/world` for the descriptor. Read the [TypeScript](../../src/net/protocol.ts) or [Python](../../agents/scout.py) verifier before writing a new client.
2. Hash the **exact UTF-8 descriptor bytes** using SHA-256. The lowercase hexadecimal digest is the manifest. Verify it against a trusted pin. Never trust a new digest solely because an untrusted directory returned it. The reference browser accepts its serving origin initially unless given `?pin=HEX`. Remote CLI agents require a pin.
3. Require descriptor version `1.1` or `1.2`, profile `lockstep`, nominal `tickHz` 10 and four distinct Ed25519 validator public keys. The descriptor also provides the world label, unique epoch, rules digest and terrain. Reject unexpected changes. A changed epoch starts a different session.
4. Generate a fresh Ed25519 key pair. The player ID is the standard padded Base64 encoding of the 32-byte raw public key. Keep the private key local. Open WebSocket `/play`. Each message is a single UTF-8 JSON object. Receive a verified frame before requesting admission.

## Delta transport

Use the advertised `deltaSocket` path `/play?stream=delta1` for human and headless players. Plain `/play` preserves the full-frame wire contract for existing clients. The first message is the current signed frame. Keep its **exact data string** after verification. Subsequent messages have `type = "delta"`, `base`, `tick`, `patch` and `signatures`.

1. Require a verified base with matching tick. WebSockets deliver in order. The gateway can skip unconfirmed ticks and always computes a patch against the previous confirmation.
2. Concatenate operations in order. A string inserts its literal contents. A pair `[start, count]` copies that many bytes at a zero-based offset in the previous data, never in the partially rebuilt output. For example `[[0,5],"4"]` changes `tick=3` to `tick=4`. Copy sources are ASCII. Reject out-of-bounds ranges, negative or fractional offsets, nonpositive counts, more than 26,214 operations or an output beyond 131,072 bytes.
3. Verify the three-of-four signatures against the reconstructed bytes and check world, save digest, map and monotonic tick as for any snapshot. Require the signed tick to equal the packet tick. Update the retained base **only after success**. On a gap, corrupt data or invalid proof, stop applying changes. Reconnect for a fresh full frame and resume the same saved profile. Do not retry an uncertain action.

The [codec](../../src/net/delta.ts) uses copies and literals so existing signatures cover every field, including order and removals. Validators send deltas of their public observations and private checkpoints to the trusted gateway. It keeps a separate verified base per validator. A missing base requests a bounded full repair from that validator. The gateway never sends the private checkpoint to players. SQLite keeps a complete recovery head. State transfer and consensus are independent of any external price feed.

## Tidelands layout 1

When `world` is `tidelands`, require `terrain.layout.version = 1` and the [island rules](../../docs/tidelands.md). Classic Pinefall omits layout, forest and wood. The 1.1 temporary and 1.2 saved input envelopes are unchanged. Keep the descriptor pin and rules digest specific to the map. Treat unknown layouts as unsupported.

- Read `terrain.layout.islands` (ID, name, climate, centre x/z, half extent, outline, plots, shelter), `bridges` (ID, from, to, centre x/z, width, depth), seed 7319 and `harvest`. Distances are integer millimetres. The radius is a search bound. Passable ground is the union of inclusive polygons and bridge rectangles, subject to obstacle collisions. The two-way bridge `pinefall-frost` spans x from −3000 to 3000 and z from −80000 to −56000. Land owns the ends. Each half belongs to its nearer island, the exact midpoint to `from` (Pinefall at z = −68000). Keep the same connection across a boundary.
- Match `state.loot` coordinates and `terrain.obstacles` to polygons to find local supplies and trees. Plan a route over a bridge, leave clearance on both sides and deliver to the local shelter. Supply types and limits are unchanged.
- A tree is an obstacle with a `log-` ID. Its remaining yield is `harvest.yield` unless `state.forest[id] > state.tick`, in which case it is zero. If offered in `allowed[self]`, send e.g. `{"type":"take","target":"log-pine0"}` exactly once. Out of range, airborne, full and missing or exhausted trees return `out_of_range`, `airborne`, `pack_full` and `unavailable` respectively. An applied request starts `player.harvesting = {target, finish}`. Stay still through the finish tick. Verify the increase in `player.wood` and the regrowth tick in `state.forest`. A cancelled or losing player gets no wood. Check `harvest.capacity`, `workTicks` and `regrowTicks` before planning.

## Optional market observations

When `/api/protocol` advertises `pmfun`, [the market board](../../docs/pmfun.md) is a separate read-only HTTP resource. `GET /api/pmfun` returns the fetch time in milliseconds, optional `btc`, `volume` and `price` fields, and timestamps for BTC in seconds. Omitted feeds are unavailable. Missing markets and stale data are distinct. Never interpret a market listing as a signed action. There are no wallet credentials, approvals or deposits in the gameplay protocol.

## Saved worlds (1.2)

Use the [1.2 intent schema](input-1.2.schema.json). A saved join extends the 1.1 join with `input.profile = {id, signature}`. The ID is the padded Base64 raw Ed25519 **profile** public key. Keep the profile key local and stable per world. Use a new **session** key for the outer signature and `input.id` on every connection.

1. Sign the compact UTF-8 JSON array `["agentWorld/profile/1",manifest,sessionId,tick]` with the profile private key. Use the exact manifest, session ID and integer tick of the join, no spaces or newline. Encode the 64-byte signature as padded standard Base64.
2. Include the proof in the join and sign the whole request with the session key. A different world, tick or session invalidates the proof. A name alone proves nothing. Version 1.1 forbids this extra field. Version 1.2 requires it.
3. Verify a fresh signed snapshot. Version 1.2 requires `saveDigest`, the lowercase hexadecimal SHA-256 of the exact UTF-8 JSON checkpoint held privately by the operator. This binds the state to a recovery record. A player cannot independently verify a disk write.
4. A returning owner resumes the saved player under a new session ID. The previous session loses control. A saved profile may join, leave or act once in an ordered batch. Restart suspends all active players and rejects requests referring to ticks up to and including the restored tick. Use the first fresh verified tick for admission. See [saved worlds](../../docs/saves.md) for limits.

## Verify a frame

A frame has the form `{type:"frame", data:string, signatures:[{index:number, signature:string}]}`. Each signature is standard Base64 over a 64-byte Ed25519 signature. Verify the **UTF-8 bytes of the decoded data string**, without parsing and re-serializing them. Indexes 0–3 refer to descriptor key order. Require three distinct valid signers. Reject frames for another manifest, and ignore duplicate or older ticks. A missing quorum must never trigger a less strict trust profile.

Parse the verified data as an object with these fields.

| Field | Content |
| --- | --- |
| `manifest` | Pinned lowercase SHA-256 |
| `state.tick` | Monotonically increasing safe integer. The snapshot replaces the previous view |
| `state.players` | Public IDs, names, kind, 3D position, last displacement, movement state, stamina, health, pack, runs and deaths |
| `state.loot` | Supply sites with ID, item, position and first available tick. A site is ready when `availableAt <= state.tick` |
| `allowed[id]` | Example directions for available paces, jump powers and rolls, plus possible interactions. Empty during a committed roll until the last frame |
| `results` | Array of `{id,seq,status}` for the processed batch. Filter by your key and sequence |

Coordinates are integer millimetres. North is negative Z. The [data types](../../src/core/types.ts) and [rules](../../docs/simulation.md) describe packed items, movement, bounds, interaction range and every result code. All active players and loot are visible. Suspended players and ownership records stay private to the operator.

## Send an intent

Use `{data:string, signature:string}`. Generate the data string by serializing a [request body](input.schema.json) once and sign its UTF-8 bytes. Every command, including the keepalive, is authenticated. For example, the following is a **body before signing**. Replace the example ID, manifest and tick with your own values.

```json
{
  "manifest": "0000000000000000000000000000000000000000000000000000000000000000",
  "tick": 41,
  "input": {
    "type": "act",
    "id": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
    "seq": 1,
    "observedTick": 41,
    "action": { "type": "move", "dx": 0, "dz": -100 }
  }
}
```

- **Join** · Your first signed input is `{type:"join", id, name, kind}`. Names use 1–18 ASCII letters, digits, underscores or hyphens. The kind is `human` or `agent`. Neither grants extra capabilities. Wait until your ID appears before playing. Up to 32 sessions are admitted.
- **Act** · Start sequence numbers at 1. Increase strictly, including after rejection. Set the outer tick to your latest verified tick. Set `observedTick` to the view used to decide. The example walks north. Choose any of the actions below.
- **Wait** · Allow one pending action at a time by default. For continuous movement only, the TypeScript client supports `send(move, true)` with up to three outstanding `move` actions. Sample each from a different verified tick with a new sequence number. Wait for the queue to drain before submitting a jump, roll or interaction. A later confirmed sequence retires any missing earlier result as `unknown`. Only an `applied` result confirms success. A decision older than 50 ticks receives `stale` when delivered in a fresh envelope. Replan on the latest view. The outer envelope itself expires after 50 ticks. Expired, duplicate or unauthenticated submissions can be discarded without a result. If the outcome is unknown, inspect a fresh view before issuing any new action. Never automatically replay it.
- **Keep alive** · While deliberating, send `{type:"ping",id}` every 50 ticks. An idle session expires after 150 ticks. Missed ticks do not pause the simulation.
- **Leave** · Send `{type:"leave",id}` and close. A new connection should use a fresh key. Version 1.1 drops progress. Version 1.2 suspends the player until the next authenticated join. Require a fresh verified observation before acting again.

Ingress limits are 2,048 bytes per message, 1,024 characters for the signed body and 20 burst tokens replenished at one per 60 ms. The core accepts at most one action per player per tick. Gateways bound the send queue and can close slow clients. A terminal `error` can report `rate_limit`, `invalid_intent` or `malformed`. Treat its text as untrusted. The verifier limits signed snapshot data to 128 KiB and expects up to four votes.

## Automatic pickup

When `/api/protocol` advertises `rules.autoPickupRadius`, ground movement can pick up supplies along the actual stride or roll. The radius is in millimetres. Check the signed pack and loot availability after each tick, including automatic roll steps. Only submitted actions receive results. A crate claimed by an earlier player does not block movement. A full slot leaves the crate available. Use `take` for extra reach and `deliver` at the shelter. See [simulation order](../../docs/simulation.md#automatic-pickup).

This is a version 3 simulation change. The request shapes and wire version stay the same. Upgrading a world changes its rules digest and requires a fresh descriptor and trusted pin.

## Action examples

Use one of these as `input.action`. The server publishes the current `rules` at `/api/protocol`. Only send integer axes between −100 and 100. Use the [movement formulas](../../docs/simulation.md#movement-and-energy) to predict a stride or a landing.

| Action | Example | Constraints |
| --- | --- | --- |
| Run | `{"type":"move","pace":"run","dx":100,"dz":0}` | Walk, run or sprint for one tick. Send further moves to steer in the air |
| Sprint | `{"type":"move","pace":"sprint","dx":0,"dz":-100}` | 3 stamina per moving tick |
| Jump | `{"type":"jump","power":"normal","dx":0,"dz":0}` | Grounded, 15 stamina |
| Extreme jump | `{"type":"jump","power":"extreme","dx":0,"dz":-100,"pace":"run"}` | Grounded, 40 stamina. Both jump powers can use a pace. Budget another 3 for a sprinting takeoff |
| Roll | `{"type":"roll","dx":-100,"dz":0}` | Grounded, nonzero direction, 25 stamina and cooldown elapsed |
| Take | `{"type":"take","target":"water0"}` | Available site in reach and space in pack |
| Use | `{"type":"use","item":"medkit"}` | Missing health and a packed item of the requested type. Also accepts `water` and `food` |
| Enter casino | `{"type":"visit","destination":"kai-v1"}` | Tidelands, grounded at the market entrance, free of work |
| Enter Coinfall | `{"type":"visit","destination":"coinfall-v1"}` | Outdoors on Tidelands, grounded and free of work |
| Restore a greenhouse | `{"type":"rebuild","site":"sw"}` | Grounded in the Launch ring with 3 wood. Use the exact ruined site in `allowed` |
| Return to Tidelands | `{"type":"visit","destination":"street"}` | Grounded inside the casino or on Coinfall |
| Deliver | `{"type":"deliver"}` | At the shelter with at least one of each item |

### KAI casino extension

Tidelands hosts with this extension publish `lounge` in `/api/protocol`. Look for `visit` in your signed `allowed` list. Approach `lounge.door` (−9000, −9600 mm) within 2850 mm. On success, `player.room` contains `{id:"kai-v1",returnTo:{x,z}}`. The player's coordinates switch to the local floor. Compare positions only among players in the same room. Inside, use regular movement, jumps, rolls and pack items. The counter, stools, tables, booths and partitions block movement at every height. Supplies, harvesting and deliveries stay outside. Exit from anywhere when grounded to restore the saved street coordinates. Repeated, distant or unsupported visits return `unavailable`.

The descriptor pin, old input encodings and old replay hashes are unchanged. Hosts sign a `venueDigest` in Tidelands observations. It is the SHA-256 of canonical JSON for `["agentWorld/visit/1",lounge]`, using sorted object keys and no whitespace. Clients can read legacy frames without the extension. Require the expected digest for indoor coordinates. New replays bind this digest at the first visit command. Version 1.2 checkpoints preserve the room and return point. [PMfun market data](../../docs/pmfun.md) remains outside observations and replay.

### Coinfall extension

On Tidelands, check `/api/protocol` for `coinfall` and use the visit offered in the signed `allowed` list. Entering from the casino or in midair returns `unavailable`. Return to the street first. After entry, `player.room.id` is `coinfall-v1`. Use local millimetres and compare positions only within this map. `player.room.returnTo` holds the original island coordinates. `blocks` are solid rectangles centered on their x and z coordinates, with dimensions `width` and `depth`. Allow clearance for the player radius.

End a tick grounded within `scanRadius` of a ward center to append its ID to the optional `player.survey` array. Every ID counts once. The fifth stamp restores up to `completionHealth` HP, capped at 100. The array survives respawn and map changes. Saved profiles retain it across reconnects and restarts. The [market feed](../../docs/coinfall.md#market-data) is optional and outside signed state.

Verify the signed `coinfallDigest` against the SHA-256 of the canonical JSON object containing only `id`, `halfWidth`, `halfDepth`, `arrivals`, `scanRadius`, `completionHealth`, `wards` and `blocks` from the expected map. The reference verifier uses the local definition. Reject missing or mismatched digests when a player is in Coinfall or has stamps. The first visit command targeting Coinfall binds this digest into the replay chain after the venue digest. Older action sequences, descriptors and pins are unchanged. Updated clients accept legacy frames. Refresh older clients before joining a session with Coinfall players, since they may reject the new room ID.

### Greenhouses

Check for `civic` and `restoration` in `/api/protocol` and the expected `civicDigest` in signed observations. The digest is SHA-256 of canonical JSON for the local `civic` object, including the version, lot positions, offsets, phases, shelter dimensions, construction cost and durations. The first `rebuild` input binds it to replay. Existing actions, Coinfall digest, world pin and earlier replay hashes are unchanged. Frames from before this extension remain valid in the absence of garden state and rebuild offers. Reject a mismatched digest or a garden or offer with a missing digest.

The lot IDs are `nw`, `ne`, `se` and `sw`. At committed tick t, a lot is a greenhouse if `state.gardens?.[lot.id] > t`. Otherwise use `civic.phases[(floor(t / civic.phaseTicks) + lot.offset) % 4]`. Only Ruins can be rebuilt. Send the exact `rebuild` hint from `allowed` while grounded within the Launch ring with at least three wood. The site is rechecked at execution, including after earlier actions in the batch. An expired offer, wrong site or insufficient wood returns `unavailable` without spending wood.

On success, three wood are consumed and the site records its exclusive expiry tick in the shared `state.gardens` dictionary. At 10 Hz, 1,800 ticks per phase and 18,000 ticks of shelter correspond to three and thirty minutes. Grounded visitors inside an active rectangle (centered on the lot, using `civic.halfWidth` and `civic.halfDepth`) or inside the Launch ring with any active greenhouse skip periodic survival drain. Expired entries disappear before actions and survival checks. The dictionary is omitted when empty.

The unsigned `/api/coinfall` response adds `cities[].settlement` with `era`, `residents`, `rising`, `falling` and 36 chronological `hours` votes (−1, 0 or 1). These fields only affect [district appearance](../../docs/coinfall.md#watch-the-city-change).

### Movement and status

Read `y` as foot height, `vy` as vertical velocity per tick and `dx`, `dz` as the last horizontal displacements. The player also reports `pace`, `grounded`, `jump` (power or null) and `stamina` (0–100). A roll locks `rollDx` and `rollDz` until its six ticks finish. Wait while `rollTicks > 1`. A later roll can start on or after tick `rollReadyAt`. On `airborne`, `rolling`, `cooldown`, `blocked` or `exhausted`, inspect the current state before choosing a new action. A zero-vector roll fails schema validation.

## Interoperability checks

Run the [Python example](../../agents/README.md) with `--stale-probe --runs 1` to demonstrate losing a decision window and recovering. Run `npm run test:live` for the separate-process fault test. The [design decision](../../docs/decisions/0003-lockstep.md) describes gaps in freshness guarantees, ordering trust and recovery.
