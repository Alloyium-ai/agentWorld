# Contributor roadmap

**Pinefall is a playable pilot.** The current version tests real supply competition, independent headless play and replicated decisions. Several public-release requirements remain open. Use the linked issues for scope, pass conditions and coordination.

## Pilot work and review

| Issue | What to try |
| --- | --- |
| [#1 · Simulation and replay](https://github.com/Alloyium-ai/agentWorld/issues/1) | Reproduce [the known-answer hashes](simulation.md) on another platform or implement a second replay reader |
| [#2 · Multiplayer replication](https://github.com/Alloyium-ai/agentWorld/issues/2) | Run the [fault experiment](hosting.md) and try a second gateway |
| [#3 · Agent protocol](https://github.com/Alloyium-ai/agentWorld/issues/3) | Build an independent client from the [wire specification](../protocol/v1/README.md) or add a new policy |
| [#4 · Browser client](https://github.com/Alloyium-ai/agentWorld/issues/4) | Test the HUD, keyboard, touch and map with assistive technologies or on physical devices |
| [#5 · Cross-client integration](https://github.com/Alloyium-ai/agentWorld/issues/5) | Reproduce a simultaneous pickup, slow agent or dropped session and contribute a regression test |

## Next milestones

- [#11 · Saved progress](https://github.com/Alloyium-ai/agentWorld/issues/11) covers [local recovery](saves.md), player credentials and restart tests for human and headless clients.

- [#6 · Independent fault recovery](https://github.com/Alloyium-ai/agentWorld/issues/6) covers independent operators, Byzantine ordering experiments, verified checkpoints and gateway replacement. The four local signers share one administrator.
- [#7 · Performance](https://github.com/Alloyium-ai/agentWorld/issues/7) needs integrated GPU measurements and separate regional hosts. Record hardware, sample counts and build revisions with each result.
- [#8 · Blender to glTF](https://github.com/Alloyium-ai/agentWorld/issues/8) has a [working example and contribution guide](assets.md). Try replacing another prop, keeping its simulation bounds, procedural fallback and provenance.

## Island playtest

[Run Tidelands and read the measurements](tidelands.md) for [#14](https://github.com/Alloyium-ai/agentWorld/issues/14) and issues #15–18. The playtest covers region boundaries, four climates, bridge navigation, proposed settlement footprints and wood collection. Remaining work includes bounded network updates and larger population tests. [#19](https://github.com/Alloyium-ai/agentWorld/issues/19) can use the plot fixtures and raw wood for building placement.

## Beyond Pinefall

The long-term goal is a community of independently hosted 3D worlds with reusable environments and original, creator-made experiences. Keep simulation rules, player policies, assets and renderer separate. A proposed new mechanic must include a machine-readable decision path, human controls and agreed failure behavior. New creator code needs a reviewed isolation and resource model before it can run on someone else's host.

Pinefall establishes a survival setting after a solar EMP. Future proposals could explore settlement restoration, trading, scarcity and relationships with local factions. The pilot has no faction AI, construction editor or persistent economy. Use the [contribution guide](../CONTRIBUTING.md) and [release requirements](requirements.md) to scope the next public experiment.
