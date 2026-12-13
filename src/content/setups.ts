import type { RegimeLabel } from '../types/session';
import type { RegimeTag, SetupTag } from '../types/trading';

export interface TagInfo<T extends string> {
  id: T;
  short: string;
  description: string;
}

export const REGIME_TAGS: TagInfo<RegimeTag>[] = [
  {
    id: 'Trending',
    short: 'Price is going somewhere',
    description: 'Higher highs & higher lows (or the reverse), VWAP sloping, price accepted outside prior value. Trade WITH the trend on pullbacks.',
  },
  {
    id: 'Balanced Range',
    short: 'Price is rotating in a box',
    description: 'Flat VWAP, price rotating between VAH and VAL. Fade the edges back toward POC; ±2σ fades are allowed here only.',
  },
  {
    id: 'Volatile / News',
    short: 'Big fast bars, wide spread',
    description: 'Around 08:30 ET releases or surprise headlines. Stand aside 5–10 minutes until structure forms.',
  },
  {
    id: 'Choppy — Sit Out',
    short: 'Overlapping messy bars',
    description: 'Bars overlap, no follow-through, VWAP flat and price keeps crossing it. The disciplined trade is NO trade.',
  },
];

export const SETUP_TAGS: TagInfo<SetupTag>[] = [
  {
    id: 'ORB Breakout',
    short: 'Method 1A — break & close outside the opening range',
    description: 'Price closes outside the 5m/15m ORB or ONH/ONL with expanding volume and CVD confirming. Enter on break or retest; stop at ORB mid/opposite side; target 1.5–2R.',
  },
  {
    id: 'Failed ORB / Turtle Soup',
    short: 'Method 1B — stop-run that fails and snaps back',
    description: 'Price sweeps past ONH/ONL or the ORB extreme, fails to hold (wick, stalling, CVD diverging), then reclaims the level. Enter on the reclaim; stop beyond the sweep; target VWAP / opposite edge.',
  },
  {
    id: 'VWAP Pullback',
    short: 'Method 3A — buy the dip / sell the rip in a trend',
    description: 'On a trend day, wait for price to pull back to VWAP or the ±1σ band and confirm, then enter with the trend. Never chase extended candles.',
  },
  {
    id: 'VWAP ±2σ Fade',
    short: 'Method 3B — range days only',
    description: 'On a balanced day with flat VWAP, fade a stretch into ±2σ back toward VWAP/POC when momentum stalls and CVD diverges. Never against an aggressive trend.',
  },
  {
    id: 'Value Area Rotation',
    short: 'Method 2A — rejected outside value, rotate to POC',
    description: 'Price probes outside VAH/VAL, gets rejected (fast wick back inside), and rotates back toward POC and possibly the opposite value edge.',
  },
  {
    id: 'Two-Legged Pullback',
    short: 'Method 4A — ABC pullback, second entry',
    description: 'In a clear trend, wait for a two-leg (A-B-C) counter-move to stall near VWAP/structure, then enter with the trend on the second attempt.',
  },
  {
    id: 'Manual / Other',
    short: 'Not in the playbook',
    description: 'Anything else. Use sparingly and be honest about it in the journal.',
  },
];

export const REGIME_LABEL_TEXT: Record<RegimeLabel, string> = {
  trend: 'Trend day',
  range: 'Balanced range day',
  breakout_reversal: 'Failed breakout / reversal day',
  chop: 'Chop day (sit out)',
};
