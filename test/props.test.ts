import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Box3, Mesh, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { compileProp } from '../scripts/prop.ts';
import { Surveyor } from '../src/bots/policy.ts';
import { coinfall, onCoinfall } from '../src/core/coinfall.ts';
import { civic } from '../src/core/civic.ts';
import { Avenues } from '../src/web/art/avenues.ts';
import { Marker } from '../src/web/art/markers.ts';
import { frontage } from '../src/web/art/strip.ts';
import { highrise } from '../src/web/art/towers.ts';
import { Replay } from '../src/core/replay.ts';
import { genesis, rules, step } from '../src/core/world.ts';
import { Ledger, entrance, opening, west } from '../src/web/art/ledger.ts';
import { release } from '../src/web/art/geometry.ts';

const source = readFileSync(new URL('../src/web/art/assets/last-ledger.glb', import.meta.url));
const packed = await compileProp(source);
const markers = await compileProp(readFileSync(new URL('../src/web/art/assets/districts.glb', import.meta.url)));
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
  const sets = [markers,[]].map(parts=>
    (['btc','eth','launch'] as const).map(id=>new Marker(id,parts)));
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
      for (const marker of sets[index]) {
        marker.update(10,snapshot.tick/10,snapshot.tick/7);
        marker.updateMatrixWorld();
      }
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
  for (const item of [...gates,...sets.flat()]) release(item);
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

function triangles(mesh:Mesh) {
  const { position, normal, color }=mesh.geometry.attributes;
  assert.equal(position.count,normal.count);
  assert.equal(position.count,color.count);
  assert.ok(mesh.geometry.boundingBox && !mesh.geometry.boundingBox.isEmpty());
  for (const a of [position,normal,color]) assert.ok(a.array.every(Number.isFinite));
  const index=mesh.geometry.index!;
  assert.ok(index.array.every(i=>i<position.count));
  return index.count/3;
}

test('district markers switch a single draw at 34 m and isolate bad pivots and geometry', () => {
  let total=0;
  for (const [id,name] of [['btc','Mint'],['eth','Aether'],['launch','Comet']] as const) {
    const marker=new Marker(id,markers);
    marker.update(33.9,4,2);
    const detailed=marker.children.filter(m=>m.visible) as Mesh[];
    assert.equal(detailed.length,1);
    const [near]=detailed;
    assert.equal(near.name,name);
    total+=triangles(near);
    const pose=marker.quaternion.clone();
    marker.update(34,4,2);
    const far=marker.children.filter(m=>m.visible) as Mesh[];
    assert.equal(far.length,1);
    assert.notEqual(near,far[0]);
    assert.ok(triangles(far[0])<triangles(near));
    assert.ok(marker.quaternion.equals(pose));
    release(marker);
  }
  assert.equal(total,1796);
  const broken=structuredClone(markers);
  broken.find(m=>m.name==='Mint')!.pivot[0]=2;
  broken.find(m=>m.name==='Aether')!.indices='////';
  for (const id of ['btc','eth','launch'] as const) {
    const marker=new Marker(id,broken);
    marker.update(5,1,1);
    assert.deepEqual(marker.children.filter(m=>m.visible).map(m=>m.name),[id==='launch'?'Comet':'']);
    release(marker);
  }
});

test('near and distant towers share era heights, with cheaper stable silhouettes', () => {
  for (const block of coinfall.blocks) {
    if (block.kind!=='tower' && block.kind!=='spire') continue;
    let prior=0;
    for (const era of ['Blight','Decline','Stable','Growth','Boom'] as const) {
      const near=highrise(block,era,true), far=highrise(block,era,false);
      const height=near.geometry.boundingBox!.max.y;
      assert.ok(Math.abs(height-far.geometry.boundingBox!.max.y)<.02);
      if (block.kind==='spire') assert.ok(height>prior);
      prior=height;
      if (era==='Stable') {
        const cost=triangles(far);
        assert.ok(cost<350 && cost<triangles(near)/3);
      }
      release(near);
      release(far);
    }
  }
});

test('all four Strip projects remain open to pedestrians in all five phases', () => {
  for (const lot of civic.lots) for (const phase of [...civic.phases,'Garden'] as const) {
    const mesh=frontage(lot,phase);
    assert.ok(triangles(mesh)<=4000);
    mesh.updateMatrixWorld();
    const x=lot.x/1000,z=lot.z/1000;
    for (const y of [.25,1,1.88]) for (const offset of [-1.4,0,1.4]) {
      for (const ray of [
        new Raycaster(new Vector3(x-5,y,z+offset),new Vector3(1,0,0),0,10),
        new Raycaster(new Vector3(x+offset,y,z-5),new Vector3(0,0,1),0,10)
      ]) assert.equal(ray.intersectObject(mesh).length,0,lot.name+' '+phase);
    }
    release(mesh);
  }
});

test('repeated Strip changes reuse one light buffer and retire each old phase', () => {
  const avenues=new Avenues(), camera=new PerspectiveCamera(70,16/9,.07,180);
  camera.position.set(39,3.5,10.5);
  camera.lookAt(26,3.5,10.5);
  camera.updateMatrixWorld();
  const counts=[];
  for (const phase of ['Vacant','Neon','Fading','Ruins','Garden','Vacant','Neon'] as const) {
    avenues.illuminate(0,phase);
    avenues.air.animate(camera,4,true);
    counts.push(avenues.air.geometry.drawRange.count);
    assert.ok(counts.at(-1)!<=avenues.air.geometry.index!.count);
  }
  const [off]=counts;
  assert.deepEqual(counts,[off,off+9*6,off+3*6,off,off+2*6,off,off+9*6]);
  for (const asset of [...avenues.meshes,avenues.air]) release(asset);
});
