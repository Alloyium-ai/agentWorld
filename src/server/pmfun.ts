import { Agent, get } from 'node:https';
import { pm, unsigned, type Board, type Book, type Races, type Race } from '../pmfun/markets.ts';

// Market reads are opt-in by visiting the venue. No player, wallet, origin or
// join credentials are forwarded. The API accepts no caller-selected path.
const agent = new Agent({ proxyEnv: process.env, maxSockets: 4 });
const read = (path: string) => new Promise<unknown>((resolve, reject) => {
  get(pm.origin + path, { agent, signal: AbortSignal.timeout(6000), headers: { accept: 'application/json' } }, res => {
    res.on('error', reject);
    if (res.statusCode !== 200 || !res.headers['content-type']?.includes('application/json')) {
      res.resume();
      reject(Error('PMfun unavailable'));
      return;
    }
    let text = '';
    res.setEncoding('utf8');
    res.on('data', chunk => {
      text += chunk;
      if (text.length > 1048576) res.destroy(Error('Oversized PMfun response'));
    });
    res.once('end', () => {
      try { resolve(JSON.parse(text)); } catch (error) { reject(error); }
    });
  }).on('error', reject);
});

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Missing PMfun record');
  return value as Record<string, unknown>;
}
const list = (v: unknown) => {
  if (!Array.isArray(v)) throw Error('Missing PMfun list');
  return v.slice(0, 100).map(record);
};
const uint = (v: unknown) => {
  if (!unsigned(v)) throw Error('Invalid market value');
  return v;
};
const seconds = (v: unknown) => {
  const n = typeof v === 'string' ? Number(uint(v)) : v;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw Error('Invalid timestamp');
  return n;
};
const fresh = (v: unknown, now: number) => {
  const meta = record(v);
  const time = seconds(meta.sourceTimestamp);
  return meta.stale === false && time <= now + 5 && time > now - 90;
};

export function hourly(config: unknown, data: unknown, now: number): Book {
  const c = record(record(config).data);
  const d = record(c.deployment);
  const policy = record(d.policy);
  if (c.chainId !== pm.chain || d.chainId !== pm.chain || d.id !== pm.deployment ||
      d.testnetFixture || d.nativeIntegralSafetyVersion !== 2 || d.averagingWindow !== 300 ||
      d.baseDecimals !== 8 || d.quoteDecimals !== 6 || String(d.controller).toLowerCase() !== pm.controller ||
      String(d.pool).toLowerCase() !== pm.pool || String(d.collateral).toLowerCase() !== pm.usdg ||
      String(d.baseToken).toLowerCase() !== pm.base || d.rulesHash !== pm.rules ||
      d.referenceMethod !== 'two-source-geometric-twap-v1') throw Error('Unrecognized PMfun deployment');
  const readiness = record(c.readiness);
  const timestamp = seconds(record(c.meta).sourceTimestamp);
  const ready = c.status === 'ready' && readiness.ready === true && readiness.failure === 0 &&
    c.controllerPaused === false && c.poolPaused === false && c.newExposureEnabled === true &&
    fresh(c.meta, now);
  let price: number | undefined;
  if (ready && readiness.current) {
    const window = record(readiness.current);
    const delta = Number(window.weightedTickDelta);
    if (seconds(window.windowSeconds) === 300 && Number.isSafeInteger(delta) &&
        Math.abs(delta) <= 887272 * 3000000 && Math.abs(seconds(window.endTime) - now) < 90) {
      price = 100 * Math.pow(1.0001, delta / 3000000);
    }
  }
  const markets = list(record(record(data).data).markets).map(m => {
    const pool = record(m.pool);
    return {
      id: uint(m.marketId), start: seconds(m.startsAt), close: seconds(m.closesAt), end: seconds(m.endsAt),
      finalized: pool.finalized !== false, gross: uint(pool.grossDeposits),
      up: uint(pool.yesNetStake), down: uint(pool.noNetStake), fresh: fresh(m.meta, now)
    };
  });
  return { ready: ready && price !== undefined, price, timestamp, maxGross: uint(policy.maxMarketGross), markets };
}

export function races(value: unknown, family: 'volume' | 'price'): Races {
  const data = record(value);
  const volume = family === 'volume';
  const meta = volume ? record(data.meta) : undefined;
  if (meta && meta.chainId !== pm.chain) throw Error('Unexpected network');
  const rows = list(volume ? data.items : data.data).map((row): Race => {
    const id = uint(volume ? row.id : row.race_id);
    const entrants = list(row.entrants).slice(0, 20).map(e => ({
      symbol: String(e.symbol ?? '?').replace(/[^A-Za-z0-9._$-]/g, '').slice(0, 18) || '?',
      stake: uint(volume ? e.stake : e.net_stake)
    }));
    const pool = volume ? undefined : record(row.pool);
    const winner = volume ? row.winner : pool?.winner_index;
    const state = volume ? String(row.state) : pool?.finalized ? 'settled' : 'launched';
    return { id, entrants, cutoff: uint(volume ? row.cutoffBlock : row.bet_close_block),
      state: /^[A-Za-z_ -]{1,24}$/.test(state) ? state : 'unknown',
      winner: state === 'settled' && typeof winner === 'number' ? entrants[winner]?.symbol : undefined };
  });
  return { stale: !!meta && (meta.stale !== false || meta.headUnavailable === true), rows };
}

export class MarketBoard {
  private pending?: Promise<Board>;
  private until = 0;
  load() {
    if (this.pending && Date.now() < this.until) return this.pending;
    this.until = Date.now() + 15000;
    this.pending = this.refresh();
    return this.pending;
  }

  private async refresh(): Promise<Board> {
    const [btc, volume, price] = await Promise.allSettled([
      Promise.all([read('/v1/cbbtc-hour/config'),
        read('/v1/cbbtc-hour/deployments/' + pm.deployment + '/markets?state=active')])
        .then(([c, m]) => hourly(c, m, Math.floor(Date.now()/1000))),
      read('/api/mainnet/pools?view=summary').then(v => races(v, 'volume')),
      read('/price/v1/pons/races?cursor=0&limit=100').then(v => races(v, 'price'))
    ]);
    return { fetched: Date.now(),
      btc: btc.status === 'fulfilled' ? btc.value : undefined,
      volume: volume.status === 'fulfilled' ? volume.value : undefined,
      price: price.status === 'fulfilled' ? price.value : undefined };
  }
}
