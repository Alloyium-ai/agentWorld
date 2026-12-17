import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Box3, Mesh, Vector3 } from 'three';
import { compileProp } from '../scripts/prop.ts';
import { Surveyor } from '../src/bots/policy.ts';
import { coinfall, onCoinfall } from '../src/core/coinfall.ts';
import { Replay } from '../src/core/replay.ts';
import { genesis, rules, step } from '../src/core/world.ts';
import { Ledger, entrance, opening, west } from '../src/web/art/ledger.ts';
import { release } from '../src/web/art/geometry.ts';

const source = readFileSync(new URL('../src/web/art/assets/last-ledger.glb', import.meta.url));
const packed = await compileProp(source);
const joined = step(genesis(true), [{ type:'join', id:'a', name:'a', kind:'agent' }]).state;
const agent = joined.players[0];
const inside = { ...agent, x:west*1000, z:entrance*1000,
  room:{id:coinfall.id, returnTo:{x:agent.x,z:agent.z}} };

function edited(edit: (doc: any) => void) {
  const offset = 20+source.readUInt32LE(12);
  const doc = JSON.parse(source.subarray(20,offset).toString());
  edit(doc);
  const json = JSON.stringify(doc);
  const padded = json.padEnd(Math.ceil(json.length/4)*4);
  const data = Buffer.concat([source.subarray(0,20),Buffer.from(padded),source.subarray(offset)]);
  data.writeUInt32LE(data.length,8);
  data.writeUInt32LE(padded.length,12);
  return data;
}

test('reject oversize, truncated, externally referenced and over-budget Blender scenes', async () => {
  await assert.rejects(compileProp(new Uint8Array(262145)), /size/);
  await assert.rejects(compileProp(source.subarray(0,-4)), /chunks/);
  for (const uri of ['https://example.invalid/test.bin','file:///test.bin','data:application/octet-stream;base64,AA==']) {
    await assert.rejects(compileProp(edited(d => d.buffers[0].uri=uri)), /uri/);
  }
  await assert.rejects(compileProp(edited(d => d.images=[{uri:'local.png'}])), /uri/);
  await assert.rejects(compileProp(edited(d => d.nodes[0].children=[0])), /parts/);
  await assert.rejects(compileProp(edited(d => d.accessors[2].count=18003)), /budget/);
  await assert.rejects(compileProp(edited(d => d.bufferViews[0].byteOffset=500000)), /buffer views/);
  await assert.rejects(compileProp(edited(d => d.materials[0].alphaMode='BLEND')), /opaque/);
});

test('the gate renders in three indexed draws, pivots remain fixed and doors clear each other', () => {
  const gate = new Ledger(packed);
  gate.update({players:[]},10);
  const meshes = gate.children.filter(m=>m.visible) as Mesh[];
  assert.deepEqual(meshes.map(m=>m.name),['Vault','West','East']);
  let triangles = 0;
  for (const {geometry} of meshes) {
    const {position,normal,color} = geometry.attributes;
    assert.equal(position.count,normal.count);
    assert.equal(position.count,color.count);
    triangles += geometry.index!.count/3;
  }
  assert.equal(triangles,3752);
  const [arch,left,right] = meshes;
  gate.updateMatrixWorld();
  const fixed = new Box3().setFromObject(arch,true);
  const pivots = [left,right].map(door=>door.getWorldPosition(new Vector3()));
  for (let degree=0;degree<=90;degree+=5) {
    left.rotation.y = degree*Math.PI/180;
    right.rotation.y = -left.rotation.y;
    gate.updateMatrixWorld();
    const gap = new Box3().setFromObject(right,true).min.x - new Box3().setFromObject(left,true).max.x;
    assert.ok(gap>0);
    if (degree===0) assert.ok(gap<.16);
    if (degree===90) assert.ok(gap>8);
    assert.ok(fixed.equals(new Box3().setFromObject(arch,true)));
    assert.deepEqual([left,right].map(m=>m.getWorldPosition(new Vector3())),pivots);
  }
  for (const side of [-1,1]) assert.ok(!onCoinfall((west+side*5)*1000,entrance*1000,rules.playerRadius));
  for (let x=-3; x<=3; x++) for (let z=1;z<=20;z++) {
    assert.ok(onCoinfall((west+x)*1000,z*1000,rules.playerRadius));
  }
  gate.update({players:[inside]},40);
  assert.ok(meshes.every(m=>!m.visible));
  assert.equal(gate.children.filter(m=>m.visible).length,3);
  release(gate);
});

test('a nearby agent or human opens the same gate, islands and far players have no effect', () => {
  const outside = { ...agent, x:inside.x, z:inside.z };
  const far = { ...inside, z:inside.z+11500 };
  assert.equal(opening({players:[outside,far]}),0);
  for (const kind of ['human','agent'] as const) {
    assert.equal(opening({players:[far,{...inside,kind}]}),Math.PI/2);
    assert.equal(opening({players:[{...inside,kind,z:inside.z-4500}]}),Math.PI/2);
    const partial = opening({players:[{...inside,kind,z:inside.z+5400}]});
    assert.ok(partial>0 && partial<Math.PI/2);
  }
});

test('malformed packed geometry or a misplaced hinge falls back before display', () => {
  for (const field of ['indices','pivot'] as const) {
    const corrupt = structuredClone(packed);
    if (field==='indices') corrupt[2].indices='////';
    else corrupt[2].pivot[0]=1;
    const gate = new Ledger(corrupt);
    gate.update({players:[inside]},4);
    assert.equal(gate.children.length,3);
    assert.ok(gate.children.every(m=>m.visible));
    assert.equal(gate.children[1].rotation.y,Math.PI/2);
    release(gate);
  }
});

test('a model swap preserves every survey replay hash from admission to island return', () => {
  const gates = [new Ledger(packed), new Ledger([])];
  const reference = new Replay(true), rendered = gates.map(()=>new Replay(true));
  const policy = new Surveyor();
  const join = [{type:'join' as const,id:'a',name:'a',kind:'agent' as const}];
  let state = reference.advance(join).state;
  for (const copy of rendered) copy.advance(join,reference.hash);
  let crossed = false;
  for (let i=0;i<400;i++) {
    const action = policy.decide(state,'a');
    if (!action) break;
    const inputs = [{type:'act' as const,id:'a',seq:state.tick+1,observedTick:state.tick,action}];
    state = reference.advance(inputs).state;
    for (const [index, gate] of gates.entries()) {
      const { state: snapshot } = rendered[index].advance(inputs,reference.hash);
      const before = structuredClone(snapshot);
      gate.update(snapshot,10);
      gate.updateMatrixWorld();
      crossed ||= opening(snapshot)===Math.PI/2;
      assert.deepEqual(snapshot,before);
    }
  }
  assert.ok(crossed);
  assert.equal(state.players[0].room,undefined);
  assert.equal(state.players[0].survey?.length,5);
  // Same headless route at 40bb630, before the art pipeline.
  assert.equal(reference.hash,'10690d2450c266de434e155b47d43e476297ac6100dfdb495ea567f917753993');
  for (const gate of gates) release(gate);
});

test('motion uses a smooth approach without delaying a fresh frame or snapping at a distance change', () => {
  const gate = new Ledger(packed);
  gate.update({players:[]},5,1/60);
  gate.update({players:[inside]},5,1/60);
  const intermediate = gate.getObjectByName('West')!.rotation.y;
  assert.ok(intermediate > 0 && intermediate < Math.PI/2);
  gate.update({players:[inside]},38,1/60);
  assert.ok(gate.children[1].rotation.y > intermediate && gate.children[1].rotation.y < Math.PI/2);
  for (let i=0; i<30; i++) gate.update({players:[inside]},8,1/60);
  assert.ok(gate.getObjectByName('West')!.rotation.y > 1.57);
  release(gate);
});
