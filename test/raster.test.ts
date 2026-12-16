import test from 'node:test';
import assert from 'node:assert/strict';
import { Mesh, PerspectiveCamera, PlaneGeometry } from 'three';
import { Batch } from '../src/web/art/geometry.ts';
import { RasterView, Surface } from '../src/web/art/raster.ts';

test('scanlines meet at a shared edge and resolve occlusion in either draw order', () => {
  const buffer = new Surface(8, 8);
  buffer.triangle(0, 0, 1, 8, 0, 1, 8, 8, 1, 1);
  buffer.triangle(0, 0, 1, 0, 8, 1, 8, 8, 1, 1);
  assert(buffer.pixels.every((p) => p === 1));
  buffer.triangle(-10, -10, 2, 20, -10, 2, 0, 30, 2, 2);
  buffer.triangle(-10, -10, 0.5, 20, -10, 0.5, 0, 30, 0.5, 3);
  assert(buffer.pixels.every((p) => p === 2));
  assert(buffer.depth.every((z) => z === 2));
});

test('reciprocal depth interpolates across triangles and ignores zero-area facets', () => {
  const buffer = new Surface(8, 8);
  buffer.triangle(0, 0, 1, 8, 0, 5, 0, 8, 1, 1);
  buffer.triangle(0, 0, 3, 8, 0, 3, 0, 8, 3, 2);
  buffer.triangle(0, 0, 9, 1, 1, 9, 2, 2, 9, 3);
  assert.equal(buffer.pixels[1], 2);
  assert.equal(buffer.pixels[6], 1);
  assert.equal(buffer.pixels[63], 0);
  assert(!buffer.pixels.includes(3));
});

function block(color: number, z: number) {
  const batch = new Batch();
  batch.box(color, 0, 2, 0, 2, 2, 1);
  const box = batch.mesh();
  box.position.z = z;
  return box;
}

test('stationary camera caches scenery and depth while moving objects remain live', () => {
  let frame: Uint8ClampedArray = new Uint8ClampedArray();
  const context = {
    save() {},
    restore() {},
    setTransform() {},
    getImageData: () => ({ data: new Uint8ClampedArray(16 * 16 * 4) }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData(image: ImageData) {
      frame = image.data;
    }
  };
  const canvas = { getContext: () => context } as unknown as HTMLCanvasElement;
  const floor = new Mesh(new PlaneGeometry(130, 130));
  floor.geometry.computeBoundingBox();
  const wall = block(0xff0000, 0);
  const actor = block(0x00ff00, -2);
  const view = new RasterView(canvas, floor, { ...canvas, width: 16 } as HTMLCanvasElement, [wall]);
  const camera = new PerspectiveCamera(55, 1, 0.075, 490);
  camera.position.set(0, 2, 6);
  view.resize(128, 128, 0.5);
  const sample = () => {
    view.render(camera, [actor], []);
    const center = (32 * 64 + 32) * 4;
    return frame[center] > frame[center + 1] ? 'red' : 'green';
  };
  assert.equal(sample(), 'red');
  actor.position.z = 2;
  assert.equal(sample(), 'green');
  actor.position.z = -2;
  assert.equal(sample(), 'red');
  camera.position.z = -0.8;
  assert.equal(sample(), 'green');
  view.resize(64, 64, 1);
  assert.equal(sample(), 'green');
  view.dispose();
});
