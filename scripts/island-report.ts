// Offline, matched eight-player core and geometry comparison. For measured
// signed traffic and frame times use scripts/benchmark.py against a live world.
import { archipelago, layout, onShore } from '../src/core/islands.ts';
import { walkable } from '../src/core/motion.ts';
import { genesis, step } from '../src/core/world.ts';
import { describe } from '../src/server/cluster.ts';
import type { Input } from '../src/core/types.ts';

for (const world of ['pinefall', 'tidelands']) {
  const descriptor = describe(['a','b','c','d'].map(k => k.repeat(43) + '='), world);
  const join: Input[] = Array.from({ length: 8 }, (_, i) => ({
    type: 'join', id: 'p' + i, name: 'Player' + i, kind: i ? 'agent' : 'human'
  }));
  let { state } = step(genesis(world === 'tidelands'), join);
  const times: number[] = [];
  for (let i = 0; i < 10_500; i++) {
    const inputs: Input[] = join.map(({ id }) => ({
      type: 'act', id, observedTick: state.tick, seq: i + 1,
      action: { type: 'move', pace: 'run', dx: 0, dz: i % 100 < 50 ? -100 : 100 }
    }));
    const start = performance.now();
    state = step(state, inputs).state;
    if (i >= 500) times.push(performance.now() - start);
  }
  times.sort((a,b) => a-b);
  console.log(world, { descriptorBytes: Buffer.byteLength(JSON.stringify(descriptor)), coreP95ms: times[9499] });
}

for (const i of layout.islands) {
  const area = Math.abs(i.outline.reduce((sum, p, j) => {
    const q = i.outline.at(j - 1)!;
    return sum + p.x * q.z - q.x * p.z;
  }, 0)) / 2_000_000;
  const cell = 1000;
  let open = 0;
  for (let x = i.x - i.half + 500; x < i.x + i.half; x += cell) {
    for (let z = i.z - i.half + 500; z < i.z + i.half; z += cell) {
      if (onShore(i, x, z) && walkable(x, z, 0, true)) open++;
    }
  }
  const planned = i.plots.reduce((sum, p) => sum + p.width * p.depth, 0) / 1e6;
  const trees = archipelago.obstacles.filter(o => o.kind === 'pine' && onShore(i, o.x, o.z)).length;
  console.log(i.name, { area, open, planned, trees });
}
