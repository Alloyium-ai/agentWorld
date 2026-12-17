import { windows, type Instrument, type Interval, type Listings } from '../markets/contracts.ts';
import type { Sample } from '../pmfun/markets.ts';
import { readJson, record } from './market-json.ts';

type Dict = Record<string, unknown>;
type Quote = { ask: number | null; time: number };
type Read = typeof readJson;
const list = (data: unknown, limit = 512) => {
  if (!Array.isArray(data) || data.length > limit) throw Error('Unexpected market list');
  return data.map(record);
};

function price(value: unknown) {
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)) value = Number(value);
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw Error('Invalid outcome price');
  }
  return value;
}

function top(asks: unknown, timestamp: unknown, field: 'price' | 'px'): Quote {
  const levels = list(asks, 2500);
  const time = Number(timestamp);
  if (!Number.isSafeInteger(time) || time <= 0) throw Error('Invalid book time');
  let ask: number | null = null;
  for (const level of levels) {
    const value = price(level[field]);
    const quantity = Number(level[field === 'px' ? 'sz' : 'size']);
    if (value <= 0 || value >= 1 || !Number.isFinite(quantity) || quantity <= 0) {
      throw Error('Invalid ask');
    }
    ask = Math.min(ask ?? 1, value);
  }
  return { ask, time: Math.floor(time / 1000) };
}

function samples(points: Sample[], start: number, end: number) {
  const values = new Map<number, number>();
  for (const p of points) {
    if (Number.isSafeInteger(p.time) && p.time >= start && p.time <= end) values.set(p.time, p.value);
  }
  return [...values].sort(([a],[b]) => a-b).map(([time,value]) => ({ time, value }));
}

// A failed history read must not erase a healthy book or vice versa.
async function withPrices(m: Instrument, quotes: Promise<Quote[]>, history: Promise<Sample[]>, now: number) {
  const [pair, points] = await Promise.allSettled([quotes, history]);
  if (pair.status === 'fulfilled' && pair.value.length === 2 &&
      pair.value.every(q => now - q.time <= 60 && q.time <= now + 8)) {
    const [yes,no] = pair.value;
    m.asks = [yes.ask, no.ask];
    m.quotedAt = Math.min(yes.time, no.time);
  }
  if (points.status === 'fulfilled') m.history = points.value;
  return m;
}

export interface Venue {
  current(now: number): Promise<Instrument>;
}

function pair(raw: unknown) {
  const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!Array.isArray(value) || value.length !== 2 || value.some(v => typeof v !== 'string')) {
    throw Error('Expected a binary market');
  }
  return value as [string,string];
}

export class Polymarket implements Venue {
  private interval: Interval;
  private previous?: { token:string; samples:Sample[] };
  private read: Read;

  constructor(interval: Interval, read: Read = readJson) {
    this.interval = interval;
    this.read = read;
  }

  async current(now: number) {
    const interval = this.interval, period = windows[interval];
    const start = Math.floor(now / period) * period, end = start + period;
    const slug = 'btc-updown-' + interval + '-' + start;
    const event = record(await this.read('https://gamma-api.polymarket.com/events/slug/' + slug));
    const [m] = list(event.markets, 1);
    if (!m || event.slug !== slug || m.slug !== slug || event.active !== true || m.active !== true ||
        event.closed !== false || m.closed !== false || m.archived === true || event.archived === true ||
        m.acceptingOrders !== true || m.enableOrderBook !== true ||
        Date.parse(String(m.eventStartTime)) !== start*1000 || Date.parse(String(m.endDate)) !== end*1000 ||
        Date.parse(String(event.endDate)) !== end*1000 || typeof m.conditionId !== 'string' ||
        !/^0x[\da-f]{64}$/i.test(m.conditionId)) throw Error('BTC window unavailable');
    const outcomes = pair(m.outcomes), ids = pair(m.clobTokenIds);
    if (!outcomes.includes('Up') || !outcomes.includes('Down') || ids[0] === ids[1] ||
        ids.some(t => !/^[1-9]\d{0,77}$/.test(t) || BigInt(t) >= 1n << 256n)) throw Error('Wrong tokens');
    const tokens = [ids[outcomes.indexOf('Up')], ids[outcomes.indexOf('Down')]];
    const threshold = (event.eventMetadata as Dict | undefined)?.priceToBeat;
    const target = typeof threshold === 'number' && threshold > 0 && Number.isFinite(threshold) ? threshold : undefined;
    const books = this.read('https://clob.polymarket.com/books',
      JSON.stringify(tokens.map(token_id => ({ token_id })))).then(data => {
      const books = list(data, 2);
      return tokens.map(token => {
        const book = books.find(b => b.asset_id === token && b.market === m.conditionId);
        if (!book) throw Error('Mismatched order book');
        return top(book.asks, book.timestamp, 'price');
      });
    });
    const url = 'https://data-api.polymarket.com/v2/prices-history?token_id=' + tokens[0] +
      '&start=' + start + '&end=' + (now + 1) + '&bucket_seconds=60';
    const points = this.read(url).then(raw => samples(list(record(raw).data, 100).map(p => ({
      time: Number(p.timestamp), value: price(p.price)
    })), start, now));
    const result = await withPrices({ venue:'polymarket', interval, slug, target, end, asks:[null,null], history:[],
      restricted: event.restricted !== false || m.restricted !== false }, books, points, now);
    // New short rounds can report just the latest tick until the first
    // minute buckets arrive. Retain observations only for this exact token.
    if (result.history.length) {
      const old = this.previous?.token === tokens[0] ? this.previous.samples : [];
      result.history = samples([...old,...result.history],start,now).slice(-450);
      this.previous = { token:tokens[0], samples:result.history };
    }
    return result;
  }
}

// Only the protocol's recurring one-day BTC contract. Other operators' binary
// products, price buckets, leveraged perpetuals and price-touch markets differ.
export function recurring(row: Dict, now: number) {
  if (row.name !== 'Recurring' || row.venue || row.quoteToken !== 'USDC' ||
      typeof row.description !== 'string' || typeof row.outcome !== 'number' ||
      !Number.isSafeInteger(row.outcome) || row.outcome < 1 || row.outcome >= 10_000_000) return;
  const matched = /^class:priceBinary\|underlying:BTC\|expiry:(\d{4})(\d{2})(\d{2})-0600\|targetPrice:([1-9]\d{0,8}(?:\.\d{1,8})?)\|period:1d$/.exec(row.description);
  if (!matched) return;
  const [,year,month,day,strike] = matched;
  const date = year + '-' + month + '-' + day;
  const end = Date.parse(date + 'T06:00:00Z') / 1000;
  if (!Number.isFinite(end) || new Date(end*1000).toISOString().slice(0,10) !== date ||
      end <= now || end > now + 86400) return;
  const sides = list(row.sideSpecs,2);
  if (sides[0]?.name !== 'Yes' || sides[1]?.name !== 'No') return;
  return { end, outcome:row.outcome, target:Number(strike), strike };
}

export class Hyperliquid implements Venue {
  private read: Read;
  constructor(read: Read = readJson) { this.read = read; }

  private info(body: Dict) {
    return this.read('https://api.hyperliquid.xyz/info', JSON.stringify(body));
  }

  async current(now: number) {
    const meta = record(await this.info({ type:'outcomeMeta' }));
    const matches = list(meta.outcomes,4096).map(r => recurring(r,now)).filter(r => r !== undefined);
    if (matches.length !== 1) throw Error('Ambiguous or missing daily BTC market');
    const instrument = matches[0];
    const coins = [0,1].map(side => '#' + (10*instrument.outcome + side));
    const books = Promise.all(coins.map(async coin => {
      const book = record(await this.info({ type:'l2Book', coin }));
      if (book.coin !== coin || !Array.isArray(book.levels) || book.levels.length !== 2) {
        throw Error('Wrong HyperCore book');
      }
      return top(book.levels[1],book.time,'px');
    }));
    const start = Math.max(instrument.end - 86400, now - 6*3600);
    const market: Instrument = { venue:'hyperliquid', interval:'1d', ...instrument, asks:[null,null], history:[] };
    const points = this.info({ type:'candleSnapshot', req:{
      coin:coins[0], interval:'5m', startTime:start*1000, endTime:now*1000
    }}).then(data => {
      const candles = list(data,90).filter(c => c.s === coins[0] && c.i === '5m').map(c => ({
        time:Math.floor(Number(c.T)/1000), trades:c.n, close:c.c
      })).filter(c => Number.isSafeInteger(c.time) && c.time >= start && c.time <= now);
      const history = samples(candles.filter(c => Number(c.trades) > 0)
        .map(c => ({ time:c.time, value:price(c.close) })), start, now);
      // Only an explicit zero proves inactivity. A missing candle is ambiguous.
      market.emptyCandles = candles.filter(c => c.trades === 0 || c.trades === '0').map(c => c.time);
      return history;
    });
    return withPrices(market, books, points, now);
  }
}

export class VenueDirectory {
  private sources: Venue[];
  private cached?: { until:number; rows:Promise<Listings> };

  constructor(sources: Venue[] = [new Polymarket('5m'), new Polymarket('15m'),
    new Polymarket('1h'), new Hyperliquid()]) {
    this.sources = sources;
  }

  load(now = Math.floor(Date.now()/1000)) {
    if (!this.cached || now >= this.cached.until) {
      const rows = Promise.allSettled(this.sources.map(source => source.current(now))).then(results => ({
        fetched:now, markets:results.flatMap(r => r.status === 'fulfilled' ? [r.value] : [])
      }));
      // Readers share one batch. Never reuse a cached batch across a BTC rollover.
      this.cached = { until:Math.min(now+10, now+300-now%300), rows };
    }
    return this.cached.rows;
  }
}
