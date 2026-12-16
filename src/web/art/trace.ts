import type { Sample } from '../../pmfun/markets.ts';

type Feed = 'pmfun' | 'polymarket' | 'hyperliquid';
const cadence = { pmfun:120, polymarket:60, hyperliquid:300 };
const clock = (t: number) => new Date(t*1000).toISOString().slice(11,19);

export type Gap = { left:number; right:number; message:string };
export type Trace = {
  feed:Feed; latest?:number; gaps:Gap[]; top:number; bottom:number;
};

export function expiresAt(trace: Trace) {
  return (trace.latest ?? 0) + cadence[trace.feed]*1.5;
}

export function freshness(feed: Feed, latest: number | undefined, now: number) {
  if (latest === undefined || latest > now+5) return 'No data';
  return now-latest > cadence[feed]*1.5 ? 'Delayed' : 'Current';
}

function explanation(feed: Feed, from: number, to: number, known: boolean) {
  const span = clock(from)+' – '+clock(to)+' UTC';
  if (feed === 'polymarket') return span+' · Polymarket supplied no Up prices between these points.';
  if (feed === 'hyperliquid') return span + (known
    ? ' · At least one five-minute candle had no trades.'
    : ' · No completed Yes prices were available between these points.');
  return span + (known
    ? ' · The oracle rejected a price because a source was over five minutes old.'
    : ' · No verified PMfun price was available between these points.');
}

export function gapAt(trace: Trace, x: number, y: number) {
  if (y < trace.top || y > trace.bottom) return;
  return trace.gaps.find(g => x >= g.left && x <= g.right);
}

type Plot = {
  feed:Feed; points:Sample[]; omissions?:number[];
  x:(time:number) => number; y:(value:number) => number; top:number; bottom:number;
  ink:string; width:number; glow?:boolean;
};

// Coordinates are in canvas pixels, shared by the desk and physical screens.
// Dots connect endpoints for orientation only. Fill and solid strokes stop at
// the last observation, and no inferred value ever enters the price series.
export function drawTrace(c: CanvasRenderingContext2D, plot: Plot): Trace {
  const { feed, points, omissions, x, y, top, bottom, ink, width } = plot;
  const gaps: Gap[] = [];
  const last = points.at(-1);
  const trace = { feed, latest:last?.time, gaps, top, bottom };
  if (!last) return trace;
  c.save();
  const wash = c.createLinearGradient(0,top,0,bottom);
  wash.addColorStop(0, ink+'70');
  wash.addColorStop(1, ink+'06');
  c.lineWidth = width;
  c.lineJoin = 'round';
  c.strokeStyle = ink;
  let first = 0;
  for (const [i,p] of points.entries()) {
    const next = points[i+1];
    if (i === first) c.beginPath();
    c.lineTo(x(p.time),y(p.value));
    const known = !!next && !!omissions?.some(t => t > p.time && t < next.time);
    if (next && !known && next.time-p.time <= cadence[feed]*1.5) continue;
    if (first === i) {
      c.fillStyle = ink;
      c.fillRect(x(p.time)-4,y(p.value)-4,8,8);
    } else {
      if (plot.glow) { c.shadowColor = ink; c.shadowBlur = 14; }
      c.stroke();
      c.shadowBlur = 0;
      c.lineTo(x(p.time),bottom);
      c.lineTo(x(points[first].time),bottom);
      c.fillStyle = wash;
      c.fill();
    }
    first = i+1;
    if (!next) break;
    const left = x(p.time), right = x(next.time);
    gaps.push({ left, right, message:explanation(feed,p.time,next.time,known) });
    c.save();
    c.beginPath();
    c.strokeStyle = '#ffd080';
    c.lineCap = 'round';
    c.lineWidth = Math.min(width, 5);
    c.setLineDash([.1, Math.min(13, Math.max(7, (right-left)/4))]);
    c.moveTo(left,y(p.value));
    c.lineTo(right,y(next.value));
    c.stroke();
    c.restore();
  }
  c.beginPath();
  c.arc(x(last.time),y(last.value),plot.glow ? 10 : 8,0,Math.PI*2);
  c.fillStyle = '#fff';
  c.fill();
  c.restore();
  return trace;
}
