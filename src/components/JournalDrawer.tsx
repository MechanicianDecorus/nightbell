import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { REGIME_LABEL_TEXT } from '../content/setups';
import { TZ_HOBART, TZ_NY } from '../lib/instrument';
import { computeStats, disciplineNotes, type SessionStats } from '../lib/sim/analytics';
import { buildDebrief, copyText, downloadText } from '../lib/sim/debrief';
import { loadJournal, resetAllStorage, saveJournal, type AppSettings, type CheckpointAnswer, type SessionRecord } from '../lib/storage';
import { fmtHM, tzAbbrev } from '../lib/time';
import { fmtPrice, fmtUsd } from '../lib/ticks';
import type { SessionFile } from '../types/session';
import type { Trade } from '../types/trading';
import { Term } from './Term';

interface Props {
  session: SessionFile | null;
  trades: Trade[];
  answers: CheckpointAnswer[];
  settings: AppSettings;
  userRegimeTags: string[];
  guardrailHit: boolean;
  blind: boolean;
  finished: boolean;
  newsTs: number;
  replayTs: number;
  onClose: () => void;
}

export function StatsGrid({ s }: { s: SessionStats }) {
  const pf = s.profitFactor === null ? '—' : s.profitFactor === Infinity ? '∞' : s.profitFactor.toFixed(2);
  return (
    <div className="stats-grid">
      <Stat label="Trades" value={String(s.tradeCount)} />
      <Stat label="Win rate" value={s.winRate === null ? '—' : `${Math.round(s.winRate * 100)}%`} />
      <Stat label={<Term id="pf">Profit factor</Term>} value={pf} />
      <Stat label="Net P&L" value={fmtUsd(s.netPnl, true)} tone={s.netPnl} />
      <Stat label={<Term id="expectancy">Expectancy</Term>} value={s.expectancyUsd === null ? '—' : `${fmtUsd(s.expectancyUsd, true)} · ${s.expectancyTicks}t`} tone={s.expectancyUsd ?? 0} />
      <Stat label={<Term id="drawdown">Max drawdown</Term>} value={fmtUsd(s.maxDrawdown)} />
      <Stat label="Fees" value={fmtUsd(s.totalFees)} />
      <Stat label={<><Term id="mae">MAE</Term>/<Term id="mfe">MFE</Term> avg</>} value={s.avgMaeTicks === null ? '—' : `${s.avgMaeTicks}t / ${s.avgMfeTicks}t`} />
    </div>
  );
}

function Stat({ label, value, tone }: { label: ReactNode; value: string; tone?: number }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${tone === undefined ? '' : tone > 0 ? 'pos' : tone < 0 ? 'neg' : ''}`}>{value}</span>
    </div>
  );
}

const t2 = (ts: number) => `${fmtHM(ts + 60, TZ_NY)} ${tzAbbrev(ts, TZ_NY)} · ${fmtHM(ts + 60, TZ_HOBART)} ${tzAbbrev(ts, TZ_HOBART)}`;

export function JournalDrawer(p: Props) {
  const [history, setHistory] = useState<SessionRecord[]>(() => loadJournal());
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    setHistory(loadJournal());
  }, [p.finished]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && p.onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [p]);

  const stats = useMemo(() => computeStats(p.trades, p.settings.tickValue), [p.trades, p.settings.tickValue]);
  const reveal = !p.blind || p.finished;
  const notes = p.session && p.finished ? disciplineNotes({ regimeLabel: p.session.regime_label, trades: p.trades, newsTs: p.newsTs, guardrailHit: p.guardrailHit }) : [];

  const debrief = () =>
    p.session
      ? buildDebrief({
          session: p.session,
          trades: p.trades,
          answers: p.answers,
          settings: p.settings,
          userRegimeTags: p.userRegimeTags,
          guardrailHit: p.guardrailHit,
          blind: p.blind,
          newsTs: p.newsTs,
          replayEndTs: p.replayTs + 60,
          completed: p.finished,
        })
      : '';

  return (
    <aside className="drawer right wide" role="dialog" aria-label="Trade journal">
      <div className="drawer-head">
        <h2>Trade Journal &amp; Analytics</h2>
        <button type="button" className="btn ghost" onClick={p.onClose} aria-label="Close journal">
          ✕
        </button>
      </div>
      <div className="drawer-body">
        {p.session && (
          <>
            <h3>
              This session {reveal ? `· ${p.session.symbol} · ${p.session.display_date_et}` : '· (blind)'}
              {p.finished && <span className="badge">{REGIME_LABEL_TEXT[p.session.regime_label]}</span>}
            </h3>
            {!p.finished && p.blind && <p className="muted small">Day type and date are revealed when the session ends (or press “End &amp; Debrief”).</p>}
            <StatsGrid s={stats} />
            {notes.length > 0 && (
              <ul className="notes">
                {notes.map((n) => (
                  <li key={n.text} className={`note-${n.level}`}>
                    {n.text}
                  </li>
                ))}
              </ul>
            )}
            <div className="btn-row">
              <button
                type="button"
                className="btn primary"
                onClick={async () => {
                  if (!p.finished && !window.confirm('The session is still running and Blind Mode details (date, day type) will be included in the debrief. Copy anyway?')) return;
                  const ok = await copyText(debrief());
                  setCopied(ok ? 'Debrief copied — paste it into Claude for coaching.' : 'Clipboard blocked — use Download instead.');
                }}
              >
                Copy AI Debrief Summary
              </button>
              <button type="button" className="btn" onClick={() => downloadText(`nightbell-debrief-${p.session!.session_id}.md`, debrief(), 'text/markdown')}>
                Download .md
              </button>
            </div>
            {copied && <p className="ok small">{copied}</p>}
            <TradesTable trades={p.trades} />
          </>
        )}

        <h3>Session history (this browser)</h3>
        {history.length === 0 ? (
          <p className="muted small">Finished sessions are saved here automatically (localStorage).</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Saved</th>
                <th>Session</th>
                <th>Day type</th>
                <th>Trades</th>
                <th>Win%</th>
                <th>Net</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {history.map((r) => (
                <tr key={r.recordId}>
                  <td>{new Date(r.savedAt).toLocaleString('en-AU', { dateStyle: 'short', timeStyle: 'short' })}</td>
                  <td>{r.sessionId}</td>
                  <td>{REGIME_LABEL_TEXT[r.regimeLabel]}</td>
                  <td>{r.stats.tradeCount}</td>
                  <td>{r.stats.winRate === null ? '—' : `${Math.round(r.stats.winRate * 100)}%`}</td>
                  <td className={r.stats.netPnl >= 0 ? 'pos' : 'neg'}>{fmtUsd(r.stats.netPnl, true)}</td>
                  <td>
                    {r.regimeLabel === 'chop' && r.stats.tradeCount === 0 ? '✅ sat out chop' : ''}
                    {r.guardrailHit ? '⛔ max loss' : ''}
                    {!r.completed ? ' (ended early)' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="btn-row">
          <button type="button" className="btn small" onClick={() => downloadText('nightbell-journal.json', JSON.stringify(loadJournal(), null, 2))} disabled={!history.length}>
            Export journal JSON
          </button>
          <button
            type="button"
            className="btn small danger"
            onClick={() => {
              if (window.confirm('Delete ALL saved sessions and settings from this browser? This cannot be undone.')) {
                resetAllStorage();
                saveJournal([]);
                setHistory([]);
              }
            }}
          >
            Reset all saved data
          </button>
        </div>
      </div>
    </aside>
  );
}

function TradesTable({ trades }: { trades: Trade[] }) {
  if (!trades.length) return <p className="muted small">No trades yet. Sitting out is a valid decision.</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>#</th>
            <th>Dir</th>
            <th>Setup / Regime</th>
            <th>Entry (ET · Hobart)</th>
            <th>Exit</th>
            <th>Ticks</th>
            <th>Net</th>
            <th>MAE/MFE</th>
            <th>Exit via</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((t, i) => (
            <tr key={t.id}>
              <td>{i + 1}</td>
              <td className={t.direction === 'long' ? 'pos' : 'neg'}>{t.direction.toUpperCase()} {t.qty}</td>
              <td>
                {t.setupTag}
                <br />
                <small className="muted">{t.regimeTag ?? '—'}</small>
              </td>
              <td>
                {fmtPrice(t.entryPrice)}
                <br />
                <small className="muted">{t2(t.entryTs)}</small>
              </td>
              <td>
                {fmtPrice(t.exitPrice)}
                <br />
                <small className="muted">{t2(t.exitTs)}</small>
              </td>
              <td className={t.pnlTicks >= 0 ? 'pos' : 'neg'}>{t.pnlTicks >= 0 ? '+' : ''}{t.pnlTicks}</td>
              <td className={t.netPnl >= 0 ? 'pos' : 'neg'}>
                {fmtUsd(t.netPnl, true)}
                <br />
                <small className="muted">fee {fmtUsd(t.fees)}</small>
              </td>
              <td>
                {t.maeTicks}t / {t.mfeTicks}t
              </td>
              <td>{t.exitReason.replace('_', ' ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
