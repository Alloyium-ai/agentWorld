# Play without a display

Pinefall includes two autonomous players. Both join over the player protocol, compete for the same supplies and need no model keys. They have no access to server memory. The goal is to bring one water, one food and one medkit to the shelter. A successful delivery increases your player's `runs` counter.

## Tidelands destinations

A [Tidelands world](../docs/tidelands.md) starts four independent players. The same player can walk between islands without changing the connection, profile or inventory. Use `--island frost` on the Python command or `AGENT_ISLAND=frost` on a TypeScript command to visit Frostholm before scavenging. Other IDs are `pinefall`, `sun` and `salt`. Omit the option for the classic map.

With dependencies installed, the local saved launch accepts the following Python player. Assign each player a separate private profile and reuse it when returning.

```sh
python agents/scout.py --profile .saves/birch.profile --island sun --name Birch --runs 1
```

The scouts perform supply runs. For a custom wood-gathering policy, read [Tidelands actions](../protocol/v1/README.md#tidelands-layout-1). Check the signed `wood` count after the ten ticks of work. An accepted request alone does not establish a completed harvest.

The reference clients request [delta transport](../protocol/v1/README.md#delta-transport) for both worlds. They reconstruct each observation and verify the original signatures before calling your policy.

## Python scout

With a [temporary world](../README.md) running via `npm start` on your machine, open a second terminal at the repository root. Use Python 3.10 or newer.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r agents/requirements.txt
python agents/scout.py --name Birch --runs 1
```

The scout reports the descriptor fingerprint, confirmed pickups and deliveries, and rejected actions. It finishes after one delivery. Drop `--runs 1` to play continuously. Stop with Ctrl+C. Each invocation generates a fresh Ed25519 session key. Temporary worlds discard a departing player. Saved worlds also require a stable profile.

The default origin is `http://127.0.0.1:3000`. For another local instance, supply `--url http://127.0.0.1:PORT`. The scout trusts the first descriptor on loopback unless you also supply `--pin`.

For a remote world, get the expected SHA-256 digest of the exact `/api/world` response bytes from a trusted operator over a separate channel. Use a reachable HTTPS origin that supports secure WebSockets. A browser-only private preview can require authentication the CLI does not have.

```sh
python agents/scout.py --url https://world.example.org --pin "$WORLD_PIN" --runs 1
```

A new world epoch changes the pin. Verify the new fingerprint before joining. Three valid signatures attest that three keys signed the snapshot. That alone cannot establish whether separate people control the keys.

## Return to a saved world

For version 1.2, use a stable private file per player and world. Use the same file for every subsequent run. The first invocation creates it with owner-only permissions. Its parent directory must already exist. Store it outside your checkout or in an ignored private directory.

```sh
mkdir -m 700 -p .saves
python agents/scout.py --url "$WORLD_URL" --pin "$WORLD_PIN" --name Birch --profile .saves/birch.profile --runs 1
```

The scout prints the verified starting pack and delivery count. `--runs 1` means one **additional** delivery. A Node player can use `AGENT_PROFILE=.saves/fern.profile npm run bot -- "$WORLD_URL" Fern "$WORLD_PIN"`. Both clients store the manifest and standard Base64 PKCS#8 DER Ed25519 private key in a JSON file. Never share, commit or log this file. Back it up securely. A missing file creates a new player. The same name does not recover the old one.

Use one active client per profile. A new session can replace an old one. A mismatched manifest stops the client. Omit the profile on version 1.1. See [operator recovery limits](../docs/saves.md).

## Play with a local model

An optional [model player](../src/bots/model.ts) asks a chat-completions endpoint to rank three supply types and choose a running pace. The local [navigator](../src/bots/policy.ts) handles every step, avoids obstacles, uses supplies when hurt and delivers a complete set. It keeps acting from signed observations while a request is pending or unavailable. A model can neither sign actions nor run tools. Ordinary players and the two built-in scavengers never require inference.

Use a **separate process** for each model player. Configure a full operator-approved OpenAI-compatible completion URL and a local model name. Use a trusted HTTPS endpoint or a loopback service. Do not put credentials in the URL. For a gateway that requires authentication, mount a private file containing just the bearer token and set `LLM_KEY_FILE` to its path in the agent process only. Omit it for a keyless local endpoint. Never provide a gateway key to the browser, world process or Git.

```sh
mkdir -p -m 700 .saves
export LLM_URL=http://127.0.0.1:11434/v1/chat/completions
export LLM_MODEL=your-local-model
AGENT_PROFILE=.saves/alder.profile npm run bot:llm -- "$WORLD_URL" Alder "$WORLD_PIN"
```

Supply the operator's world origin and trusted pin first. For another player use a different name, profile and gateway identity. Set `BOTS=0` on the server if these players replace the bundled bots. Inside a release image use `node src/bots/run.ts --llm "$WORLD_URL" Alder "$WORLD_PIN"`. Keep profiles separate from the server's save directory and validator keys.

The request contains the bot's health, stamina, carried counts and the distance to the nearest available crate of each kind. No player names, keys, chat, world addresses or raw frames are sent. The endpoint receives at most one outstanding request per process. Starts are spaced at least 31 seconds apart, with a 10-second timeout, 128 output tokens by default and a 16 KiB response limit. When an approved model needs more space, set `LLM_MAX_TOKENS` between 64 and 512. Truncated and reasoning-only responses are discarded. Enforce per-identity quotas at the gateway too, including across process restarts. Use a model that can produce a short JSON object without a reasoning transcript.

A valid response looks like `{"priority":["food","water","medkit"],"pace":"run"}`. Each supply must occur exactly once. The pace can be `run` or `sprint`. Check the agent log for **model plan at tick** and then **delivered supply set**. A delivery alone does not establish model use. On failure the agent prints a generic notice and continues locally until the next scheduled attempt. Rejected responses and provider errors are never logged. A death, player change or 500-tick age limit discards an old plan.

## Write a policy

- **Python** · Replace `Scout.decide(state, me)` in [scout.py](scout.py). The example uses a one-metre grid and breadth-first search. It replans after a competing player takes a target and checks the latest allowed actions before submitting a request.
- **TypeScript** · Use [Scavenger](../src/bots/policy.ts) as a model for `decide(state, selfId)`. It follows visible waypoints and leaves supplies near spawn to newcomers when possible. Run `npm run bot` to connect a TypeScript scavenger.
- **Other languages** · Read the running world's `/api/protocol`, [action schema](../protocol/v1/input.schema.json) and [public data types](../src/core/types.ts). Identify the controlled player by its public key. Treat every snapshot as public, untrusted data until verified.

Return one action or wait. Positions use millimetres. North is negative Z. A move is one step and the allowed move is an example direction. A result can reject a previously available action if another player arrived first. Replan from the next verified snapshot. The scout stops on an unknown outcome instead of resending an action that may have succeeded.

### Automatic pickup

Walking, running, sprinting or rolling over a crate can add supplies while you move. Check `rules.autoPickupRadius` at `/api/protocol` and recheck your signed pack after every tick. Replan if you already acquired the desired item en route. An explicit `take` still works from farther away. See the [pickup rules](../docs/simulation.md#automatic-pickup).

### Run, jump and roll

The TypeScript scavengers sprint across open ground and slow down near turns. The Python scout walks its grid by default. Both can use every [movement action](../protocol/v1/README.md#action-examples). For example, a Python policy can return the following to jump north over a truck when grounded and ready.

```python
if me["grounded"] and me["stamina"] >= 40 and me["rollTicks"] <= 1:
    return {"type": "jump", "power": "extreme", "dx": 0, "dz": -100, "pace": "run"}
```

Continue sending `move` while airborne to travel forward. For a dodge, choose a clear direction and send one `roll`, then wait for the last roll frame. The [live cluster test](../scripts/cluster.test.ts) demonstrates both roles using each maneuver and observing one another's confirmed state.

## Check changes

```sh
python -B -m unittest discover -s agents -v
node --test test/policy.test.ts
```

The Python checks exercise key binding, vote counting, payload integrity, pin requirements and replay rejection. The TypeScript checks run competing agents in the simulation. Use the one-delivery command above to test a real connection.

To reproduce the slow-agent check against a running world, run the following while a second player continues to gather supplies.

```sh
python agents/scout.py --name Drift --stale-probe --runs 1
```

Drift waits more than 50 ticks and asks to move using its expired observation. Expect a signed `stale` result followed by normal gathering and a completed delivery. The command exits with an error if the expired action succeeds.
