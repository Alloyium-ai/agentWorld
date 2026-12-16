# Rendering Pinefall

Both [drawing backends](../src/web/art/view.ts) consume the same Three.js scene, camera and animated avatar poses. The browser selects WebGL 2 on accelerated devices. It selects [CPU rasterization](../src/web/art/raster.ts) when WebGL 2 is unavailable or the browser identifies a software renderer such as SwiftShader or llvmpipe. Browsers can hide that information. Use `?renderer=cpu` or `?renderer=webgl` to select explicitly. Check the `data-renderer` attribute on the scene canvas.

## Choose a renderer

Open **Esc → Graphics** to change the renderer or resolution in place. The game keeps the same player, inventory, camera direction and connection. Settings apply to the current page. A fresh page starts a new character in this pilot.

- **Automatic** requests a high-performance WebGL 2 context with antialiasing, then uses the fallback described above if needed.
- **WebGL 2** requests the Three.js renderer even on a known software implementation. Without a WebGL 2 context, the scene still falls back to CPU. On Chrome, check `chrome://gpu` for **WebGL2 · Hardware accelerated**. If acceleration is disabled, check **Use graphics acceleration when available** in `chrome://settings/system` and relaunch Chrome. A WebGL context alone does not prove that a physical GPU is in use.
- **CPU** draws at reduced detail and has a fixed pixel budget. Leave Automatic selected if forcing WebGL reports **Software WebGL 2** and runs slowly.

On WebGL, **Adaptive** starts with a 1080p pixel budget and adjusts between 720p and 1440p after sustained frame-time changes. **Native** follows device resolution up to a 2× pixel ratio and a 3840 × 2160 pixel budget. **Performance** draws up to 720p and can scale down to 420,000 pixels. Known software WebGL uses at most 420,000 pixels outside Native. These limits affect the scene only. For a repeatable starting point, append `?renderer=webgl&quality=adaptive&stats=1` to the world URL. Use `&` to preserve existing parameters such as a manifest pin.

The on-screen FPS meter is visible by default. It starts sampling after the first scene draw and updates about four times per second using the most recent second of animation frames. Press **P** to toggle it or use `?stats=0` to start with it hidden. Graphics shows the actual drawing-buffer dimensions, the 95th percentile frame interval over roughly one second and the most recent time from submitting an action to receiving its verified result. FPS measures browser animation callbacks. Display refresh, simulation ticks and action latency are separate measurements. All graphics diagnostics stay in the browser.

## Movement under delay

The world advances at a nominal 10 Hz. Both drawing paths interpolate between verified positions and hold at the last known position during a stall. The browser samples held movement once per new tick and can have [three distinct moves pending](../protocol/v1/README.md). Other actions wait for outstanding results. The authoritative simulation and the default one-at-a-time headless client behavior are unchanged.

## Drawing on the CPU

- Project indexed mesh vertices and interpolate reciprocal depth across visible triangles. Use the world camera and the same occlusion decisions as the accelerated view. The depth buffer lets actors move behind buildings.
- When the camera matrix is unchanged, reuse the scenery colour and depth buffers. Redraw animated joints, visible supplies and moving contact shadows every frame. Rebuild the backdrop on camera movement or resize.
- Sample the ground in perspective along horizontal scanlines. Bake static prop shadows once at startup. Reduce decorative grass, road stones and distant scenery. Keep all interactive landmarks and collision surfaces.
- At 16:9 the CPU view uses at most 800 × 450 internal pixels. The UI, projection labels and input stay in CSS pixels. The WebGL view adapts resolution to frame cost. A future asset needs a CPU-compatible indexed, opaque vertex-colour representation. Arbitrary glTF materials, animation shaders and transparent effects are outside this fallback.

## Reproduce the benchmark

Run an isolated world with the current browser build and no bundled agents. The test requires an empty loopback origin. Use a different `BUS_PORT` if another world is running.

```sh
npm ci --ignore-scripts
npm run build
BOTS=0 PORT=3108 BUS_PORT=16150 npm start
```

In another terminal, use Python 3.10 or newer and Playwright. A system Chromium executable on PATH takes precedence over Playwright's Chromium.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install playwright
.venv/bin/python -m playwright install chromium
.venv/bin/python scripts/steering.py
.venv/bin/python scripts/benchmark.py --seconds 10
.venv/bin/python scripts/benchmark.py --seconds 20 --uncapped
.venv/bin/python scripts/benchmark.py --seconds 10 --uncapped --renderer webgl
```

The [steering check](../scripts/steering.py) uses a single CPU-rendered player. It adds 65 ms of delay each way and 0–30 ms of inbound jitter. It measures forward displacement over 31 steady ticks while holding Shift + W, then checks that the player stops after release. In two loopback Chromium runs, the client at `291d10a` moved on 16 and 15 of 31 ticks. The updated client moved on all 31 both times. This measures continuity of input under a particular delay pattern. It provides no estimate of GPU throughput.

The [browser test](../scripts/benchmark.py) starts [seven headless players](../scripts/load.ts) and waits ten seconds. A 1280 × 720 Chromium player then stands still, runs back and forth and rotates continuously. The CPU count measures completed writes to the scene canvas. The WebGL count samples browser animation intervals. Both measure client-side work. Actual display scanout depends on the monitor. Only the optional uncapped benchmark disables Chromium's frame rate limiter and GPU vsync. Game clients follow their normal display clock.

## Earlier local measurements (CPU fallback rollout)

The initial eight-player SwiftShader test averaged 8.7 FPS with the camera still (see [#7](https://github.com/Alloyium-ai/agentWorld/issues/7)). These repeats used Chromium 156.0.8078.79 on a Linux VM with a four-CPU quota, AMD EPYC 9V74 and Node.js 24.22.3.

| Conditions | Still FPS | Run FPS | Turn FPS | p95 frame interval in ms, still / run / turn |
| --- | ---: | ---: | ---: | --- |
| WebGL 2 via SwiftShader, uncapped, 10 seconds requested per phase | 6.5 | 7.2 | 9.2 | 446.0 / 251.7 / 135.3 |
| CPU, default display clock, 10 seconds per phase | 58.8 | 59.3 | 57.5 | 21.0 / 23.3 / 26.8 |
| CPU, uncapped, 20 seconds per phase | 311.9 | 108.3 | 94.8 | 7.8 / 14.8 / 16.2 |

The WebGL back buffer settled at 864 × 486. The running phase on SwiftShader took 12.2 seconds including input dispatch delays. The default test is limited by a roughly 60 Hz browser clock. The uncapped test measures capacity on this machine. These measurements include the live multiplayer workload and local signature checks. Simulation still advances at a nominal 10 Hz. Physical GPU, mobile hardware and regional network measurements remain open.
