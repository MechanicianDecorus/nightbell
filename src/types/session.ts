/**
 * NightBell session schema — version 1.0.
 *
 * This is the contract between the app and any data producer (the Pass 1 mock
 * generator and the future Pass 2 Databento script). Change it only with a
 * schema_version bump and a migration in sessionLoader.ts.
 */

export const SCHEMA_VERSION = '1.0' as const;

/** Ground-truth label for the session (hidden while Blind Mode is on). */
export type RegimeLabel = 'trend' | 'range' | 'breakout_reversal' | 'chop';

export const REGIME_LABELS: readonly RegimeLabel[] = ['trend', 'range', 'breakout_reversal', 'chop'];

/** One 1-minute bar. `ts` is the bar OPEN time in UTC Unix epoch seconds. */
export interface Bar {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** Aggressive buy volume (trades hitting the ask). */
  buy_vol: number;
  /** Aggressive sell volume (trades hitting the bid). */
  sell_vol: number;
}

/** Volume Profile statistics of the prior session. */
export interface PriorDayStats {
  high: number;
  low: number;
  close: number;
  /** Point of Control — the price with the most volume ("fairest price"). */
  poc: number;
  /** Value Area High — top of the 70% volume zone. */
  vah: number;
  /** Value Area Low — bottom of the 70% volume zone. */
  val: number;
}

export interface VolumeBin {
  price: number;
  volume: number;
}

export interface VolumeBins {
  prior_day?: VolumeBin[];
  overnight?: VolumeBin[];
  session?: VolumeBin[];
}

/** Pass-3 lesson hook: a pause-and-answer question at a given bar. */
export interface Checkpoint {
  id: string;
  /** UTC epoch seconds. Fires when the replay cursor reaches the first bar with ts >= trigger_ts. */
  trigger_ts: number;
  title: string;
  prompt: string;
  options?: string[];
  correct_option?: number;
  explanation: string;
  lock_trading_until_answered: boolean;
}

export interface SessionFile {
  schema_version: typeof SCHEMA_VERSION;
  session_id: string;
  symbol: string;
  display_date_et: string;
  regime_label: RegimeLabel;
  /** Optional free-text description, revealed after the session (hidden in Blind Mode). */
  description?: string;
  /** Optional. Defaults to 0.1 (MGC). */
  tick_size?: number;
  prior_day: PriorDayStats;
  bars: Bar[];
  volume_bins?: VolumeBins;
  checkpoints?: Checkpoint[];
}

export interface ManifestEntry {
  file: string;
  session_id: string;
  title: string;
  /** Short teaser that does not spoil the regime (safe for Blind Mode). */
  blurb?: string;
}

export interface SessionManifest {
  schema_version: typeof SCHEMA_VERSION;
  sessions: ManifestEntry[];
}
