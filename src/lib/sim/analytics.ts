import type { RegimeLabel } from '../../types/session';
import type { Trade } from '../../types/trading';
import { roundCents } from '../ticks';

export interface SessionStats {
  tradeCount: number;
  wins: number;
  losses: number;
  scratches: number;
  /** 0..1, null with no trades. */
  winRate: number | null;
  grossProfit: number;
  grossLoss: number;
  /** grossProfit / |grossLoss| on NET P&L. Infinity when no losing trades but some winners. */
  profitFactor: number | null;
  netPnl: number;
  totalFees: number;
  /** Mean net P&L per trade, USD. */
  expectancyUsd: number | null;
  /** Mean net P&L per trade per contract, in ticks (fees converted to ticks). */
  expectancyTicks: number | null;
  /** Largest peak-to-trough decline of cumulative net P&L (starting at 0), positive USD. */
  maxDrawdown: number;
  avgMaeTicks: number | null;
  avgMfeTicks: number | null;
  avgWin: number | null;
  avgLoss: number | null;
}

export function computeStats(trades: Trade[], tickValue = 1): SessionStats {
  const n = trades.length;
  let wins = 0;
  let losses = 0;
  let scratches = 0;
  let gp = 0;
  let gl = 0;
  let net = 0;
  let fees = 0;
  let netTicks = 0;
  let mae = 0;
  let mfe = 0;
  let peak = 0;
  let maxDd = 0;
  for (const t of trades) {
    if (t.netPnl > 0) {
      wins++;
      gp += t.netPnl;
    } else if (t.netPnl < 0) {
      losses++;
      gl += t.netPnl;
    } else scratches++;
    net += t.netPnl;
    fees += t.fees;
    netTicks += t.netPnl / (tickValue * t.qty);
    mae += t.maeTicks;
    mfe += t.mfeTicks;
    peak = Math.max(peak, net);
    maxDd = Math.max(maxDd, peak - net);
  }
  return {
    tradeCount: n,
    wins,
    losses,
    scratches,
    winRate: n ? wins / n : null,
    grossProfit: roundCents(gp),
    grossLoss: roundCents(gl),
    profitFactor: n === 0 ? null : gl === 0 ? (gp > 0 ? Infinity : null) : roundCents(gp / Math.abs(gl)),
    netPnl: roundCents(net),
    totalFees: roundCents(fees),
    expectancyUsd: n ? roundCents(net / n) : null,
    expectancyTicks: n ? Math.round((netTicks / n) * 100) / 100 : null,
    maxDrawdown: roundCents(maxDd),
    avgMaeTicks: n ? Math.round((mae / n) * 10) / 10 : null,
    avgMfeTicks: n ? Math.round((mfe / n) * 10) / 10 : null,
    avgWin: wins ? roundCents(gp / wins) : null,
    avgLoss: losses ? roundCents(gl / losses) : null,
  };
}

export interface DisciplineNote {
  level: 'good' | 'warn' | 'info';
  text: string;
}

/**
 * Coaching notes grounded in the NightBell playbook (CLAUDE.md §5).
 * Deliberately simple, transparent heuristics — not a black box score.
 */
export function disciplineNotes(args: {
  regimeLabel: RegimeLabel;
  trades: Trade[];
  newsTs: number;
  guardrailHit: boolean;
}): DisciplineNote[] {
  const { regimeLabel, trades, newsTs, guardrailHit } = args;
  const notes: DisciplineNote[] = [];
  if (regimeLabel === 'chop') {
    if (trades.length === 0) {
      notes.push({ level: 'good', text: 'Sat out a chop day — 0 trades. This is a WIN: protecting capital on low-edge days is the job.' });
    } else {
      notes.push({ level: 'warn', text: `Traded ${trades.length}× on a chop day. Overlapping bars around a flat VWAP inside value = low edge. The best trade was no trade.` });
    }
  }
  if (trades.length > 4) notes.push({ level: 'warn', text: `${trades.length} trades in one morning — watch for overtrading. Aim for 1–3 A+ setups.` });
  const noBracket = trades.filter((t) => t.plannedStopTicks === null);
  if (noBracket.length) notes.push({ level: 'warn', text: `${noBracket.length} trade(s) had no OCO bracket. Always know your stop before you enter.` });
  const newsTrades = trades.filter((t) => t.entryTs >= newsTs - 2 * 60 && t.entryTs < newsTs + 5 * 60);
  if (newsTrades.length) notes.push({ level: 'warn', text: `${newsTrades.length} entry(ies) within the 08:30 ET news window. Stand aside and let post-news structure form (5–10 min).` });
  if (regimeLabel === 'trend') {
    const fades = trades.filter((t) => t.setupTag === 'VWAP ±2σ Fade');
    if (fades.length) notes.push({ level: 'warn', text: 'You faded a ±2σ extension on a TREND day. ±2σ fades are only valid on balanced/range days.' });
  }
  for (const t of trades) {
    if (t.plannedTargetTicks !== null && (t.plannedTargetTicks < 15 || t.plannedTargetTicks > 50)) {
      notes.push({ level: 'info', text: `Trade ${t.id}: target ${t.plannedTargetTicks} ticks is outside the 15–50 tick playbook window.` });
    }
    if (t.plannedStopTicks !== null && t.plannedTargetTicks !== null && t.plannedTargetTicks < t.plannedStopTicks) {
      notes.push({ level: 'info', text: `Trade ${t.id}: target (${t.plannedTargetTicks}t) smaller than stop (${t.plannedStopTicks}t) — reward:risk under 1.` });
    }
  }
  const untagged = trades.filter((t) => t.regimeTag === null);
  if (untagged.length) notes.push({ level: 'warn', text: `${untagged.length} trade(s) entered without classifying the regime first (Method 4).` });
  if (guardrailHit) notes.push({ level: 'warn', text: 'Daily max loss guardrail fired. Stop for the day — that rule is what keeps accounts alive.' });
  if (trades.length > 0 && !guardrailHit && noBracket.length === 0 && newsTrades.length === 0) {
    notes.push({ level: 'good', text: 'Every trade had a bracket and avoided the news spike. Solid process.' });
  }
  return notes;
}

/** Map the user's regime tag to the ground-truth label for feedback. */
export function regimeMatches(tag: string | null, label: RegimeLabel): boolean | null {
  if (!tag) return null;
  const map: Record<RegimeLabel, string[]> = {
    trend: ['Trending'],
    range: ['Balanced Range'],
    breakout_reversal: ['Balanced Range', 'Volatile / News'],
    chop: ['Choppy — Sit Out'],
  };
  return map[label].includes(tag);
}
