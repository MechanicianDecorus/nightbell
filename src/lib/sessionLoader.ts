import {
  REGIME_LABELS,
  SCHEMA_VERSION,
  type Bar,
  type Checkpoint,
  type SessionFile,
  type SessionManifest,
  type VolumeBin,
  type VolumeBins,
} from '../types/session';
import { MGC } from './instrument';
import { roundToTick } from './ticks';

export class SessionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SessionValidationError';
  }
}

export interface LoadedSession {
  session: SessionFile;
  /** Non-fatal issues that were repaired (shown in the UI). */
  warnings: string[];
  /** Number of missing 1-minute intervals (gaps) between first and last bar. */
  gapMinutes: number;
  source: 'bundled' | 'local';
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function req<T>(cond: T, msg: string): asserts cond {
  if (!cond) throw new SessionValidationError(msg);
}

function parseBins(raw: unknown, name: string, tick: number, warnings: string[]): VolumeBin[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    warnings.push(`volume_bins.${name} is not an array — ignored.`);
    return undefined;
  }
  const out: VolumeBin[] = [];
  for (const b of raw) {
    if (isObj(b) && isNum(b.price) && isNum(b.volume) && b.volume >= 0) {
      out.push({ price: roundToTick(b.price, tick), volume: b.volume });
    }
  }
  return out.length ? out : undefined;
}

/**
 * Validate and normalise untrusted session JSON (bundled or user-supplied).
 * - Throws SessionValidationError for structural problems.
 * - Repairs small issues (unsorted/duplicate bars, off-grid prices, inconsistent
 *   high/low, missing buy/sell split) and reports them as warnings.
 * - Missing minutes (Databento omits zero-volume bars) are allowed and counted.
 */
export function validateSession(raw: unknown, source: LoadedSession['source'] = 'bundled'): LoadedSession {
  const warnings: string[] = [];
  req(isObj(raw), 'Session file must be a JSON object.');
  req(
    raw.schema_version === SCHEMA_VERSION,
    `Unsupported schema_version "${String(raw.schema_version)}" (expected "${SCHEMA_VERSION}").`,
  );
  req(typeof raw.session_id === 'string' && raw.session_id.length > 0, 'session_id must be a non-empty string.');
  req(typeof raw.symbol === 'string', 'symbol must be a string.');
  req(typeof raw.display_date_et === 'string', 'display_date_et must be a string.');
  req(
    typeof raw.regime_label === 'string' && (REGIME_LABELS as readonly string[]).includes(raw.regime_label),
    `regime_label must be one of ${REGIME_LABELS.join(', ')}.`,
  );
  const tick = isNum(raw.tick_size) && raw.tick_size > 0 ? raw.tick_size : MGC.tickSize;

  req(isObj(raw.prior_day), 'prior_day object is required.');
  const pd = raw.prior_day;
  for (const k of ['high', 'low', 'close', 'poc', 'vah', 'val'] as const) {
    req(isNum(pd[k]), `prior_day.${k} must be a number.`);
  }

  req(Array.isArray(raw.bars) && raw.bars.length > 0, 'bars must be a non-empty array.');
  const byTs = new Map<number, Bar>();
  let repairedHL = 0;
  let splitFilled = 0;
  let unsorted = false;
  let prevTs = -Infinity;
  raw.bars.forEach((b: unknown, i: number) => {
    req(isObj(b), `bars[${i}] must be an object.`);
    for (const k of ['ts', 'open', 'high', 'low', 'close', 'volume'] as const) {
      req(isNum(b[k]), `bars[${i}].${k} must be a finite number.`);
    }
    let ts = b.ts as number;
    // Defensive: accept milliseconds or nanoseconds by mistake.
    if (ts > 1e17) ts = Math.floor(ts / 1e9);
    else if (ts > 1e11) ts = Math.floor(ts / 1000);
    ts = Math.floor(ts / 60) * 60;
    if (ts < prevTs) unsorted = true;
    prevTs = ts;
    const open = roundToTick(b.open as number, tick);
    const close = roundToTick(b.close as number, tick);
    let high = roundToTick(b.high as number, tick);
    let low = roundToTick(b.low as number, tick);
    const hi = Math.max(high, open, close);
    const lo = Math.min(low, open, close);
    if (hi !== high || lo !== low) repairedHL++;
    high = hi;
    low = lo;
    const volume = Math.max(0, b.volume as number);
    let buy = isNum(b.buy_vol) ? Math.max(0, b.buy_vol) : NaN;
    let sell = isNum(b.sell_vol) ? Math.max(0, b.sell_vol) : NaN;
    if (Number.isNaN(buy) || Number.isNaN(sell)) {
      buy = volume / 2;
      sell = volume / 2;
      splitFilled++;
    }
    byTs.set(ts, { ts, open, high, low, close, volume, buy_vol: buy, sell_vol: sell });
  });
  const dupes = raw.bars.length - byTs.size;
  const bars = [...byTs.values()].sort((a, b) => a.ts - b.ts);
  if (unsorted) warnings.push('Bars were not in time order — sorted.');
  if (dupes > 0) warnings.push(`${dupes} duplicate bar timestamp(s) — kept the last one.`);
  if (repairedHL > 0) warnings.push(`${repairedHL} bar(s) had high/low inconsistent with open/close — repaired.`);
  if (splitFilled > 0) warnings.push(`${splitFilled} bar(s) lacked buy_vol/sell_vol — split volume 50/50 (CVD will be flat there).`);

  let gapMinutes = 0;
  for (let i = 1; i < bars.length; i++) gapMinutes += Math.max(0, (bars[i].ts - bars[i - 1].ts) / 60 - 1);
  if (gapMinutes > 0) warnings.push(`${gapMinutes} missing minute(s) (no trades) — shown as gaps, not filled.`);

  let volume_bins: VolumeBins | undefined;
  if (isObj(raw.volume_bins)) {
    volume_bins = {
      prior_day: parseBins(raw.volume_bins.prior_day, 'prior_day', tick, warnings),
      overnight: parseBins(raw.volume_bins.overnight, 'overnight', tick, warnings),
      session: parseBins(raw.volume_bins.session, 'session', tick, warnings),
    };
  }

  let checkpoints: Checkpoint[] | undefined;
  if (raw.checkpoints !== undefined) {
    req(Array.isArray(raw.checkpoints), 'checkpoints must be an array when present.');
    checkpoints = raw.checkpoints.map((c: unknown, i: number) => {
      req(isObj(c), `checkpoints[${i}] must be an object.`);
      req(typeof c.id === 'string', `checkpoints[${i}].id must be a string.`);
      req(isNum(c.trigger_ts), `checkpoints[${i}].trigger_ts must be a number (UTC epoch seconds).`);
      req(typeof c.title === 'string', `checkpoints[${i}].title must be a string.`);
      req(typeof c.prompt === 'string', `checkpoints[${i}].prompt must be a string.`);
      req(typeof c.explanation === 'string', `checkpoints[${i}].explanation must be a string.`);
      const options = Array.isArray(c.options) ? c.options.map(String) : undefined;
      const correct = isNum(c.correct_option) ? c.correct_option : undefined;
      if (correct !== undefined && (!options || correct < 0 || correct >= options.length)) {
        warnings.push(`checkpoints[${i}].correct_option is out of range — ignored.`);
      }
      return {
        id: c.id,
        trigger_ts: c.trigger_ts,
        title: c.title,
        prompt: c.prompt,
        options,
        correct_option: correct !== undefined && options && correct >= 0 && correct < options.length ? correct : undefined,
        explanation: c.explanation,
        lock_trading_until_answered: c.lock_trading_until_answered === true,
      } satisfies Checkpoint;
    });
    checkpoints!.sort((a, b) => a.trigger_ts - b.trigger_ts);
  }

  const session: SessionFile = {
    schema_version: SCHEMA_VERSION,
    session_id: raw.session_id,
    symbol: raw.symbol,
    display_date_et: raw.display_date_et,
    regime_label: raw.regime_label as SessionFile['regime_label'],
    description: typeof raw.description === 'string' ? raw.description : undefined,
    tick_size: tick,
    prior_day: {
      high: roundToTick(pd.high as number, tick),
      low: roundToTick(pd.low as number, tick),
      close: roundToTick(pd.close as number, tick),
      poc: roundToTick(pd.poc as number, tick),
      vah: roundToTick(pd.vah as number, tick),
      val: roundToTick(pd.val as number, tick),
    },
    bars,
    volume_bins,
    checkpoints,
  };
  return { session, warnings, gapMinutes, source };
}

export function parseSessionText(text: string, source: LoadedSession['source'] = 'local'): LoadedSession {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new SessionValidationError(`File is not valid JSON: ${(e as Error).message}`);
  }
  return validateSession(raw, source);
}

/** Resolve a path relative to the deployed app (works under any base path). */
export function assetUrl(path: string): string {
  return new URL(path, document.baseURI).toString();
}

export async function fetchManifest(): Promise<SessionManifest> {
  const res = await fetch(assetUrl('sessions/manifest.json'), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load sessions/manifest.json (${res.status})`);
  const m = (await res.json()) as SessionManifest;
  if (!m || !Array.isArray(m.sessions)) throw new Error('manifest.json is malformed');
  return m;
}

export async function fetchSession(file: string): Promise<LoadedSession> {
  const res = await fetch(assetUrl(`sessions/${file}`), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load sessions/${file} (${res.status})`);
  return parseSessionText(await res.text(), 'bundled');
}
