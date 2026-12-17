import { coinfall } from './coinfall.ts';
import type { Player, State } from './types.ts';

// The four hollow frames on Launch Strip reuse the existing post footprints.
// A phase is three minutes of committed play at 10 Hz, independent of prices.
const lots = [
  { id:'nw', offset:0, name:'Prism Pier', x:26000, z:10500 },
  { id:'ne', offset:1, name:'Paper Moon', x:46000, z:10500 },
  { id:'se', offset:2, name:'Velvet Volt', x:46000, z:25500 },
  { id:'sw', offset:3, name:'Mirage Mall', x:26000, z:25500 }
] as const;
export type Lot = typeof lots[number];
export type Gardens = Partial<Record<Lot['id'], number>>;
export const civic = Object.freeze({
  version:1, ring:'launch', wood:3, phaseTicks:1800, gardenTicks:18000,
  halfWidth:4000, halfDepth:3500,
  lots:Object.freeze(lots.map(lot=>Object.freeze(lot))),
  phases:Object.freeze(['Neon','Fading','Vacant','Ruins'] as const)
});
export type Phase = typeof civic.phases[number] | 'Garden';
const ring = coinfall.wards.find(w=>w.id===civic.ring)!;

export function atLaunch(player:Player) {
  return player.room?.id===coinfall.id && player.grounded && player.y===0 &&
    (player.x-ring.x)**2+(player.z-ring.z)**2 <= coinfall.scanRadius**2;
}

export function phase(state: Pick<State,'tick'|'gardens'>, lot: Lot):Phase {
  if ((state.gardens?.[lot.id] ?? 0)>state.tick) return 'Garden';
  return civic.phases[(Math.floor(state.tick/civic.phaseTicks)+lot.offset)%civic.phases.length];
}

export function ruinedLot(state: Pick<State,'tick'|'gardens'>) {
  return civic.lots.find(lot=>phase(state,lot)==='Ruins');
}

export function shelterUntil(state:State, player:Player) {
  if (!state.gardens || player.room?.id!==coinfall.id || !player.grounded || player.y!==0) return 0;
  const ring=atLaunch(player);
  let until=0;
  for(const lot of civic.lots) {
    if(ring || (Math.abs(player.x-lot.x)<=civic.halfWidth && Math.abs(player.z-lot.z)<=civic.halfDepth)) {
      until=Math.max(until,state.gardens[lot.id] ?? 0);
    }
  }
  return until>state.tick ? until : 0;
}

// Gardens are the only extra checkpoint data. Do not change legacy state
// serialization until a rebuild succeeds, or after the last garden expires.
export function activeGardens(previous:State, tick:number): Gardens | undefined {
  if (!previous.gardens) return;
  const active: Gardens = {};
  for (const {id} of civic.lots) {
    const until=previous.gardens[id];
    if (until && until>tick) active[id]=until;
  }
  if (Object.keys(active).length) return active;
}
