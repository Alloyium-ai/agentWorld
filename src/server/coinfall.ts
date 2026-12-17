import { majors, type Major, type City, type Listing, type Pulse, type Settlement } from '../markets/coinfall.ts';
import { readJson, record } from './market-json.ts';

const mean = (values:number[]) => values.reduce((a,b) => a+b,0)/values.length;
const clamp = (x:number, cap:number) => Math.max(-cap,Math.min(cap,x));
const numeric = (v:unknown) => typeof v === 'number' ? v :
  typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;

// Reconstruct a district on demand, even when nobody visited overnight.
// Each of the last 36 closed hours casts one vote. The neutral band
// keeps a price crossing its average by a few cents from changing a block.
function settlement(prices:number[], averages:number[]):Settlement {
  const hours=averages.map((ema,i)=>{
    const end=prices.length-averages.length+i+1;
    const sma=mean(prices.slice(end-20,end));
    return ema>sma*1.001 ? 1 : ema<sma*.999 ? -1 : 0;
  });
  const rising=hours.filter(v=>v>0).length, falling=hours.filter(v=>v<0).length;
  const score=rising-falling;
  const era=score>=24?'Boom':score>=9?'Growth':score<=-24?'Blight':score<=-9?'Decline':'Stable';
  const residents={ Blight:2, Decline:4, Stable:6, Growth:8, Boom:10 }[era];
  return { era,residents,rising,falling,hours };
}

// Coinbase Exchange returns [open time, low, high, open, close, volume].
// Require a complete contiguous window ending at the last closed UTC hour.
export function cityStats(symbol:Major, raw:unknown, now:number): City {
  if (!Array.isArray(raw) || raw.length > 350) throw Error('Invalid market history');
  const end = Math.floor(now/3600)*3600;
  const candles = new Map<number, { close:number; volume:number }>();
  for (const row of raw) {
    if (!Array.isArray(row)) continue;
    const t = numeric(row[0]);
    if (!Number.isSafeInteger(t) || t%3600 || t < end-60*3600 || t >= end) continue;
    const close = numeric(row[4]), volume = numeric(row[5]);
    if (!(close > 0 && close < 1e10 && volume >= 0 && volume < 1e15) || candles.has(t)) {
      throw Error('Invalid market hour');
    }
    candles.set(t,{ close,volume });
  }
  if (candles.size !== 60) throw Error('Incomplete market history');
  const hours = [...candles].sort(([a],[b]) => a-b).map(([,v]) => v);
  const prices = hours.map(c => c.close);
  const close = prices.at(-1)!;
  const sma20 = mean(prices.slice(-20));
  let ema9=mean(prices.slice(0,9));
  const averages:number[]=[];
  for (let i=9;i<prices.length;i++) {
    ema9=.2*prices[i]+.8*ema9;
    if (i>=prices.length-36) averages.push(ema9);
  }
  const moves = prices.slice(1).map((p,i) => p-prices[i]);
  const gains = moves.map(v => Math.max(0,v)), losses = moves.map(v => Math.max(0,-v));
  const wilder = (v:number[]) => v.slice(14).reduce((a,b) => (13*a+b)/14, mean(v.slice(0,14)));
  const up = wilder(gains), down = wilder(losses);
  const rsi14 = up+down > 0 ? 100*up/(up+down) : 50;
  const health = Math.round(50 + clamp((ema9/sma20-1)*1000,20)
    + clamp((close/sma20-1)*500,15) + .3*(rsi14-50));
  const average = mean(hours.slice(-20).map(c => c.volume));
  const activity = average ? hours.at(-1)!.volume/average : 0;
  return { symbol, asOf:end, close, sma20, ema9, rsi14, health, activity,
    settlement:settlement(prices,averages),
    change:100*(close/prices.at(-25)!-1), closes:prices.slice(-25) };
}

export function newestGainer(raw:unknown, now:number): Listing | null {
  const rows = record(raw).products;
  if (!Array.isArray(rows) || !rows.length || rows.length > 650) throw Error('Invalid listing feed');
  let best: Listing | null = null;
  for (const p of rows) {
    if (p?.status !== 'online' || p.trading_disabled !== false || typeof p.product_id !== 'string' ||
        !/^[A-Z0-9]{2,10}-USD$/.test(p.product_id)) continue;
    const symbol = p.product_id.slice(0,-4);
    const listed = Date.parse(String(p.new_at))/1000;
    const change = numeric(p.price_percentage_change_24h);
    if (majors.some(m => m === symbol) || !(listed <= now && listed >= now-180*86400) ||
        !(change >= 5 && change < 100000)) continue;
    if (!best || change > best.change) best = { symbol, listed:Math.floor(listed), change };
  }
  return best;
}

export class CoinfallFeed {
  private cache?: { until:number; value:Promise<Pulse> };
  private read:typeof readJson;
  constructor(read = readJson) { this.read = read; }

  load(now = Math.floor(Date.now()/1000)) {
    if (!this.cache || this.cache.until <= now) {
      this.cache = { until:Math.min(now+60,now+3600-now%3600), value:this.refresh(now) };
    }
    return this.cache.value;
  }

  private async refresh(now:number): Promise<Pulse> {
    const listing = this.read('https://api.coinbase.com/api/v3/brokerage/market/products?product_type=SPOT&limit=650',undefined,6000)
      .then(raw => newestGainer(raw,now)).catch(() => undefined);
    const cities = await Promise.allSettled(majors.map(async symbol => cityStats(symbol,
      await this.read('https://api.exchange.coinbase.com/products/'+symbol+'-USD/candles?granularity=3600',undefined,6000),now)));
    return { fetched:now, cities:cities.flatMap(c => c.status === 'fulfilled' ? [c.value] : []), launch:await listing };
  }
}
