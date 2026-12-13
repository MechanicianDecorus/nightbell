import type { Bar } from '../../types/session';
import { globexSessionKey } from '../time';

export interface VwapPoint {
  vwap: number;
  /** Volume-weighted standard deviation of typical price around VWAP. */
  sd: number;
  upper1: number;
  lower1: number;
  upper2: number;
  lower2: number;
}

/** Typical price used for VWAP: (H + L + C) / 3. */
export function typicalPrice(b: Bar): number {
  return (b.high + b.low + b.close) / 3;
}

/**
 * Cumulative VWAP with ±1σ / ±2σ volume-weighted bands.
 *
 *   VWAP = Σ(tp·v) / Σv
 *   σ²   = Σ(v·tp²) / Σv − VWAP²
 *
 * The accumulation resets whenever `resetKey(bar.ts)` changes — by default at every
 * 18:00 ET Globex open. Bars before the first non-zero volume yield `null`.
 * Pass `anchorTs` to start accumulating only from that instant (Anchored VWAP).
 */
export function computeVwap(
  bars: Bar[],
  opts: { anchorTs?: number; resetKey?: (ts: number) => string } = {},
): (VwapPoint | null)[] {
  const resetKey = opts.resetKey ?? globexSessionKey;
  const out: (VwapPoint | null)[] = new Array(bars.length).fill(null);
  let key: string | null = null;
  let sumV = 0;
  let sumPV = 0;
  let sumP2V = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (opts.anchorTs !== undefined && b.ts < opts.anchorTs) continue;
    const k = opts.anchorTs !== undefined ? 'anchor' : resetKey(b.ts);
    if (k !== key) {
      key = k;
      sumV = 0;
      sumPV = 0;
      sumP2V = 0;
    }
    const tp = typicalPrice(b);
    sumV += b.volume;
    sumPV += tp * b.volume;
    sumP2V += tp * tp * b.volume;
    if (sumV <= 0) continue;
    const vwap = sumPV / sumV;
    const variance = Math.max(0, sumP2V / sumV - vwap * vwap);
    const sd = Math.sqrt(variance);
    out[i] = {
      vwap,
      sd,
      upper1: vwap + sd,
      lower1: vwap - sd,
      upper2: vwap + 2 * sd,
      lower2: vwap - 2 * sd,
    };
  }
  return out;
}

export type BandZone =
  | 'above +2σ'
  | 'between +1σ and +2σ'
  | 'between VWAP and +1σ'
  | 'at VWAP'
  | 'between VWAP and -1σ'
  | 'between -1σ and -2σ'
  | 'below -2σ';

/** Where `price` sits relative to VWAP and its bands. "At VWAP" = within 2 ticks. */
export function bandZone(price: number, p: VwapPoint, tickSize = 0.1): BandZone {
  if (Math.abs(price - p.vwap) <= 2 * tickSize + 1e-9) return 'at VWAP';
  if (price > p.vwap) {
    if (price >= p.upper2) return 'above +2σ';
    if (price >= p.upper1) return 'between +1σ and +2σ';
    return 'between VWAP and +1σ';
  }
  if (price <= p.lower2) return 'below -2σ';
  if (price <= p.lower1) return 'between -1σ and -2σ';
  return 'between VWAP and -1σ';
}
