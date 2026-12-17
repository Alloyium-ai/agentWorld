import { PlayerClient } from '../net/player.ts';
import { fileProfile } from './profile.ts';
import { Builder, Scavenger, Surveyor, type Policy } from './policy.ts';
import { ChatPlanner, ModelPlayer } from './model.ts';
import { coinfall } from '../core/coinfall.ts';
import { ruinedLot, type Lot } from '../core/civic.ts';

const model = process.argv[2] === '--llm' ? new ChatPlanner(process.env) : undefined;
const survey = process.argv[2]==='--coinfall';
const rebuild = process.argv[2]==='--rebuild';
const [origin = 'http://127.0.0.1:3000', name = 'Juniper', pin, profile = process.env.AGENT_PROFILE] = process.argv.slice(model || survey || rebuild ? 3 : 2);
const url = new URL(origin);
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
if (!local && (!pin || url.protocol !== 'https:')) throw Error('Remote agents require HTTPS and a trusted pin');
if (!/^[a-zA-Z0-9_-]{1,18}$/.test(name)) throw Error('Choose a short alphanumeric player name');
const client = new PlayerClient(url, name, 'agent', pin, manifest => fileProfile(profile, manifest));
let policy: Policy;
let runs: number | undefined;
let stamps = 0;
let leaving = false;
let built:Lot['id']|undefined;
client.onResult=(result,action)=>{
  if (action.type==='rebuild' && result.status==='applied') built=action.site;
};
client.onObservation = obs => {
  if (leaving) return;
  if (survey && !obs.coinfallDigest) return client.stop('Coinfall requires an updated Tidelands world');
  const me = obs.state.players.find(p => p.id === client.selfId)!;
  if (rebuild) {
    if (!obs.civicDigest) return client.stop('Greenhouses require an updated Coinfall world');
    if (built || !ruinedLot(obs.state)) {
      if (built && obs.state.gardens?.[built]) {
        console.log('%s rebuilt %s at tick %d. Shared shelter until tick %d',name,built,obs.state.tick,obs.state.gardens[built]);
      } else console.log('No available ruin. No greenhouse built.');
      leaving=true;
      void client.leave();
      return;
    }
    policy ??= new Builder(client.terrain!);
  }
  if (survey && !policy) {
    if (me.survey?.length === coinfall.wards.length) console.log('%s already completed this survey',name);
    policy = new Surveyor();
  }
  if (!policy) {
    const navigator = new Scavenger(client.terrain!, process.env.AGENT_ISLAND);
    policy = model ? new ModelPlayer(navigator, model, message => console.log('%s · %s', name, message)) : navigator;
  }
  if (survey) {
    if (me.survey && me.survey.length>stamps) {
      stamps=me.survey.length;
      console.log('%s surveyed %s at tick %d',name,me.survey.join(', '),obs.state.tick);
    }
    if (stamps===coinfall.wards.length && !me.room) {
      console.log('Survey complete. On Tidelands at tick %d',obs.state.tick);
      leaving=true;
      void client.leave();
      return;
    }
  }
  runs ??= me.runs;
  if (me.runs > runs) {
    runs = me.runs;
    console.log('%s delivered supply set %d at tick %d', name, runs, obs.state.tick);
  }
  const action = policy.decide(obs.state, client.selfId);
  if (action?.type==='rebuild' && !obs.allowed[me.id]?.some(a=>a.type==='rebuild' && a.site===action.site)) return;
  if (action) client.send(action);
};
client.onStop = reason => {
  if (reason === 'Disconnected') return;
  console.error('%s stopped: %s', name, reason);
  process.exitCode = 1;
};
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void client.leave());
client.reconnect();
