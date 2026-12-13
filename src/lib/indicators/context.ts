import type { SessionFile } from '../../types/session';
import { sessionAnchors, type SessionAnchors } from '../time';
import { priceToTicks } from '../ticks';
import { computeCvd } from './cvd';
import { levelsAt, type SessionLevels } from './levels';
import {
  computeProfileStats,
  profileFromBars,
  profileFromBins,
  type ProfileStats,
} from './volumeProfile';
import { bandZone, computeVwap, type BandZone, type VwapPoint } from './vwap';

/**
 * Everything derived from a session that the chart and simulator need.
 * Per-bar arrays are computed once (each value only uses bars <= its index,
 * so slicing by the replay cursor can never leak future data).
 */
export interface SessionContext {
  session: SessionFile;
  tickSize: number;
  anchors: SessionAnchors;
  vwap: (VwapPoint | null)[];
  avwap: (VwapPoint | null)[];
  cvd: number[];
  /** Index of the first bar at/after 08:20 ET (or bars.length if none). */
  comexIndex: number;
  /** Index of the last bar before 08:00 ET's next bar, i.e. the bar to stop on for "Jump to Pre-COMEX". */
  preComexIndex: number;
  priorProfile: ProfileStats | null;
}

export function firstIndexAtOrAfter(ts: number, bars: { ts: number }[]): number {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].ts < ts) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function buildContext(session: SessionFile): SessionContext {
  const bars = session.bars;
  const tickSize = session.tick_size ?? 0.1;
  const anchors = sessionAnchors(bars[0].ts);
  const priorBins = session.volume_bins?.prior_day;
  const comexIndex = firstIndexAtOrAfter(anchors.comexOpen, bars);
  // Stop ON the 08:00 bar (it is displayed as completed), or the last bar before it if missing.
  const firstAt8 = firstIndexAtOrAfter(anchors.preComex, bars);
  const preComexIndex = firstAt8 < bars.length && bars[firstAt8].ts === anchors.preComex ? firstAt8 : Math.max(0, firstAt8 - 1);
  return {
    session,
    tickSize,
    anchors,
    vwap: computeVwap(bars),
    avwap: computeVwap(bars, { anchorTs: anchors.comexOpen }),
    cvd: computeCvd(bars),
    comexIndex,
    preComexIndex,
    priorProfile: priorBins && priorBins.length ? computeProfileStats(profileFromBins(priorBins, tickSize), 0.7, tickSize) : null,
  };
}

export interface DevelopingProfiles {
  /** 18:00 → 08:19 ET (or up to cursor). */
  overnight: ProfileStats | null;
  /** 08:20 ET → cursor (null before COMEX open). */
  comex: ProfileStats | null;
}

export function developingProfiles(ctx: SessionContext, index: number): DevelopingProfiles {
  const bars = ctx.session.bars;
  const onEnd = Math.min(index, ctx.comexIndex - 1);
  return {
    overnight: onEnd >= 0 ? computeProfileStats(profileFromBars(bars, 0, onEnd, ctx.tickSize), 0.7, ctx.tickSize) : null,
    comex: index >= ctx.comexIndex ? computeProfileStats(profileFromBars(bars, ctx.comexIndex, index, ctx.tickSize), 0.7, ctx.tickSize) : null,
  };
}

/** Snapshot of market context at a bar, stored with each trade for the debrief. */
export interface MarketSnapshot {
  ts: number;
  price: number;
  vwap: number | null;
  vwapSd: number | null;
  vwapDistTicks: number | null;
  vwapZone: BandZone | null;
  avwap: number | null;
  cvd: number;
  /** CVD change over the previous 10 bars (momentum proxy). */
  cvdChange10: number;
  onh: number | null;
  onl: number | null;
  orb15High: number | null;
  orb15Low: number | null;
  priorPoc: number;
  priorVah: number;
  priorVal: number;
  /** Developing POC of the most relevant profile (COMEX session if open, else overnight). */
  devPoc: number | null;
  devVah: number | null;
  devVal: number | null;
  /** Price location vs prior-day value area. */
  vsPriorValue: 'above VAH' | 'inside value' | 'below VAL';
  minutesFromComexOpen: number;
}

export function marketSnapshot(ctx: SessionContext, index: number, price?: number): MarketSnapshot {
  const bars = ctx.session.bars;
  const b = bars[index];
  const px = price ?? b.close;
  const v = ctx.vwap[index];
  const lv: SessionLevels = levelsAt(bars, ctx.anchors, index);
  const prof = developingProfiles(ctx, index);
  const dev = prof.comex ?? prof.overnight;
  const pd = ctx.session.prior_day;
  const prevCvd = index >= 10 ? ctx.cvd[index - 10] : 0;
  return {
    ts: b.ts,
    price: px,
    vwap: v ? round2(v.vwap) : null,
    vwapSd: v ? round2(v.sd) : null,
    vwapDistTicks: v ? priceToTicks(px, ctx.tickSize) - Math.round(v.vwap / ctx.tickSize) : null,
    vwapZone: v ? bandZone(px, v, ctx.tickSize) : null,
    avwap: ctx.avwap[index] ? round2(ctx.avwap[index]!.vwap) : null,
    cvd: Math.round(ctx.cvd[index]),
    cvdChange10: Math.round(ctx.cvd[index] - prevCvd),
    onh: lv.overnight?.high ?? null,
    onl: lv.overnight?.low ?? null,
    orb15High: lv.orb15?.high ?? null,
    orb15Low: lv.orb15?.low ?? null,
    priorPoc: pd.poc,
    priorVah: pd.vah,
    priorVal: pd.val,
    devPoc: dev?.poc ?? null,
    devVah: dev?.vah ?? null,
    devVal: dev?.val ?? null,
    vsPriorValue: px > pd.vah ? 'above VAH' : px < pd.val ? 'below VAL' : 'inside value',
    minutesFromComexOpen: Math.round((b.ts - ctx.anchors.comexOpen) / 60),
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
