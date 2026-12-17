import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Builder } from '../src/bots/policy.ts';
import { civic, phase, ruinedLot, shelterUntil } from '../src/core/civic.ts';
import { coinfall } from '../src/core/coinfall.ts';
import { archipelago } from '../src/core/islands.ts';
import { Replay } from '../src/core/replay.ts';
import { allowed, genesis, step } from '../src/core/world.ts';
import { cityStats } from '../src/server/coinfall.ts';
import type { Action, Input } from '../src/core/types.ts';

const join=(id:string):Input=>({type:'join',id,kind:id==='a'?'agent':'human',name:id});
const act=(id:string,tick:number,action:Action):Input=>({type:'act',id,seq:tick+1,observedTick:tick,action});
const build: Action={type:'rebuild',site:'sw'};
function visitors() {
  const s=step(genesis(true),[join('a'),join('b')]).state;
  for (const p of s.players) Object.assign(p,{ x:36000,z:18000,health:54,wood:3,
    room:{id:coinfall.id,returnTo:{x:0,z:0}} });
  return s;
}

test('the four hollow projects age on signed ticks and an active garden overrides its lot',()=>{
  for(let n=0;n<12;n++) {
    const tick=n*civic.phaseTicks;
    const stages=civic.lots.map(lot=>phase({tick},lot));
    assert.equal(new Set(stages).size,4);
    assert.equal(stages[0],civic.phases[n%4]);
    const lot=ruinedLot({tick})!;
    assert.equal(phase({tick:tick+civic.phaseTicks-1},lot),'Ruins');
    assert.equal(phase({tick:tick+civic.phaseTicks},lot),'Neon');
    assert.equal(ruinedLot({tick,gardens:{[lot.id]:tick+1}}),undefined);
  }
});

test('one simultaneous restoration wins, funds protection for everyone in range and expires exactly',()=>{
  const s=visitors();
  s.tick=19;
  assert.deepEqual(allowed(s,'b').filter(a=>a.type==='rebuild'),[build]);
  const {state,results}=step(s,[act('b',19,build),act('a',19,build)]);
  assert.deepEqual(results.map(r=>r.status),['applied','unavailable']);
  assert.deepEqual(state.players.map(p=>p.wood),[3,0]);
  assert.deepEqual(state.players.map(p=>p.health),[54,54]);
  assert.equal(s.gardens,undefined);
  assert.deepEqual(state.gardens,{sw:20+civic.gardenTicks});
  assert.equal(shelterUntil(state,state.players[0]),state.gardens?.sw);
  assert.equal(shelterUntil(state,{...state.players[0],x:39201}),0);
  assert.equal(shelterUntil(state,{...state.players[0],room:undefined}),0);
  assert.equal(shelterUntil(state,{...state.players[0],grounded:false}),0);
  const inside={...state.players[0],x:26000,z:25500};
  assert.equal(shelterUntil(state,inside),state.gardens?.sw);
  assert.equal(shelterUntil(state,{...inside,x:30001}),0);
  const two={...state,gardens:{...state.gardens,se:25000}};
  assert.equal(shelterUntil(two,state.players[0]),25000);
  assert.equal(shelterUntil(two,inside),state.gardens?.sw);
  const next=step({...state,tick:19+civic.gardenTicks},[]).state;
  assert.equal(next.gardens,undefined);
  assert.deepEqual(next.players.map(p=>p.health),[53,53]);
  assert.equal(state.gardens?.sw,20+civic.gardenTicks);
});

test('unfunded, wrong location, airborne, wrong site and expired offers spend nothing',()=>{
  for(const patch of [{wood:2},{x:0},{room:undefined},{grounded:false,y:400},
      {room:{id:'kai-v1',returnTo:{x:0,z:0}}}]) {
    const s=visitors();
    Object.assign(s.players[0],patch);
    const out=step(s,[act('a',s.tick,build)]);
    assert.equal(out.results[0].status,'unavailable');
    assert.equal(out.state.players[0].wood,s.players[0].wood);
    assert.equal(out.state.gardens,undefined);
  }
  for(const tick of [civic.phaseTicks-1,civic.phaseTicks]) {
    const out=step({...visitors(),tick},[act('a',tick,build)]);
    assert.equal(out.results[0].status,'unavailable');
    assert.equal(out.state.players[0].wood,3);
  }
});

test('headless builder harvests, travels and restores a shared garden in matching replays',()=>{
  const a=new Replay(true), b=new Replay(true), builder=new Builder(archipelago);
  let s=a.advance([join('a')]).state;
  b.advance([join('a')],a.hash);
  for(let i=0;i<160 && !s.gardens;i++) {
    const action=builder.decide(s,'a');
    const inputs=action?[act('a',s.tick,action)]:[];
    const result=a.advance(inputs);
    b.advance(inputs,a.hash);
    assert.ok(result.results.every(r=>r.status==='applied'));
    s=result.state;
  }
  assert.ok(s.gardens?.sw);
  assert.equal(s.players[0].wood,0);
  assert.equal(s.players[0].room?.id,coinfall.id);
  assert.equal(a.hash,b.hash);
});

test('36 closed hours drive the streets. Single shocks do not cause a boom or urban decay',()=>{
  const now=1_800_000_000;
  function measure(price:(i:number)=>number) {
    const data=Array.from({length:60},(_,i)=>[now-(60-i)*3600,0,0,0,price(i),10]);
    return cityStats('BTC',data,now).settlement;
  }
  const rising=measure(i=>100+i), falling=measure(i=>100-i);
  assert.equal(rising.era,'Boom');
  assert.equal(rising.rising,36);
  assert.equal(falling.era,'Blight');
  assert.equal(falling.falling,36);
  assert.ok(rising.residents>falling.residents);
  assert.equal(measure(i=>100+Math.max(i-45,0)).era,'Growth');
  assert.equal(measure(i=>100-Math.max(i-45,0)).era,'Decline');
  assert.equal(measure(i=>i===59?500:100).era,'Stable');
  assert.equal(measure(i=>i===59?1:100).era,'Stable');
  assert.deepEqual(measure(i=>100+(i%2)/100).hours,Array(36).fill(0));
});
