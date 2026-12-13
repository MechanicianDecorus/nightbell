import type { RegimeLabel } from '../types/session';
import type { RegimeTag, SimSettings, Trade } from '../types/trading';
import { MGC } from './instrument';
import type { SessionStats } from './sim/analytics';

/** localStorage persistence. Keys are versioned; bump on breaking changes. */
const KEY_SETTINGS = 'nightbell.settings.v1';
const KEY_JOURNAL = 'nightbell.journal.v1';

export interface AppSettings extends SimSettings {
  blindModeDefault: boolean;
  /** Timezone used on the chart's time axis. */
  axisTz: 'America/New_York' | 'Australia/Hobart';
}

export const DEFAULT_SETTINGS: AppSettings = {
  tickSize: MGC.tickSize,
  tickValue: MGC.tickValue,
  roundTurnFee: 1.45,
  startingEquity: 2000,
  dailyMaxLoss: 60,
  marketSlippageTicks: 1,
  stopSlippageTicks: 1,
  defaultStopTicks: 20,
  defaultTargetTicks: 40,
  autoBracket: true,
  defaultQty: 1,
  blindModeDefault: true,
  axisTz: 'America/New_York',
};

export interface CheckpointAnswer {
  checkpointId: string;
  title: string;
  selectedOption: number | null;
  selectedText: string | null;
  correct: boolean | null;
  note: string;
  /** Replay time when answered (UTC epoch s). */
  replayTs: number;
}

export interface SessionRecord {
  recordId: string;
  sessionId: string;
  symbol: string;
  displayDateEt: string;
  regimeLabel: RegimeLabel;
  blind: boolean;
  /** Wall-clock ISO time the record was saved. */
  savedAt: string;
  userRegimeTags: RegimeTag[];
  trades: Trade[];
  checkpointAnswers: CheckpointAnswer[];
  stats: SessionStats;
  guardrailHit: boolean;
  completed: boolean;
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function loadSettings(): AppSettings {
  const raw = safeGet(KEY_SETTINGS);
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: AppSettings): void {
  safeSet(KEY_SETTINGS, JSON.stringify(s));
}

export function loadJournal(): SessionRecord[] {
  const raw = safeGet(KEY_JOURNAL);
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as SessionRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveJournal(records: SessionRecord[]): boolean {
  // Stats with Infinity don't survive JSON; that's fine (reads back as null).
  return safeSet(KEY_JOURNAL, JSON.stringify(records));
}

export function upsertRecord(record: SessionRecord): SessionRecord[] {
  const all = loadJournal().filter((r) => r.recordId !== record.recordId);
  all.unshift(record);
  const trimmed = all.slice(0, 200);
  saveJournal(trimmed);
  return trimmed;
}

export function resetAllStorage(): void {
  try {
    localStorage.removeItem(KEY_JOURNAL);
    localStorage.removeItem(KEY_SETTINGS);
  } catch {
    /* ignore */
  }
}
