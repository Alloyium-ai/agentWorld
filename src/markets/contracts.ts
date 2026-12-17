import type { Board, Sample } from '../pmfun/markets.ts';

export const windows = { '5m': 300, '15m': 900, '1h': 3600 } as const;
export type Interval = keyof typeof windows;
export type Instrument = {
  end: number; // Unix seconds, exclusive
  target?: number;
  history: Sample[];
  // Independent top asks, in units of collateral per share. An empty book has no ask.
  asks: [number | null, number | null];
  quotedAt?: number;
} & (
  { venue: 'polymarket'; interval: Interval; slug: string; restricted: boolean } |
  { venue: 'hyperliquid'; interval: '1d'; outcome: number; target: number; strike: string; emptyCandles?: number[] }
);

export type Listings = { fetched: number; markets: Instrument[] };
export type Screens = Board & { listings?: Listings };

export function liveMarket(data: Listings | undefined, interval: Interval | '1d', now: number) {
  if (!data || now - data.fetched > 60 || data.fetched > now + 5) return;
  const period = interval === '1d' ? 86400 : windows[interval];
  return data.markets.find(m => m.interval === interval && m.end > now && m.end - period <= now);
}

export function freshAsks(m: Instrument, now: number) {
  return m.end > now && m.quotedAt !== undefined && m.quotedAt <= now + 5 && now - m.quotedAt <= 60;
}

// The destination is constructed locally. No feed-provided URL, wallet data,
// order size, player identity or callback ever enters an outbound link.
export function marketUrl(m: Instrument, side: 'yes' | 'no' = 'yes') {
  if (m.venue === 'polymarket') {
    const slug = 'btc-updown-' + m.interval + '-' + (m.end - windows[m.interval]);
    if (slug !== m.slug || !/^btc-updown-(5m|15m|1h)-[0-9]{10}$/.test(slug)) return;
    return 'https://polymarket.com/event/' + slug;
  }
  if (!/^[1-9]\d{0,8}(?:\.\d{1,8})?$/.test(m.strike) || Number(m.strike) !== m.target) return;
  const d = new Date(m.end * 1000);
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }).toLowerCase();
  const stamp = d.toISOString();
  const suffix = month + '-' + stamp.slice(8,10) + '-' + stamp.slice(11,16).replace(':','');
  return 'https://app.hyperliquid.xyz/outcomes/btc-above-' + m.strike.replace('.','') + '-' + side + '-' + suffix;
}

export function cents(price: number | null) {
  if (price === null) return '—';
  return (price * 100).toFixed(2).replace(/\.?0+$/, '') + '¢';
}
