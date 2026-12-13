import { describe, expect, it } from 'vitest';
import { computeVwap, bandZone, typicalPrice } from '../src/lib/indicators/vwap';
import { computeCvd } from '../src/lib/indicators/cvd';
import { globexSessionKey, zonedTimeToUtc } from '../src/lib/time';

const iso = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 16);
import type { Bar } from '../src/types/session';

const NY = 'America/New_York';
const bar = (ts: number, h: number, l: number, c: number, v: number, buy = v / 2): Bar => ({
  ts, open: c, high: h, low: l, close: c, volume: v, buy_vol: buy, sell_vol: v - buy,
});

describe('Session VWAP + standard deviation bands', () => {
  it('matches a hand calculation', () => {
    const t0 = zonedTimeToUtc(2026, 12, 7, 18, 0, NY);
    const bars = [bar(t0, 11, 9, 10, 100), bar(t0 + 60, 13, 11, 12, 300), bar(t0 + 120, 12, 10, 11, 100)];
    // typical prices: 10, 12, 11
    expect(typicalPrice(bars[1])).toBe(12);
    const out = computeVwap(bars);
    // VWAP after bar 2: (10*100 + 12*300 + 11*100) / 500 = 5700/500 = 11.4
    expect(out[2]!.vwap).toBeCloseTo(11.4, 10);
    // variance = Σv·tp²/Σv − vwap² = (100*100 + 300*144 + 100*121)/500 − 129.96 = 130.6 − 129.96 = 0.64
    expect(out[2]!.sd).toBeCloseTo(0.8, 10);
    expect(out[2]!.upper1).toBeCloseTo(12.2, 10);
    expect(out[2]!.lower2).toBeCloseTo(9.8, 10);
    // first bar: single price → sd 0
    expect(out[0]!.vwap).toBe(10);
    expect(out[0]!.sd).toBe(0);
  });

  it('resets at 18:00 America/New_York (Globex open), not at UTC midnight', () => {
    const before = zonedTimeToUtc(2026, 12, 8, 16, 59, NY); // prior session (trade date 12-08)
    const open = zonedTimeToUtc(2026, 12, 8, 18, 0, NY); // new session (trade date 12-09)
    const bars = [bar(before, 101, 99, 100, 500), bar(open, 201, 199, 200, 10), bar(open + 60, 203, 201, 202, 10)];
    const out = computeVwap(bars);
    expect(out[0]!.vwap).toBe(100);
    expect(out[1]!.vwap).toBe(200); // fully reset — no weight from the 500 lots at 100
    expect(out[2]!.vwap).toBe(201);
  });

  it('resets correctly across a US DST change (EDT → EST)', () => {
    // US DST ends Sun 2026-11-01. Friday's Globex open is 18:00 EDT = 22:00Z;
    // Sunday's is 18:00 EST = 23:00Z. A hardcoded EDT offset would wrongly start
    // Sunday's session at 22:00Z (which is really 17:00 EST, still the maintenance gap).
    const fri = zonedTimeToUtc(2026, 10, 30, 18, 0, NY);
    const sunOpen = zonedTimeToUtc(2026, 11, 1, 18, 0, NY);
    expect(iso(fri)).toBe('2026-10-30T22:00');
    expect(iso(sunOpen)).toBe('2026-11-01T23:00');
    const bars = [
      bar(fri, 11, 9, 10, 10),
      bar(fri + 60, 21, 19, 20, 10),
      bar(sunOpen - 3600, 31, 29, 30, 10), // 22:00Z Sunday = 17:00 EST → NOT the new session yet
      bar(sunOpen, 41, 39, 40, 10), // 23:00Z = 18:00 EST → reset
      bar(sunOpen + 60, 51, 49, 50, 10),
    ];
    const out = computeVwap(bars);
    expect(out[1]!.vwap).toBe(15);
    expect(out[2]!.vwap).toBe(30); // its own (pre-open) key, distinct from Friday's
    expect(out[3]!.vwap).toBe(40); // fresh reset exactly at 18:00 EST
    expect(out[4]!.vwap).toBe(45);
    expect(globexSessionKey(sunOpen - 3600)).toBe('2026-11-01');
    expect(globexSessionKey(sunOpen)).toBe('2026-11-02');
  });

  it('anchored VWAP is null before the anchor and accumulates from it', () => {
    const t0 = zonedTimeToUtc(2026, 12, 8, 8, 18, NY);
    const bars = [bar(t0, 11, 9, 10, 100), bar(t0 + 60, 11, 9, 10, 100), bar(t0 + 120, 21, 19, 20, 100), bar(t0 + 180, 31, 29, 30, 100)];
    const anchor = zonedTimeToUtc(2026, 12, 8, 8, 20, NY);
    const out = computeVwap(bars, { anchorTs: anchor });
    expect(out[0]).toBeNull();
    expect(out[1]).toBeNull();
    expect(out[2]!.vwap).toBe(20);
    expect(out[3]!.vwap).toBe(25);
  });

  it('classifies band zones', () => {
    const p = { vwap: 100, sd: 1, upper1: 101, lower1: 99, upper2: 102, lower2: 98 };
    expect(bandZone(100.1, p)).toBe('at VWAP');
    expect(bandZone(100.5, p)).toBe('between VWAP and +1σ');
    expect(bandZone(101.5, p)).toBe('between +1σ and +2σ');
    expect(bandZone(102.3, p)).toBe('above +2σ');
    expect(bandZone(97.9, p)).toBe('below -2σ');
  });
});

describe('CVD', () => {
  it('accumulates buy − sell and resets at 18:00 ET', () => {
    const t = zonedTimeToUtc(2026, 12, 8, 17, 58, NY);
    const bars = [bar(t, 1, 1, 1, 100, 70), bar(t + 60, 1, 1, 1, 100, 20), bar(t + 120, 1, 1, 1, 100, 90)];
    // bar 2 is 18:00 ET → reset
    expect(computeCvd(bars)).toEqual([40, -20, 80]);
  });
});
