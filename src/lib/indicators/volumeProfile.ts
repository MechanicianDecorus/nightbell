import type { Bar, VolumeBin } from '../../types/session';
import { MGC } from '../instrument';
import { priceToTicks, ticksToPrice } from '../ticks';

/** Volume keyed by integer tick (price / tickSize). */
export type TickVolumeMap = Map<number, number>;

export interface ProfileStats {
  poc: number;
  vah: number;
  val: number;
  totalVolume: number;
  /** Sorted ascending by price. */
  bins: VolumeBin[];
  maxBinVolume: number;
}

/**
 * Add one bar's volume to a profile, spreading it evenly across every tick
 * from low to high (the standard approximation when only 1-minute OHLCV is
 * available; Pass 2 can supply exact trade-level bins instead).
 */
export function addBarToProfile(map: TickVolumeMap, bar: Bar, tickSize: number = MGC.tickSize): void {
  if (bar.volume <= 0) return;
  const lo = priceToTicks(bar.low, tickSize);
  const hi = priceToTicks(bar.high, tickSize);
  const n = hi - lo + 1;
  const per = bar.volume / n;
  for (let t = lo; t <= hi; t++) map.set(t, (map.get(t) ?? 0) + per);
}

export function profileFromBars(bars: Bar[], from = 0, to = bars.length - 1, tickSize: number = MGC.tickSize): TickVolumeMap {
  const map: TickVolumeMap = new Map();
  for (let i = Math.max(0, from); i <= to && i < bars.length; i++) addBarToProfile(map, bars[i], tickSize);
  return map;
}

export function profileFromBins(bins: VolumeBin[], tickSize: number = MGC.tickSize): TickVolumeMap {
  const map: TickVolumeMap = new Map();
  for (const b of bins) {
    const t = priceToTicks(b.price, tickSize);
    map.set(t, (map.get(t) ?? 0) + b.volume);
  }
  return map;
}

/**
 * POC and 70% Value Area (CBOT/Steidlmayer method, single-tick expansion):
 *  1. POC = tick with the highest volume. Ties → the tick closest to the
 *     profile's mid-range (then the lower one).
 *  2. Starting from the POC, repeatedly compare the volume of the next tick
 *     above vs the next tick below the current area and add the larger one
 *     (ties add both), until the area holds ≥ `valueAreaPct` of total volume.
 * Empty ticks inside the range count as zero volume.
 */
export function computeProfileStats(
  map: TickVolumeMap,
  valueAreaPct = 0.7,
  tickSize: number = MGC.tickSize,
): ProfileStats | null {
  if (map.size === 0) return null;
  let minT = Infinity;
  let maxT = -Infinity;
  let total = 0;
  for (const [t, v] of map) {
    if (t < minT) minT = t;
    if (t > maxT) maxT = t;
    total += v;
  }
  if (total <= 0) return null;
  const vol = (t: number) => map.get(t) ?? 0;
  const mid = (minT + maxT) / 2;
  let pocT = minT;
  let pocV = -1;
  for (let t = minT; t <= maxT; t++) {
    const v = vol(t);
    if (v > pocV + 1e-9 || (Math.abs(v - pocV) <= 1e-9 && Math.abs(t - mid) < Math.abs(pocT - mid))) {
      pocV = v;
      pocT = t;
    }
  }
  const target = total * valueAreaPct;
  let lo = pocT;
  let hi = pocT;
  let acc = pocV;
  while (acc < target - 1e-9 && (lo > minT || hi < maxT)) {
    const up = hi < maxT ? vol(hi + 1) : -1;
    const dn = lo > minT ? vol(lo - 1) : -1;
    if (up > dn) {
      hi++;
      acc += up;
    } else if (dn > up) {
      lo--;
      acc += dn;
    } else {
      // tie (both available with equal volume)
      if (hi < maxT) {
        hi++;
        acc += up;
      }
      if (lo > minT) {
        lo--;
        acc += dn;
      }
    }
  }
  const bins: VolumeBin[] = [];
  let maxBin = 0;
  for (let t = minT; t <= maxT; t++) {
    const v = vol(t);
    if (v > maxBin) maxBin = v;
    bins.push({ price: ticksToPrice(t, tickSize), volume: v });
  }
  return {
    poc: ticksToPrice(pocT, tickSize),
    vah: ticksToPrice(hi, tickSize),
    val: ticksToPrice(lo, tickSize),
    totalVolume: total,
    bins,
    maxBinVolume: maxBin,
  };
}
