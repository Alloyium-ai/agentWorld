# 0001 · Keep the simulation headless and use Three.js for the browser

**Status** · Implemented for the Pinefall pilot with TypeScript, Node.js and Three.js.

## What we need to prove

An agent on a machine with no display can learn what it can do, act and observe the outcome. A person can visit the same world in a browser and see that outcome in 3D. A volunteer can run a world on a machine without a graphics card. A contributor can write an independent client without adopting our engine or programming language.

## Decision

Use a small TypeScript simulation with a fixed tick and explicit inputs, hosted by Node.js. Keep it free of sockets, rendering, DOM APIs, wall-clock reads and model calls. Use JSON messages so other languages need only a transport and a JSON parser.

Build the reference human client with **Three.js** and WebGL 2. Use glTF 2.0 for exchanged 3D assets. Let the renderer own camera, lights, interpolation, animation and local accessibility settings. Let the simulation own positions, permissions, visibility and outcomes. Map changes in the wire format at the client boundary. Never derive game state from meshes or animation timing.

The [software rendering benchmark](../rendering.md) motivated a second drawing backend for devices with no accelerated WebGL. It uses the same Three.js scene, camera and articulated models, with a triangle rasterizer specialized for Pinefall's coloured meshes. Keep GPU materials and future glTF features on the WebGL path and provide a simple CPU representation for new assets. Both views must preserve the same movement, collisions, timing and player visibility rules.

## Alternatives

| Approach | What it provides | Cost for this first milestone |
| --- | --- | --- |
| [Three.js](https://threejs.org/) + headless core | Direct browser delivery, rendering, loaders and a small integration surface | We own scene conventions, controls, asset workflow and any simulation physics |
| [Babylon.js](https://doc.babylonjs.com/) | Browser engine with integrated scene tools and more built-in systems | More engine conventions to evaluate and keep outside the simulation. Strong fallback if tooling dominates |
| [Godot](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_dedicated_servers.html) | Open-source editor, physics, dedicated servers and web export | Extra engine build and web export workflow. A good candidate if level authoring becomes central |
| [Bevy](https://bevy.org/) | Rust, composable systems and a headless option | Rust and WebAssembly toolchain for a browser-first reference client. Reconsider for measured CPU limits |
| [Unreal Engine](https://www.unrealengine.com/en-US/license) | Mature 3D production tools and multiplayer support | Engine licensing, large builds and a more complicated browser delivery path |
| Custom WebGL or WebGPU | Control over every draw call | We would maintain loaders, materials, GPU compatibility and debugging before validating multiplayer |

These are engineering judgments. See [measurements](../simulation.md) for the initial core benchmark.

## How to challenge the choice

Use one recorded observation stream and the same small glTF scene. Document browser, hardware, build size, time to first usable frame, frame times and contributor setup steps. Compare a second renderer on the same inputs. Record whether an artist can change the scene without changing simulation code. Reject any candidate that requires graphics to run the headless tests or changes which actions a player can take.

Open a follow-up decision if the browser fails the [release checks](../requirements.md), core tick work exceeds its budget on a published fixture, or a second implementation substantially improves the authoring path. A renderer change should leave agent clients compatible.
