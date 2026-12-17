import type { Instrument } from '../../markets/contracts.ts';
import { drawTrace, type Trace } from './trace.ts';

// Price axes stay fixed, including when the only observation is near 50¢.
export function oddsPlot(c: CanvasRenderingContext2D, m: Instrument, now: number,
                         x: number, y: number, width: number, height: number, small = false): Trace {
  c.save();
  const daily = m.venue === 'hyperliquid';
  const color = daily ? '#72eed0' : '#93beff';
  const w = width - (small ? 0 : 112);
  const h = height - (small ? 0 : 42);
  const start = Math.max(daily ? m.end-86400 : m.history[0]?.time ?? now, now - 21600);
  c.font = 'bold 24px Arial';
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  for (let i=0;i<=4;i++) {
    const top = y + 15 + i*(h-30)/4;
    c.fillStyle = '#cee4fe20';
    c.fillRect(x,top,w,2);
    if (!small && i%2 === 0) {
      c.fillStyle = '#a8bcd2';
      c.fillText((100-25*i)+'¢',x+width-16,top);
    }
  }
  const points = m.history.filter(p => p.time >= start && p.time <= now);
  if (!points.length) {
    c.fillStyle = '#bac9d6';
    c.textAlign = 'center';
    c.font = small ? 'bold 29px Arial' : 'bold 32px Arial';
    c.fillText('No price history yet',x+w/2,y+h/2);
    c.restore();
    return { feed:m.venue, gaps:[], top:y, bottom:y+h };
  }
  const last = points.at(-1)!;
  const span = Math.max(1,last.time-start);
  const px = (time: number) => x + 12 + (time-start)/span*(w-24);
  const py = (value: number) => y + 15 + (1-value)*(h-30);
  const trace = drawTrace(c, {
    feed:m.venue, points, omissions:m.venue === 'hyperliquid' ? m.emptyCandles : undefined,
    x:px, y:py, top:y, bottom:y+h, ink:color, width:small ? 6 : 5
  });
  if (points.length === 1) {
    c.fillStyle = '#dce8fa';
    c.textAlign = 'center';
    c.font = 'bold 32px Arial';
    c.fillText('First observation · waiting for more',x+w/2,y+h/2,w-65);
  }
  if (!small) {
    const time = (t:number) => new Date(t*1000).toISOString().slice(11,16);
    c.fillStyle = '#b4beda';
    c.fillText(time(last.time)+' UTC',x+w,y+height-19);
    c.textAlign = 'left';
    if (last.time > start) c.fillText(time(start),x+10,y+height-19);
  }
  c.restore();
  return trace;
}
