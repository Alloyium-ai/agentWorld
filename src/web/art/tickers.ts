import { freshReference, tradable, usd, type Board, type Sample } from '../../pmfun/markets.ts';
import { cents, freshAsks, liveMarket, type Screens, type Instrument } from '../../markets/contracts.ts';
import { oddsPlot } from './odds.ts';
import { drawTrace, expiresAt, freshness, type Trace } from './trace.ts';
import { Panel } from './panel.ts';

type Pen = CanvasRenderingContext2D;
const ivory = '#fff3d8', gold = '#ffd075', green = '#5bffd2', red = '#ff6684', muted = '#a7bbd5';
const quote = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clock = (t: number) => new Date(t * 1000).toISOString().slice(11,16);

function label(c: Pen, words: string, x: number, y: number, size: number, color: string,
               align: CanvasTextAlign = 'left', width = 1200) {
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillStyle = color;
  c.font = 'bold ' + size + 'px Arial, sans-serif';
  c.fillText(words,x,y,width);
}

function backdrop(c: Pen, width: number, height: number, accent: string) {
  const g = c.createLinearGradient(0,0,width,height);
  g.addColorStop(0, accent); g.addColorStop(.72,'#0a1021'); g.addColorStop(1,'#162034');
  c.fillStyle = g; c.fillRect(0,0,width,height);
  c.lineWidth = 3; c.strokeStyle = '#dec9ff37';
  c.strokeRect(4,4,width-8,height-8);
}

function chart(c: Pen, data: Sample[], w: number, h: number, compact: boolean, staleWindows?: number[]): Trace {
  const left=35, right=w-186, top=compact ? 34 : 174, bottom=h-56;
  c.fillStyle = '#81c4e52c';
  for (let n=0; n<5; n++) c.fillRect(left,top+(bottom-top)*n/4,right-left,2);
  for (let n=0; n<=12; n++) c.fillRect(left+(right-left)*n/12,top,2,bottom-top);
  if (!data.length) {
    label(c,'Waiting for oracle history', w/2,(top+bottom)/2,38,muted,'center');
    return { feed:'pmfun', gaps:[], top, bottom };
  }
  const first=data[0], last=data.at(-1)!;
  const values=data.map(p=>p.value);
  const low=Math.min(...values), high=Math.max(...values);
  const x=(t: number) => left+(t-first.time)/Math.max(1,last.time-first.time)*(right-left);
  const y=(v: number) => top+9+(bottom-top-18)*(high===low ? .5 : (high-v)/(high-low));
  label(c,quote.format(high),w-25,top+13,29,muted,'right',143);
  if (low !== high) label(c,quote.format(low),w-25,bottom-11,29,muted,'right',143);
  const ink = last.value >= first.value ? green : red;
  const change = 100*(last.value/first.value-1);
  if (!compact && data.length>1) label(c, (change >= 0 ? '+' : '') + change.toFixed(2)+'%', w-42,114,50,ink,'right');
  const trace = drawTrace(c, {
    feed:'pmfun', points:data, omissions:staleWindows, x, y, top, bottom, ink, width:8, glow:true
  });
  if (data.length === 1) label(c,'First observation · waiting for more',w/2,(top+bottom)/2,32,muted,'center');
  if (data.length>1) label(c,clock(first.time),left,h-26,30,muted);
  label(c,'5 MIN AVG  /  ROBINHOOD CHAIN',w/2,h-26,26,muted,'center');
  label(c,clock(last.time)+' UTC',w-25,h-26,30,muted,'right');
  return trace;
}

export function drawHistory(c: Pen, w: number, h: number, board?: Board, compact = false) {
  const book = board?.btc, now = Date.now()/1000;
  const current = freshReference(book,now);
  backdrop(c,w,h,'#103439');
  c.save();
  if (!compact) label(c,'cbBTC / USDG',35,47,48,ivory);
  if (!compact) label(c,'1H  /  PMfun',w-42,47,47,gold,'right');
  const samples = [...(board?.history ?? [])];
  const priceTime = book?.priceTime ?? book?.timestamp;
  if (current && book?.price && priceTime && priceTime > (samples.at(-1)?.time ?? 0)) {
    samples.push({time:priceTime, value:book.price});
  }
  if (!compact) label(c,current && book?.price ? quote.format(book.price)+' USDG' : 'Quote unavailable',35,114,60,current?green:muted);
  const trace = chart(c,samples,w,h,compact,board?.staleWindows);
  if (!compact) signal(c,trace,w/2,47,now);
  c.restore();
  return trace;
}

function signal(c: Pen, trace: Trace, x: number, y: number, now: number) {
  const status = freshness(trace.feed,trace.latest,now);
  const count = trace.gaps.length;
  const legend = count ? '  ·  '+count+(count === 1 ? ' GAP' : ' GAPS') : '';
  label(c,status.toUpperCase()+legend,x,y,27,status === 'Current' && !count ? green : gold,'center',282);
}

function venueScreen(panel: Panel, day: boolean, m: Instrument | undefined, now: number) {
  let trace: Trace | undefined;
  panel.paint((c,w,h) => {
    backdrop(c,w,h,day ? '#154640' : '#193766');
    label(c,day ? 'Hyperliquid' : 'Polymarket',28,48,50,day ? green : '#9fc2ff');
    label(c,day ? 'BTC  /  1D' : 'BTC  /  1H',w-28,48,36,ivory,'right');
    if (!m) {
      label(c,'Round unavailable',w/2,h/2,35,muted,'center');
      return;
    }
    const valid = freshAsks(m,now);
    label(c,(day ? 'YES  ' : 'UP  ') + (valid ? cents(m.asks[0]) : '—'),28,109,41,green);
    label(c,(day ? 'NO  ' : 'DOWN  ') + (valid ? cents(m.asks[1]) : '—'),w-28,109,41,red,'right');
    trace = oddsPlot(c,m,now,29,146,w-58,h-216,true);
    signal(c,trace,w/2,109,now);
    label(c,day ? 'YES  /  5 MIN' : 'UP  /  PRICE',27,h-34,28,muted);
    label(c,'ENDS  '+clock(m.end)+' UTC',w-27,h-34,28,gold,'right');
  });
  return trace;
}

export class Tickers {
  readonly center = new Panel(9.9,4.06,0,5.28,-6.50);
  readonly left = new Panel(5.35,3.55,-8.23,5.12,-5.48,.354);
  readonly right = new Panel(5.35,3.55,8.23,5.12,-5.48,-.354);
  readonly poly = new Panel(6.75,3.85,5.98,4.25,8.97,Math.PI);
  readonly hyper = new Panel(6.75,3.85,-5.98,4.25,8.97,Math.PI);
  readonly panels = [this.center,this.left,this.right,this.poly,this.hyper];
  readonly traces = new Map<Panel,Trace>();
  private last?: Screens;
  private key = '';
  private freshUntil = Infinity;

  update(board?: Screens) {
    const book = board?.btc;
    const now = Date.now()/1000;
    const current = freshReference(book,now);
    const hour = book?.markets.find(m => tradable(book,m,now)) ?? book?.markets[0];
    const open = !!(book && hour && tradable(book,hour,now));
    const poly = liveMarket(board?.listings,'1h',now);
    const daily = liveMarket(board?.listings,'1d',now);
    const key = [current,open,hour?.id,poly?.end,daily?.end,
      poly && freshAsks(poly,now),daily && freshAsks(daily,now)].join('-');
    if (this.last === board && this.key === key && now <= this.freshUntil) return false;
    this.key = key;
    this.last = board;
    this.traces.clear();
    const up = venueScreen(this.poly,false,poly,now);
    const yes = venueScreen(this.hyper,true,daily,now);
    if (up) this.traces.set(this.poly,up);
    if (yes) this.traces.set(this.hyper,yes);
    this.center.paint((c,w,h) => this.traces.set(this.center,drawHistory(c,w,h,board)));
    this.freshUntil = Infinity;
    for (const trace of this.traces.values()) {
      const expires = expiresAt(trace);
      if (expires >= now) this.freshUntil = Math.min(expires,this.freshUntil);
    }
    this.left.paint((c,w,h) => {
      backdrop(c,w,h,'#392451');
      const races = board?.price?.rows.length ? board.price : board?.volume;
      const race = races?.rows[0];
      label(c,'TOKEN RACES',30,54,54,gold);
      if (!race) { label(c,'Awaiting PMfun feed',w/2,h/2,38,muted,'center'); return; }
      const category = races === board?.price ? 'PRICE' : 'VOLUME';
      label(c,category+'  #'+race.id+'   /   '+race.state.toUpperCase(),30,111,32,ivory,'left',w-60);
      const total = Math.max(1,...race.entrants.map(e=>Number(e.stake)));
      race.entrants.slice(0,4).forEach((entry,i) => {
        const y=172+i*51;
        const color=entry.symbol===race.winner?gold:'#c2a0ff';
        label(c,entry.symbol,30,y,34,color,'left',155);
        c.fillStyle='#ffffff1e'; c.fillRect(200,y-10,228,20);
        c.fillStyle=color; c.fillRect(200,y-10,228*Number(entry.stake)/total,20);
        label(c,usd(entry.stake),w-31,y,32,ivory,'right',136);
      });
      label(c,'NET STAKES'+(races?.stale?'    /    DELAYED':''),30,h-32,27,muted);
    });
    this.right.paint((c,w,h) => {
      backdrop(c,w,h,'#173045');
      label(c,'BTC MARKETS',28,49,49,ivory);
      label(c,'ASKS',w-30,49,30,gold,'right');
      label(c,'KAI  /  UP OR DOWN',28,113,37,gold);
      label(c,'1H',w-28,113,35,gold,'right');
      label(c,hour ? (open?'Open until ':'Closed · ')+clock(hour.close)+' UTC' :
        book?'No active market':'Feed unavailable',28,158,32,muted);
      for (const [i,market] of [poly,daily].entries()) {
        const y = 220+i*104;
        c.fillStyle='#ffffff27';
        c.fillRect(29,y-34,w-58,2);
        label(c,i?'Hyperliquid':'Polymarket',28,y,37,i?green:'#a7cbff');
        label(c,i?'1D':'1H',w-28,y,34,ivory,'right');
        if (market && freshAsks(market,now)) {
          label(c,(i?'YES  ':'UP  ')+cents(market.asks[0]),28,y+46,33,green);
          label(c,(i?'NO  ':'DOWN  ')+cents(market.asks[1]),w-28,y+46,33,red,'right');
        } else label(c,'Quotes unavailable',28,y+46,33,muted);
      }
    });
    return true;
  }
}
