import {
  cents, freshAsks, liveMarket, marketUrl, windows,
  type Listings, type Interval, type Instrument
} from '../../markets/contracts.ts';
import { oddsPlot } from '../art/odds.ts';
import { ChartNotes } from './chart-notes.ts';

const node = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const text = (id:string, value:string) => { node(id).textContent = value; };
const clock = (t:number) => new Date(t*1000).toISOString().slice(11,16);
const amount = new Intl.NumberFormat('en-US', { style:'currency', currency:'USD', maximumFractionDigits:4 });

export class Exchange {
  private notes = new ChartNotes(node<HTMLCanvasElement>('oddsChart'));
  private duration: Interval = '1h';
  private daily = false;
  private active?: Instrument;
  private asksVisible = false;
  private data?: Listings;
  private loaded = false;
  private ticker?: number;

  constructor() {
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-duration]')) {
      button.onclick = () => {
        this.duration = button.dataset.duration as Interval;
        this.draw();
      };
    }
    for (const a of document.querySelectorAll<HTMLAnchorElement>('#tradeLinks a')) {
      a.onclick = event => {
        // Browser tabs can suspend timers. Never send a click to the next
        // round in place of the one the player was looking at.
        if (!this.active || this.active !== this.current(Date.now()/1000)) {
          event.preventDefault();
          this.draw();
        }
      };
    }
  }

  refresh(data?: Listings) {
    this.data = data;
    this.loaded = true;
    if (this.ticker !== undefined) this.draw();
  }

  clear() {
    this.hide();
    this.loaded = false;
    this.data = undefined;
  }

  hide() {
    window.clearInterval(this.ticker);
    this.ticker = undefined;
    this.active = undefined;
    node('exchange').hidden = true;
  }

  show(daily: boolean) {
    this.hide();
    this.daily = daily;
    node('exchange').hidden = false;
    node('exchange').classList.toggle('daily',daily);
    node('durations').hidden = daily;
    text('contractTitle',daily ? 'BTC daily · HyperCore' : 'Bitcoin Up or Down');
    text('upName',daily ? 'Yes ask' : '↑ Up ask');
    text('downName',daily ? 'No ask' : '↓ Down ask');
    text('plotTitle',daily ? 'Yes · 5 min closes · up to 6h' : 'Up · price history');
    text('resolutionRule',daily
      ? 'Yes settles if the interpolated BTC mark reaches or exceeds the target at expiry. Fully collateralized in USDC on HyperCore.'
      : 'Up wins if the ending reference is at least the starting reference. Check the event’s price source and averaging window. Matched trades settle on Polygon.');
    const browse = node<HTMLAnchorElement>('browseVenue');
    browse.href = daily ? 'https://app.hyperliquid.xyz/outcomes' : 'https://polymarket.com/crypto';
    browse.textContent = daily ? 'Browse Hyperliquid outcomes' : 'Browse Polymarket crypto';
    this.draw();
    this.ticker = window.setInterval(() => {
      const now = Date.now()/1000;
      if (this.active !== this.current(now) ||
          this.active && this.asksVisible !== freshAsks(this.active,now)) this.draw();
      else if (this.active) {
        this.countdown(this.active.end,now);
        this.notes.tick();
      }
    }, 500);
  }

  private current(now: number) {
    return liveMarket(this.data,this.daily ? '1d' : this.duration,now);
  }

  private countdown(end: number, now: number) {
    const seconds = Math.max(0,Math.ceil(end-now));
    const parts = [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60];
    const value = parts.slice(this.daily || seconds >= 3600 ? 0 : 1).map(v => String(v).padStart(2,'0')).join(':');
    text('remaining',value);
  }

  private draw() {
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-duration]')) {
      button.setAttribute('aria-pressed',String(button.dataset.duration === this.duration));
    }
    const now = Date.now()/1000;
    const m = this.active = this.current(now);
    const link = node<HTMLAnchorElement>('officialMarket');
    const other = node<HTMLAnchorElement>('otherSide');
    const url = m && marketUrl(m);
    node('outcomeBoard').hidden = !url;
    node('venueOffline').hidden = !!url;
    link.removeAttribute('href');
    other.removeAttribute('href');
    if (!m || !url) {
      text('roundInfo',this.loaded ? 'No verified current round. Check the venue for availability.' : 'Checking the current round…');
      return;
    }
    link.href = url;
    other.hidden = !this.daily;
    if (m.venue === 'hyperliquid') {
      other.href = marketUrl(m,'no')!;
      link.textContent = 'Review Yes';
      const date = new Date(m.end*1000).toLocaleDateString('en-US',{ month:'short', day:'numeric', timeZone:'UTC' });
      text('roundInfo','Hyperliquid · HIP-4 #' + m.outcome + ' · Expires ' + date + ' at ' + clock(m.end) + ' UTC');
    } else {
      link.textContent = 'Review on Polymarket';
      text('roundInfo',clock(m.end-windows[m.interval])+' – '+clock(m.end)+' UTC · Polygon' +
        (m.restricted ? ' · Regional restrictions apply' : ''));
    }
    if (m.venue === 'polymarket' && m.target === undefined) {
      text('thresholdLabel','Round opened');
      text('threshold',clock(m.end-windows[m.interval])+' UTC');
    } else {
      text('thresholdLabel',this.daily ? 'BTC target' : 'Price to beat');
      text('threshold',amount.format(m.target!));
    }
    this.countdown(m.end,now);
    this.asksVisible = freshAsks(m,now);
    text('upAsk',this.asksVisible ? cents(m.asks[0]) : '—');
    text('downAsk',this.asksVisible ? cents(m.asks[1]) : '—');
    text('bookTime',this.asksVisible ? 'Book at '+clock(m.quotedAt!)+' UTC' : 'Current asks unavailable');
    const canvas = node<HTMLCanvasElement>('oddsChart');
    canvas.setAttribute('aria-label',node('plotTitle').textContent + ', ' + m.history.length + ' samples');
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#0d1220';
    c.fillRect(0,0,canvas.width,canvas.height);
    this.notes.update(oddsPlot(c,m,now,0,0,canvas.width,canvas.height));
  }
}
