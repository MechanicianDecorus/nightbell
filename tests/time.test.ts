import { describe, expect, it } from 'vitest';
import {
  fmtHM,
  globexSessionKey,
  globexTradeDate,
  sessionAnchors,
  sessionAnchorsForTradeDate,
  tzAbbrev,
  tzOffsetSec,
  zonedParts,
  zonedTimeToUtc,
} from '../src/lib/time';

const NY = 'America/New_York';
const HB = 'Australia/Hobart';
const iso = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 16);

describe('UTC ↔ America/New_York', () => {
  it('handles EST (winter) and EDT (summer)', () => {
    expect(iso(zonedTimeToUtc(2026, 12, 8, 8, 20, NY))).toBe('2026-12-08T13:20'); // EST = UTC-5
    expect(iso(zonedTimeToUtc(2026, 6, 9, 8, 20, NY))).toBe('2026-06-09T12:20'); // EDT = UTC-4
    expect(tzOffsetSec(zonedTimeToUtc(2026, 12, 8, 8, 20, NY), NY)).toBe(-5 * 3600);
  });
  it('crosses the US spring-forward boundary (Sun 2026-03-08)', () => {
    const sat = zonedTimeToUtc(2026, 3, 7, 8, 20, NY);
    const mon = zonedTimeToUtc(2026, 3, 9, 8, 20, NY);
    expect(iso(sat)).toBe('2026-03-07T13:20');
    expect(iso(mon)).toBe('2026-03-09T12:20');
    expect(mon - sat).toBe(2 * 86400 - 3600);
    expect(tzAbbrev(sat, NY)).toBe('EST');
    expect(tzAbbrev(mon, NY)).toBe('EDT');
  });
  it('crosses the US fall-back boundary (Sun 2026-11-01)', () => {
    expect(iso(zonedTimeToUtc(2026, 10, 30, 18, 0, NY))).toBe('2026-10-30T22:00');
    expect(iso(zonedTimeToUtc(2026, 11, 1, 18, 0, NY))).toBe('2026-11-01T23:00');
    // ambiguous 01:30 → earlier (EDT) instant
    expect(iso(zonedTimeToUtc(2026, 11, 1, 1, 30, NY))).toBe('2026-11-01T05:30');
  });
});

describe('COMEX open in Hobart (AEDT / AEST)', () => {
  it('08:20 ET = 00:20 AEDT in December (EST + AEDT)', () => {
    const ts = zonedTimeToUtc(2026, 12, 8, 8, 20, NY);
    const p = zonedParts(ts, HB);
    expect([p.day, p.hour, p.minute]).toEqual([9, 0, 20]);
    expect(tzAbbrev(ts, HB)).toBe('AEDT');
  });
  it('08:20 ET = 22:20 AEST in June (EDT + AEST)', () => {
    const ts = zonedTimeToUtc(2026, 6, 9, 8, 20, NY);
    expect(fmtHM(ts, HB)).toBe('22:20');
    expect(tzAbbrev(ts, HB)).toBe('AEST');
  });
  it('shifts when only one side observes DST (mid-March: EDT + AEDT → 23:20)', () => {
    // US switched on 2026-03-08; Tasmania ends DST on 2026-04-05.
    const ts = zonedTimeToUtc(2026, 3, 18, 8, 20, NY);
    expect(fmtHM(ts, HB)).toBe('23:20');
    expect(tzAbbrev(ts, HB)).toBe('AEDT');
  });
  it('Tasmania DST boundaries (ends Sun 2026-04-05, starts Sun 2026-10-04)', () => {
    expect(tzOffsetSec(Date.UTC(2026, 3, 4, 0) / 1000, HB)).toBe(11 * 3600);
    expect(tzOffsetSec(Date.UTC(2026, 3, 6, 0) / 1000, HB)).toBe(10 * 3600);
    expect(tzOffsetSec(Date.UTC(2026, 9, 3, 0) / 1000, HB)).toBe(10 * 3600);
    expect(tzOffsetSec(Date.UTC(2026, 9, 5, 0) / 1000, HB)).toBe(11 * 3600);
    // early October (EDT + AEDT, Tasmania already on DST): 08:20 ET = 23:20 AEDT
    expect(fmtHM(zonedTimeToUtc(2026, 10, 7, 8, 20, NY), HB)).toBe('23:20');
  });
});

describe('Globex session anchors', () => {
  it('bars at/after 18:00 ET belong to the next trade date', () => {
    expect(globexTradeDate(zonedTimeToUtc(2026, 12, 7, 17, 59, NY))).toEqual({ year: 2026, month: 12, day: 7 });
    expect(globexTradeDate(zonedTimeToUtc(2026, 12, 7, 18, 0, NY))).toEqual({ year: 2026, month: 12, day: 8 });
    expect(globexSessionKey(zonedTimeToUtc(2026, 12, 8, 10, 59, NY))).toBe('2026-12-08');
  });
  it('derives all anchors from the first bar via IANA rules', () => {
    const a = sessionAnchors(zonedTimeToUtc(2026, 12, 7, 18, 0, NY));
    expect(iso(a.globexOpen)).toBe('2026-12-07T23:00');
    expect(iso(a.comexOpen)).toBe('2026-12-08T13:20');
    expect(iso(a.usNews)).toBe('2026-12-08T13:30');
    expect(iso(a.equityOpen)).toBe('2026-12-08T14:30');
    expect((a.sessionEnd - a.globexOpen) / 60).toBe(1020);
    expect(a.orb15End - a.comexOpen).toBe(15 * 60);
  });
  it('spans a DST weekend correctly (Sunday open before a Monday after spring-forward)', () => {
    const a = sessionAnchorsForTradeDate({ year: 2026, month: 3, day: 9 });
    expect(iso(a.globexOpen)).toBe('2026-03-08T22:00'); // Sun 18:00 EDT
    expect(iso(a.comexOpen)).toBe('2026-03-09T12:20');
  });
});
