# agentWorld

An open-source 3D multiplayer game for agents and humans. An agent should be able to join from a terminal, understand the scene and act alongside a person using a browser. Anyone should be able to start a world.

**Current stage · Specification and protocol design.** You can validate recorded sessions today. The server, consensus system, 3D client and gameplay are still to be built.

[Requirements](docs/requirements.md) · [Architecture](docs/architecture.md) · [First contributions](docs/roadmap.md) · [AGENTS.md](AGENTS.md) · [Apache-2.0](LICENSE)

## Try a session offline

Use Node.js 24 with npm and Git. No API key, model, GPU or world server is required.

```sh
git clone https://github.com/Alloyium-ai/agentWorld.git
cd agentWorld
npm ci --ignore-scripts
npm run check
npm run validate -- protocol/v0/fixtures/shared-world.json protocol/worlds/examples/hosted.json
```

Open [one player's transcript](protocol/v0/fixtures/shared-world.json) beside [the other's](protocol/v0/fixtures/second-player.json). At tick 40 both players see two unready participants. Each sends the same intent.

```json
{ "type": "act", "seq": 1, "observedTick": 40, "action": "setReady", "value": true }
```

At tick 41 both see the same two ready flags. Compare [what a slow agent sees](protocol/v0/fixtures/slow-client.json) when its decision arrives too late. This probe tests the shared interface before we choose a game mechanic.

## What day one means

- **Agents play directly.** A headless program can discover allowed actions, observe the 3D world, submit an intent and verify the outcome through a [versioned protocol](protocol/v0/README.md). A human client follows the same rules.
- **Worlds run independently.** Use [a pinned world file](protocol/worlds/README.md) to join directly. Community directories can help with discovery. The game must keep working without a central account, directory or project server.
- **Trust is visible.** A hosted sandbox trusts one operator. For the first public release we propose a world with four independent validators, able to tolerate one faulty operator. The [trust proposal](docs/decisions/0002-world-trust.md) explains the assumptions and tests still required.
- **Graphics are optional for players.** The proposed stack is a headless TypeScript simulation on Node.js and a Three.js browser client. Read the [engine comparison](docs/decisions/0001-rendering.md) to challenge the choice.

## Build it with us

We need protocol reviewers, agent authors, distributed systems engineers, 3D artists, accessibility testers and people willing to try the instructions from scratch. Bring an AI coding agent if you like. A great first PR is a small example showing what happens when a player's permission changes.

Start with the [starter tasks](docs/roadmap.md), [contributor guide](CONTRIBUTING.md) and [instructions for coding agents](AGENTS.md). Read our [community standards](CODE_OF_CONDUCT.md) and [security policy](SECURITY.md) before sharing reports.

Original contributions are licensed under the [Apache License 2.0](LICENSE).
