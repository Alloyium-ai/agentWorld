import { tradable, usd, type Board, type Sample } from '../../pmfun/markets.ts';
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

function chart(c: Pen, data: Sample[], w: number, h: number, compact: boolean) {
  const left=35, right=w-186, top=174, bottom=h-56;
  c.fillStyle = '#81c4e52c';
  for (let n=0; n<5; n++) c.fillRect(left,top+(bottom-top)*n/4,right-left,2);
  for (let n=0; n<=12; n++) c.fillRect(left+(right-left)*n/12,top,2,bottom-top);
  if (data.length < 2) {
    label(c,'Waiting for oracle history', w/2,(top+bottom)/2,38,muted,'center');
    return;
  }
  const first=data[0], last=data.at(-1)!;
  const values=data.map(p=>p.value);
  const low=Math.min(...values), high=Math.max(...values);
  const x=(p: Sample) => left+(p.time-first.time)/Math.max(1,last.time-first.time)*(right-left);
  const y=(p: Sample) => top+9+(bottom-top-18)*(high===low ? .5 : (high-p.value)/(high-low));
  label(c,quote.format(high),w-25,top+13,29,muted,'right',143);
  if (low !== high) label(c,quote.format(low),w-25,bottom-11,29,muted,'right',143);
  const ink = last.value >= first.value ? green : red;
  const change = 100*(last.value/first.value-1);
  if (!compact) label(c, (change >= 0 ? '+' : '') + change.toFixed(2)+'%', w-42,114,50,ink,'right');
  const wash=c.createLinearGradient(0,top,0,bottom);
  wash.addColorStop(0,ink+'65'); wash.addColorStop(1,ink+'04');
  const runs: Sample[][] = [];
  for (const point of data) {
    const run = runs.at(-1);
    if (!run || point.time - run.at(-1)!.time > 180) runs.push([point]);
    else run.push(point);
  }
  for (const run of runs) {
    c.beginPath();
    for (const p of run) c.lineTo(x(p),y(p));
    c.strokeStyle = ink; c.lineWidth = 8; c.lineJoin = 'round';
    c.shadowColor = ink; c.shadowBlur = 14; c.stroke(); c.shadowBlur = 0;
    c.lineTo(x(run.at(-1)!),bottom); c.lineTo(x(run[0]),bottom);
    c.fillStyle=wash; c.fill();
  }
  c.fillStyle=ivory; c.beginPath(); c.arc(x(last),y(last),10,0,Math.PI*2); c.fill();
  label(c,clock(first.time),left,h-26,30,muted);
  label(c,'5 MIN AVG  /  ROBINHOOD CHAIN',w/2,h-26,26,muted,'center');
  label(c,clock(last.time)+' UTC',w-25,h-26,30,muted,'right');
}

export function drawHistory(c: Pen, w: number, h: number, board?: Board, compact = false) {
  const book = board?.btc, now = Date.now()/1000;
  const current = !!book?.ready && now-book.timestamp < 90 && book.timestamp <= now+5;
  backdrop(c,w,h,'#103439');
  c.save();
  if (compact) c.translate(0,-140);
  else label(c,'cbBTC / USDG',35,47,48,ivory);
  if (!compact) label(c,'1H  /  PMfun',w-42,47,47,gold,'right');
  const samples = [...(board?.history ?? [])];
  if (current && book?.price && book.timestamp > (samples.at(-1)?.time ?? 0)) {
    samples.push({time:book.timestamp, value:book.price});
  }
  if (!compact) label(c,current && book?.price ? quote.format(book.price)+' USDG' : 'Quote unavailable',35,114,60,current?green:muted);
  chart(c,samples,w,compact ? h+140 : h,compact);
  c.restore();
}

export class Tickers {
  readonly center = new Panel(9.9,4.06,0,5.28,-6.50);
  readonly left = new Panel(5.35,3.55,-8.23,5.12,-5.48,.354);
  readonly right = new Panel(5.35,3.55,8.23,5.12,-5.48,-.354);
  readonly panels = [this.center,this.left,this.right];
  private last?: Board;
  private key = '';

  update(board?: Board) {
    const book = board?.btc;
    const now = Date.now()/1000;
    const current = !!book?.ready && now-book.timestamp < 90 && book.timestamp <= now+5;
    const hour = book?.markets.find(m => tradable(book,m,now)) ?? book?.markets[0];
    const open = !!(book && hour && tradable(book,hour,now));
    const key = [current,open,hour?.id].join('-');
    if (this.last === board && this.key === key) return false;
    this.key = key;
    this.last = board;
    this.center.paint((c,w,h) => drawHistory(c,w,h,board));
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
      label(c,'UP / DOWN',32,54,56,ivory);
      label(c,'1H',w-33,54,56,gold,'right');
      label(c,'cbBTC  ·  USDG',32,114,36,muted);
      for (const [i,side] of ['UP','DOWN'].entries()) {
        const color=i?red:green;
        const x=w*(i ? .74 : .26);
        c.fillStyle=color+'1f'; c.fillRect(x-w*.215,153,w*.43,134);
        c.fillStyle=color; c.beginPath();
        const sign=i?-1:1;
        c.moveTo(x,193-sign*19); c.lineTo(x+24,193+sign*13); c.lineTo(x-24,193+sign*13); c.fill();
        label(c,side,x,251,43,color,'center');
      }
      if (hour) {
        label(c,usd(hour.up)+'  /  '+usd(hour.down)+' USDG',w/2,329,34,ivory,'center',w-45);
        label(c,'#'+hour.id+'  ·  '+(open?'Closes '+clock(hour.close)+' UTC':'Entries closed'),w/2,378,32,gold,'center',w-40);
      } else {
        label(c,book?'No active markets':'Feed unavailable',w/2,341,42,muted,'center');
      }
    });
    return true;
  }
}
