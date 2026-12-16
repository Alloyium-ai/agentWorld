import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hourly, races, seriesRequest, decodeSeries, readSeries } from '../src/server/pmfun.ts';
import { retryRead, TemporaryReadError } from '../src/server/market-json.ts';
import { freshReference, pm, tradable, usd } from '../src/pmfun/markets.ts';
import { parseStake, review, submit, type Wallet } from '../src/pmfun/wallet.ts';

const now = Math.floor(Date.now() / 1000);
const start = Math.ceil(now / 3600) * 3600 + 3600;
const meta = { sourceTimestamp: now, stale: false };
const config = {
  meta, chainId: pm.chain, newExposureEnabled: true, status: 'ready', controllerPaused: false, poolPaused: false,
  readiness: { ready: true, failure: 0, current: { weightedTickDelta: '0', endTime: String(now), windowSeconds: '300' } },
  deployment: {
    chainId: pm.chain, id: pm.deployment, nativeIntegralSafetyVersion: 2, averagingWindow: 300,
    baseDecimals: 8, quoteDecimals: 6, controller: pm.controller, pool: pm.pool, collateral: pm.usdg,
    baseToken: pm.base, rulesHash: pm.rules, policy: { maxMarketGross: '25000000' },
    referenceMethod: 'two-source-geometric-twap-v1'
  }
};
const market = {
  marketId: '91', startsAt: start, closesAt: start-360, endsAt: start+3600,
  pool: { finalized: false, grossDeposits: '1500000', yesNetStake: '700000', noNetStake: '799000' }, meta
};
const data = { data: { markets: [market] } };
const book = hourly({ data: config }, data, now);
const hour = book.markets[0];
const hex = (n: bigint) => '0x' + n.toString(16).padStart(64, '0');

test('the PMfun board pins the deployment and blocks stale, paused, closed or mismatched markets', () => {
  assert.equal(book.price, 100);
  const delayed = { ...config.readiness.current, endTime:String(now-40) };
  const older = hourly({ data:{ ...config, readiness:{ ...config.readiness, current:delayed } } },data,now);
  assert.equal(older.priceTime,now-40);
  assert.equal(older.timestamp,now);
  assert.equal(freshReference(older,now+49),true);
  assert.equal(freshReference(older,now+50),false);
  assert.equal(tradable(older,hour,now+50),false);
  assert.equal(tradable(book, hour, now), true);
  assert.equal(tradable(book, { ...hour, finalized: true }, now), false);
  assert.equal(tradable(book, { ...hour, close: now+10 }, now), false);
  assert.equal(tradable(book, { ...hour, start: start+1 }, now), false);
  assert.equal(tradable(book, hour, now+91), false);
  for (const changes of [{ poolPaused: true }, { newExposureEnabled: false }, { meta: { ...meta, stale: true } }]) {
    assert.equal(hourly({ data: { ...config, ...changes } }, data, now).ready, false);
  }
  for (const patch of [{ chainId: 46630 }, { pool: pm.controller }, { rulesHash: 'changed' }, { collateral: pm.base }]) {
    assert.throws(() => hourly({ data: { ...config, deployment: { ...config.deployment, ...patch } } }, data, now));
  }
  assert.equal(hourly({ data: config }, { data: { markets: [] } }, now).markets.length, 0);
  assert.throws(() => races({ error: 'FAMILY_UNAVAILABLE' }, 'price'));
  const race = { race_id: '7', bet_close_block: '123', pool: { finalized: false },
    entrants: [{ symbol: 'ABC', net_stake: '1000000' }] };
  assert.equal(races({ data: [race] }, 'price').rows[0].entrants[0].symbol, 'ABC');
  assert.equal(races({ items: [], meta: { chainId: pm.chain, stale: true } }, 'volume').stale, true);
});

class MockWallet implements Wallet {
  chain = '0x1237';
  owner = '0x' + '4'.repeat(40);
  allowance = 0n;
  market = 91n;
  failSimulation = false;
  sent: { data: string; to: string; value: string }[] = [];
  async request({ method, params }: Parameters<Wallet['request']>[0]) {
    if (method === 'eth_chainId') return this.chain;
    if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [this.owner];
    const tx = params![0] as MockWallet['sent'][number];
    if (method === 'eth_call') {
      switch (tx.data.slice(0,10)) {
        case '0x70a08231': return hex(50000000n);
        case '0xdd62ed3e': return hex(this.allowance);
        case '0x99be2a4c': return hex(this.market);
        case '0x16f0115b': return hex(BigInt(pm.pool));
        case '0x6794fe77': return hex(0n);
        case '0x095ea7b3': return hex(1n);
        case '0xc2dbb85b':
          if (this.failSimulation) throw Error('reverted');
          return '0x';
      }
    }
    if (method === 'eth_sendTransaction') { this.sent.push(tx); return hex(55n); }
    throw Error('Unexpected RPC request');
  }
}

test('USDG uses exact six-decimal units, separate approval, and the hour-bound PMfun selector for both sides', async () => {
  for (const invalid of ['-1', '0', '1e2', '3.0000001', '.1', ' 1', '0x20']) assert.throws(() => parseStake(invalid));
  const wallet = new MockWallet();
  const stake = parseStake('1.500001');
  assert.equal(usd(stake.toString()), '1.500001');
  const approval = await review(wallet, book, hour, 'up', stake);
  assert.equal(wallet.sent.length, 0);
  await submit(wallet, book, approval, () => true);
  assert.equal(wallet.sent.length, 1);
  assert.equal(wallet.sent[0].to, pm.usdg);
  assert.equal(wallet.sent[0].data, '0x095ea7b3' + hex(BigInt(pm.pool)).slice(2) + hex(stake).slice(2));
  wallet.allowance = stake;
  for (const side of ['up','down'] as const) {
    const ticket = await review(wallet, book, hour, side, stake);
    await submit(wallet, book, ticket, () => true);
    const tx = wallet.sent.at(-1)!;
    assert.equal(tx.to, pm.pool);
    assert.equal(tx.value, '0x0');
    assert.equal(tx.data, '0xc2dbb85b' + [BigInt(start), 91n, side === 'up' ? 0n : 1n, stake].map(n => hex(n).slice(2)).join(''));
  }
});

test('wallet simulations, account, network, contract, expiry and cancellation gate any submission', async () => {
  const w = new MockWallet();
  await assert.rejects(review(w, book, hour, 'down', 25000000n), /capacity/);
  w.allowance = 1n;
  await assert.rejects(review(w, book, hour, 'down', 15n), /partial/);
  w.allowance = 15n;
  const ticket = await review(w, book, hour, 'down', 15n);
  await assert.rejects(submit(w, book, ticket, () => false), /expired/);
  await assert.rejects(submit(w, { ...book, timestamp: now-200 }, ticket, () => true), /closed/);
  w.failSimulation = true;
  await assert.rejects(submit(w, book, ticket, () => true), /reverted/);
  w.market = 90n;
  await assert.rejects(submit(w, book, ticket, () => true), /on chain/);
  w.market = 91n;
  w.owner = '0x' + '3'.repeat(40);
  await assert.rejects(submit(w, book, ticket, () => true), /changed/);
  w.chain = '0x1';
  await assert.rejects(submit(w, book, ticket, () => true), /Robinhood/);
  assert.equal(w.sent.length, 0);
});

test('one read-only batch targets the pinned Oracle, with 31 five-minute windows two minutes apart', () => {
  const calls = seriesRequest(now);
  assert.equal(calls.length,31);
  for (const [i, call] of calls.entries()) {
    const at = BigInt(now - 3600 + 120*i);
    assert.equal(call.method, 'eth_call');
    assert.equal(call.id,i);
    assert.deepEqual(call.params, [{ to:pm.oracle, data:'0xda9e851a'+hex(at).slice(2)+hex(300n).slice(2) }, 'latest']);
  }
});

const row = (id: number, delta: bigint, duration=300n, time=now-3600+id*120, weight=1n) => ({
  id, result: '0x'+[weight, BigInt.asUintN(256,delta), BigInt(time),duration,...Array(14).fill(0n)]
    .map(n=>hex(n).slice(2)).join('')
});

test('chart orders signed tick deltas by time and omits missing, mismatched and invalid windows', () => {
  const samples = decodeSeries([row(30,3000000n),{id:5,error:'unavailable'},row(2,-3000000n),
    row(1,0n),row(1,0n),row(0,1n,301n),row(8,0n,300n,now),row(7,0n,300n,now-2760,0n),
    row(99,1n),row(9,1n<<64n),{id:6,result:'0xbad'}],now);
  assert.deepEqual(samples.map(p=>p.time),[now-3480,now-3360,now]);
  assert.equal(samples[0].value,100);
  assert.equal(samples[1].value,100*Math.pow(1.0001,-1));
  assert.equal(samples[2].value,100*1.0001);
  assert.deepEqual(decodeSeries([],now),[]);
});

test('oracle retries only missing and transient reads, preserving stale rejections and healthy samples', async () => {
  const requests: number[][] = [];
  const result = await readSeries(now,async (_,body) => {
    requests.push(JSON.parse(body!).map((r:{id:number}) => r.id));
    if (requests.length === 2) return [row(9,0n),row(7,0n),row(8,0n)];
    const healthy = Array.from({length:31},(_,i) => row(i,0n)).filter(r => r.id<7 || r.id>10);
    return [null, ...healthy,
      { id:7, error:{ code:3, data:'0x158767e7' } },
      { id:8, error:{ code:-32603 } },
      { id:10, error:{ code:3, data:'0xabcdef12' } }
    ];
  });
  assert.equal(requests.length,2);
  assert.deepEqual(requests[1],[8,9]);
  assert.deepEqual(result.staleWindows,[now-2760]);
  assert.equal(result.history.length,29);
  assert.ok(!result.history.some(p => p.time === now-2760 || p.time === now-2400));
});

test('a failed second attempt retains partial data and never loops', async () => {
  let calls = 0;
  const result = await readSeries(now,async () => {
    if (++calls === 1) return [row(3,0n)];
    throw new TemporaryReadError();
  });
  assert.equal(calls,2);
  assert.deepEqual(result,{ history:[{time:now-3240,value:100}], staleWindows:[] });
});

test('public read deadlines include one retry for transient failures only', async () => {
  for (const code of ['ABORT_ERR','ECONNRESET','CERT_HAS_EXPIRED']) {
    let calls = 0;
    const read = retryRead(2900,async limit => {
      assert.ok(limit < 2900 && limit > 0);
      if (++calls === 1) throw Object.assign(Error('transport'),{code});
      return 42;
    });
    if (code === 'CERT_HAS_EXPIRED') {
      await assert.rejects(read,/transport/);
      assert.equal(calls,1);
    } else {
      assert.equal(await read,42);
      assert.equal(calls,2);
    }
  }
});
