# Survival simulation and replay

The goal is to bring **one water, one food and one medkit** to the shelter. Each delivery earns a run. Keep enough supplies to survive the next trip. A browser player and a headless agent use the same rules, share the same limited supply sites and compete in the order their actions are admitted.

## Reproduce a run

From the repository root, after `npm ci --ignore-scripts` with Node.js 24, run

```sh
node --test test/simulation.test.ts
```

The [test route](../test/simulation.test.ts) starts at the origin, picks up water, visits the store for food, crosses to a medkit and returns to the shelter. It runs once per client role. Other tests cover contention, replay, invalid movement, stale observations, disconnected players, elapsed health and respawn.

## State and time

[World](../src/core/world.ts) contains the simulation. [Map](../src/core/map.ts) defines the fixed 100 m × 100 m town, 24 supply sites and spawn area. [Types](../src/core/types.ts) define the data that passes between them.

- `genesis()` creates tick zero without players. Loot starts available. `step(previous, inputs)` advances one logical tick, including on an empty batch. The output is a new state and an ordered array of results.
- The admission layer checks session ownership, sequence numbers and wire format before calling the core. Pass explicit joins, leaves and actions in the order agreed by the world. An admission timeout must appear as a leave in the core input log.
- At 10 ticks per second, an observation can be up to 50 ticks old at processing. The processing tick must be strictly later than the observed tick. The first action from a player consumes that tick's allowance even if the action fails. Other players can still act.
- Positions are integer millimetres in a horizontal plane. North is −Z, east is +X. The centre of a player stays within ±50,000 mm on both axes. Players can pass through each other. Obstacles have closed rectangular bounds padded by 380 mm on every side. A renderer can replace the appearance of a building without changing its authoritative bounds.

## Actions

`allowed(state, playerId)` returns a representative legal move and all currently possible interactions. Treat the list as a hint. The simulation rechecks each interaction against the latest state, including earlier actions in the same tick.

| Action | Effect |
| --- | --- |
| `move` | Supply integer `dx` and `dz` in [−100, 100]. The maximum stride is 550 mm. Input lasts one tick. A player's output `dx` and `dz` are actual displacements in millimetres |
| `take` | Supply a loot site ID as `target` within 2,600 mm. Pack capacity is three of each type. The first successful pickup hides that site until `availableAt`, 150 ticks later |
| `use` | Supply an `item`. Water restores 20 health, food 30 and a medkit 50. Health caps at 100. A full-health player keeps the item |
| `deliver` | Within 2,600 mm of the shelter, consume one of each type, increment `runs` and restore 25 health |

For an independent movement implementation, compute `denominator = max(100, ceil(sqrt(dx² + dz²)))`. Each requested displacement is `trunc(550 × component / denominator)`, rounding toward zero. Try X first and Z second from the resulting X coordinate. Reject a blocked axis while keeping progress on the other. A fully blocked nonzero move reports `blocked`. Range checks use squared Euclidean distance and include equality.

At the end of every 20th tick, players already present at the start lose one health. Death empties the pack, increments `deaths`, keeps delivered runs and returns the player to spawn with 100 health. This gives roughly 200 seconds of simulation time without supplies.

A successful action returns `applied`. Other results are `stale`, `rate_limit`, `missing_player`, `invalid_action`, `blocked`, `unavailable`, `out_of_range`, `pack_full`, `missing_supply`, `full_health` and `incomplete_pack`. Read the next observation before deciding again.

## Compare replays

The Node-only [Replay](../src/core/replay.ts) helper consumes batches of already admitted simulation inputs. Store one batch per tick, including empty arrays, together with the expected digest. The helper can stop at the first mismatch. These checksums diagnose divergence. They do not authenticate network traffic or certify consensus.

```ts
import { Replay } from './src/core/replay.ts';

const replay = new Replay();
replay.advance([{ type: 'join', id: 'p', name: 'p', kind: 'agent' }]);
replay.advance([{
  type: 'act', id: 'p', seq: 1, observedTick: 1,
  action: { type: 'take', target: 'water0' }
}], 'e85715a78716e91d65f8d23ea9374491479a58c98321055b4857635eccd78629');
```

The short identity above is synthetic. A live session uses its authenticated ID. Keep recordings free of credentials.

Let `H` be SHA-256 over UTF-8, unindented JSON, rendered in lowercase hex. Sort named ASCII object keys lexicographically at every nesting level. Preserve array order. All numbers are safe integers. Use ECMAScript JSON string escaping.

| Digest | Input to H |
| --- | --- |
| Rules | `["agentWorld/survival/1", rules, terrain, genesis()]` |
| Initial | `[rulesDigest, genesis()]` |
| Next | `[rulesDigest, previousDigest, inputs, nextState, results]` |

The [test vectors](../test/simulation.test.ts) pin the rules, genesis, first two example ticks and the final digest of an eight-player, 10,000-tick replay. Increment the rules version when behavior changes, even if the map and numeric settings stay the same. Review changes to vectors with the corresponding rule change.

## Measurement scope

One run on an AMD EPYC 9V74 Linux VM with Node.js 24.22.3 measured p50 0.0038 ms, p95 0.0076 ms and p99 0.0270 ms for eight participants across 10,000 calls to `step`. The test measures execution after preparing each input batch. Rendering, signatures, replication, replay hashing and network latency are excluded. Repeat it on your hardware and measure the complete session separately against the [release gates](requirements.md).
