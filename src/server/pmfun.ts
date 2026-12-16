import { readJson, record, requestJson, retryRead, TemporaryReadError } from './market-json.ts';
import { pm, unsigned, type Board, type Book, type Sample, type Races, type Race } from '../pmfun/markets.ts';

const read = (path: string) => readJson(pm.origin + path, undefined, 6000);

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
  let priceTime: number | undefined;
  if (ready && readiness.current) {
    const window = record(readiness.current);
    const delta = Number(window.weightedTickDelta);
    const end = seconds(window.endTime);
    if (seconds(window.windowSeconds) === 300 && Number.isSafeInteger(delta) &&
        Math.abs(delta) <= 887272 * 3000000 && now-end < 90 && end <= now+5) {
      price = 100 * Math.pow(1.0001, delta / 3000000);
      priceTime = end;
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
  return { ready: ready && price !== undefined, price, priceTime, timestamp, maxGross: uint(policy.maxMarketGross), markets };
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

// The same PMfun oracle and 300 s two-source window as the board. A single
// read-only JSON-RPC batch covers the last hour, even on a first visit.
export function seriesRequest(end: number) {
  return Array.from({ length: 31 }, (_, i) => {
    const time = end - 120 * (30-i);
    const data = '0xda9e851a' + time.toString(16).padStart(64,'0') + '12c'.padStart(64,'0');
    return { id: i, jsonrpc: '2.0', method: 'eth_call', params: [{ to: pm.oracle, data }, 'latest'] };
  });
}

export function decodeSeries(input: unknown, end: number): Sample[] {
  const samples = new Map<number, number>();
  for (const { id, result } of list(input)) {
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > 30 ||
        typeof result !== 'string' || !/^0x[0-9a-fA-F]{1152}$/.test(result)) continue;
    const word = (i: number) => BigInt('0x' + result.slice(2 + i*64, 66 + i*64));
    const time = end - 120 * (30-id);
    const delta = Number(BigInt.asIntN(256, word(1)));
    if (word(0) === 0n || word(2) !== BigInt(time) || word(3) !== 300n ||
        Math.abs(delta) > 887272 * 3000000) continue;
    samples.set(time, 100 * Math.pow(1.0001, delta / 3000000));
  }
  return [...samples].sort(([a],[b]) => a-b).map(([time,value]) => ({ time, value }));
}

export async function readSeries(end: number, request = requestJson) {
  const pending = new Map(seriesRequest(end).map(call => [call.id, call]));
  const rows: Record<string,unknown>[] = [];
  const staleWindows: number[] = [];
  try {
    await retryRead(3500, async timeout => {
      const raw = await request('https://rpc.mainnet.chain.robinhood.com/', JSON.stringify([...pending.values()]), timeout);
      if (!Array.isArray(raw)) throw Error('Invalid history response');
      for (const item of raw.slice(0,100)) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const row = record(item);
        const { id } = row;
        if (typeof id !== 'number' || !pending.has(id)) continue;
        const error = row.error as { code?: number; data?: string } | undefined;
        if (error?.code === -32603 || error?.code === -32005) continue;
        pending.delete(id);
        if (!error) rows.push(row);
        else if (error.code === 3 && error.data === '0x158767e7') staleWindows.push(end - (30-id)*120);
      }
      // Repeat only unanswered reads and transient RPC failures. Never retry
      // a deterministic oracle revert or lose good rows when a retry fails.
      if (pending.size) throw new TemporaryReadError();
    });
  } catch { /* keep the verified subset */ }
  return { history:decodeSeries(rows,end), staleWindows:staleWindows.sort((a,b) => a-b) };
}

export class MarketBoard {
  private series?: { end: number; data: ReturnType<typeof readSeries> };

  private async history() {
    // Finish the newest window just before the chain head. Append the live
    // reference separately in the display, never fill any missing intervals.
    const end = Math.floor((Date.now()/1000-30)/120)*120;
    if (this.series?.end !== end) {
      this.series = { end, data:readSeries(end) };
    }
    const series = this.series;
    const result = await series.data;
    // A completely unavailable RPC can recover on the next board refresh.
    if (!result.history.length && !result.staleWindows.length && this.series === series) this.series = undefined;
    return result;
  }

  private pending?: Promise<Board>;
  private until = 0;
  load() {
    if (this.pending && Date.now() < this.until) return this.pending;
    this.until = Date.now() + 15000;
    this.pending = this.refresh();
    return this.pending;
  }

  private async refresh(): Promise<Board> {
    const [btc, volume, price, history] = await Promise.allSettled([
      Promise.all([read('/v1/cbbtc-hour/config'),
        read('/v1/cbbtc-hour/deployments/' + pm.deployment + '/markets?state=active')])
        .then(([c, m]) => hourly(c, m, Math.floor(Date.now()/1000))),
      read('/api/mainnet/pools?view=summary').then(v => races(v, 'volume')),
      read('/price/v1/pons/races?cursor=0&limit=100').then(v => races(v, 'price')),
      this.history()
    ]);
    return { fetched: Date.now(), ...(history.status === 'fulfilled' ? history.value : { history:[] }),
      btc: btc.status === 'fulfilled' ? btc.value : undefined,
      volume: volume.status === 'fulfilled' ? volume.value : undefined,
      price: price.status === 'fulfilled' ? price.value : undefined };
  }
}
