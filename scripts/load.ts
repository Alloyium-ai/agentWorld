import { performance } from 'node:perf_hooks';
import { PlayerClient } from '../src/net/player.ts';
import { regionAt } from '../src/core/islands.ts';
import { Scavenger } from '../src/bots/policy.ts';

// Run with one browser in an isolated BOTS=0 world. Measure at the agent,
// including signing, ordering, simulation, transmission and proof verification.
const [origin = 'http://127.0.0.1:3000', duration = '600'] = process.argv.slice(2);
const target = new URL(origin);
if (!['127.0.0.1', 'localhost'].includes(target.hostname)) throw Error('Load tests are loopback-only');
const clients = Array.from({ length: 7 }, (_, i) => new PlayerClient(target, 'Probe' + i, 'agent'));
const samples: number[] = [];
const counts: Record<string, number> = {};
let start = 0;
let first = 0;
let last = 0;
let done = false;
const timeout = setTimeout(() => {
  console.error('No complete run within deadline');
  process.exit(1);
}, (Number(duration) + 90) * 1000);
for (const client of clients) {
  let policy: Scavenger;
  client.onObservation = obs => {
    if (done) return;
    const layout = client.terrain!.layout;
    if (!start && obs.state.players.length === 8) {
      start = performance.now() + 10000;
      console.log('Eight participants. Warming up for ten seconds.');
    }
    if (start && performance.now() > start && client === clients[0]) {
      if (obs.state.players.length !== 8) throw Error('Lost a participant');
      first ||= obs.state.tick;
      last = obs.state.tick;
      const elapsed = performance.now() - start;
      if (elapsed >= Number(duration) * 1000) {
        done = true;
        clearTimeout(timeout);
        samples.sort((a, b) => a - b);
        const percentile = (p: number) => samples[Math.floor(samples.length * p)];
        console.log(JSON.stringify({
          elapsed, ticks: last - first, samples: samples.length, counts,
          p50: percentile(.5), p95: percentile(.95), p99: percentile(.99),
          deliveries: obs.state.players.map(p => p.runs),
          locations: obs.state.players.map(p => ({ name: p.name, island: layout && regionAt(layout, p.x, p.z)?.id }))
        }));
        for (const peer of clients) void peer.leave();
        return;
      }
    }
    policy ??= new Scavenger(client.terrain!, layout?.islands[(clients.indexOf(client) + 1) % layout.islands.length].id);
    const action = policy.decide(obs.state, client.selfId);
    if (action) client.send(action);
  };
  client.onResult = outcome => {
    if (!start || performance.now() < start || done) return;
    samples.push(client.latency);
    counts[outcome.status] = (counts[outcome.status] ?? 0) + 1;
  };
  client.onStop = reason => {
    if (!done) {
      console.error(reason);
      process.exit(1);
    }
  };
  client.reconnect();
}
