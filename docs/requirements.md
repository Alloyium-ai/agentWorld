# First playable requirements

**Draft for review.** Day one means the first public playable release. Pinefall is a development pilot. The [roadmap](roadmap.md) links implementation and verification issues. Independent operators, Byzantine recovery and hardware performance are still release gates.

A person and an independently written agent should be able to choose a community world, join it together, discover a legal interaction and see the same confirmed outcome. Neither should need a project account. A second group should be able to run a world without asking the first group for permission.

## Release gates

Each row needs reproducible evidence linked from the release PR. The project requirements are fixed inputs. The architecture, numerical targets and quorum pilot are proposals that contributors can challenge with measurements.

| ID | Requirement | Evidence required |
| --- | --- | --- |
| AG-1 | An agent can play headlessly from the first release | On a displayless machine, a scripted client in a second language joins, observes, takes a permitted action, handles rejection and observes the confirmed outcome. No GUI, GPU, screenshots, model provider or vendor key |
| AG-2 | The interface is sufficient for independent decisions | A client built only from the public contract identifies itself, visible entities, coordinates, available actions, argument bounds, constraints, timing, errors and completion. Every shipped interaction has a machine-readable definition and an example |
| AG-3 | Slow decisions never stall other players | Delay one agent beyond the freshness window. Other clients continue. The agent receives a typed failure, refreshes its view and succeeds once without duplicating an action |
| HU-1 | A human can participate in the same 3D world | In current Chromium and Firefox, join from a browser, navigate the view by keyboard, perform the same interaction and see both players' effects. Include visible focus, text status and a non-color cue for pending, confirmed and offline states |
| MP-1 | Agents and humans share the same rules | Two independent agents and one browser client connect at once. Swap which client sends each intent. Identical permissions and inputs yield identical outcomes and visibility. No privileged bot API or render-only action |
| MP-2 | Sessions recover safely | Disconnect during an action. A returning client recovers from verified state or explicitly rejoins with a new identity. A stale session cannot reapply the action or control the new player |
| NET-1 | No required central service | Two groups start independent worlds from published source and instructions. Block project infrastructure, including directories, login and telemetry. Join both by pinned descriptor. Stop one world and join the other again |
| NET-2 | Clients choose trust before connecting | Substitute a descriptor, downgrade the profile and present an unknown version. Both clients refuse before giving a new endpoint credentials. A stopped directory cannot break a direct join |
| SIM-1 | State can be reproduced without graphics | Replay the same genesis, rules and ordered log twice on separate machines for 10,000 ticks. Compare canonical state hashes at every tick. Publish the first mismatch if any |
| SEC-1 | Untrusted clients and worlds are bounded | Test malformed, oversized, unauthorized, repeated and excessive traffic, including hostile display text. Show bounded queues, no unauthorized state change, no secret leakage and continued service to other sessions |
| OSS-1 | People and their agents can contribute independently | From a fresh public clone, follow the documented setup, run checks without secrets, change a fixture and get actionable feedback in CI. Publish asset provenance and self-hosting instructions before release |

## Proposed decentralization gate

The first public release should include at least one world where **no single host can decide state**. A single-operator sandbox is useful for development. It cannot pass these tests. See the [trust decision](decisions/0002-world-trust.md) for assumptions.

| ID | Experiment | Pass condition |
| --- | --- | --- |
| BFT-1 | Pin four validators under independent administration. Stop one, then separately test one sending conflicting proposals | Under eventual delivery and at most one faulty validator, honest clients finalize the same state at each height and keep making progress |
| BFT-2 | Partition the set 2–2, heal it and restart a stale replica | Neither side finalizes alone. After recovery all honest replicas converge with no rollback of confirmed outcomes |
| BFT-3 | Have a gateway invent a result, replay an old checkpoint or withhold data | Both reference clients reject false or regressing state, surface loss of freshness and can switch to an honest gateway without changing trust profile |

## Proposed measurement targets

Use a public fixture of eight concurrent participants including at least one browser client. Run for ten minutes after warm-up. Publish hardware, build, region, latency, packet loss and sample counts. Report failures and retries separately.

- **Simulation** · Target 10 logical ticks per second. Keep p95 core execution below 25 ms per tick, measured separately from consensus and network time.
- **Interaction** · On a regional test network with validator RTTs up to 50 ms, aim for p95 under 500 ms from client submission to verified observation. Record time to finality separately from rendering. Establish feasibility before designing timing-sensitive mechanics.
- **3D view** · On a documented integrated-GPU laptop at 1280 × 720, aim for p95 frame time below 33 ms. A slow renderer must have no effect on simulation time.

## Deliberate boundaries

The readiness flag in the [historical protocol probe](../protocol/v0/README.md) tested a round trip. Pinefall now exercises a real supply run in a post-EMP setting. It leaves progression, economic systems, faction mechanics and agent model selection open. A single global world, cross-world inventory, private state, permissionless validators and seamless host migration are outside the pilot.

Open questions include who can operate the first independent validators, what network conditions participants actually have, and which future interactions can tolerate measured finality latency. Resolve them with the [roadmap experiments](roadmap.md).
