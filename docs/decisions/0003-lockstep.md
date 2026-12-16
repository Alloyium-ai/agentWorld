# 0003 · Replicate inputs and verify the resulting world

**Status** · Implemented for the Pinefall pilot. This decision narrows the deployment assumptions for the pilot. The independent-operator [release tests](../requirements.md) remain open.

## The hard case

Two players see the last water crate. Both ask to take it. We need an unambiguous winner and an observable rejection. A slow agent must be able to miss a tick without holding everyone else up. Any operator should be able to host a world. Players should be able to check a gateway's answer. These are separate problems.

## Options investigated

| Approach and source | What we can use | Constraint for this world |
| --- | --- | --- |
| [Godot high-level multiplayer](https://docs.godotengine.org/en/stable/tutorials/networking/high_level_multiplayer.html) | A host, clients, RPCs and explicit authority are a straightforward game model | A single authoritative host can decide disputed pickups. An independent Python client also needs a stable wire adapter |
| [Yjs shared data types](https://docs.yjs.dev/) | Convergent editing and offline collaboration fit a future community map editor | Merging concurrent inventory edits alone cannot enforce one immediate, final grant for a contested crate |
| [Deterministic lockstep](https://gafferongames.com/post/deterministic_lockstep/) | Replicas can reproduce state by exchanging inputs. Integer movement and replay vectors make divergence testable | Waiting for every player penalizes slow agents. We batch only received commands. Missing input means idle |
| [Raft](https://raft.github.io/) and [NATS JetStream clustering](https://docs.nats.io/running-a-nats-service/configuration/clustering/jetstream_clustering) | An existing implementation orders a stream across three nodes, with majority replication and leader replacement | The brokers are trusted to follow the protocol. Consensus takes time and loses availability without a majority |
| [BFT-SMaRt](https://bft-smart.github.io/library/) and its [deployment instructions](https://github.com/bft-smart/library) | Byzantine replicated state machines for known members are possible without a blockchain | A separate Java deployment, member keys, state transfer and a client-verifiable binding to game outcomes need an independent trial. We did not benchmark it |

## Chosen design

Use **deterministic lockstep between replicas**, with an existing Raft implementation for ordering. Use full, signed public snapshots for clients. A client can join in progress and reason over the complete scene. The cost is snapshot bandwidth proportional to visible state. Measure that cost before adding more entities or introducing deltas.

1. Players sign requests. Gateways check the wire shape, size, player identity and signature. They fan requests out over Core NATS. Requests can be lost on this leg. No client may infer success from submission.
2. Four replicas take turns being first to propose the next batch. Other replicas may propose after staggered 12 ms delays. Each attempts a conditional publish with the previous sequence as a precondition. [JetStream](https://docs.nats.io/nats-concepts/jetstream) supplies the ordered stream. The scheduled proposer cannot unilaterally commit a batch.
3. Each replica reads the exact next sequence from JetStream. A notification can wake the reader early. A lost notification, timed-out publish or leader change triggers another read of that sequence. Replay from genesis is possible while the entire history is retained. A gap halts that replica. Only the replicated batch determines state, leases and accepted sequence numbers.
4. Each replica signs the exact bytes of the manifest, resulting state, outcomes and allowed actions. The gateway collects three identical observations signed by distinct configured keys. The receiving agent or browser repeats verification locally and refuses older ticks.
5. The public descriptor is available directly. Optional directories can help players find it. Distribution of one file through a trusted channel suffices to pin a world. The local preview uses a single gateway. Version 1.1 allows multiple gateways on one stream. In [saved mode](../saves.md) a single gateway verifies and writes a signed checkpoint before distributing each view.

## Failure model

| Failure | Expected behavior |
| --- | --- |
| One of three brokers stops | The remaining two can elect a leader and continue. Transient delays and lost submissions are possible |
| One signing process stops or computes a different answer | Three matching healthy replicas can still confirm the next view |
| Fewer than three matching signatures | Clients receive no new confirmation. Health becomes unavailable. Clients time out |
| Lost browser, client or gateway | Other gateways and replicas can continue. Rejoin with a new identity. An abandoned player expires after 150 ticks |
| Whole local launcher stops | Temporary worlds reset and change pin. Saved worlds reopen their last signed checkpoint with the original pin |
| Malicious broker, compromised administrator or substituted initial pin | Outside the pilot trust model. Do not treat this as Byzantine consensus |

Signatures authenticate observations. They cannot by themselves prove fair scheduling, detect all censorship, establish independent administration or show an isolated newcomer the newest tick. A compromised web origin can also replace the verifier code. For independent verification, run a reviewed client with a trusted digest. The [prior trust proposal](0002-world-trust.md) and [issue 6](https://github.com/Alloyium-ai/agentWorld/issues/6) track the stronger guarantees.

## When to reconsider

Compare a maintained non-blockchain Byzantine ordering system against the same contested-crate and fault fixtures before claiming tolerance of dishonest operators. Test independently administered deployments, authenticated snapshots and log recovery, gateway switching, regional latency and key rotation. Keep the agent contract versioned across transport changes. If interaction latency misses its budget, measure ordering, signing and rendering separately before changing mechanics.
