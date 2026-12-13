import type { SessionFile } from '../../types/session';
import type { Trade } from '../../types/trading';
import { REGIME_LABEL_TEXT } from '../../content/setups';
import { TZ_HOBART, TZ_NY } from '../instrument';
import type { CheckpointAnswer, AppSettings } from '../storage';
import { fmtHM, tzAbbrev } from '../time';
import { fmtPrice, fmtUsd } from '../ticks';
import { computeStats, disciplineNotes, regimeMatches, type SessionStats } from './analytics';

export interface DebriefInput {
  session: SessionFile;
  trades: Trade[];
  answers: CheckpointAnswer[];
  settings: AppSettings;
  userRegimeTags: string[];
  guardrailHit: boolean;
  blind: boolean;
  newsTs: number;
  replayEndTs: number;
  completed: boolean;
}

/** Bar timestamps are bar OPEN times; fills happen at the bar close, so show open + 60s (matches the header clock). */
const t2 = (barTs: number) => {
  const ts = barTs + 60;
  return `${fmtHM(ts, TZ_NY)} ${tzAbbrev(ts, TZ_NY)} / ${fmtHM(ts, TZ_HOBART)} ${tzAbbrev(ts, TZ_HOBART)}`;
};

function pf(s: SessionStats): string {
  if (s.profitFactor === null) return 'n/a';
  if (s.profitFactor === Infinity) return '∞ (no losers)';
  return s.profitFactor.toFixed(2);
}

/**
 * Build the "Copy AI Debrief Summary" report: human-readable Markdown followed by a
 * machine-readable JSON block, designed to be pasted into Claude for coaching.
 */
export function buildDebrief(input: DebriefInput): string {
  const { session, trades, answers, settings, guardrailHit } = input;
  const stats = computeStats(trades, settings.tickValue);
  const notes = disciplineNotes({ regimeLabel: session.regime_label, trades, newsTs: input.newsTs, guardrailHit });
  const L: string[] = [];
  L.push(`# NightBell Session Debrief — ${session.session_id}`);
  L.push('');
  L.push('I am a beginner learning to trade CME Micro Gold (MGC) futures around the COMEX open (08:20–10:30 ET, I am in Hobart, Tasmania). Please coach me on this replay session using the playbook below: what I did well, what to fix, and one concrete rule for next session.');
  L.push('');
  L.push('## Session');
  L.push(`- Symbol: ${session.symbol} | Date (ET): ${session.display_date_et} | Replayed in Blind Mode: ${input.blind ? 'yes' : 'no'}`);
  L.push(`- Actual day type (revealed): **${REGIME_LABEL_TEXT[session.regime_label]}** (\`${session.regime_label}\`)`);
  if (session.description) L.push(`- Scenario notes: ${session.description}`);
  L.push(`- Replay ${input.completed ? 'completed' : 'stopped early'} at ${t2(input.replayEndTs - 60)}`);
  L.push(`- Prior day: H ${fmtPrice(session.prior_day.high)} / L ${fmtPrice(session.prior_day.low)} / C ${fmtPrice(session.prior_day.close)} | POC ${fmtPrice(session.prior_day.poc)} | VAH ${fmtPrice(session.prior_day.vah)} | VAL ${fmtPrice(session.prior_day.val)}`);
  L.push(`- My regime classifications during the session: ${input.userRegimeTags.length ? input.userRegimeTags.join(' → ') : 'none recorded'}`);
  L.push('');
  L.push('## Risk settings');
  L.push(`- Account $${settings.startingEquity.toFixed(0)} | Daily max loss $${settings.dailyMaxLoss.toFixed(2)} | Fee $${settings.roundTurnFee.toFixed(2)}/contract RT | Slippage ${settings.marketSlippageTicks}t market, ${settings.stopSlippageTicks}t stops | Default bracket SL ${settings.defaultStopTicks}t / TP ${settings.defaultTargetTicks}t`);
  L.push(`- Guardrail fired: ${guardrailHit ? 'YES' : 'no'}`);
  L.push('');
  L.push('## Results');
  L.push(`- Trades: ${stats.tradeCount} | Win rate: ${stats.winRate === null ? 'n/a' : (stats.winRate * 100).toFixed(0) + '%'} | Profit factor: ${pf(stats)}`);
  L.push(`- Net P&L: ${fmtUsd(stats.netPnl, true)} (fees ${fmtUsd(stats.totalFees)}) | Expectancy: ${stats.expectancyUsd === null ? 'n/a' : fmtUsd(stats.expectancyUsd, true) + ' / ' + stats.expectancyTicks + ' ticks per trade'} | Max drawdown: ${fmtUsd(stats.maxDrawdown)}`);
  if (stats.tradeCount) L.push(`- Avg MAE ${stats.avgMaeTicks}t | Avg MFE ${stats.avgMfeTicks}t`);
  L.push('');
  L.push('## Checkpoint answers');
  if (!answers.length) L.push('- (none)');
  for (const a of answers) {
    L.push(`- **${a.title}** @ ${t2(a.replayTs)} — answered: ${a.selectedText ?? '(free response)'}${a.correct === null ? '' : a.correct ? ' ✅' : ' ❌'}${a.note ? ` — note: "${a.note}"` : ''}`);
  }
  L.push('');
  L.push('## Trades');
L.push('_Times are bar-close times (fills are simulated at the close of the 1-minute bar)._');
  if (!trades.length) L.push('- No trades taken.');
  trades.forEach((t, i) => {
    const c = t.entryContext;
    const match = regimeMatches(t.regimeTag, session.regime_label);
    L.push(`### ${i + 1}. ${t.direction.toUpperCase()} ${t.qty} — ${t.setupTag}`);
    L.push(`- Regime tag: ${t.regimeTag ?? '(none)'}${match === null ? '' : match ? ' (matches actual day type)' : ' (does NOT match actual day type)'}`);
    L.push(`- Entry ${fmtPrice(t.entryPrice)} (${t.entryOrderType}) @ ${t2(t.entryTs)} → Exit ${fmtPrice(t.exitPrice)} @ ${t2(t.exitTs)} via ${t.exitReason}`);
    L.push(`- Result: ${t.pnlTicks >= 0 ? '+' : ''}${t.pnlTicks} ticks | Gross ${fmtUsd(t.grossPnl, true)} | Fees ${fmtUsd(t.fees)} | Net ${fmtUsd(t.netPnl, true)}${t.rMultiple !== null ? ` | ${t.rMultiple}R` : ''}`);
    L.push(`- Bracket: ${t.plannedStopTicks !== null ? `SL ${t.plannedStopTicks}t / TP ${t.plannedTargetTicks}t` : 'NONE'} | MAE ${t.maeTicks}t | MFE ${t.mfeTicks}t`);
    if (c) {
      L.push(`- Context at entry: VWAP ${fmtPrice(c.vwap)} (${c.vwapDistTicks !== null ? (c.vwapDistTicks >= 0 ? '+' : '') + c.vwapDistTicks + 't, ' : ''}${c.vwapZone ?? 'n/a'}) | AVWAP ${fmtPrice(c.avwap)} | dev POC ${fmtPrice(c.devPoc)} (VAH ${fmtPrice(c.devVah)} / VAL ${fmtPrice(c.devVal)}) | prior value: ${c.vsPriorValue}`);
      L.push(`- Levels: ONH ${fmtPrice(c.onh)} / ONL ${fmtPrice(c.onl)} | ORB15 ${fmtPrice(c.orb15High)}–${fmtPrice(c.orb15Low)} | CVD ${c.cvd} (Δ10 bars ${c.cvdChange10 >= 0 ? '+' : ''}${c.cvdChange10}) | ${c.minutesFromComexOpen >= 0 ? c.minutesFromComexOpen + ' min after' : -c.minutesFromComexOpen + ' min before'} COMEX open`);
    }
  });
  L.push('');
  L.push('## Automatic discipline notes');
  if (!notes.length) L.push('- (none)');
  for (const n of notes) L.push(`- [${n.level}] ${n.text}`);
  L.push('');
  L.push('## Playbook I am practising');
  L.push('1. ORB breakout (close outside 5m/15m ORB or ONH/ONL with volume + CVD) and Failed breakout / Turtle Soup (sweep, CVD divergence, reclaim).');
  L.push('2. AMT / Volume Profile: value-area rotation to POC on balanced days; acceptance outside value = trend.');
  L.push('3. VWAP: trend pullbacks to VWAP/±1σ; ±2σ fades ONLY on flat-VWAP range days.');
  L.push('4. Regime first (Trend / Range / News / Chop); two-legged pullbacks; sit out chop.');
  L.push('5. CVD confirmation vs absorption divergence. Stand aside around 08:30 ET news. Always OCO; 15–50 tick targets; respect daily max loss.');
  L.push('');
  L.push('## Raw data (JSON)');
  L.push('```json');
  L.push(
    JSON.stringify(
      {
        session: {
          session_id: session.session_id,
          symbol: session.symbol,
          date_et: session.display_date_et,
          regime_label: session.regime_label,
          prior_day: session.prior_day,
        },
        settings: {
          startingEquity: settings.startingEquity,
          dailyMaxLoss: settings.dailyMaxLoss,
          roundTurnFee: settings.roundTurnFee,
          marketSlippageTicks: settings.marketSlippageTicks,
          stopSlippageTicks: settings.stopSlippageTicks,
        },
        stats: { ...stats, profitFactor: stats.profitFactor === Infinity ? 'inf' : stats.profitFactor },
        user_regime_tags: input.userRegimeTags,
        checkpoint_answers: answers,
        trades,
        discipline_notes: notes,
      },
      null,
      2,
    ),
  );
  L.push('```');
  return L.join('\n');
}

/** Clipboard write with a fallback for restricted browsers. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
