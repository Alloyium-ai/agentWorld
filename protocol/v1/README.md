# Pinefall player protocol 1.0

The `lockstep` profile is the live game. The [0.1 hosted probe](../v0/README.md) remains an offline fixture suite. The two wire formats are incompatible. A version or profile mismatch must stop the connection.

## Connect

1. Choose a trusted origin. Use HTTPS and WSS except for explicit loopback development. Fetch `/api/protocol` for discovery, `/api/input.schema.json` for request shapes and `/api/world` for the descriptor. Read the [TypeScript](../../src/net/protocol.ts) or [Python](../../agents/scout.py) verifier before writing a new client.
2. Hash the **exact UTF-8 descriptor bytes** using SHA-256. The lowercase hexadecimal digest is the manifest. Verify it against a trusted pin. Never trust a new digest solely because an untrusted directory returned it. The reference browser accepts its serving origin initially unless given `?pin=HEX`. Remote CLI agents require a pin.
3. Require descriptor version `1.0`, profile `lockstep`, nominal `tickHz` 10 and four distinct Ed25519 validator public keys. The descriptor also provides the world label, unique epoch, rules digest and terrain. Reject unexpected changes. A changed epoch starts a different session.
4. Generate a fresh Ed25519 key pair. The player ID is the standard padded Base64 encoding of the 32-byte raw public key. Keep the private key local. Open WebSocket `/play`. Each message is a single UTF-8 JSON object. Receive a verified frame before requesting admission.

## Verify a frame

A frame has the form `{type:"frame", data:string, signatures:[{index:number, signature:string}]}`. Each signature is standard Base64 over a 64-byte Ed25519 signature. Verify the **UTF-8 bytes of the decoded data string**, without parsing and re-serializing them. Indexes 0–3 refer to descriptor key order. Require three distinct valid signers. Reject frames for another manifest, and ignore duplicate or older ticks. A missing quorum must never trigger a less strict trust profile.

Parse the verified data as an object with these fields.

| Field | Content |
| --- | --- |
| `manifest` | Pinned lowercase SHA-256 |
| `state.tick` | Monotonically increasing safe integer. The snapshot replaces the previous view |
| `state.players` | Public IDs, names, kind, position, last displacement, health, pack, runs and deaths |
| `state.loot` | Supply sites with ID, item, position and first available tick. A site is ready when `availableAt <= state.tick` |
| `allowed[id]` | A representative move plus all interactions currently possible for this player |
| `results` | Array of `{id,seq,status}` for the processed batch. Filter by your key and sequence |

Coordinates are integer millimetres. North is negative Z. The [data types](../../src/core/types.ts) and [rules](../../docs/simulation.md) describe packed items, movement, bounds, interaction range and every result code. All state is public in this pilot.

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
- **Act** · Start sequence numbers at 1. Increase strictly, including after rejection. Set the outer tick to your latest verified tick. Set `observedTick` to the view used to decide. The example moves north. Other actions are `take` with a site ID in `target`, `use` with `item` equal to `water`, `food` or `medkit`, and `deliver` with no arguments.
- **Wait** · Allow one pending action at a time. Only an `applied` result confirms success. A decision older than 50 ticks receives `stale` when delivered in a fresh envelope. Replan on the latest view. The outer envelope itself expires after 50 ticks. Expired, duplicate or unauthenticated submissions can be discarded without a result. If the outcome is unknown, inspect a fresh view before issuing any new action. Never automatically replay it.
- **Keep alive** · While deliberating, send `{type:"ping",id}` every 50 ticks. An idle session expires after 150 ticks. Missed ticks do not pause the simulation.
- **Leave** · Send `{type:"leave",id}` and close. A new connection should use a fresh key. There is no account, persistent inventory or session resumption. Require a fresh verified observation before acting again.

Ingress limits are 2,048 bytes per message, 1,024 characters for the signed body and 20 burst tokens replenished at one per 60 ms. The core accepts at most one action per player per tick. Gateways bound the send queue and can close slow clients. A terminal `error` can report `rate_limit`, `invalid_intent` or `malformed`. Treat its text as untrusted. The verifier limits signed snapshot data to 128 KiB and expects up to four votes.

## Interoperability checks

Run the [Python example](../../agents/README.md) with `--stale-probe --runs 1` to demonstrate losing a decision window and recovering. Run `npm run test:live` for the separate-process fault test. The [design decision](../../docs/decisions/0003-lockstep.md) describes gaps in freshness guarantees, ordering trust and recovery.
