import { describe, expect, it } from 'vitest';
import { fmtUsd, priceToTicks, roundToTick, ticksToPrice } from '../src/lib/ticks';
import { limitFillTicks, marketFillTicks, SimEngine, stopFillTicks } from '../src/lib/sim/engine';
import { mkBars, SETTINGS } from './helpers';

const TAGS = { regime: 'Trending' as const, setup: 'ORB Breakout' as const };

describe('tick rounding', () => {
  it('converts prices to integer ticks without float drift', () => {
    expect(priceToTicks(3712.3)).toBe(37123);
    expect(priceToTicks(0.1 + 0.2)).toBe(3);
    expect(priceToTicks(3700.05 + 0.04)).toBe(37001);
    expect(ticksToPrice(37123)).toBe(3712.3);
    expect(ticksToPrice(37123 + 7)).toBe(3713);
    // naive float math would give 3712.3999999999996
    expect(ticksToPrice(priceToTicks(3712.3) + priceToTicks(0.1))).toBe(3712.4);
  });
  it('rounds arbitrary prices to the $0.10 grid', () => {
    expect(roundToTick(3712.34)).toBe(3712.3);
    expect(roundToTick(3712.36)).toBe(3712.4);
    expect(roundToTick(3712.25)).toBe(3712.3); // half rounds up in tick space
  });
  it('formats USD', () => {
    expect(fmtUsd(-1.45)).toBe('-$1.45');
    expect(fmtUsd(18.55, true)).toBe('+$18.55');
  });
});

describe('pure fill math (ticks)', () => {
  const bar = { open: 100, high: 110, low: 95, close: 105 };
  it('market fills at close with adverse slippage', () => {
    expect(marketFillTicks('buy', bar, 1)).toBe(106);
    expect(marketFillTicks('sell', bar, 1)).toBe(104);
  });
  it('limit needs one full tick THROUGH the price (no touch fills)', () => {
    expect(limitFillTicks('buy', 95, bar)).toBeNull(); // low == limit: touch only
    expect(limitFillTicks('buy', 96, bar)).toBe(96); // low 95 <= 96 - 1
    expect(limitFillTicks('sell', 110, bar)).toBeNull();
    expect(limitFillTicks('sell', 109, bar)).toBe(109);
  });
  it('limit fills at the open when the bar gaps through favourably', () => {
    expect(limitFillTicks('buy', 102, bar)).toBe(100); // open 100 below buy limit 102
    expect(limitFillTicks('sell', 98, bar)).toBe(100); // open 100 above sell limit 98
  });
  it('stop triggers on touch with 1 tick adverse slippage', () => {
    expect(stopFillTicks('buy', 110, bar, 1)).toBe(111);
    expect(stopFillTicks('buy', 111, bar, 1)).toBeNull();
    expect(stopFillTicks('sell', 95, bar, 1)).toBe(94);
    expect(stopFillTicks('sell', 94, bar, 1)).toBeNull();
  });
  it('stop fills at the open when the bar gaps beyond it', () => {
    const gap = { open: 90, high: 92, low: 85, close: 88 };
    expect(stopFillTicks('sell', 95, gap, 1)).toBe(90);
    const gapUp = { open: 120, high: 125, low: 119, close: 121 };
    expect(stopFillTicks('buy', 110, gapUp, 1)).toBe(120);
  });
});

describe('SimEngine conservative execution', () => {
  it('market order fills at bar close + 1 tick and charges the round-turn fee', () => {
    const bars = mkBars([
      [3700, 3701, 3699, 3700.5],
      [3700.5, 3703, 3700.4, 3702.5],
    ]);
    const e = new SimEngine({ bars, settings: SETTINGS, sessionId: 't' });
    e.onBar(0);
    expect(e.placeMarket('buy', 1, TAGS, null).ok).toBe(true);
    expect(e.position!.entryPriceTicks).toBe(priceToTicks(3700.6));
    e.onBar(1);
    e.flatten();
    const t = e.trades[0];
    expect(t.exitPrice).toBe(3702.4); // 3702.5 close - 1 tick slippage
    expect(t.pnlTicks).toBe(18);
    expect(t.grossPnl).toBe(18);
    expect(t.fees).toBe(1.45);
    expect(t.netPnl).toBe(16.55);
  });

  it('never fills a working order on the bar it was placed (no retroactive fills)', () => {
    // Bar 0 trades down to 3695 — a buy limit at 3698 placed while on bar 0 must NOT fill on bar 0.
    const bars = mkBars([
      [3700, 3701, 3695, 3700],
      [3700, 3701, 3699, 3700], // low 3699 does not trade through 3698
      [3700, 3700, 3697.9, 3699], // trades 1 tick through 3698 → fill
    ]);
    const e = new SimEngine({ bars, settings: SETTINGS, sessionId: 't' });
    e.onBar(0);
    expect(e.placeWorking('buy', 'limit', 3698, 1, TAGS, null).ok).toBe(true);
    e.onBar(0); // re-processing the same bar is a no-op
    expect(e.position).toBeNull();
    e.onBar(1);
    expect(e.position).toBeNull();
    e.onBar(2);
    expect(e.position).not.toBeNull();
    expect(e.position!.entryPriceTicks).toBe(priceToTicks(3698));
  });

  it('a limit that is only touched does not fill', () => {
    const bars = mkBars([
      [3700, 3701, 3699, 3700],
      [3700, 3700.5, 3698, 3699], // touches 3698 exactly
    ]);
    const e = new SimEngine({ bars, settings: SETTINGS, sessionId: 't' });
    e.onBar(0);
    e.placeWorking('buy', 'limit', 3698, 1, TAGS, null);
    e.onBar(1);
    expect(e.position).toBeNull();
  });

  it('brackets attach on fill and only start evaluating on the NEXT bar', () => {
    const bars = mkBars([
      [3700, 3700.5, 3699.5, 3700],
      [3700, 3700.2, 3698.0, 3699.0], // first bar the bracket is evaluated on
    ]);
    // Market entry on bar 0 @ 3700.1; SL 15 ticks below = 3698.6. Bar 1 low 3698.0 hits it.
    const e = new SimEngine({ bars, settings: SETTINGS, sessionId: 't' });
    e.onBar(0);
    e.placeMarket('buy', 1, TAGS, { stopTicks: 15, targetTicks: 30 });
    expect(e.orders.map((o) => o.role).sort()).toEqual(['stop_loss', 'take_profit']);
    expect(e.orders.every((o) => o.placedBarIndex === 0)).toBe(true);
    e.onBar(1);
    expect(e.position).toBeNull();
    expect(e.trades[0].exitReason).toBe('stop_loss');
    expect(e.trades[0].exitPrice).toBe(3698.5); // stop 3698.6 - 1 tick slippage
  });

  it('brackets of a resting entry filled on bar N do not trigger on bar N', () => {
    const bars = mkBars([
      [3700, 3701, 3699.5, 3700],
      // Buy stop 3701 fills here; the same bar then collapses to 3690 — far through a 10t stop.
      [3700.5, 3702, 3690, 3691],
      [3691, 3692, 3689, 3690],
    ]);
    // Raise the guardrail so it does not pre-empt the bracket logic under test.
    const e = new SimEngine({ bars, settings: { ...SETTINGS, dailyMaxLoss: 1000 }, sessionId: 't' });
    e.onBar(0);
    e.placeWorking('buy', 'stop', 3701, 1, TAGS, { stopTicks: 10, targetTicks: 20 });
    e.onBar(1);
    expect(e.position).not.toBeNull(); // filled, stop not evaluated on the fill bar
    expect(e.position!.entryPriceTicks).toBe(priceToTicks(3701.1));
    expect(e.position!.maeTicks).toBeGreaterThanOrEqual(111); // conservative MAE includes bar low
    e.onBar(2);
    expect(e.trades[0].exitReason).toBe('stop_loss');
    expect(e.trades[0].exitPrice).toBe(3691); // gapped below stop 3700.1 → fill at open 3691
  });

  it('when stop-loss and take-profit are both inside one bar, stop-loss wins', () => {
    const bars = mkBars([
      [3700, 3700.5, 3699.5, 3700],
      [3700, 3705, 3695, 3700], // both SL (3699.1) and TP (3702.1+1t) reachable
    ]);
    const e = new SimEngine({ bars, settings: SETTINGS, sessionId: 't' });
    e.onBar(0);
    e.placeMarket('buy', 1, TAGS, { stopTicks: 10, targetTicks: 20 });
    e.onBar(1);
    const t = e.trades[0];
    expect(t.exitReason).toBe('stop_loss');
    expect(t.pnlTicks).toBe(-11);
    expect(t.netPnl).toBe(-12.45);
  });

  it('take-profit fills at the limit only when traded through by a full tick', () => {
    const bars = mkBars([
      [3700, 3700.5, 3699.5, 3700],
      [3700, 3702.1, 3699.8, 3702], // TP at 3702.1 is touched, not through
      [3702, 3702.3, 3701.5, 3702], // through by 2 ticks
    ]);
    const e = new SimEngine({ bars, settings: SETTINGS, sessionId: 't' });
    e.onBar(0);
    e.placeMarket('buy', 1, TAGS, { stopTicks: 10, targetTicks: 20 }); // entry 3700.1 → TP 3702.1
    e.onBar(1);
    expect(e.position).not.toBeNull();
    e.onBar(2);
    const t = e.trades[0];
    expect(t.exitReason).toBe('take_profit');
    expect(t.exitPrice).toBe(3702.1);
    expect(t.pnlTicks).toBe(20);
    expect(t.rMultiple).toBe(2);
    expect(t.mfeTicks).toBeGreaterThanOrEqual(20);
  });

  it('tracks MAE / MFE from bars after entry', () => {
    const bars = mkBars([
      [3700, 3700.5, 3699.5, 3700],
      [3700, 3701.0, 3699.0, 3700.5],
      [3700.5, 3702.5, 3700.0, 3702.0],
    ]);
    const e = new SimEngine({ bars, settings: SETTINGS, sessionId: 't' });
    e.onBar(0);
    e.placeMarket('sell', 1, TAGS, null); // short @ 3699.9
    e.onBar(1);
    e.onBar(2);
    expect(e.position!.maeTicks).toBe(26); // high 3702.5 vs 3699.9
    expect(e.position!.mfeTicks).toBe(9); // low 3699.0
  });

  it('rejects marketable limits, wrong-side stops and a second position', () => {
    const bars = mkBars([[3700, 3701, 3699, 3700]]);
    const e = new SimEngine({ bars, settings: SETTINGS, sessionId: 't' });
    e.onBar(0);
    expect(e.placeWorking('buy', 'limit', 3701, 1, TAGS, null).ok).toBe(false);
    expect(e.placeWorking('buy', 'stop', 3699, 1, TAGS, null).ok).toBe(false);
    expect(e.placeWorking('sell', 'stop', 3701, 1, TAGS, null).ok).toBe(false);
    expect(e.placeMarket('buy', 1, TAGS, null).ok).toBe(true);
    expect(e.placeMarket('buy', 1, TAGS, null).ok).toBe(false);
  });

  it('daily max loss: flattens and locks trading for the rest of the session', () => {
    const bars = mkBars([
      [3700, 3700.5, 3699.5, 3700],
      [3700, 3700.1, 3697.0, 3697.5], // -26t open
      [3697.5, 3697.6, 3694.0, 3694.5], // -56t - 1.45 fee = -57.45 > -60 → still ok
      [3694.5, 3694.6, 3693.0, 3693.8], // -63t → breach
      [3693.8, 3695, 3693, 3694],
    ]);
    const e = new SimEngine({ bars, settings: SETTINGS, sessionId: 't' });
    e.onBar(0);
    e.placeMarket('buy', 1, TAGS, null); // 3700.1, no bracket
    e.onBar(1);
    e.onBar(2);
    expect(e.guardrailLocked).toBe(false);
    e.onBar(3);
    expect(e.guardrailLocked).toBe(true);
    expect(e.position).toBeNull();
    expect(e.trades[0].exitReason).toBe('guardrail');
    expect(e.trades[0].exitPrice).toBe(3693.7); // close - 1 tick slippage
    e.onBar(4);
    expect(e.placeMarket('buy', 1, TAGS, null).ok).toBe(false);
  });

  it('checkpoint lock blocks entries but still allows flattening', () => {
    const bars = mkBars([
      [3700, 3701, 3699, 3700],
      [3700, 3701, 3699, 3700],
    ]);
    const e = new SimEngine({ bars, settings: SETTINGS, sessionId: 't' });
    e.onBar(0);
    e.placeMarket('buy', 1, TAGS, null);
    e.setCheckpointLock(true);
    e.onBar(1);
    expect(e.placeWorking('sell', 'limit', 3705, 1, TAGS, null).ok).toBe(false);
    expect(e.flatten().ok).toBe(true);
    expect(e.position).toBeNull();
  });

  it('modifying a bracket leg re-arms it from the next bar', () => {
    const bars = mkBars([
      [3700, 3700.5, 3699.5, 3700],
      [3700, 3700.5, 3699.6, 3700.2],
      [3700.2, 3700.3, 3699.0, 3699.5], // would hit modified stop 3699.6 on this bar
    ]);
    const e = new SimEngine({ bars, settings: SETTINGS, sessionId: 't' });
    e.onBar(0);
    e.placeMarket('buy', 1, TAGS, { stopTicks: 20, targetTicks: 40 });
    e.onBar(1);
    const sl = e.orders.find((o) => o.role === 'stop_loss')!;
    expect(e.modifyOrder(sl.id, 3699.6).ok).toBe(true);
    expect(e.orders.find((o) => o.id === sl.id)!.placedBarIndex).toBe(1);
    e.onBar(2);
    expect(e.trades[0].exitReason).toBe('stop_loss');
    expect(e.trades[0].exitPrice).toBe(3699.5);
  });
});
