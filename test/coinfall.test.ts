import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coinfall, onCoinfall } from '../src/core/coinfall.ts';
import type { Action, Input, State } from '../src/core/types.ts';
import { allowed, genesis, rules, step } from '../src/core/world.ts';
import { Replay } from '../src/core/replay.ts';
import { Surveyor } from '../src/bots/policy.ts';
import { cityStats, CoinfallFeed, newestGainer } from '../src/server/coinfall.ts';
import { recent } from '../src/markets/coinfall.ts';

const enter:Action={type:'visit',destination:coinfall.id};
const exit:Action={type:'visit',destination:'street'};
const join=(id:string):Input=>({type:'join',id,name:id,kind:id==='a'?'agent':'human'});
const act=(tick:number,action:Action,id='a'):Input=>({type:'act',seq:tick+1,observedTick:tick,id,action});
const play=(s:State,a:Action)=>step(s,[act(s.tick,a)]);

test('Coinfall has independent space, solid lots and a walkable hollow strip',()=>{
  for (const p of [...coinfall.arrivals,...coinfall.wards]) assert.ok(onCoinfall(p.x,p.z,rules.playerRadius));
  assert.equal(onCoinfall(0,-11000,380),false);
  assert.equal(onCoinfall(54000,0,380),false);
  assert.equal(onCoinfall(46000,25500,380),true);
  assert.equal(onCoinfall(42000,22000,380),false);
  const classic=step(genesis(),[join('a')]).state;
  assert.equal(play(classic,enter).results[0].status,'unavailable');
  const s=step(genesis(true),[join('a'),join('b')]).state;
  const first=s.players[0];
  assert.ok(allowed(s,'a').some(a=>a.type==='visit' && a.destination===coinfall.id));
  const airborne=play(s,{type:'jump',dx:0,dz:0,power:'normal'}).state;
  assert.equal(play(airborne,enter).results[0].status,'unavailable');
  const inside=step(s,[act(s.tick,enter),act(s.tick,enter,'b')]).state;
  const [a,b]=inside.players;
  assert.notEqual(a.x,b.x);
  assert.equal(play(inside,enter).results[0].status,'unavailable');
  assert.equal(play(inside,{type:'visit',destination:'kai-v1'}).results[0].status,'unavailable');
  Object.assign(inside.loot[0],{x:a.x,z:a.z-550});
  const moved=play(inside,{type:'move',dx:0,dz:-100}).state;
  assert.deepEqual(inside.loot,moved.loot);
  assert.equal(play(moved,{type:'take',target:inside.loot[0].id}).results[0].status,'unavailable');
  assert.deepEqual(play(inside,exit).state.players[0],first);
});

test('a real policy visits every district in deterministic replays and exits',()=>{
  const agent=new Surveyor(), a=new Replay(true), b=new Replay(true);
  let state=a.advance([join('a')]).state;
  b.advance([join('a')],a.hash);
  for (let i=0;i<400;i++) {
    const action=agent.decide(state,'a');
    if (!action) break;
    const inputs=[act(state.tick,action)];
    const result=a.advance(inputs);
    b.advance(inputs,a.hash);
    state=result.state;
  }
  assert.equal(state.players[0].room,undefined);
  assert.deepEqual(new Set(state.players[0].survey),new Set(coinfall.wards.map(w=>w.id)));
  assert.equal(a.hash,b.hash);
});

test('each player can finish the survey once, with bounded healing and no farming on re-entry',()=>{
  let s=step(genesis(true),[join('a')]).state;
  s=play(s,enter).state;
  s.players[0].health=42;
  for (const w of coinfall.wards) {
    Object.assign(s.players[0],{x:w.x,z:w.z});
    const next=step(s,[]).state;
    assert.notDeepEqual(next.players[0].survey,s.players[0].survey);
    s=next;
  }
  assert.equal(s.players[0].health,67);
  s=play(play(s,exit).state,enter).state;
  Object.assign(s.players[0],{x:0,z:0});
  s=step(s,[]).state;
  assert.equal(s.players[0].health,67);
  assert.equal(s.players[0].survey?.length,5);
});

const now=1_800_000_000;
const candles=(slope=1)=>Array.from({length:60},(_,i)=>[(now/3600-60+i)*3600,0,0,0,100+slope*i,10]);
test('city HP uses consecutive closed hours, SMA20, seeded EMA9, Wilder RSI14 and volume',()=>{
  const rising=cityStats('BTC',[...candles().reverse(),[now,0,0,0,1,0]],now+3);
  assert.equal(rising.close,159);
  assert.equal(rising.sma20,149.5);
  assert.ok(Math.abs(rising.ema9-155)<1e-8);
  assert.equal(rising.rsi14,100);
  assert.equal(rising.activity,1);
  assert.equal(rising.health,100);
  assert.equal(rising.closes.length,25);
  assert.equal(cityStats('ETH',candles(-1),now).health,0);
  assert.equal(cityStats('SOL',candles(0),now).health,50);
  assert.throws(()=>cityStats('BTC',candles().slice(1),now));
  assert.throws(()=>cityStats('BTC',[...candles(),candles()[2]],now));
  const invalid=candles();
  invalid[12][4]=NaN;
  assert.throws(()=>cityStats('BTC',invalid,now));
});

test('Launch Strip screens active recent USD listings and rejects unsafe or unqualified symbols',()=>{
  const item={status:'online',trading_disabled:false,product_id:'NOVA-USD',
    new_at:new Date((now-50)*1000).toISOString(),price_percentage_change_24h:'8.4'};
  const products=[{...item,product_id:'<script>-USD'},{...item,price_percentage_change_24h:'4.9'},
    {...item,new_at:'2020-01-01'}, {...item,product_id:'NOVA-USDC'}, {...item,status:'offline'},
    {...item,product_id:'BTC-USD'}, {...item,price_percentage_change_24h:'NaN'}];
  assert.equal(newestGainer({products},now),null);
  assert.deepEqual(newestGainer({products:[item,...products]},now),{symbol:'NOVA',change:8.4,listed:now-50});
});

test('one offline feed leaves healthy cities intact, reads coalesce and expired snapshots disappear',async()=>{
  let calls=0;
  const feed=new CoinfallFeed(async url=>{
    calls++;
    if (url.includes('ETH-USD')) throw Error('offline');
    return candles();
  });
  const first=feed.load(now);
  assert.equal(first,feed.load(now+59));
  const data=await first;
  assert.equal(calls,4);
  assert.deepEqual(data.cities.map(c=>c.symbol),['BTC','SOL']);
  assert.equal(data.launch,undefined);
  assert.equal(recent(data,now+180),undefined);
  assert.equal(recent(data,now+30),data);
  await feed.load(now+60);
  assert.equal(calls,8);
});
