import type { Player, Point } from './types.ts';

export type Ward = Point & {
  id:'btc' | 'eth' | 'sol' | 'launch' | 'lost';
  name:string; kind:'city' | 'strip' | 'cemetery';
};

const wards: Ward[] = [
  { id:'btc', name:'Bitcoin Heights', kind:'city', x:0, z:0 },
  { id:'eth', name:'Ether Spires', kind:'city', x:-36000, z:-18000 },
  { id:'sol', name:'Solana Quay', kind:'city', x:36000, z:-18000 },
  { id:'launch', name:'Launch Strip', kind:'strip', x:36000, z:18000 },
  { id:'lost', name:'Lost Keys', kind:'cemetery', x:-36000, z:18000 }
];

// The same footprints drive the collision checks, atlas and 3D scene.
// Leave the east-west tramway (z=0) and both outer avenues open.
type Block = Point & { ward:Ward['id']; width:number; depth:number; kind:'tower'|'spire'|'stone'|'post' };
const blocks: Block[] = [];
for (const ward of wards) {
  const add = (kind:Block['kind'], x:number, z:number, width:number, depth=width) =>
    blocks.push({ ward:ward.id, kind, x:ward.x+x*1000, z:ward.z+z*1000, width:width*1000, depth:depth*1000 });
  if (ward.kind === 'city') {
    add('spire',0,-11,7);
    for (const side of [-1,1]) {
      for (const z of [-11,0,11]) {
        if (ward.id !== 'btc' || z !== 0) add('tower',side*10,z,6,6);
      }
      if (ward.id === 'btc') for (const z of [-23,23]) add('tower',side*11,z,8);
    }
  } else if (ward.kind === 'cemetery') {
    for (const side of [-1,1]) for (const x of [5,9,13]) {
      for (const z of [-10,-6,-2,2,6,10]) add('stone',side*x,z,1.5,.9);
    }
  } else {
    // A bright shell with no occupied space. Walk right through it.
    for (const x of [-14,-6,6,14]) for (const z of [-11,-4,4,11]) add('post',x,z,.6);
  }
}

export const coinfall = Object.freeze({
  id:'coinfall-v1' as const, halfWidth:54000, halfDepth:35000,
  arrivals:Object.freeze(Array.from({length:7}, (_,i) => [0,-1500,1500,-3000,3000].map(x =>
    Object.freeze({ x, z:13200+i*1500 }))).flat()),
  scanRadius:3200, completionHealth:25,
  wards:Object.freeze(wards.map(w => Object.freeze(w))),
  blocks:Object.freeze(blocks.map(b => Object.freeze(b)))
});

export function onCoinfall(x:number, z:number, radius:number) {
  return Math.abs(x) <= coinfall.halfWidth-radius && Math.abs(z) <= coinfall.halfDepth-radius &&
    !coinfall.blocks.some(b => Math.abs(b.x-x) <= b.width/2+radius && Math.abs(b.z-z) <= b.depth/2+radius);
}

const distance2 = (p:Point, w:Point) => (p.x-w.x)**2+(p.z-w.z)**2;
export function closestWard(p:Point) {
  return coinfall.wards.reduce((a,b) => distance2(p,a) <= distance2(p,b) ? a : b);
}

// Only walking the route awards the survey. Market feeds cannot mutate players.
export function survey(player:Player) {
  if (player.room?.id !== coinfall.id || !player.grounded) return;
  const w = closestWard(player);
  if (distance2(player,w) > coinfall.scanRadius**2 || player.survey?.includes(w.id)) return;
  player.survey = [...(player.survey ?? []),w.id];
  if (player.survey.length === wards.length) player.health = Math.min(100,player.health+coinfall.completionHealth);
}
