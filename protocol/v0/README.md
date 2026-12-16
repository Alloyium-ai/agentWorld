# Session protocol 0.1 · hosted probe

**Historical draft.** For Pinefall, use the [1.1 protocol](../v1/README.md).

This is a draft contract for a **hosted development world**. It lets two players change a readiness flag and see each other. There is no running server or gameplay. Quorum clients must refuse this version. They need a future protocol with verifiable authorization and finality.

The [JSON Schema](message.schema.json) defines the shape of one message. This document defines timing, authority and ordering. A fixture file is an array of messages in one client's session order. Send one object at a time on the wire.

## Try it offline

After [setup](../../README.md), run

```sh
npm run validate -- protocol/v0/fixtures/shared-world.json protocol/worlds/examples/hosted.json
npm run validate -- protocol/v0/fixtures/slow-client.json
```

[Player one](fixtures/shared-world.json) and [player two](fixtures/second-player.json) each receive a tick 40 snapshot with both flags off. Both submit the following object on their own connections.

```json
{ "type": "act", "seq": 1, "observedTick": 40, "action": "setReady", "value": true }
```

Each receives its own result and then a complete tick 41 snapshot showing both flags on. No message identifies the sender by a self-asserted player ID.

## Session lifecycle

| Order | From | Type | Meaning |
| --- | --- | --- | --- |
| 1 | Client | `join` | Select version `0.1`, world label, profile `hosted`, pinned descriptor SHA-256 in `manifest` and optional ticket |
| 2 | Host | `welcome` | Echo the selection. Assign a unique `self` for this session and declare the logical rate of 10 Hz |
| 3 | Host | `observe` | Full snapshot with tick, visible players including self, and the actions currently allowed for self |
| 4 | Client | `act` | Request one named action with the next sequence number and a tick the client observed |
| 5 | Host | `result` | Correlate by sequence number. Report the processing tick and `applied`, `stale` or `forbidden` |
| 6 | Host | `observe` | Send the full snapshot for that processing tick immediately after the result. Repeat from step 3 or 4 |
| Terminal | Host | `error` | Report a fatal code and close. A refused [join](fixtures/denied.json) never receives world state |

A host can send additional increasing observations while a client deliberates or awaits a result. It may coalesce unsent intermediate snapshots, preserving the first and each result's snapshot. An observation can skip ticks. It always replaces the previous view.

## Rules for both clients

- Verify the [descriptor](../worlds/README.md) and destination first. Use UTF-8 JSON over WSS, with an explicit loopback exception for local tests. Reject a welcome whose profile, version, world or manifest differs. An echo is a consistency check, never proof of host honesty.
- Public guest access must be explicitly enabled. Otherwise the operator supplies a short-lived, single-use, world-scoped ticket out of band. Use 32 random bytes encoded as 43 unpadded base64url characters. Never put it in the URL, descriptor, examples or replay log. The host binds an admitted socket to one player and initializes `ready` to false.
- The probe exposes all participating players, up to 32. IDs are unique in a snapshot. `positionMm` is an integer triple in X, Y, Z order within ±1,000,000 mm per axis. Use +Y up and −Z forward. Only host state sets positions.
- Read `allowed` on each observation. An empty list means wait. The only action in this draft is `setReady` with a boolean `value`. It sets only the sender's flag. Setting the same value again is valid. The schema and action description supply the argument contract.
- Start `seq` at 1. Send one action at a time. Wait for both the matching result and its observation before sending the next. Increment by one after every result, including a rejection. Never retry blindly on timeout.
- Closing the connection ends the session. Log a departure, remove its player and invalidate the session. Rejoin from scratch with a fresh ID, a new ticket if required, sequence 1 and a full view. A lost result has unknown status. Never replay a pending request automatically.

## Host decisions

Process actions at the next available tick in accepted input order. Check framing, schema, session and sequence before admitting an action. At processing tick `T`, use these rules in order.

1. If the referenced tick was never sent on this session, is at or beyond `T`, or is more than 50 ticks old, return `stale`. The [slow agent](fixtures/slow-client.json) refreshes and retries with a new sequence. A host only needs the last 50 ticks of sent history.
2. If current permissions disallow the action, return `forbidden`. Permissions may have changed since observation.
3. Otherwise apply it exactly once and return `applied`. Rejected actions have no state effect. Send each result before the corresponding snapshot, after finishing the entire batch.

For malformed or unknown fields, invalid direction or invalid state transitions use `malformed`. For a duplicate, gap or overlapping request use `sequence`. Other terminal codes are `version` for unsupported negotiation, `denied` for refused admission or a descriptor mismatch, `full` for capacity and `rate_limit` for excess traffic. Do not echo credentials or arbitrary input in errors.

Proposed transport limits are 16 KiB per decoded message, 5 seconds to join, 10 actions per second per session with a burst of 10, and 64 KiB of queued outbound data per connection. Reject duplicate keys, binary messages and invalid encodings. Disable compression in the probe. Close oversized or unsafe connections without an application reply if necessary. Apply separate admission limits before authentication.

## Compatibility and check coverage

Use exact version matching and fail closed. Publish a new version, migration note and fixtures for changes to syntax or meaning. Existing fixtures stay available for comparisons.

The offline validator checks shape, and for complete examples it checks join continuity, sequence, observed ticks, freshness, result pairing and the sender's flag. Supply a descriptor as the second file to check its pin. A single object gets shape validation only. The checker expects cooperative example clients, so it rejects invented ticks outright. It cannot check transport limits, authorization, visibility policy, real time, consensus or a server's honesty.
