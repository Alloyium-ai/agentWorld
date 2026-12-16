import type { Listings, Screens } from '../../markets/contracts.ts';
import { Exchange } from './exchange.ts';
import { ChartNotes } from './chart-notes.ts';
import { drawHistory } from '../art/tickers.ts';
import { freshReference, pm, tradable, usd, type Board, type Book } from '../../pmfun/markets.ts';
import { parseStake, review, submit, type Review, type Wallet } from '../../pmfun/wallet.ts';

const node = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const money = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const time = (s: number) => new Date(s * 1000).toISOString().slice(11,16) + ' UTC';
const wallet = () => (window as Window & { ethereum?: Wallet }).ethereum;
function link(path: string, title: string, detail: string, end: string) {
  const a = document.createElement('a');
  a.href = pm.origin + path;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  const left = document.createElement('b'), middle = document.createElement('span'), right = document.createElement('strong');
  left.textContent = title;
  middle.textContent = detail;
  right.textContent = end;
  a.append(left, middle, right);
  return a;
}

export class Casino {
  dialog = node<HTMLDialogElement>('casino');
  private ticket = node<HTMLFormElement>('ticket');
  private hour = node<HTMLSelectElement>('hour');
  private side = node<HTMLSelectElement>('side');
  private stake = node<HTMLInputElement>('stake');
  private family: 'volume' | 'price' = 'volume';
  private session = 0;
  private timer?: number;
  private generation = 0;
  private loaded = false;
  board?: Screens;
  private directory?: number;
  private exchange = new Exchange();
  private notes = new ChartNotes(node<HTMLCanvasElement>('history'));
  private ageTimer?: number;
  private referenceVisible = false;
  private item?: Review;
  private busy = false;

  constructor() {
    for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-venue]')) {
      tab.onclick = () => {
        if (tab.getAttribute('aria-pressed') === 'true') return;
        this.select(tab.dataset.venue!);
      };
    }
    node('exitVenue').onclick = () => this.leave();
    this.dialog.onclose = () => {
      clearInterval(this.ageTimer);
      this.exchange.hide();
      this.session++;
      this.cancel();
      this.ticket.reset();
      this.ticket.hidden = true;
    };
    for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-family]')) {
      tab.onclick = () => {
        this.family = tab.dataset.family === 'price' ? 'price' : 'volume';
        this.races();
      };
    }
    this.ticket.onsubmit = e => {
      e.preventDefault();
      if (!this.item) void this.request(false);
    };
    this.ticket.oninput = () => this.cancel();
    node('editEntry').onclick = () => this.cancel();
    node('confirm').onclick = () => { if (this.item) void this.request(true); };
  }

  private select(venue: string) {
    this.session++;
    this.cancel();
    this.ticket.reset();
    node('entryMessage').textContent = '';
    for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-venue]')) {
      tab.setAttribute('aria-pressed',String(tab.dataset.venue === venue));
    }
    const kai = venue === 'pmfun';
    node('kai').hidden = !kai;
    if (kai) {
      this.exchange.hide();
      if (this.loaded) this.updateDesk();
    } else this.exchange.show(venue === 'hyperliquid');
    this.dialog.scrollTop = 0;
  }

  setInside(inside: boolean) {
    if (inside === (this.timer !== undefined)) return;
    const id = ++this.generation;
    if (!inside) {
      this.leave();
      clearInterval(this.timer);
      clearInterval(this.directory);
      this.exchange.clear();
      this.timer = undefined;
      this.loaded = false;
      this.board = undefined;
      return;
    }
    const refresh = async () => {
      const board = await this.fetch().catch(() => undefined);
      if (id !== this.generation) return;
      this.board = { ...(board ?? { fetched:0 }), listings:this.board?.listings };
      this.loaded = true;
      if (this.dialog.open && !this.busy) this.updateDesk();
    };
    const listings = async () => {
      const data = await this.listings().catch(() => undefined);
      if (id !== this.generation) return;
      this.board = { ...(this.board ?? { fetched:0 }), listings:data };
      this.exchange.refresh(data);
    };
    this.directory = window.setInterval(listings, 10000);
    void listings();
    this.timer = window.setInterval(refresh, 20000);
    void refresh();
  }

  enter() {
    if (this.dialog.open || this.timer === undefined) return;
    this.dialog.showModal();
    this.referenceVisible = false;
    this.ageTimer = window.setInterval(() => {
      if (node('kai').hidden) return;
      if (this.referenceVisible && !this.busy && !freshReference(this.board?.btc,Date.now()/1000)) this.updateDesk();
      else this.notes.tick();
    },1000);
    node('venue').focus();
    this.dialog.scrollTop = 0;
    node('entryMessage').textContent = '';
    node('btcQuote').textContent = '—';
    node('quoteTime').textContent = 'Requesting PMfun prices…';
    node('hourList').textContent = 'Checking hourly markets…';
    node('raceList').replaceChildren();
    this.races();
    node('raceStatus').textContent = 'Requesting races…';
    this.select('pmfun');
    if (!this.loaded) this.paintHistory();
  }

  private paintHistory() {
    const chart = node<HTMLCanvasElement>('history');
    this.notes.update(drawHistory(chart.getContext('2d')!, chart.width, chart.height, this.board, true));
  }

  private updateDesk() {
    this.paintHistory();
    this.draw(this.board?.btc);
    this.races();
  }

  leave() { if (this.dialog.open) this.dialog.close(); }

  private async listings(): Promise<Listings> {
    const response = await fetch('/api/markets', { cache:'no-store', redirect:'error', signal:AbortSignal.timeout(7500) });
    if (!response.ok) throw Error('Venue data unavailable');
    return response.json();
  }

  private async fetch(): Promise<Board> {
    const response = await fetch('/api/pmfun', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw Error('Board unavailable.');
    return response.json();
  }

  private draw(book?: Book) {
    const now = Date.now()/1000;
    const fresh = this.referenceVisible = freshReference(book, now);
    node('btcQuote').textContent = fresh && book?.price ? money.format(book.price) + ' USDG' : '—';
    node('quoteTime').textContent = fresh && book
      ? '5 min average · ' + time(book.priceTime ?? book.timestamp) + ' · Two sources'
      : 'Fresh pricing unavailable · Entries paused';
    const rows = node('hourList');
    rows.replaceChildren();
    if (!book) rows.textContent = 'PMfun hourly feed unavailable.';
    else if (!book.markets.length) rows.textContent = 'No active hourly markets on PMfun.';
    const selected = this.hour.value;
    this.hour.replaceChildren();
    for (const m of book?.markets ?? []) {
      const open = tradable(book!, m, now);
      rows.append(link('/cbbtc-usdg/' + pm.chain + '/' + pm.controller + '/' + m.id,
        '#' + m.id + ' · ' + time(m.start), 'Up ' + usd(m.up) + '  /  Down ' + usd(m.down) + ' USDG',
        open ? 'Closes ' + time(m.close) : 'View'));
      if (open) this.hour.add(new Option('#' + m.id + ' · ' + time(m.start), m.id));
    }
    if (selected) this.hour.value = selected;
    if (!this.hour.value && this.item) this.cancel();
    this.ticket.hidden = !this.hour.length;
  }

  private races() {
    const group = this.board?.[this.family];
    const volume = this.family === 'volume';
    const metric = volume ? 'activity' : 'price';
    for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-family]')) {
      tab.setAttribute('aria-pressed', String(this.family === tab.dataset.family));
    }
    node<HTMLAnchorElement>('raceBrowse').href = pm.origin + '/races?metric=' + metric;
    node('raceStatus').textContent = !group ? (volume ? 'Volume' : 'Price') + ' race feed unavailable.'
      : group.stale ? 'Delayed PMfun data · Net stakes in USDG.' : !group.rows.length ? 'No races listed.' : '';
    const rows = node('raceList');
    rows.replaceChildren();
    for (const row of group?.rows ?? []) {
      const entrants = row.entrants.map(e => e.symbol + ' ' + usd(e.stake)).join('  ·  ');
      const a = link('/races/' + row.id + '?metric=' + metric, '#' + row.id + ' · ' + row.state,
        entrants, row.winner ? row.winner + ' won' : 'View');
      a.title = 'Net stakes in USDG · Entry cutoff block ' + row.cutoff;
      rows.append(a);
    }
  }

  private cancel() {
    this.item = undefined;
    node('verification').hidden = true;
    node('review').hidden = false;
  }

  private async request(confirming: boolean) {
    if (this.busy) return;
    const message = node('entryMessage');
    const provider = wallet();
    if (!provider || !window.isSecureContext || window.top !== window.self) {
      message.textContent = 'Open the market on PMfun in a wallet browser to continue.';
      return;
    }
    const id = this.session, item = this.item;
    const active = () => this.session === id && this.dialog.open && this.item === item;
    const controls = [...this.ticket.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('button,input,select')];
    this.busy = true;
    controls.forEach(c => c.disabled = true);
    message.textContent = 'Checking market and wallet…';
    try {
      const { btc } = await this.fetch();
      if (!active()) return;
      const hour = btc?.markets.find(m => m.id === this.hour.value);
      if (!btc || !hour) throw Error('Market unavailable. Refresh the board.');
      if (confirming && item) {
        const hash = await submit(provider, btc, item, active);
        if (!active()) return;
        message.textContent = (item.kind === 'approve' ? 'Approval submitted. Wait for confirmation, then review entry again.'
          : 'Entry submitted. Verify confirmation in your wallet and check PMfun before entering again.') + ' ' + hash;
        this.cancel();
        this.stake.value = '';
        return;
      }
      const side = this.side.value;
      if (side !== 'up' && side !== 'down') throw Error('Choose Up or Down.');
      const next = await review(provider, btc, hour, side, parseStake(this.stake.value));
      if (!active()) return;
      this.item = next;
      const approval = next.kind === 'approve';
      node('reviewText').textContent = 'Mainnet · ' + next.account + ' · PMfun #' + next.market + ' · ' +
        time(next.start) + ' · ' + side.toUpperCase() + ' · ' + usd(next.amount.toString()) + ' USDG. ' +
        (approval ? 'Allow this exact amount only. Entry requires a separate review.' : 'Deposit now. This transfer cannot be undone.') +
        ' Pool ' + pm.pool;
      node('confirm').textContent = approval ? 'Approve exact USDG in wallet' : 'Confirm deposit in wallet';
      node('review').hidden = true;
      node('verification').hidden = false;
      message.textContent = '';
    } catch (err) {
      if (active()) {
        this.cancel();
        message.textContent = err instanceof Error ? err.message.slice(0,180) : 'Wallet request cancelled. Check wallet activity.';
      }
    } finally {
      this.busy = false;
      controls.forEach(c => c.disabled = false);
    }
  }
}
