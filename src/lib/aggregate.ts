import type { Bar } from '../types/session';

export type Timeframe = 1 | 5;

export interface AggBar extends Bar {
  /** Index of the last 1-minute bar inside this aggregated bar. */
  lastIndex: number;
}

/**
 * Aggregate 1-minute bars (indices 0..uptoIndex) into N-minute bars.
 * Buckets are aligned to epoch multiples of N minutes, which coincide with
 * ET/Hobart wall-clock boundaries because both zones use whole/half-hour offsets.
 * The final bucket may be partial (a "developing" bar during replay).
 */
export function aggregateBars(bars: Bar[], minutes: Timeframe, uptoIndex = bars.length - 1): AggBar[] {
  const out: AggBar[] = [];
  const span = minutes * 60;
  for (let i = 0; i <= uptoIndex && i < bars.length; i++) {
    const b = bars[i];
    const bucket = Math.floor(b.ts / span) * span;
    const last = out[out.length - 1];
    if (last && last.ts === bucket) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
      last.volume += b.volume;
      last.buy_vol += b.buy_vol;
      last.sell_vol += b.sell_vol;
      last.lastIndex = i;
    } else {
      out.push({ ...b, ts: bucket, lastIndex: i });
    }
  }
  return out;
}
