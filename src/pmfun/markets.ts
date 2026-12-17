// Pin the Robinhood Chain mainnet deployment. A remote API response must
// never select the wallet network, spender, token, call target or selector.
export const pm = Object.freeze({
  origin: 'https://pmfun.agent-k.ai', chain: 4663, deployment: 'native-cbbtc-hour-v2',
  oracle: '0x078bedcff3d28856e7f51e1888ccdfd525bb9b13',
  controller: '0xe23b6665d6b7ef7660d95b356b6c98a40410fc16',
  pool: '0x9d76e0a81e8ce3c9d14183a08dd6b5160d33056a',
  usdg: '0x5fc5360d0400a0fd4f2af552add042d716f1d168',
  base: '0xcec185eb182c47d1ba1efc84e6959e18cd620be4',
  rules: '0x3a7143f76f34ab4e7b5211382d23d4464765e25cc4fe8ac935324efd22f5cc3f'
});

export type Hour = {
  id: string; start: number; end: number; close: number; up: string; down: string;
  gross: string; finalized: boolean; fresh: boolean;
};
export type Book = {
  ready: boolean; timestamp: number; price?: number; priceTime?: number; maxGross: string; markets: Hour[];
};
export type Race = {
  id: string; state: string; cutoff: string; entrants: { symbol: string; stake: string }[];
  winner?: string;
};
export type Races = { stale: boolean; rows: Race[] };
export type Sample = { time: number; value: number };
export type Board = {
  fetched: number; history?: Sample[]; staleWindows?: number[]; btc?: Book; price?: Races; volume?: Races;
};

export function freshReference(book: Book | undefined, now: number) {
  if (!book?.ready) return false;
  const end = book.priceTime ?? book.timestamp;
  return now-book.timestamp < 90 && book.timestamp <= now+5 && now-end < 90 && end <= now+5;
}

export function unsigned(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(value) && BigInt(value) < 2n ** 256n;
}

export function tradable(book: Book, hour: Hour, now: number) {
  return book.ready === true && hour.fresh === true && hour.finalized === false &&
    Number.isSafeInteger(book.timestamp) && freshReference(book,now) &&
    unsigned(hour.id) && hour.id !== '0' && Number.isSafeInteger(hour.start) && hour.start % 3600 === 0 &&
    hour.end === hour.start + 3600 && Number.isSafeInteger(hour.close) && hour.close <= hour.start &&
    hour.close > now + 15 && unsigned(hour.gross) && unsigned(book.maxGross) &&
    BigInt(hour.gross) < BigInt(book.maxGross);
}

export const usd = (amount: string) => {
  const n = BigInt(amount);
  const fraction = (n % 1000000n).toString().padStart(6, '0').replace(/0+$/, '');
  return (n / 1000000n).toString() + (fraction ? '.' + fraction.padEnd(2,'0') : '');
};
