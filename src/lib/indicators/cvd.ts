import type { Bar } from '../../types/session';
import { globexSessionKey } from '../time';

/** Per-bar delta: aggressive buy volume minus aggressive sell volume. */
export function barDelta(b: Bar): number {
  return b.buy_vol - b.sell_vol;
}

/**
 * Cumulative Volume Delta, resetting at every 18:00 ET Globex open.
 * Returns the CVD value at the CLOSE of each bar.
 */
export function computeCvd(bars: Bar[], resetKey: (ts: number) => string = globexSessionKey): number[] {
  const out = new Array<number>(bars.length);
  let key: string | null = null;
  let cum = 0;
  for (let i = 0; i < bars.length; i++) {
    const k = resetKey(bars[i].ts);
    if (k !== key) {
      key = k;
      cum = 0;
    }
    cum += barDelta(bars[i]);
    out[i] = cum;
  }
  return out;
}

/** OHLC of CVD per bar (open = CVD before the bar), handy for 5m aggregation. */
export function cvdAt(cvd: number[], index: number): number {
  return index >= 0 && index < cvd.length ? cvd[index] : 0;
}
