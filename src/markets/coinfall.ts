export const majors = ['BTC','ETH','SOL'] as const;
export type Major = typeof majors[number];
export type Era = 'Blight' | 'Decline' | 'Stable' | 'Growth' | 'Boom';
export type Settlement = {
  era:Era; residents:number; rising:number; falling:number; hours:number[];
};
export type City = {
  symbol:Major; asOf:number; close:number; sma20:number; ema9:number; rsi14:number;
  health:number; change:number; activity:number; closes:number[];
  settlement:Settlement;
};
export type Listing = { symbol:string; listed:number; change:number };
export type Pulse = {
  fetched:number; cities:City[];
  // null means a successful screen found no qualifying listing.
  launch?:Listing | null;
};

export function recent(pulse:Pulse | undefined, now:number) {
  return pulse && pulse.fetched <= now+5 && now-pulse.fetched < 180 ? pulse : undefined;
}
