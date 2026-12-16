import type { Instrument } from '../../markets/contracts.ts';

// Price axes stay fixed, including when the only observation is near 50¢.
// Never draw an unobserved path across a missing minute or an empty candle.
export function oddsPlot(c: CanvasRenderingContext2D, m: Instrument, now: number,
                         x: number, y: number, width: number, height: number, small = false) {
  c.save();
  c.translate(x,y);
  const daily = m.venue === 'hyperliquid';
  const step = daily ? 300 : 60;
  const color = daily ? '#72eed0' : '#93beff';
  const w = width - (small ? 0 : 112);
  const h = height - (small ? 0 : 42);
  const start = Math.max(daily ? m.end-86400 : m.history[0]?.time ?? now, now - 21600);
  c.font = 'bold 24px Arial';
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  for (let i=0;i<=4;i++) {
    const top = 15 + i*(h-30)/4;
    c.fillStyle = '#cee4fe20';
    c.fillRect(0,top,w,2);
    if (!small && i%2 === 0) {
      c.fillStyle = '#a8bcd2';
      c.fillText((100-25*i)+'¢',width-16,top);
    }
  }
  const points = m.history.filter(p => p.time >= start && p.time <= now);
  if (!points.length) {
    c.fillStyle = '#bac9d6';
    c.textAlign = 'center';
    c.font = small ? 'bold 29px Arial' : 'bold 32px Arial';
    c.fillText('No price history yet',w/2,h/2);
    c.restore();
    return;
  }
  const last = points.at(-1)!;
  const span = Math.max(1,last.time-start);
  const px = (time: number) => 12 + (time-start)/span*(w-24);
  const py = (value: number) => 15 + (1-value)*(h-30);
  const wash = c.createLinearGradient(0,0,0,h);
  wash.addColorStop(0,color+'76');
  wash.addColorStop(1,color+'07');
  c.lineWidth = small ? 6 : 5;
  c.lineJoin = 'round';
  c.strokeStyle = color;
  let first = 0;
  for (const [i,p] of points.entries()) {
    if (first === i) c.beginPath();
    c.lineTo(px(p.time),py(p.value));
    if (points[i+1] && points[i+1].time-p.time <= step*1.5) continue;
    if (first === i) {
      c.fillStyle = color;
      c.fillRect(px(p.time)-4,py(p.value)-4,8,8);
    } else {
      c.stroke();
      c.lineTo(px(p.time),h);
      c.lineTo(px(points[first].time),h);
      c.fillStyle = wash;
      c.fill();
    }
    first = i+1;
  }
  c.beginPath();
  c.arc(px(last.time),py(last.value),8,0,Math.PI*2);
  c.fillStyle = '#fff';
  c.fill();
  if (points.length === 1) {
    c.fillStyle = '#dce8fa';
    c.textAlign = 'center';
    c.font = 'bold 32px Arial';
    c.fillText('First observation · waiting for more',w/2,h/2,w-65);
  }
  if (!small) {
    const time = (t:number) => new Date(t*1000).toISOString().slice(11,16);
    c.fillStyle = '#b4beda';
    c.fillText(time(last.time)+' UTC',w,height-19);
    c.textAlign = 'left';
    if (last.time > start) c.fillText(time(start),10,height-19);
  }
  c.restore();
}
