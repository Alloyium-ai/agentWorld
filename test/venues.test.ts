import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cents, freshAsks, liveMarket, marketUrl, type Instrument } from '../src/markets/contracts.ts';
import { Hyperliquid, Polymarket, VenueDirectory } from '../src/server/venues.ts';

const start = Date.parse('2026-07-02T20:00:00Z') / 1000;
const now = start + 120;
const stamp = (t:number) => new Date(t*1000).toISOString();
const slug = 'btc-updown-5m-' + start;
const condition = '0x'+'01'.repeat(32);

function event() {
  const base = { slug, active:true, closed:false, endDate:stamp(start+300), restricted:true };
  return { ...base, eventMetadata:{ priceToBeat:50000.19 }, markets:[{
    ...base, acceptingOrders:true, enableOrderBook:true, eventStartTime:stamp(start),
    conditionId:condition, outcomes:'["Down","Up"]', clobTokenIds:'["101","102"]'
  }] };
}

function books() {
  return ['101','102'].map((asset_id,i) => ({
    asset_id, market:condition, timestamp:String(now*1000),
    asks:[{ price:'0.98',size:'12' }, { price:i?'0.33':'0.69',size:'100' }]
  }));
}

function polyFixture() {
  const gamma = event();
  const data = books();
  const history = [{ timestamp:now, price:.35 }, { timestamp:now-60, price:.32 }];
  const reader = async (url:string, body?:string) => {
    if (url === 'https://gamma-api.polymarket.com/events/slug/'+slug) return gamma;
    if (url === 'https://clob.polymarket.com/books') {
      assert.deepEqual(JSON.parse(body!),[{token_id:'102'},{token_id:'101'}]);
      return data;
    }
    assert.ok(url.startsWith('https://data-api.polymarket.com/v2/prices-history?token_id=102&'));
    return { data:history };
  };
  return { gamma,data,history, source:new Polymarket('5m',reader) };
}

test('BTC outcomes are mapped by token and condition, with separate opposing asks and bounded history', async () => {
  const { source,history } = polyFixture();
  history.push({ timestamp:start-1,price:.99 },{ timestamp:now+80,price:.88 });
  const m = await source.current(now);
  assert.deepEqual(m.asks,[.33,.69]);
  assert.equal(m.target,50000.19);
  assert.deepEqual(m.history,[{time:now-60,value:.32},{time:now,value:.35}]);
  assert.equal(marketUrl(m),'https://polymarket.com/event/'+slug);
  assert.equal(cents(.33),'33¢');
  assert.equal(cents(.1),'10¢');
  assert.equal(cents(null),'—');
  assert.equal(freshAsks(m,now+61),false);
  assert.equal(freshAsks(m,now-6),false);
  history.splice(0,history.length,{ timestamp:now+10,price:.40 });
  const newer = await source.current(now+10);
  assert.equal(newer.history.length,3);
  assert.equal(m.history.length,2);
  assert.equal(marketUrl({ ...m, venue:'polymarket', interval:'5m', restricted:false, slug:'//other.invalid' }),undefined);
});

test('closed, stale, inactive, wrong-round or malformed events cannot create links', async () => {
  for (const patch of [{closed:true},{active:false},{acceptingOrders:false},{enableOrderBook:false},
    {slug:'bitcoin-other'},{endDate:stamp(now)},{eventStartTime:stamp(start+1)}, {outcomes:'["Up","Yes"]'},
    {clobTokenIds:'["99","99"]'},{clobTokenIds:'["99","x&evil"]'},{conditionId:'bad'}]) {
    const {source,gamma}=polyFixture();
    Object.assign(gamma.markets[0],patch);
    await assert.rejects(source.current(now));
  }
});

test('one stale or cross-market book suppresses quotes without hiding good history', async () => {
  for (const patch of [{ timestamp:(now-61)*1000 }, {timestamp:(now+90)*1000}, {market:'other'},
    {asset_id:'103'},{asks:[{ price:'1.01',size:'42' }]}]) {
    const {source,data}=polyFixture();
    Object.assign(data[1],patch);
    const m = await source.current(now);
    assert.deepEqual(m.asks,[null,null]);
    assert.equal(m.history.length,2);
  }
  const {source,data,history}=polyFixture();
  data[0].asks=[];
  history[0].price=-1;
  const partial=await source.current(now);
  assert.deepEqual(partial.asks,[.33,null]);
  assert.deepEqual(partial.history,[]);
});

const daily = () => ({
  name:'Recurring', outcome:444, sideSpecs:[{name:'Yes'},{name:'No'}],quoteToken:'USDC',
  description:'class:priceBinary|underlying:BTC|expiry:20260703-0600|targetPrice:61234.5|period:1d'
});

function hyperFixture(outcomes:unknown[]) {
  return new Hyperliquid(async (url,body) => {
    assert.equal(url,'https://api.hyperliquid.xyz/info');
    const q = JSON.parse(body!);
    if (q.type === 'outcomeMeta') return {outcomes};
    if (q.type === 'candleSnapshot') {
      assert.equal(q.req.coin,'#4440');
      const candle = {s:'#4440',i:'5m',c:'0.6',n:3,T:(now-15)*1000};
      return [candle,{...candle,T:(now+1)*1000},{...candle,s:'#4441',T:(now-320)*1000},
        {...candle,n:0,T:(now-315)*1000},{...candle,n:0,T:(now+10)*1000},
        {...candle,n:null,T:(now-615)*1000},{...candle,n:0,s:'#4441',T:(now-915)*1000}];
    }
    assert.equal(q.type,'l2Book');
    assert.ok(['#4440','#4441'].includes(q.coin));
    return { coin:q.coin, time:now*1000, levels:[[],[{ px:q.coin==='#4440'?'0.61':'0.4', sz:'10' }]] };
  });
}

test('HIP-4 selects the current BTC daily and binds both links to its strike, side and UTC expiry', async () => {
  const source = hyperFixture([{ ...daily(),name:'template:priceTouch' },daily()]);
  const m = await source.current(now);
  assert.deepEqual(m.asks,[.61,.4]);
  assert.deepEqual(m.history,[{time:now-15,value:.6}]);
  assert.ok(m.venue === 'hyperliquid');
  assert.deepEqual(m.emptyCandles,[now-315]);
  assert.equal(marketUrl(m),'https://app.hyperliquid.xyz/outcomes/btc-above-612345-yes-jul-03-0600');
  assert.equal(marketUrl(m,'no'),'https://app.hyperliquid.xyz/outcomes/btc-above-612345-no-jul-03-0600');
  await assert.rejects(source.current(m.end));
  await assert.rejects(hyperFixture([daily(),daily()]).current(now));
  for (const patch of [{quoteToken:'USDH'},{venue:'other'},{outcome:-1},{sideSpecs:[{name:'No'},{name:'Yes'}]},
    {description:daily().description.replace('BTC','ETH')},{description:daily().description.replace('1d','4h')}]) {
    await assert.rejects(hyperFixture([{ ...daily(),...patch }]).current(now));
  }
});

test('venue reads are coalesced, isolate failures and roll over before the next 5-minute contract', async () => {
  let count = 0;
  const m: Instrument = await polyFixture().source.current(now);
  const directory = new VenueDirectory([
    { current:async () => { count++; return m; } },
    { current:async () => { throw Error('offline'); } }
  ]);
  const first = directory.load(m.end-4);
  assert.equal(first,directory.load(m.end-1));
  const snapshot = await first;
  assert.equal(count,1);
  assert.equal(snapshot.markets.length,1);
  assert.equal(liveMarket(snapshot,'5m',m.end-1),m);
  assert.equal(liveMarket(snapshot,'5m',m.end),undefined);
  assert.equal(liveMarket({ ...snapshot,fetched:now-61 },'5m',now),undefined);
  assert.equal(liveMarket({ ...snapshot,fetched:now+9 },'5m',now),undefined);
  await directory.load(m.end);
  assert.equal(count,2);
});
