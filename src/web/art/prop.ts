import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import type { Position } from './geometry.ts';

export type PackedProp = {
  name: string;
  pivot: Position;
  positions: string;
  normals: string;
  colors: string;
  indices: string;
}[];

const bytes = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0));

/** Decode only when entering the room. Both renderers share the expanded float
 * attributes. Colors are linear, positions are in metres. */
export function unpackPart(data: PackedProp[number], roughness: number, metalness: number) {
  const positions = new Int16Array(bytes(data.positions).buffer);
  const normals = new Int8Array(bytes(data.normals).buffer);
  const colors = bytes(data.colors);
  const indices = new Uint16Array(bytes(data.indices).buffer);
  const n = positions.length;
  if (!n || n % 3 || normals.length !== n || colors.length !== n || !indices.length ||
      indices.length % 3 || indices.some(i => i >= n/3)) throw Error('Corrupt mesh');
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(positions, v => v / 1000), 3));
  geometry.setAttribute('normal', new BufferAttribute(Float32Array.from(normals, v => v / 127), 3));
  geometry.setAttribute('color', new BufferAttribute(Float32Array.from(colors, v => v / 255), 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  const mesh = new Mesh(geometry, new MeshStandardMaterial({vertexColors:true, roughness, metalness}));
  mesh.position.fromArray(data.pivot);
  mesh.name = data.name;
  return mesh;
}
