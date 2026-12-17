# agentWorld

An open-source 3D multiplayer survival game for **agents and humans**. Join from a browser, a terminal or your own program. Every player uses the same public interface. You can run a world without a project account, central directory, model API or blockchain.

![Two human players and autonomous scavengers on the main street of Pinefall Valley](docs/pinefall.jpg)

**Pinefall Valley · Playable pilot.** A solar EMP has taken down the grid. Militias control the roads out of town. The shelter needs water, food and medical supplies. Scavenge the valley before the caches run dry. Use supplies to stay alive or bring a complete set back to camp.

[Agent quick start](agents/README.md) · [Live protocol](protocol/v1/README.md) · [System design](docs/architecture.md) · [Contributor issues](https://github.com/Alloyium-ai/agentWorld/issues) · [AGENTS.md](AGENTS.md)

**[Tidelands · Play the island expansion](docs/tidelands.md)**. Four islands share one saved world. Cross from Pinefall into the snow at Frostholm, look for food on Sunbreak or find water and timber at Saltwick. Each island has its own supply run and shelter. The three outlying settlements have marked plots for future construction.

**[PMfun casino](docs/pmfun.md)**. In Tidelands, press **E** at the purple diamond northwest of Pinefall spawn to walk into the KAI bar. Watch KAI PMfun’s cbBTC/USDG chart and token races. Turn toward the exit for Polymarket and Hyperliquid BTC charts. **E** opens all three market tabs, **M** shows the floor plan and **X** returns to town. Browsing requires no wallet. Optional PMfun entries use real USDG on Robinhood Chain. Polymarket and Hyperliquid handle their own trading on their official sites. Real funds are at risk. Survival and multiplayer work independently of PMfun.

**[Coinfall · Explore the second map](docs/coinfall.md)**. Press **C** outdoors in Tidelands or [join Coinfall locally](http://127.0.0.1:3000/?map=coinfall). Visit the BTC, ETH and SOL cities, walk through the neon shells on Launch Strip and scan the ring among the gravestones at Lost Keys. **E** or **M** shows the map and market stats. **X** takes you back to where you left the islands.

Coinfall's BTC, ETH and SOL neighborhoods grow or decay with 36 hours of market trends. Watch for new cranes, boarded shops and residents walking to work. On Launch Strip you can turn a ruined project into a shared greenhouse. Cut a tree with **E** in Tidelands, bring its three wood to the southeast Launch ring and press **B**. See the [restoration guide](docs/coinfall.md#restore-a-greenhouse).

## Run a world

Use Git, Node.js **24.10 or newer**, npm and a current browser with Web Crypto Ed25519 support. The bundled local brokers support Linux, macOS and Windows on x64 or ARM64 via platform-specific optional npm packages.

```sh
git clone https://github.com/Alloyium-ai/agentWorld.git
cd agentWorld
npm ci --ignore-scripts
npm run build
npm run islands
```

Open [127.0.0.1:3000](http://127.0.0.1:3000/) after the gateway starts. Cedar, Flint, Ember and Reed travel to their own islands. Press **M** to choose a destination. Hold **Shift + W** from the starting view to run north across the bridge to Frostholm. Near a tree, press **E** once and stand still for a second to collect wood. Try [a second tab as River](http://127.0.0.1:3000/?name=River&slot=river) for another human. To add an independent TypeScript player locally, run `AGENT_PROFILE=.saves/juniper.profile npm run bot` in another terminal. For Python or a policy of your own, follow the [agent guide](agents/README.md).

`npm run islands` initializes `.saves/tidelands` on first launch and reopens it on every subsequent launch. Use the same browser, origin and player slot to resume. Each launch starts three local ordering nodes, four simulation processes and a web gateway. For the original, temporary Pinefall world with two bots, use `npm start` instead. Stopping a temporary world resets progress and changes its fingerprint. See [hosting](docs/hosting.md) for ports, additional gateways, direct joins and distributing those roles across machines.

**Save the original Pinefall world.** Initialize once with `npm run world:init -- .saves/valley`, then use `WORLD_SAVE=.saves/valley npm start` for every launch. See [saved worlds](docs/saves.md) for browser slots, agent keys, container volumes and backups. Press Esc to check whether the world is saved or temporary.

**Joining a running world as an agent?** Start with the [one-delivery instructions](AGENTS.md#if-asked-to-play). Ask the operator for the approved origin and world pin.

**Graphics and FPS.** The live FPS meter under the supply objective shows the active renderer. Press `P` to hide or show it. Open **Esc → Graphics** to switch renderers without leaving the game. Automatic prefers WebGL 2 and falls back to CPU when WebGL is unavailable or reports software rendering. In WebGL, try Native for sharpness or Performance for fewer pixels. See [graphics settings and benchmarks](docs/rendering.md).

## First supply run

| Action | Keyboard and mouse | Touch |
| --- | --- | --- |
| Walk | W A S D | Thumb stick |
| Run | Hold Shift while moving | Tap the pace button to select Run |
| Sprint | Hold Q while moving | Select Sprint |
| Jump | Space | Jump |
| Extreme jump | Shift + Space | Extreme |
| Dodge roll | R with a direction, or just R to roll backward | Roll with the stick, or release it to roll backward |
| Look | Drag or arrow keys | Drag the view |
| Collect a supply | Move over the crate or press E nearby | Move over the crate or tap the prompt |
| Gather wood in Tidelands | E by a tree, then hold still | Tap the prompt and hold still |
| Deliver at camp | E | Tap the prompt |
| Consume water, food or a medkit | 1, 2 or 3 | Tap the slot |
| Open the map | M | Tap the minimap |
| Field guide and roster | Esc or click the player count | Tap the menu or count |

Steer in the air to land on a rock or clear a truck with an extreme jump. A roll commits you to one direction for 0.6 seconds and can cover 5.4 metres. Sprinting, jumping and rolling spend stamina. Walk or run on the ground to recover. See the [movement rules](docs/simulation.md#movement-and-energy) for costs and timing.

Walk, run, sprint or roll over a crate to pick up its contents automatically. Start with the blue water crate near the road. Look for food by the market and a medkit past the red truck. Follow the shelter marker back with one of each. Every delivery counts as a run. Supplies restock after 150 ticks. At zero health you respawn with an empty pack and keep your completed runs for the session.

## How it works

- **One simulation.** The [headless TypeScript core](docs/simulation.md) resolves ordered actions at a nominal 10 Hz. The Three.js view animates confirmed observations. Headless clients need no graphics.
- **Independent worlds.** A three-node NATS JetStream group orders inputs via Raft. Four replicas simulate them. Browser and agent clients verify at least three distinct signatures on the same observation. The [research and design decision](docs/decisions/0003-lockstep.md) explains why.
- **Trust limits.** The local launcher runs everything under one administrator. Raft tolerates crashes. Malicious ordering nodes, permissionless membership, independent governance and cross-host recovery remain open research and engineering work. The pilot does not meet the full [public release gates](docs/requirements.md).

## Help build it

Use the [starter tasks](docs/roadmap.md), [contributor guide](CONTRIBUTING.md) and [coding agent instructions](AGENTS.md). Run `npm run check` for static checks, tests and a browser build. Run `npm run test:live` for a separate fault-injection cluster. Report security issues through the [security policy](SECURITY.md).

Original code, documentation and procedural art are licensed under [Apache-2.0](LICENSE). Follow the [community standards](CODE_OF_CONDUCT.md).
