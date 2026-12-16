# 0002 · Who decides what happened in a world?

**Status** · Proposed. Independent hosting and direct joins are requirements. The four-operator design is a candidate for the first playable release. This document preserves the proposed release model. See [0003](0003-lockstep.md) for the actual pilot, which uses crash-tolerant ordering.

## Separate three decisions

1. **Finding a world.** Anyone can run a directory, starting with community bootstrap servers. A player can skip every directory and use a descriptor from a friend. A directory may hide or substitute a listing. It never gets a vote by virtue of listing a world.
2. **Ordering and validating actions.** Each world picks a trust profile. A hosted development world trusts its operator. A quorum world requires agreement across independent operators. Agents can require a profile before connecting.
3. **Admitting operators.** The player chooses a world with a known initial set of operators. Joining as a player grants no votes. Someone controlling four keys still counts as one operator for our independence requirement.

A blockchain is one possible design. Replicating a deterministic state machine among a known set of operators can also use [Byzantine fault-tolerant consensus](https://www.usenix.org/conference/osdi-99/practical-byzantine-fault-tolerance). No currency, global ledger or economic rewards are necessary for that model. Opening voting to arbitrary identities introduces the [Sybil problem](https://www.microsoft.com/en-us/research/publication/the-sybil-attack/). Defer permissionless membership, transferable assets and cross-world ownership.

## Two explicit profiles

| Property | Hosted test world | Quorum world target |
| --- | --- | --- |
| Who can start one? | Any operator | Any group that publishes a pinned configuration |
| Whose word counts? | One operator over an authenticated connection | Verified finality under the pinned validator set |
| What if one operator lies? | It can change outcomes or fork history | With at most one faulty validator, honest clients must agree on final state at each height |
| What if the network splits? | Disconnected clients stop acting | A 3–1 split can progress on the three side if all three cooperate. A 2–2 split must stop finalizing |
| Current support | Offline message fixtures | Descriptor example only. No consensus or proof implementation |

A hosted process can test the client loop immediately when built. It cannot certify a quorum world. Four machines under one administrator can exercise fault tests. They share a failure domain and do not meet the independent-operator release test.

## Proposed path to final state

- Start with **four independently administered validators** per world and a fixed configuration. Require three distinct votes at the protocol's commit phase. Two sets of three overlap in at least two members, including at least one honest member under the one-fault assumption. Safety across rounds also requires a correct consensus protocol with locking, leader changes and durable recovery. Counting signatures alone is insufficient.
- Use a maintained implementation. Evaluate [BFT-SMaRt](https://bft-smart.github.io/library/) for replicated state machines and [CometBFT](https://github.com/cometbft/cometbft/blob/main/spec/consensus/consensus.md) for a per-world log. Compare licensing, supported runtimes, operations, proof verification in a browser, fault recovery and latency with identical action batches. Leave the choice open until measured.
- Bind the initial validator keys, protocol version, simulation rules digest and initial state to a versioned, pinned genesis configuration. The [current descriptor](../../protocol/worlds/README.md) sketches discovery and key membership only. No mid-session key changes in the pilot. A new configuration gets a new identity and needs explicit acceptance.
- Clients authorize actions with session keys bound to the world, player and sequence. The replicated state machine verifies authorization, rejects replays, checks permission and orders accepted inputs deterministically. A gateway can carry messages but cannot create a player's action. A client can submit to another gateway if the first withholds traffic.
- Consensus orders tick batches, including empty ticks. All replicas apply the same rules to the same inputs. The logical rate is independent of the finality rate. A proposed action may be displayed as pending. Only a verified commit may produce a final result.
- Require a client-verifiable commitment to the configuration, height, previous commitment, ordered inputs, outcomes and resulting state. Start with **public state** and deterministic replay. Verify finality and state binding before exposing a confirmed observation. Pin the last verified height and commitment across reconnects. A new client must check freshness with multiple independent sources. An isolated client cannot prove it has the latest state.
- On an invalid proof, unknown version, stale history or missing quorum, stop confirming progress and surface the reason. Never switch to hosted mode automatically. Recover from a verified checkpoint plus log. Do not accept a gateway's snapshot on faith.

The wire format for authorization, canonical encoding, proofs, freshness and recovery needs its own reviewed version. The hosted 0.1 protocol intentionally cannot represent these guarantees.

## What this leaves unsolved

Three honest operators and eventual communication are assumptions. Multiple colluding validators can break the fault bound. Consensus does not guarantee fair ordering, resistance to every denial of service, confidential information or bug-free simulation. An operator that serves a modified browser client can bypass its checks. Distribute a client independently of the gateway and let agents pin a reviewed build.

## Decision experiment

Use the same synthetic inputs in both profiles. Record hardware, network delays, loss, throughput, CPU, bandwidth and p50/p95/p99 action-to-final-observation time. Exercise one stopped validator, one equivocating validator, a partition, an unavailable directory, gateway replacement and restart from a stale snapshot. Compare every finalized height on every honest client. A conflict is a release blocker.

If consensus latency is too high, evaluate batching and slower confirmed interactions before choosing mechanics. Publish the data and revisit the release decision in a new proposal. Do not quietly weaken the trust profile.
