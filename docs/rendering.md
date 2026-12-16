# Rendering Pinefall

Both [drawing backends](../src/web/art/view.ts) consume the same Three.js scene, camera and animated avatar poses. The browser selects WebGL 2 on accelerated devices. It selects [CPU rasterization](../src/web/art/raster.ts) when WebGL 2 is unavailable or the browser identifies a software renderer such as SwiftShader or llvmpipe. Browsers can hide that information. Use `?renderer=cpu` or `?renderer=webgl` to select explicitly. Check the `data-renderer` attribute on the scene canvas.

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
.venv/bin/python scripts/benchmark.py --seconds 10
.venv/bin/python scripts/benchmark.py --seconds 20 --uncapped
.venv/bin/python scripts/benchmark.py --seconds 10 --uncapped --renderer webgl
```

The [browser test](../scripts/benchmark.py) starts [seven headless players](../scripts/load.ts) and waits ten seconds. A 1280 × 720 Chromium player then stands still, runs back and forth and rotates continuously. The CPU count measures completed writes to the scene canvas. The WebGL count samples browser animation intervals. Both measure client-side work. Actual display scanout depends on the monitor. Only the optional uncapped benchmark disables Chromium's frame rate limiter and GPU vsync. Game clients follow their normal display clock.

## Local measurements

The initial eight-player SwiftShader test averaged 8.7 FPS with the camera still (see [#7](https://github.com/Alloyium-ai/agentWorld/issues/7)). These repeats used Chromium 156.0.8078.79 on a Linux VM with a four-CPU quota, AMD EPYC 9V74 and Node.js 24.22.3.

| Conditions | Still FPS | Run FPS | Turn FPS | p95 frame interval in ms, still / run / turn |
| --- | ---: | ---: | ---: | --- |
| WebGL 2 via SwiftShader, uncapped, 10 seconds requested per phase | 6.5 | 7.2 | 9.2 | 446.0 / 251.7 / 135.3 |
| CPU, default display clock, 10 seconds per phase | 58.8 | 59.3 | 57.5 | 21.0 / 23.3 / 26.8 |
| CPU, uncapped, 20 seconds per phase | 311.9 | 108.3 | 94.8 | 7.8 / 14.8 / 16.2 |

The WebGL back buffer settled at 864 × 486. The running phase on SwiftShader took 12.2 seconds including input dispatch delays. The default test is limited by a roughly 60 Hz browser clock. The uncapped test measures capacity on this machine. These measurements include the live multiplayer workload and local signature checks. Simulation still advances at a nominal 10 Hz. Physical GPU, mobile hardware and regional network measurements remain open.
