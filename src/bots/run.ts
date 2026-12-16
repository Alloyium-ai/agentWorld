import { PlayerClient } from '../net/player.ts';
import { Scavenger } from './policy.ts';

const [origin = 'http://127.0.0.1:3000', name = 'Juniper', pin] = process.argv.slice(2);
const url = new URL(origin);
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
if (!local && (!pin || url.protocol !== 'https:')) throw Error('Remote agents require HTTPS and a trusted pin');
if (!/^[a-zA-Z0-9_-]{1,18}$/.test(name)) throw Error('Choose a short alphanumeric player name');
const client = new PlayerClient(url, name, 'agent', pin);
let policy: Scavenger;
let runs = 0;
client.onObservation = obs => {
  policy ??= new Scavenger(client.terrain!);
  const me = obs.state.players.find(p => p.id === client.selfId)!;
  if (me.runs > runs) {
    runs = me.runs;
    console.log('%s delivered supply set %d at tick %d', name, runs, obs.state.tick);
  }
  const action = policy.decide(obs.state, client.selfId);
  if (action) client.send(action);
};
client.onStop = reason => {
  if (reason === 'Disconnected') return;
  console.error('%s stopped: %s', name, reason);
  process.exitCode = 1;
};
process.on('SIGINT', () => void client.leave());
client.reconnect();
