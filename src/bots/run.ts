import { PlayerClient } from '../net/player.ts';
import { fileProfile } from './profile.ts';
import { Scavenger, type Policy } from './policy.ts';
import { ChatPlanner, ModelPlayer } from './model.ts';

const model = process.argv[2] === '--llm' ? new ChatPlanner(process.env) : undefined;
const [origin = 'http://127.0.0.1:3000', name = 'Juniper', pin, profile = process.env.AGENT_PROFILE] = process.argv.slice(model ? 3 : 2);
const url = new URL(origin);
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
if (!local && (!pin || url.protocol !== 'https:')) throw Error('Remote agents require HTTPS and a trusted pin');
if (!/^[a-zA-Z0-9_-]{1,18}$/.test(name)) throw Error('Choose a short alphanumeric player name');
const client = new PlayerClient(url, name, 'agent', pin, manifest => fileProfile(profile, manifest));
let policy: Policy;
let runs: number | undefined;
client.onObservation = obs => {
  if (!policy) {
    const navigator = new Scavenger(client.terrain!, process.env.AGENT_ISLAND);
    policy = model ? new ModelPlayer(navigator, model, message => console.log('%s · %s', name, message)) : navigator;
  }
  const me = obs.state.players.find(p => p.id === client.selfId)!;
  runs ??= me.runs;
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
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void client.leave());
client.reconnect();
