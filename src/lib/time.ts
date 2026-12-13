import { TZ_HOBART, TZ_NY } from './instrument';

/**
 * Timezone helpers built only on Intl + IANA zone names.
 * We never hardcode UTC offsets, so DST shifts (US: Mar/Nov, Tasmania: Apr/Oct)
 * are handled by the platform's tz database.
 */

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number; // 0-23
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday
}

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = partsFormatterCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    partsFormatterCache.set(tz, f);
  }
  return f;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Wall-clock parts of a UTC epoch-seconds instant in an IANA timezone. */
export function zonedParts(tsSec: number, tz: string): ZonedParts {
  const out: ZonedParts = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0, weekday: 0 };
  for (const p of partsFormatter(tz).formatToParts(new Date(tsSec * 1000))) {
    switch (p.type) {
      case 'year': out.year = Number(p.value); break;
      case 'month': out.month = Number(p.value); break;
      case 'day': out.day = Number(p.value); break;
      case 'hour': out.hour = Number(p.value) % 24; break;
      case 'minute': out.minute = Number(p.value); break;
      case 'second': out.second = Number(p.value); break;
      case 'weekday': out.weekday = WEEKDAYS[p.value] ?? 0; break;
    }
  }
  return out;
}

/** Offset (seconds) of `tz` from UTC at instant `tsSec` (e.g. -18000 for EST). */
export function tzOffsetSec(tsSec: number, tz: string): number {
  const p = zonedParts(tsSec, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000;
  return asUtc - Math.floor(tsSec);
}

/**
 * Convert a wall-clock time in `tz` to UTC epoch seconds.
 * Iterates the offset twice so it is correct on both sides of a DST change.
 * For non-existent local times (spring-forward gap) the result lands after the gap;
 * for ambiguous times (fall-back) the earlier instant is returned.
 */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  tz: string,
  second = 0,
): number {
  const naive = Date.UTC(year, month - 1, day, hour, minute, second) / 1000;
  let guess = naive - tzOffsetSec(naive, tz);
  const off2 = tzOffsetSec(guess, tz);
  guess = naive - off2;
  // Ambiguous fall-back hour: prefer the earlier instant if it maps to the same wall time.
  const earlier = guess - 3600;
  const pe = zonedParts(earlier, tz);
  if (pe.hour === hour && pe.minute === minute && pe.day === day) return earlier;
  return guess;
}

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

export function addDays(d: CalendarDate, n: number): CalendarDate {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

export function fmtCalendarDate(d: CalendarDate): string {
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

/**
 * CME Globex trade date for an instant: bars at/after 18:00 ET belong to the
 * NEXT calendar day's trade date.
 */
export function globexTradeDate(tsSec: number): CalendarDate {
  const p = zonedParts(tsSec, TZ_NY);
  const d: CalendarDate = { year: p.year, month: p.month, day: p.day };
  return p.hour >= 18 ? addDays(d, 1) : d;
}

/** Key string for VWAP/CVD resets (changes exactly at 18:00 ET). */
export function globexSessionKey(tsSec: number): string {
  return fmtCalendarDate(globexTradeDate(tsSec));
}

/** Session anchor instants (UTC epoch seconds), all derived via IANA tz. */
export interface SessionAnchors {
  tradeDate: CalendarDate;
  /** 18:00 ET on the prior calendar day — Globex open, VWAP/CVD reset. */
  globexOpen: number;
  /** 08:00 ET — "Jump to Pre-COMEX". */
  preComex: number;
  /** 08:20 ET — COMEX open, end of the overnight window (exclusive). */
  comexOpen: number;
  /** 08:25 ET — end of the 5-minute opening range (exclusive). */
  orb5End: number;
  /** 08:30 ET — US macro news. */
  usNews: number;
  /** 08:35 ET — end of the 15-minute opening range (exclusive). */
  orb15End: number;
  /** 09:30 ET — US equity open. */
  equityOpen: number;
  /** 10:30 ET — end of the focus trading window. */
  focusEnd: number;
  /** 11:00 ET — end of the replay slice. */
  sessionEnd: number;
}

export function sessionAnchorsForTradeDate(tradeDate: CalendarDate): SessionAnchors {
  const at = (d: CalendarDate, h: number, m: number) => zonedTimeToUtc(d.year, d.month, d.day, h, m, TZ_NY);
  const prev = addDays(tradeDate, -1);
  return {
    tradeDate,
    globexOpen: at(prev, 18, 0),
    preComex: at(tradeDate, 8, 0),
    comexOpen: at(tradeDate, 8, 20),
    orb5End: at(tradeDate, 8, 25),
    usNews: at(tradeDate, 8, 30),
    orb15End: at(tradeDate, 8, 35),
    equityOpen: at(tradeDate, 9, 30),
    focusEnd: at(tradeDate, 10, 30),
    sessionEnd: at(tradeDate, 11, 0),
  };
}

/** Anchors for a session, derived from its first bar's Globex trade date. */
export function sessionAnchors(firstBarTs: number): SessionAnchors {
  return sessionAnchorsForTradeDate(globexTradeDate(firstBarTs));
}

// ---------- display formatting ----------

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function cached(key: string, make: () => Intl.DateTimeFormat): Intl.DateTimeFormat {
  let f = fmtCache.get(key);
  if (!f) {
    f = make();
    fmtCache.set(key, f);
  }
  return f;
}

/** "HH:mm" (24h) in tz. */
export function fmtHM(tsSec: number, tz: string): string {
  const p = zonedParts(tsSec, tz);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/** "HH:mm:ss" (24h) in tz. */
export function fmtHMS(tsSec: number, tz: string): string {
  const p = zonedParts(tsSec, tz);
  return `${fmtHM(tsSec, tz)}:${String(p.second).padStart(2, '0')}`;
}

/** Short zone abbreviation, e.g. EST/EDT for New York, AEDT/AEST for Hobart. */
export function tzAbbrev(tsSec: number, tz: string): string {
  const locale = tz.startsWith('Australia/') ? 'en-AU' : 'en-US';
  const f = cached(`abbr|${tz}|${locale}`, () =>
    new Intl.DateTimeFormat(locale, { timeZone: tz, timeZoneName: 'short' }),
  );
  const part = f.formatToParts(new Date(tsSec * 1000)).find((p) => p.type === 'timeZoneName');
  return part?.value ?? tz;
}

/** "Tue 9 Dec" style date in tz. */
export function fmtDayDate(tsSec: number, tz: string): string {
  const f = cached(`dd|${tz}`, () =>
    new Intl.DateTimeFormat('en-AU', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }),
  );
  return f.format(new Date(tsSec * 1000));
}

export function fmtEtAndHobart(tsSec: number): string {
  return `${fmtHM(tsSec, TZ_NY)} ${tzAbbrev(tsSec, TZ_NY)} / ${fmtHM(tsSec, TZ_HOBART)} ${tzAbbrev(tsSec, TZ_HOBART)}`;
}

/** Whole minutes from `fromTs` to `tsSec` (negative if before). */
export function minutesBetween(fromTs: number, tsSec: number): number {
  return Math.round((tsSec - fromTs) / 60);
}

export type SessionPhase =
  | 'Globex Evening'
  | 'Asia'
  | 'London'
  | 'Pre-COMEX'
  | 'COMEX Open'
  | 'News Window'
  | 'Opening Range'
  | 'NY Morning'
  | 'US Equity Open'
  | 'Late Morning'
  | 'Closed';

/** Human label for where the replay cursor sits in the session. */
export function sessionPhase(tsSec: number, a: SessionAnchors): SessionPhase {
  const p = zonedParts(tsSec, TZ_NY);
  const hm = p.hour * 60 + p.minute;
  if (tsSec >= a.sessionEnd) return 'Closed';
  if (tsSec < a.comexOpen) {
    if (hm >= 18 * 60 || hm < 20) return 'Globex Evening';
    if (hm < 3 * 60) return 'Asia';
    if (hm < 8 * 60) return 'London';
    return 'Pre-COMEX';
  }
  if (tsSec < a.usNews) return 'COMEX Open';
  if (tsSec < a.usNews + 10 * 60) return 'News Window';
  if (tsSec < a.orb15End + 5 * 60) return 'Opening Range';
  if (tsSec < a.equityOpen) return 'NY Morning';
  if (tsSec < a.equityOpen + 15 * 60) return 'US Equity Open';
  if (tsSec < a.focusEnd) return 'NY Morning';
  return 'Late Morning';
}
