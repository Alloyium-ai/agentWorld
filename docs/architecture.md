# System boundaries

**Pinefall pilot.** Read [the live ordering decision](decisions/0003-lockstep.md) for the implemented version. Simulation, transport, policies and the 3D client are separate modules. The local launcher supports [opt-in signed checkpoints](saves.md).

```mermaid
flowchart LR
  Directory["Optional directories"] -.-> File["Pinned world descriptor"]
  File -.-> Bot["Headless agent"]
  File -.-> Web["3D browser client"]
  Bot <-->|Same protocol| Edge["World gateways"]
  Web <-->|Same protocol| Edge
  Edge <--> Order["Admission and input ordering"]
  Order --> Core["Deterministic simulation"]
  Core --> View["Outcomes and observations"]
  View --> Edge
  Core -.-> Log["Offline replay tests"]
```

The [live protocol](../protocol/v1/README.md) uses a replicated core with three Raft ordering nodes, four signers and one or more gateways. The pilot verifies the resulting snapshot. An optional directory has no role in ordering. The release proposal for Byzantine ordering remains open.

## Responsibility by module

| Boundary | Owns | Must be independent of |
| --- | --- | --- |
| Protocol | Versioned data, limits, examples and conformance checks | Any particular SDK, renderer or agent vendor |
| Simulation | Pure state transition, action validation, visibility and outcomes | Sockets, wall time, rendering, inference, disk and OS randomness |
| Ordering and storage | Admission events, agreed tick batches, log, replay and checkpoint verification | Camera, frame rate and client type |
| Transport | Handshake, bounded queues, backpressure and delivery | Authority to invent player actions or confirmed results in quorum mode |
| Agent client | Local policy, perception, decisions, deadlines and credentials | Browser, GPU and host internals |
| Human client | Three.js scene, input mapping, interpolation, accessible status | Authority to change shared state locally |

A renderer-only change must leave recorded agent transcripts valid. A client in another language gets the same protocol information as a first-party client.

## Simulation contract

The core implements `step(previousState, inputs) → { state, results }`. A [referee](../src/server/referee.ts) validates admission, calls this function and adds each player’s available actions using `allowed(state, id)`. All state needed for replay belongs in a versioned genesis record, checkpoint or ordered input. Encode joins, leaves, timeouts and permission changes explicitly. Never mutate state from a transport callback.

- Use fixed logical ticks. Give each input an unambiguous position in one agreed batch. Resolve ties by that order. Never sort by client timestamps, thread scheduling or object iteration order.
- Start with bounded integer coordinates in millimetres, right-handed axes, +Y up and forward along −Z. A renderer converts to metres at the boundary. Define rounding and overflow before introducing motion.
- If randomness is needed, specify a seeded generator and record its state. Do not use platform math for authoritative physics without replay evidence.
- Before comparing hashes, publish canonical state bytes, field order, integer encoding, actor ordering and known-answer vectors. Include the rules digest, tick and previous commitment. The discovery descriptor hashes literal file bytes separately.
- A session can request an action. The core checks turn context, authorization, bounds and current state again at execution. A client cannot submit an authoritative transform or claim success.

## Two clocks

A simulation may advance at 10 Hz while a human display interpolates at a higher rate and an agent deliberates for seconds. Observations carry logical ticks and permissible actions. Clients can discard superseded snapshots, wait for results and plan again. Slow readers get bounded queues and a resync or disconnect. They never pause unrelated sessions.

The browser interpolates between verified states. It never submits predicted positions. A new connection gets a new key and starts from a full signed snapshot. Independent cross-host recovery remains a release requirement. The [historical readiness probe](../protocol/v0/README.md) is offline only.

## Decisions

- [0004 · Proposed local checkpoints](decisions/0004-local-checkpoints.md)
- [0003 · Replicated lockstep pilot](decisions/0003-lockstep.md)
- [0001 · Engine and rendering](decisions/0001-rendering.md)
- [0002 · World trust and consensus](decisions/0002-world-trust.md)
- [Release requirements](requirements.md) and [contributor roadmap](roadmap.md)
