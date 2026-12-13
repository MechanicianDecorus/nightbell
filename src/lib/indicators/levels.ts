import type { Bar } from '../../types/session';
import type { SessionAnchors } from '../time';

export interface RangeLevels {
  high: number;
  low: number;
  mid: number;
  startTs: number;
  endTs: number;
}

/**
 * High/low of bars with startTs <= ts < endTs, considering only bars up to `uptoIndex`.
 * Returns null if no such bars exist yet.
 */
export function rangeLevels(bars: Bar[], startTs: number, endTs: number, uptoIndex = bars.length - 1): RangeLevels | null {
  let high = -Infinity;
  let low = Infinity;
  for (let i = 0; i <= uptoIndex && i < bars.length; i++) {
    const b = bars[i];
    if (b.ts < startTs) continue;
    if (b.ts >= endTs) break;
    if (b.high > high) high = b.high;
    if (b.low < low) low = b.low;
  }
  if (high === -Infinity) return null;
  return { high, low, mid: Math.round(((high + low) / 2) * 100) / 100, startTs, endTs };
}

/** True once the bar covering the final minute of [.., endTs) has completed at `uptoIndex`. */
export function rangeComplete(bars: Bar[], endTs: number, uptoIndex: number): boolean {
  const b = bars[uptoIndex];
  return !!b && b.ts + 60 >= endTs;
}

export interface SessionLevels {
  /** Overnight (18:00 ET → 08:19 ET) high/low, developing while the cursor is overnight. */
  overnight: RangeLevels | null;
  overnightComplete: boolean;
  /** 5-minute COMEX opening range 08:20–08:25 ET (null until complete). */
  orb5: RangeLevels | null;
  /** 15-minute COMEX opening range 08:20–08:35 ET (null until complete). */
  orb15: RangeLevels | null;
}

/** Levels visible at replay cursor `index` — never uses bars after the cursor. */
export function levelsAt(bars: Bar[], a: SessionAnchors, index: number): SessionLevels {
  const overnight = rangeLevels(bars, a.globexOpen, a.comexOpen, index);
  return {
    overnight,
    overnightComplete: rangeComplete(bars, a.comexOpen, index),
    orb5: rangeComplete(bars, a.orb5End, index) ? rangeLevels(bars, a.comexOpen, a.orb5End, index) : null,
    orb15: rangeComplete(bars, a.orb15End, index) ? rangeLevels(bars, a.comexOpen, a.orb15End, index) : null,
  };
}
