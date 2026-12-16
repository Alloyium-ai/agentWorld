# Tidelands playtest

Run [the game](../README.md#run-a-world) with `npm run islands`. The first launch creates a saved world at `.saves/tidelands`. Use the same command to return. A different save needs a different directory. To start a throwaway world use `WORLD_MAP=tidelands npm start`. Ordinary `npm start` keeps classic Pinefall and its replay hashes.

Open **M** or tap the minimap. Select an island on the chart or choose its name. The compass points to successive bridge approaches. The route is a set of directions, so steer around local obstacles. The plus signs mark shelters. Deliver one of each supply to the shelter on your current island. Leaving an island does not change your session, health, pack or wood. Reconnect using the same [saved profile](saves.md).

## Choosing a home

The chart faces north, with a 50 m scale. Centres below use metres east and south of spawn. Supply counts are sites including depleted crates. The live dots show available supplies. Land is the polygon area excluding bridges. Open ground counts walkable 1 m cell centres after accounting for player clearance, including roads. Use only the marked plots to estimate space for future buildings.

| Island and ID | Climate | Centre | Land m² | Open cells | Water | Food | Medkits | Trees |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Pinefall · `pinefall` | Wet forest | 0, 0 | 10,549 | 9,639 | 8 | 8 | 8 | 55 |
| Frostholm · `frost` | Cold highland | 0, −136 | 10,429.5 | 10,076 | 3 | 2 | 6 | 35 |
| Sunbreak · `sun` | Dry prairie | 136, 0 | 10,589 | 10,313 | 2 | 7 | 3 | 17 |
| Saltwick · `salt` | Salt marsh | 136, −136 | 10,619.5 | 10,229 | 7 | 3 | 2 | 45 |

Try Sunbreak for food or Saltwick for timber and water. The four climates use stable IDs `forest`, `highland`, `prairie` and `marsh`. The [layout generator](../src/core/islands.ts) fixes supply mixes and tree counts, seeds placement outside reserved areas and keeps Pinefall's streets. These counts are playtest tuning. The [terrain art](../src/web/art/coast.ts) adds snow, grass, sand and marsh colours independently of simulation. Weather has no effect yet.

Each new island reserves eight 9 × 10 m homesites, a 14 × 10 m storehouse (S), a 16 × 10 m sawmill (M) and a 16 × 10 m commons (C). Together these occupy 1,180 m² per island. Two cross streets meet the main approach. Flags and map outlines are footprint fixtures for [#19](https://github.com/Alloyium-ai/agentWorld/issues/19). No plot ownership, production or building placement is active yet.

The four two-way crossings form a loop from Pinefall north to Frostholm, east to Saltwick, south to Sunbreak and west to Pinefall. A deck measures 24 × 6 m. At 10 Hz a clear crossing takes 44 walking ticks (4.4 s), 31 running ticks (3.1 s) or 22 sprint ticks (2.2 s) with sufficient stamina. Between adjacent centres a straight run takes 175 ticks (17.5 s). Real times vary with position, obstacles and tick rate. Open water blocks every pace, jump and roll.

## Gather wood

Stand on the ground near a tree. Press **E** once when the cut prompt appears, or tap the prompt. Remain still for 10 ticks. The winner earns three raw wood, up to 24, independent of the three slots per supply. Movement, jumping or leaving cancels work. A stump keeps the tree's collision box for 600 ticks before regrowth. Each new plot is clear of these boxes. Death loses wood along with the pack. Raw wood has no lumber recipe yet.

For agents see the [scout commands](../agents/README.md#tidelands-destinations) and [wire contract](../protocol/v1/README.md#tidelands-layout-1). Try tree `log-pine0` at (−8, −5) from (−8.8, −3.3) in Pinefall. Two players can start together. Only the first eligible completion in signed roster order receives the wood.

## Scale and measurements

Run `node scripts/island-report.ts` for geometry, descriptor size with sample keys, and the 95th percentile of 10,000 local simulation steps after 500 warm-ups. The matched workload moves eight players up and down the main street. In one run on Node 24.22.3, Pinefall took 0.015 ms and Tidelands 0.030 ms per step at p95. These exclude signing, storage, rendering and network time.

For the original full-frame comparison use revision `c2386b0`. On the current branch the same command measures deltas and the equivalent full-frame bytes. Run `BOTS=0 WORLD_MAP=tidelands PORT=3288 npm start` and then `python3 scripts/benchmark.py --port 3288 --seconds 22` using the [benchmark setup](rendering.md). Repeat with `WORLD_MAP=pinefall`. The table records one pair of loopback runs in a four-CPU Linux environment, Chromium 156.0.8078.79, 1280 × 720 viewport, 800 × 450 CPU renderer. One browser plus seven agents, ten seconds warm-up, 22 seconds per camera phase. Each phase reports FPS and p95 interval in ms. Heap and backing storage are CDP readings after garbage collection, excluding GPU and process overhead.

| World | Still | Running | Turning | Descriptor B | Median WS B | Heap / backing MB | Verified action p95 |
| --- | --- | --- | --- | ---: | ---: | --- | ---: |
| Pinefall | 59.4 / 21.6 | 58.7 / 25.2 | 59.3 / 23.0 | 7,222 | 9,547 | 5.65 / 48.13 | 122 ms |
| Tidelands | 59.5 / 20.3 | 58.8 / 24.4 | 58.8 / 22.8 | 26,269 | 12,734 | 6.14 / 46.57 | 121 ms |

All seven agents reached their assigned shores and delivered at least twice. Tidelands recorded 3,568 applied actions and one unavailable target over 667 ticks. The browser exercised movement. A separate [eight-scout simulation](../test/islands.test.ts) checks two residents per island. A browser crossing test covered the north bridge, a saved rejoin and a sprint back. These samples do not establish physical GPU, WAN or high-population performance.

### Delta transport

Repeat the Tidelands benchmark on revision `97a262b` for the [delta protocol](../protocol/v1/README.md#delta-transport). Chromium received one bootstrap frame and 720 deltas in the session. After warm-up the sampled WebSocket payloads totalled 591,229 bytes, compared with 7,935,495 bytes for the same observations encoded as full frames, a 92.5% reduction. Median size was 946.5 bytes versus 12,736. This compares JSON payloads at the browser, excluding transport headers, client requests and internal traffic.

All seven agents reached their assigned island and delivered at least twice. The run recorded 670 ticks, 3,625 applied actions, one unavailable target and 122 ms p95 action latency. Still, running and turning measured 57.3, 58.6 and 59.8 FPS respectively, with 20.7, 22.9 and 22.2 ms p95 intervals. Heap and backing storage measured 6.35 and 46.55 MB. Active players and changing objects on distant islands still generate deltas. Region subscriptions remain future work.

Static terrain travels in the descriptor. The renderer loads regional props within a 64 m gap of a region's bounds and releases them past 75 m. The overview texture, bridges and map data stay resident. Simulation keeps authoritative collision everywhere. Larger worlds will need partitioned descriptors, per-region subscriptions and tests with many more islands. Track that work in [#15](https://github.com/Alloyium-ai/agentWorld/issues/15).
