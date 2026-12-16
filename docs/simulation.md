# Survival simulation and replay

The goal is to bring **one water, one food and one medkit** to the shelter. Each delivery earns a run. Keep enough supplies to survive the next trip. A browser player and a headless agent use the same rules, share the same limited supply sites and compete in the order their actions are admitted.

The examples below describe classic Pinefall. [Tidelands](tidelands.md) uses `genesis(true)` and `new Replay(true)` with its own rules digest. Its shoreline and bridge checks replace the square boundary, and each island has a shelter. The same movement and supply rules apply.

## Reproduce a run

From the repository root, after `npm ci --ignore-scripts` with Node.js 24, run

```sh
node --test test/simulation.test.ts test/movement.test.ts test/pickup.test.ts
```

The [test route](../test/simulation.test.ts) starts at the origin, picks up water, visits the store for food, crosses to a medkit and returns to the shelter. It runs once per client role. The [movement suite](../test/movement.test.ts) covers diagonal speed, air steering, landings, rolls, collisions and stamina. Other tests cover contention, replay, stale observations, disconnected players, elapsed health and respawn.

## State and time

[World](../src/core/world.ts) contains the simulation. [Map](../src/core/map.ts) defines the fixed 100 m × 100 m town, 24 supply sites and spawn area. [Types](../src/core/types.ts) define the data that passes between them.

- `genesis()` creates tick zero without players. Loot starts available. `step(previous, inputs)` advances one logical tick, including on an empty batch. The output is a new state and an ordered array of results.
- The admission layer checks session ownership, sequence numbers and wire format before calling the core. Pass explicit joins, leaves and actions in the order agreed by the world. An admission timeout must appear as a leave in the core input log.
- At 10 ticks per second, an observation can be up to 50 ticks old at processing. The processing tick must be strictly later than the observed tick. The first action from a player consumes that tick's allowance even if the action fails. Other players can still act.
- Positions are integer millimetres. North is −Z, east is +X and up is +Y. The centre of a player stays within ±50,000 mm on both horizontal axes. The vertical position is the height of their feet. Players can pass through each other. Obstacles have closed rectangular bounds padded by 380 mm on every side. A renderer can replace the appearance of a building without changing its authoritative bounds.

## Actions

`allowed(state, playerId)` returns examples of available paces, jump powers, a roll direction and possible interactions for the next tick. Treat the list as a hint. The simulation rechecks each interaction against the latest state, including earlier actions in the same tick.

| Action | Effect |
| --- | --- |
| `move` | Supply integer `dx` and `dz` in [−100, 100]. Optional `pace` sets the maximum stride for one tick. A player's output `dx` and `dz` are actual displacements in millimetres |
| `jump` | Choose `power` of `normal` or `extreme`. Use the same axes and optional pace as a move. Both axes can be zero. Use further moves to steer while airborne |
| `roll` | Supply a nonzero direction with the same input limits as a move. The player commits to that direction for six ticks. Rolling offers no protection against damage |
| `take` | Supply a loot site ID as `target` within 2,600 mm. Pack capacity is three of each type. The first successful pickup hides that site until `availableAt`, 150 ticks later |
| `use` | Supply an `item`. Water restores 20 health, food 30 and a medkit 50. Health caps at 100. A full-health player keeps the item |
| `deliver` | Within 2,600 mm of the shelter, consume one of each type, increment `runs` and restore 25 health |

### Automatic pickup

Walking, running, sprinting or rolling on the ground collects available supplies within `rules.autoPickupRadius` (850 mm) of the actual path. Evaluate the shortest distance from each crate centre to the closed segment from the old to the new position after resolving collisions. This includes a grazing sprint between frames. Manual `take` stays available out to 2,600 mm.

- A successful movement can add supplies without spending another action. Both kinds of pickup enforce the same pack limit and restock time. A full slot leaves the crate for other players. Idling, blocked movement, jumping and airborne steering do not trigger pickup.
- Continuing rolls resolve in roster order before new inputs, skipping players leaving that tick. New moves, rolls and manual pickups resolve in the committed input order. The first eligible player takes the supply. Others can still move through the site.
- A player can verify the gain in the next signed pack and check the site's new `availableAt`. No extra sequence number or synthetic `take` result is emitted. Deliveries and consumption still require explicit actions.

### Movement and energy

Stamina starts at 100. Recover two points per grounded tick outside rolls and successful sprints, capped at 100. Rest, walk or run to recover. See [motion.ts](../src/core/motion.ts) for the fixed constants and [world.ts](../src/core/world.ts) for each action's admission rules.

| Motion | Displacement | Stamina spent |
| --- | --- | --- |
| Walk (default) | 550 mm per tick | Free |
| Run | 780 mm per tick | Free |
| Sprint | 1,100 mm per tick | 3 per moving tick |
| Normal jump | First vertical step 680 mm, apex 1,800 mm, land on tick 10 | 15 |
| Extreme jump | First vertical step 1,120 mm, apex 4,480 mm, land on tick 15 | 40 |
| Roll | 900 mm per tick for 6 ticks, 5.4 m on a clear cardinal path | 25 |

For example, an agent can submit `{"type":"jump","power":"extreme","dx":0,"dz":-100,"pace":"run"}` followed by a northward move on each subsequent tick. A sprinting takeoff with a nonzero direction costs three extra points. The jump heights and times above assume takeoff and landing at the same height.

- **Horizontal motion.** Compute `denominator = max(100, ceil(sqrt(dx² + dz²)))`. Each stride component is `trunc(speed × component / denominator)`, rounding toward zero. Test X first and Z second from the resulting X coordinate, at the previous foot height. Reject a blocked axis while keeping progress on the other. Every axis step is shorter than the narrowest padded obstacle.
- **Gravity.** After the first upward step, subtract 160 mm per tick from `vy` on each tick and add the new velocity to `y`. Snap feet to the highest supporting surface when descending onto it, reset `vy` to zero and set `grounded` to true. The `jump` field holds the power until landing. Walking off a ledge starts a fall with `jump` set to null.
- **Surfaces.** Rocks support feet at 1,500 mm and trucks at 2,300 mm. Reach that height before moving over the edge. Other obstacles block at every height. Pickup and delivery reach uses three-dimensional squared distance to the ground target, including equality.
- **Rolls.** Normalize by `sqrt(dx² + dz²)` without rounding the denominator. Keep the original vector in `rollDx` and `rollDz`. The six movement frames report `rollTicks` from 6 down to 1, including the initial frame. A new action can execute on the following tick. A new roll requires the processing tick to reach `rollReadyAt`, 15 ticks after the previous roll began. A fully blocked first step spends no stamina.

At the end of every 20th tick, players already present at the start lose one health. Death empties the pack, increments `deaths`, keeps delivered runs and returns the player to spawn with full health and stamina, cancelling any jump or roll. This gives roughly 200 seconds of simulation time without supplies.

A successful action returns `applied`. A jump or roll without ground contact reports `airborne`. An attempted action during a committed roll reports `rolling`. Trying to roll again too early reports `cooldown`. Insufficient stamina reports `exhausted`. Other results are `stale`, `rate_limit`, `missing_player`, `invalid_action`, `blocked`, `unavailable`, `out_of_range`, `pack_full`, `missing_supply`, `full_health` and `incomplete_pack`. Read the next observation before deciding again.

## Compare replays

The Node-only [Replay](../src/core/replay.ts) helper consumes batches of already admitted simulation inputs. Store one batch per tick, including empty arrays, together with the expected digest. The helper can stop at the first mismatch. These checksums diagnose divergence. They do not authenticate network traffic or certify consensus.

```ts
import { Replay } from './src/core/replay.ts';

const replay = new Replay();
replay.advance([{ type: 'join', id: 'p', name: 'p', kind: 'agent' }]);
replay.advance([{
  type: 'act', id: 'p', seq: 1, observedTick: 1,
  action: { type: 'take', target: 'water0' }
}], 'ed9aadbc5c4cf22a4a322c95917fda74d3ab952fcfc260a24bcc06cf97c6ee01');
```

The short identity above is synthetic. A live session uses its authenticated ID. Keep recordings free of credentials.

Let `H` be SHA-256 over UTF-8, unindented JSON, rendered in lowercase hex. Sort named ASCII object keys lexicographically at every nesting level. Preserve array order. All numbers are safe integers. Use ECMAScript JSON string escaping.

| Digest | Input to H |
| --- | --- |
| Rules | `["agentWorld/survival/3", rules, terrain, genesis()]` |
| Initial | `[rulesDigest, genesis()]` |
| Next | `[rulesDigest, previousDigest, inputs, nextState, results]` |

The [test vectors](../test/simulation.test.ts) pin the rules, genesis, first two example ticks and the final digest of an eight-player, 10,000-tick replay. The version 3 mixed-action run ends at `b943560a7cac052fa664736da7fe7cdd7ab49fbd122c9b1c2936ac41239027fb`. Versions 1 and 2 require the matching older engine. Version 3 adds automatic supply pickup and changes the rules digest. Start a new world with a new pin when changing rules. Omitting `pace` still means walk. Increment the rules version when behavior changes, even if the map and numeric settings stay the same. Review changes to vectors with the corresponding rule change.

## Measurement scope

One run of the original version 1 rules on an AMD EPYC 9V74 Linux VM with Node.js 24.22.3 measured p50 0.0075 ms, p95 0.0159 ms and p99 0.0468 ms for eight participants across 10,000 calls to `step`. The test measures execution after preparing each input batch. Rendering, signatures, replication, replay hashing and network latency are excluded. Repeat it on your hardware and measure the complete session separately against the [release gates](requirements.md).
