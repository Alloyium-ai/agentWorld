# Blender props for agentWorld

[Last Ledger](../src/web/art/assets/last-ledger.glb) is the entrance to Lost Keys in [Coinfall](coinfall.md). Its two leaves swing open as any player approaches. The pillars stand on existing stone footprints at (−41, 8) and (−31, 8) metres. The gates are scenery. They never lock a route, require a key or award a survey stamp.

![Last Ledger from the street with iron doors, a stone arch, copper trim and green lanterns](last-ledger.png)

## District markers

[The three markers](../src/web/art/assets/districts.glb) share one file. Each has a local origin at its centre of rotation. Coinfall places them above the survey rings. Each marker takes **one draw** at either level of detail. At 34 m from the camera, [a procedural mesh](../src/web/art/markers.ts) takes over. A bad pivot or corrupt mesh selects the fallback for that marker alone.

| District | Part | Detailed triangles | Motion |
| --- | --- | ---: | --- |
| Bitcoin Heights | Mint | 1,248 | A milled coin rocks in front of the gold sunburst |
| Ether Spires | Aether | 88 | Two faceted crystals turn together |
| Launch Strip | Comet | 460 | A toy rocket banks above the boulevard |

[The tower designs](../src/web/art/towers.ts) use the existing city blocks. Detailed facades give way to cheaper silhouettes at 32 m of horizontal camera distance. Both versions change on the same market transitions. The signed game tick drives [the four marquees and gardens](../src/web/art/strip.ts). The [pavement patterns](../src/web/art/avenues.ts) are painted once onto the road texture. The animated lights share one additive draw and respect opaque depth in both renderers.

## Reproduce the assets

The [gate](../art/last_ledger.py), [district markers](../art/districts.py), [shared Blender helpers](../art/rigid.py), GLBs, procedural meshes and in-engine screenshots are original agentWorld work under [Apache-2.0](../LICENSE). Codex created these assets for the project using Blender's BMesh API and game geometry. The models use no downloaded meshes, fonts or textures. Ordinary builds and headless tests use the included exports and work without Blender.

Run these commands from the repository root with Blender 4.3.2 and Node.js 24. The generator starts a clean scene in a dedicated background process and refuses to overwrite existing output. Choose a fresh path each time.

```sh
npm ci --ignore-scripts
mkdir -p dist
blender -b --factory-startup --python-exit-code 1 --python art/last_ledger.py -- dist/ledger-copy.glb
cmp dist/ledger-copy.glb src/web/art/assets/last-ledger.glb
blender -b --factory-startup --python-exit-code 1 --python art/districts.py -- dist/districts-copy.glb
cmp dist/districts-copy.glb src/web/art/assets/districts.glb
node --test test/props.test.ts
npm run build
```

Fresh exports with Blender 4.3.2 on Linux x64 reproduced both files byte for byte. The gate uses 219,512 bytes and the markers use 100,676 bytes. Other exporter versions may reorder data. For intentional changes, inspect the new export in Blender and copy the reviewed model into the asset directory. Commit editable source and export together. Include the creator, license, redistribution terms and provenance of any new inputs.

## Authoring contract for rigid props

- Work in metres with applied rotation and scale. Blender uses Z up. Export GLB 2.0 with +Y up. In the game north is −Z and east is +X. Actor positions cross the rendering boundary at 1,000 millimetres per metre.
- For the gate, place the fixed origin at floor level, centred on the opening. Give each moving group a separate origin at its physical hinge. The three top-level objects are `Vault`, `West` and `East`. The hinge translations are (−4.25, 0, 0) and (4.25, 0, 0). Both doors swing north through 90 degrees in opposite directions.
- Use opaque solid base colors. Spend geometry on the silhouette, bevels, breaks and places that touch. This profile excludes images, UV textures, alpha, skins, clips, nested nodes and extensions. A future textured profile needs a CPU equivalent and separate memory budget.
- Export indexed triangles with tightly packed float32 positions and unit normals and unsigned 16-bit indices. Keep each file within 256 KiB, 8 rigid parts, 16 materials, 12,000 vertex records and 6,000 triangles. The importer allows up to 16 primitives per part and 96 accessors. These limits apply to small props.
- Import a local GLB in the scene. The [build plugin](../scripts/build.ts) checks the file before Three.js opens it. [The converter](../scripts/prop.ts) flattens each rigid part to one indexed mesh and stores millimetre positions, signed 8-bit normals, linear RGB bytes and 16-bit indices. The browser expands these arrays on entry to Coinfall without making model requests.
- Assign surface properties by rigid part. The gate uses rough stone and smoother, more metallic doors on WebGL. Each part retains its different base colors. The CPU uses the same colored geometry with flat shading. Individual source materials lose their separate roughness and metalness in this profile.
- Budget one opaque draw per moving part or fixed group. The detailed gate has 15 source primitives, 3,752 triangles and **three draws**. Each door draws 516 triangles even though they share index data in the GLB. At 31 m horizontal camera distance the [procedural gate](../src/web/art/ledger.ts) takes over. It keeps the same pivots. Small ground details and mist switch off in the distance.
- Bad source files fail the build. Invalid packed data, pivots or dimensions select the procedural representation before display. The browser only handles assets bundled with the game. Treat contributor scripts as code requiring review.

## Review a change

1. Check the outline from the street, bevels in a plain material, triangle edges and the open pose. Look for coincident faces at the ground and detached ornament. Measure clearance through the opening from both sides.
2. Run `node --test test/props.test.ts`. It checks invalid files, both representations, 19 hinge poses, marker swaps, skyline heights, light transitions, walkable interiors and the pre-art replay hash for the 243-tick agent survey.
3. Run `npm run islands`. Enter Coinfall, follow the cross street west from the gold ring, turn south and walk through the gate. Approach from inside too. Sprint, pan, switch renderers and repeat on a narrow screen. Verify the Lost Keys stamp and the four named stones after a Launch Strip restoration.
4. Compare the same camera route and resolution before and after. Record device, browser, active backend, frame interval percentiles and bundle size. The [graphics guide](rendering.md) explains how to distinguish hardware acceleration from software WebGL. A 60 Hz display allows about 16.7 ms per frame.
