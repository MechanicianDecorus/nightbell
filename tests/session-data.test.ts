import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildContext, developingProfiles } from '../src/lib/indicators/context';
import { levelsAt } from '../src/lib/indicators/levels';
import { aggregateBars } from '../src/lib/aggregate';
import { parseSessionText, SessionValidationError, validateSession } from '../src/lib/sessionLoader';
import { computeStats, disciplineNotes } from '../src/lib/sim/analytics';
import { fmtHM } from '../src/lib/time';
import type { Trade } from '../src/types/trading';

const dir = fileURLToPath(new URL('../public/sessions', import.meta.url));
const load = (f: string) => parseSessionText(readFileSync(join(dir, f), 'utf8'), 'bundled');
const NY = 'America/New_York';

describe('bundled mock sessions conform to schema v1.0', () => {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  it('manifest lists the three mock sessions', () => {
    expect(manifest.sessions.map((s: { file: string }) => s.file)).toEqual([
      'mock-mgc-trend-day.json',
      'mock-mgc-reversal-day.json',
      'mock-mgc-chop-day.json',
    ]);
  });
  for (const entry of manifest.sessions as { file: string }[]) {
    it(`${entry.file}: 1,020 clean bars from 18:00 to 10:59 ET`, () => {
      const { session, warnings, gapMinutes } = load(entry.file);
      expect(warnings).toEqual([]);
      expect(gapMinutes).toBe(0);
      expect(session.bars).toHaveLength(1020);
      expect(fmtHM(session.bars[0].ts, NY)).toBe('18:00');
      expect(fmtHM(session.bars[1019].ts, NY)).toBe('10:59');
      for (const b of session.bars) {
        for (const p of [b.open, b.high, b.low, b.close]) expect(Math.abs(p * 10 - Math.round(p * 10))).toBeLessThan(1e-6);
        expect(b.high).toBeGreaterThanOrEqual(Math.max(b.open, b.close));
        expect(b.low).toBeLessThanOrEqual(Math.min(b.open, b.close));
        expect(b.buy_vol + b.sell_vol).toBe(b.volume);
        expect(b.close).toBeGreaterThan(3600);
        expect(b.close).toBeLessThan(3900);
      }
      const pd = session.prior_day;
      expect(pd.val).toBeLessThan(pd.poc);
      expect(pd.vah).toBeGreaterThan(pd.poc);
    });
  }
});

describe('mock scenarios stage the intended lessons', () => {
  it('trend day: closes above ORB15 high AND ONH after 08:35, holds above prior VAH, VWAP rising', () => {
    const { session } = load('mock-mgc-trend-day.json');
    const ctx = buildContext(session);
    const i = ctx.comexIndex + 20; // 08:40 bar
    const lv = levelsAt(session.bars, ctx.anchors, i);
    expect(lv.orb15).not.toBeNull();
    expect(session.bars[i].close).toBeGreaterThan(lv.orb15!.high);
    expect(session.bars[i].close).toBeGreaterThan(lv.overnight!.high);
    const last = session.bars.length - 1;
    expect(session.bars[last].close - session.bars[i].close).toBeGreaterThan(15); // $15+ trend
    expect(ctx.vwap[last]!.vwap).toBeGreaterThan(ctx.vwap[ctx.comexIndex]!.vwap + 5);
    expect(session.bars[last].close).toBeGreaterThan(session.prior_day.vah);
    expect(session.checkpoints).toHaveLength(2);
    // CVD confirmation: new CVD high with the new price high
    expect(ctx.cvd[i]).toBeGreaterThan(Math.max(...ctx.cvd.slice(0, ctx.comexIndex)));
  });

  it('reversal day: sweeps ONH 08:25–08:35 with CVD lower high, then reclaims and reaches prior POC', () => {
    const { session } = load('mock-mgc-reversal-day.json');
    const ctx = buildContext(session);
    const bars = session.bars;
    const onh = levelsAt(bars, ctx.anchors, ctx.comexIndex - 1).overnight!.high;
    const sweep = bars.slice(ctx.comexIndex + 5, ctx.comexIndex + 15); // 08:25–08:34
    const sweepHigh = Math.max(...sweep.map((b) => b.high));
    expect(sweepHigh).toBeGreaterThan(onh + 1);
    // ORB5 stays under ONH: the sweep happens 08:25-08:35
    expect(levelsAt(bars, ctx.anchors, ctx.comexIndex + 5).orb5!.high).toBeLessThanOrEqual(onh);
    // CVD divergence: CVD during the sweep is below its pre-sweep high
    const cvdBefore = Math.max(...ctx.cvd.slice(0, ctx.comexIndex + 5));
    const cvdSweep = Math.max(...ctx.cvd.slice(ctx.comexIndex + 5, ctx.comexIndex + 15));
    expect(cvdSweep).toBeLessThan(cvdBefore);
    // Reclaim back below ONH by 08:40, below VWAP by 09:00, prior POC tagged by 10:00
    expect(bars[ctx.comexIndex + 20].close).toBeLessThan(onh);
    expect(bars[ctx.comexIndex + 40].close).toBeLessThan(ctx.vwap[ctx.comexIndex + 40]!.vwap);
    const lowBy10 = Math.min(...bars.slice(ctx.comexIndex, ctx.comexIndex + 100).map((b) => b.low));
    expect(lowBy10).toBeLessThanOrEqual(session.prior_day.poc);
  });

  it('chop day: flat VWAP, inside prior value, failed ORB15 breaks both ways', () => {
    const { session } = load('mock-mgc-chop-day.json');
    const ctx = buildContext(session);
    const bars = session.bars;
    const last = bars.length - 1;
    const vw = ctx.vwap.slice(ctx.comexIndex).map((p) => p!.vwap);
    expect(Math.max(...vw) - Math.min(...vw)).toBeLessThan(0.6); // VWAP flat within 6 ticks
    const orb15 = levelsAt(bars, ctx.anchors, ctx.comexIndex + 15).orb15!;
    const after = bars.slice(ctx.comexIndex + 15);
    expect(Math.max(...after.map((b) => b.high))).toBeGreaterThan(orb15.high);
    expect(Math.min(...after.map((b) => b.low))).toBeLessThan(orb15.low);
    expect(bars[last].close).toBeGreaterThan(session.prior_day.val);
    expect(bars[last].close).toBeLessThan(session.prior_day.vah);
    // Price crosses VWAP many times after the bell
    let crosses = 0;
    for (let i = ctx.comexIndex + 1; i <= last; i++) {
      if (Math.sign(bars[i].close - ctx.vwap[i]!.vwap) !== Math.sign(bars[i - 1].close - ctx.vwap[i - 1]!.vwap)) crosses++;
    }
    expect(crosses).toBeGreaterThan(10);
    // 0 trades on a chop day is scored as a disciplined success
    const notes = disciplineNotes({ regimeLabel: 'chop', trades: [], newsTs: ctx.anchors.usNews, guardrailHit: false });
    expect(notes.some((n) => n.level === 'good' && /0 trades/.test(n.text))).toBe(true);
  });

  it('Jump to Pre-COMEX index lands on the 08:00 ET bar with overnight context computed', () => {
    const { session } = load('mock-mgc-trend-day.json');
    const ctx = buildContext(session);
    expect(fmtHM(session.bars[ctx.preComexIndex].ts, NY)).toBe('08:00');
    expect(ctx.vwap[ctx.preComexIndex]).not.toBeNull();
    const prof = developingProfiles(ctx, ctx.preComexIndex);
    expect(prof.overnight).not.toBeNull();
    expect(prof.comex).toBeNull();
    expect(levelsAt(session.bars, ctx.anchors, ctx.preComexIndex).overnight).not.toBeNull();
  });
});

describe('session loader validation', () => {
  const base = () => JSON.parse(readFileSync(join(dir, 'mock-mgc-chop-day.json'), 'utf8'));
  it('rejects unsupported schema versions', () => {
    const raw = base();
    raw.schema_version = '2.0';
    expect(() => validateSession(raw)).toThrow(SessionValidationError);
  });
  it('rejects invalid regime labels', () => {
    const raw = base();
    raw.regime_label = 'bullish';
    expect(() => validateSession(raw)).toThrow(/regime_label/);
  });
  it('tolerates missing minutes (Databento omits zero-volume bars) and reports them', () => {
    const raw = base();
    raw.bars.splice(100, 3);
    const { session, gapMinutes, warnings } = validateSession(raw);
    expect(session.bars).toHaveLength(1017);
    expect(gapMinutes).toBe(3);
    expect(warnings.some((w) => /missing minute/.test(w))).toBe(true);
    const ctx = buildContext(session);
    expect(ctx.vwap.every((v) => v !== null)).toBe(true);
    expect(aggregateBars(session.bars, 5).length).toBe(204);
  });
  it('repairs unsorted/duplicate bars, off-grid prices and missing buy/sell split', () => {
    const raw = base();
    raw.bars[5] = { ...raw.bars[5], close: raw.bars[5].close + 0.03, buy_vol: undefined };
    raw.bars.push(raw.bars[0]);
    [raw.bars[1], raw.bars[2]] = [raw.bars[2], raw.bars[1]];
    const { session, warnings } = validateSession(raw);
    expect(session.bars).toHaveLength(1020);
    expect(warnings.length).toBeGreaterThanOrEqual(3);
    expect(session.bars[5].buy_vol).toBe(session.bars[5].volume / 2);
    expect(Math.abs(session.bars[5].close * 10 - Math.round(session.bars[5].close * 10))).toBeLessThan(1e-9);
  });
  it('rejects non-JSON', () => {
    expect(() => parseSessionText('{nope')).toThrow(/not valid JSON/);
  });
});

describe('session analytics', () => {
  const mk = (net: number, ticks: number): Trade => ({
    id: 'T', sessionId: 's', direction: 'long', qty: 1, entryTs: 0, exitTs: 60, entryBarIndex: 0, exitBarIndex: 1,
    entryPrice: 1, exitPrice: 1, entryOrderType: 'market', regimeTag: 'Trending', setupTag: 'ORB Breakout',
    pnlTicks: ticks, grossPnl: net + 1.45, fees: 1.45, netPnl: net, maeTicks: 5, mfeTicks: 10,
    plannedStopTicks: 20, plannedTargetTicks: 40, rMultiple: null, exitReason: 'take_profit', entryContext: null,
  });
  it('computes win rate, profit factor, expectancy and max drawdown', () => {
    const s = computeStats([mk(38.55, 40), mk(-21.45, -20), mk(-21.45, -20), mk(38.55, 40)]);
    expect(s.tradeCount).toBe(4);
    expect(s.winRate).toBe(0.5);
    expect(s.profitFactor).toBeCloseTo(77.1 / 42.9, 2);
    expect(s.netPnl).toBe(34.2);
    expect(s.expectancyUsd).toBe(8.55);
    expect(s.expectancyTicks).toBe(8.55);
    expect(s.maxDrawdown).toBe(42.9);
    expect(s.totalFees).toBe(5.8);
  });
  it('handles no trades and no losers', () => {
    expect(computeStats([]).profitFactor).toBeNull();
    expect(computeStats([mk(10, 11)]).profitFactor).toBe(Infinity);
  });
});
