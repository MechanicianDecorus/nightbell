import { useCallback, useEffect, useState } from 'react';
import { ChartView, DEFAULT_TOGGLES, type IndicatorToggles } from './chart/ChartView';
import { CheckpointModal } from './components/CheckpointModal';
import { ContextPanel } from './components/ContextPanel';
import { EventLog } from './components/EventLog';
import { GlossaryDrawer } from './components/GlossaryDrawer';
import { Header } from './components/Header';
import { JournalDrawer, StatsGrid } from './components/JournalDrawer';
import { RegimeSelector } from './components/RegimeSelector';
import { ReplayControls } from './components/ReplayControls';
import { SessionPanel } from './components/SessionPanel';
import { SettingsDialog } from './components/SettingsDialog';
import { GlossaryContext, Term } from './components/Term';
import { TradingPanel } from './components/TradingPanel';
import { REGIME_LABEL_TEXT } from './content/setups';
import type { Timeframe } from './lib/aggregate';
import { computeStats } from './lib/sim/analytics';
import { fetchManifest, fetchSession, parseSessionText, type LoadedSession } from './lib/sessionLoader';
import { loadSettings, saveSettings, type AppSettings } from './lib/storage';
import { useReplay } from './state/useReplay';
import type { ManifestEntry } from './types/session';

const TOGGLE_LABELS: { key: keyof IndicatorToggles; label: string; term?: string }[] = [
  { key: 'vwap', label: 'VWAP', term: 'vwap' },
  { key: 'bands', label: '±σ bands', term: 'sigma' },
  { key: 'avwap', label: 'AVWAP 08:20', term: 'avwap' },
  { key: 'levels', label: 'ONH/ONL', term: 'onh' },
  { key: 'orb', label: 'ORB boxes', term: 'orb' },
  { key: 'priorLevels', label: 'Prior-day levels', term: 'pdh' },
  { key: 'profilePrior', label: 'Profile: prior day', term: 'profile' },
  { key: 'profileOvernight', label: 'Profile: overnight' },
  { key: 'profileComex', label: 'Profile: COMEX session' },
  { key: 'volume', label: 'Volume' },
  { key: 'timeMarkers', label: 'Time markers' },
];

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [manifest, setManifest] = useState<ManifestEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<LoadedSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blind, setBlind] = useState(settings.blindModeDefault);
  const [timeframe, setTimeframe] = useState<Timeframe>(1);
  const [toggles, setToggles] = useState<IndicatorToggles>(DEFAULT_TOGGLES);
  const [glossaryFocus, setGlossaryFocus] = useState<string | null | undefined>(undefined);
  const [journalOpen, setJournalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [clickedPrice, setClickedPrice] = useState<number | null>(null);
  const [endCardSeen, setEndCardSeen] = useState(false);

  const r = useReplay(loaded, settings, blind);
  const { ctx, engine, cursor } = r;

  const loadBundled = useCallback(async (file: string) => {
    setLoading(true);
    setError(null);
    try {
      const s = await fetchSession(file);
      setSelectedFile(file);
      setLoaded(s);
      setEndCardSeen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLocal = useCallback(async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const s = parseSessionText(await file.text(), 'local');
      setLoaded(s);
      setSelectedFile(null);
      setEndCardSeen(false);
    } catch (e) {
      setError(`${file.name}: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchManifest()
      .then((m) => {
        setManifest(m.sessions);
        if (m.sessions[0]) void loadBundled(m.sessions[0].file);
      })
      .catch((e: Error) => setError(e.message));
  }, [loadBundled]);

  // keyboard shortcuts: Space = play/pause, → = +1 bar, Shift+→ = +5 bars
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || r.activeCheckpoint || r.finished) return;
      if (e.code === 'Space') {
        e.preventDefault();
        r.setPlaying(!r.playing);
      } else if (e.key === 'ArrowRight' && !r.playing) {
        e.preventDefault();
        r.step(e.shiftKey ? 5 : 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [r]);

  const session = ctx?.session ?? null;
  const reveal = !blind || r.finished;
  const title = session
    ? reveal
      ? `${session.symbol} · ${session.display_date_et}${r.finished ? ` · ${REGIME_LABEL_TEXT[session.regime_label]}` : ''}`
      : 'Blind session · MGC (front month)'
    : 'No session loaded';

  const bar = session ? session.bars[cursor] : null;
  const disabledReason = r.finished
    ? 'Session finished — open the Journal for your debrief.'
    : r.activeCheckpoint && engine?.checkpointLocked
      ? 'Answer the checkpoint to unlock trading.'
      : null;
  const answeredActive = r.activeCheckpoint ? r.answers.find((a) => a.checkpointId === r.activeCheckpoint!.id) : undefined;

  return (
    <GlossaryContext.Provider value={(id?: string) => setGlossaryFocus(id ?? null)}>
      <div className="app">
        <Header
          ts={bar?.ts ?? null}
          anchors={ctx?.anchors ?? null}
          title={title}
          blind={!reveal}
          onGlossary={() => setGlossaryFocus(null)}
          onJournal={() => setJournalOpen(true)}
          onSettings={() => setSettingsOpen(true)}
        />
        <main className="workspace">
          <div className="chart-col">
            <div className="chart-toolbar" role="toolbar" aria-label="Chart options">
              <div className="seg" role="radiogroup" aria-label="Timeframe">
                {([1, 5] as Timeframe[]).map((tf) => (
                  <button key={tf} type="button" role="radio" aria-checked={timeframe === tf} className={timeframe === tf ? 'active' : ''} onClick={() => setTimeframe(tf)}>
                    {tf}m
                  </button>
                ))}
              </div>
              <div className="toggles">
                {TOGGLE_LABELS.map((t) => (
                  <label key={t.key} className="chip">
                    <input type="checkbox" checked={toggles[t.key]} onChange={(e) => setToggles((s) => ({ ...s, [t.key]: e.target.checked }))} />
                    {t.label}
                  </label>
                ))}
              </div>
              <span className="legend">
                <i className="lg vwap" /> <Term id="vwap">VWAP</Term> <i className="lg b1" /> ±1σ <i className="lg b2" /> ±2σ <i className="lg cvd" />{' '}
                <Term id="cvd">CVD</Term> (lower pane)
              </span>
            </div>
            <div className="chart-wrap">
              {ctx ? (
                <ChartView
                  ctx={ctx}
                  cursor={cursor}
                  timeframe={timeframe}
                  toggles={toggles}
                  axisTz={settings.axisTz}
                  orders={engine?.orders ?? []}
                  position={engine?.position ?? null}
                  fills={engine?.fills ?? []}
                  onPriceClick={setClickedPrice}
                />
              ) : (
                <div className="chart-empty">{loading ? 'Loading session…' : error ?? 'Load a session to begin.'}</div>
              )}
              {ctx && cursor < ctx.preComexIndex && !r.playing && (
                <div className="chart-hint">
                  Overnight session (Asia → London). Study the context, then press <strong>Jump to Pre-COMEX (08:00 ET)</strong> — every indicator is pre-computed from all overnight bars.
                </div>
              )}
            </div>
            <ReplayControls r={r} />
          </div>

          <aside className="sidebar">
            <SessionPanel
              manifest={manifest}
              selectedFile={selectedFile}
              onSelectBundled={(f) => void loadBundled(f)}
              onLocalFile={(f) => void loadLocal(f)}
              loaded={loaded}
              loading={loading}
              error={error}
              blind={blind}
              setBlind={setBlind}
              finished={r.finished}
            />
            {ctx && <ContextPanel ctx={ctx} cursor={cursor} />}
            {ctx && <RegimeSelector value={r.regime} onChange={r.setRegime} />}
            {ctx && engine && bar && (
              <TradingPanel
                key={`${ctx.session.session_id}-${r.record?.recordId ?? ''}`}
                engine={engine}
                settings={settings}
                regime={r.regime}
                lastPrice={bar.close}
                clickedPrice={clickedPrice}
                disabledReason={disabledReason}
                onChange={r.bump}
              />
            )}
            {engine && <EventLog events={engine.events} />}
          </aside>
        </main>

        {r.activeCheckpoint && (
          <CheckpointModal
            cp={r.activeCheckpoint}
            answered={answeredActive}
            onAnswer={(sel, note) => r.answerCheckpoint(r.activeCheckpoint!, sel, note)}
            onClose={r.dismissCheckpoint}
          />
        )}

        {r.finished && session && engine && !endCardSeen && !journalOpen && (
          <div className="modal-backdrop">
            <div className="modal end-card" role="dialog" aria-modal="true" aria-labelledby="end-title">
              <div className="cp-kicker">Session complete — revealed</div>
              <h2 id="end-title">{REGIME_LABEL_TEXT[session.regime_label]}</h2>
              <p className="muted">
                {session.symbol} · {session.display_date_et}
              </p>
              {session.description && <p>{session.description}</p>}
              {session.regime_label === 'chop' && engine.trades.length === 0 && (
                <p className="good-banner">You sat out a chop day with 0 trades. That is a disciplined WIN.</p>
              )}
              <StatsGrid s={computeStats(engine.trades, settings.tickValue)} />
              <div className="modal-actions">
                <button type="button" className="btn ghost" onClick={() => setEndCardSeen(true)}>
                  Review chart
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    setEndCardSeen(true);
                    setJournalOpen(true);
                  }}
                >
                  Open Journal &amp; AI Debrief
                </button>
              </div>
            </div>
          </div>
        )}

        {glossaryFocus !== undefined && <GlossaryDrawer focusId={glossaryFocus} onClose={() => setGlossaryFocus(undefined)} />}
        {journalOpen && (
          <JournalDrawer
            session={session}
            trades={engine?.trades ?? []}
            answers={r.answers}
            settings={settings}
            userRegimeTags={r.regimeHistory.map((h) => h.tag)}
            guardrailHit={engine?.guardrailLocked ?? false}
            blind={blind}
            finished={r.finished}
            newsTs={ctx?.anchors.usNews ?? 0}
            replayTs={bar?.ts ?? 0}
            onClose={() => setJournalOpen(false)}
          />
        )}
        {settingsOpen && (
          <SettingsDialog
            settings={settings}
            onClose={() => setSettingsOpen(false)}
            onSave={(s) => {
              setSettings(s);
              saveSettings(s);
            }}
          />
        )}
      </div>
    </GlossaryContext.Provider>
  );
}
