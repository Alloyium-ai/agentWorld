import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawTrace, freshness, gapAt } from '../src/web/art/trace.ts';

// Track strokes and fills separately so a dotted gap cannot silently gain a
// solid price path or a shaded area on either renderer.
function render(feed: 'pmfun' | 'polymarket' | 'hyperliquid', times:number[], omissions?:number[]) {
  const points = Object.freeze(times.map(time => Object.freeze({ time, value:.5 })));
  const noop = () => {};
  const strokes: number[][] = [], fills: number[][] = [];
  let path:number[] = [], dashed = false;
  const pen = {
    save:noop, restore:() => { dashed = false; }, createLinearGradient:() => ({ addColorStop:noop }),
    beginPath:() => { path = []; }, lineTo:(x:number) => path.push(x), moveTo:(x:number) => path.push(x),
    setLineDash:() => { dashed = true; }, stroke:() => strokes.push([Number(dashed), ...path]),
    fill:() => { if (path.length) fills.push([...path]); }, arc:noop, fillRect:noop
  } as unknown as CanvasRenderingContext2D;
  const trace = drawTrace(pen,{ feed, points:[...points], omissions, x:t=>t/2, y:v=>v*100,
    top:10, bottom:100, ink:'#ff0033', width:6 });
  return { trace, strokes, fills };
}

test('KAI draws a dotted bridge between verified endpoints with no synthetic price or area', () => {
  const { trace, strokes, fills } = render('pmfun',[0,120,360,480],[240]);
  assert.deepEqual(strokes,[[0,0,60],[1,60,180],[0,180,240]]);
  assert.deepEqual(fills,[[0,60,60,0],[180,240,240,180]]);
  assert.equal(trace.latest,480);
  assert.equal(trace.gaps.length,1);
  assert.match(gapAt(trace,110,40)!.message,/00:02:00 – 00:06:00 UTC.*oracle/);
  assert.equal(gapAt(trace,59,40),undefined);
  assert.equal(gapAt(trace,100,101),undefined);
  assert.equal(render('pmfun',[0,150],[120]).trace.gaps.length,1);
  assert.doesNotMatch(render('pmfun',[0,240]).trace.gaps[0].message,/oracle/);
});

test('venue cadences, elapsed freshness, empty history and isolated prices', () => {
  for (const [feed,step] of [['pmfun',120],['polymarket',60],['hyperliquid',300]] as const) {
    const limit = step*1.5;
    assert.equal(render(feed,[0,limit]).trace.gaps.length,0);
    assert.equal(render(feed,[0,limit+1]).trace.gaps.length,1);
    assert.equal(freshness(feed,100,100+limit),'Current');
    assert.equal(freshness(feed,100,101+limit),'Delayed');
    assert.equal(freshness(feed,undefined,100),'No data');
    assert.equal(freshness(feed,106,100),'No data');
    assert.equal(render(feed,[]).trace.latest,undefined);
    assert.deepEqual(render(feed,[100]).strokes,[]);
  }
  assert.match(render('polymarket',[0,157]).trace.gaps[0].message,/no Up prices/);
  const { trace } = render('hyperliquid',[0,600,1200],[300]);
  assert.match(trace.gaps[0].message,/no trades/);
  assert.doesNotMatch(trace.gaps[1].message,/no trades/);
});
