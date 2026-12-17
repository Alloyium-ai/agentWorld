import { Mesh, MeshStandardMaterial } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PackedProp } from '../src/web/art/prop.ts';

function check(value: unknown, message: string): asserts value {
  if (!value) throw Error('Invalid prop: ' + message);
}

// Reject resources and expensive features BEFORE invoking the general-purpose loader.
// Only a flat forest of named, indexed, opaque, untextured rigid parts is supported.
function preflight(data: Uint8Array) {
  check(data.length >= 28 && data.length <= 256 * 1024, 'size');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const word = (i: number) => view.getUint32(i, true);
  const end = 20 + word(12);
  check(word(0) === 0x46546c67 && word(4) === 2 && word(8) === data.length &&
    word(16) === 0x4e4f534a && end + 8 <= data.length && end % 4 === 0 &&
    word(end+4) === 0x004e4942 && end + 8 + word(end) === data.length, 'GLB chunks');
  const doc = JSON.parse(new TextDecoder().decode(data.subarray(20, end)), (key, value) => {
    check(!['uri', 'extensions', 'sparse', 'extras', '__proto__', 'constructor', 'prototype'].includes(key),
      'unexpected property ' + key);
    return value;
  });
  const keys = ['asset','scene','scenes','nodes','materials','meshes','accessors','bufferViews','buffers'];
  check(Object.keys(doc).every(k => keys.includes(k)) && doc.asset.version === '2.0' &&
    doc.buffers.length === 1 && doc.buffers[0].byteLength <= word(end) &&
    doc.scenes.length === 1 && doc.scene === 0, 'embedded scene');
  const nodes = doc.scenes[0].nodes;
  check(Array.isArray(nodes) && nodes.length > 0 && nodes.length <= 8 &&
    nodes.length === doc.nodes.length && nodes.length === doc.meshes.length, 'part count');
  const names = new Set<string>();
  let triangles = 0, vertices = 0;
  for (const [i, node] of doc.nodes.entries()) {
    check(nodes.includes(i) && node.mesh === i && typeof node.name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(node.name) &&
      !names.has(node.name) && Object.keys(node).every(k => ['name','mesh','translation'].includes(k)),
      'expected unique named parts with translation only');
    names.add(node.name);
    const offset = node.translation ?? [0,0,0];
    check(Array.isArray(offset) && offset.length === 3 && offset.every(n => Number.isFinite(n) && Math.abs(n)<=32), 'pivot');
    const primitives = doc.meshes[i].primitives;
    check(Array.isArray(primitives) && primitives.length > 0 && primitives.length <= 16, 'primitive count');
    for (const p of primitives) {
      const { POSITION, NORMAL } = p.attributes;
      const pos = doc.accessors[POSITION], normals = doc.accessors[NORMAL], index = doc.accessors[p.indices];
      check((p.mode ?? 4) === 4 && !p.targets && Object.keys(p.attributes).length === 2 &&
        pos.type === 'VEC3' && normals.type === 'VEC3' && pos.componentType === 5126 &&
        normals.componentType === 5126 && pos.count === normals.count &&
        index.type === 'SCALAR' && index.componentType === 5123 && index.count % 3 === 0, 'triangle layout');
      vertices += pos.count;
      triangles += index.count / 3;
    }
  }
  check(triangles <= 6000 && vertices <= 12000 && doc.accessors.length <= 96 &&
    doc.materials.length <= 16, 'mesh budget');
  for (const v of doc.bufferViews) {
    const start = v.byteOffset ?? 0;
    check(v.buffer === 0 && !('byteStride' in v) && Number.isSafeInteger(start) && start >= 0 &&
      Number.isSafeInteger(v.byteLength) && v.byteLength > 0 && start + v.byteLength <= doc.buffers[0].byteLength,
      'expected tightly packed embedded buffer views');
  }
  for (const a of doc.accessors) {
    check(Number.isSafeInteger(a.count) && a.count > 0 && a.count <= 18000 &&
      Number.isInteger(a.bufferView) && !a.normalized, 'accessor');
    const start = a.byteOffset ?? 0, size = a.type === 'VEC3' ? 12 : 2;
    check(Number.isSafeInteger(start) && start >= 0 && start + a.count*size <= doc.bufferViews[a.bufferView].byteLength,
      'accessor bounds');
  }
}

/** Compile an artist GLB into one indexed draw per pivot. The browser has no GLB
 * parser, external references, scene scripts or third-party texture requests. */
export async function compileProp(bytes: Uint8Array): Promise<PackedProp> {
  preflight(bytes);
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  return scene.children.map(part => {
    const positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = [];
    part.traverse(mesh => {
      if (!(mesh instanceof Mesh)) return;
      const { material, geometry } = mesh;
      check(material instanceof MeshStandardMaterial && !material.transparent && !material.alphaTest &&
        !material.map && material.opacity === 1, 'opaque solid material');
      const { position, normal } = geometry.attributes;
      const base = positions.length / 3;
      for (const index of geometry.index!.array) {
        check(index < position.count, 'index out of range');
        indices.push(base + index);
      }
      for (let i = 0; i < position.count; i++) {
        for (const n of [position.getX(i), position.getY(i), position.getZ(i)]) {
          check(Number.isFinite(n) && Math.abs(n) <= 32, 'vertex outside local bounds');
          positions.push(Math.round(n * 1000));
        }
        const direction = [normal.getX(i), normal.getY(i), normal.getZ(i)];
        check(Math.abs(Math.hypot(...direction)-1) < .005, 'invalid normal');
        normals.push(...direction.map(n => Math.round(n * 127)));
        for (const n of material.color.toArray()) {
          check(n >= 0 && n <= 1, 'base color');
          colors.push(Math.round(n * 255));
        }
      }
    });
    check(indices.length && positions.length, 'empty mesh');
    return {
      name: part.name, pivot: part.position.toArray(),
      positions: Buffer.from(new Int16Array(positions).buffer).toString('base64'),
      normals: Buffer.from(new Int8Array(normals).buffer).toString('base64'),
      colors: Buffer.from(colors).toString('base64'),
      indices: Buffer.from(new Uint16Array(indices).buffer).toString('base64')
    };
  });
}
