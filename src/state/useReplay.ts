import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Checkpoint } from '../types/session';
import type { RegimeTag } from '../types/trading';
import type { LoadedSession } from '../lib/sessionLoader';
import { buildContext, marketSnapshot, type SessionContext } from '../lib/indicators/context';
import { SimEngine } from '../lib/sim/engine';
import { computeStats } from '../lib/sim/analytics';
import { upsertRecord, type AppSettings, type CheckpointAnswer, type SessionRecord } from '../lib/storage';

export const SPEEDS = [1, 2, 5, 10, 20] as const;
export type Speed = (typeof SPEEDS)[number];

export interface RegimeChange {
  ts: number;
  tag: RegimeTag;
}

/**
 * Replay state machine. Owns the cursor, playback timer, the simulation engine and
 * the checkpoint hook. The engine is mutable; `version` bumps force a re-render.
 */
export function useReplay(loaded: LoadedSession | null, settings: AppSettings, blind: boolean) {
  const ctx: SessionContext | null = useMemo(() => (loaded ? buildContext(loaded.session) : null), [loaded]);
  const engineRef = useRef<SimEngine | null>(null);
  const cursorRef = useRef(0);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(5);
  const [version, setVersion] = useState(0);
  const [activeCheckpoint, setActiveCheckpoint] = useState<Checkpoint | null>(null);
  const firedRef = useRef<Set<string>>(new Set());
  const [answers, setAnswers] = useState<CheckpointAnswer[]>([]);
  const [regime, setRegimeState] = useState<RegimeTag | null>(null);
  const [regimeHistory, setRegimeHistory] = useState<RegimeChange[]>([]);
  const [finished, setFinished] = useState(false);
  const [record, setRecord] = useState<SessionRecord | null>(null);
  const recordIdRef = useRef('');
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const reset = useCallback(() => {
    if (!ctx) {
      engineRef.current = null;
      return;
    }
    const engine = new SimEngine({
      bars: ctx.session.bars,
      settings: settingsRef.current,
      sessionId: ctx.session.session_id,
      snapshotFn: (i, price) => marketSnapshot(ctx, i, price),
    });
    engine.onBar(0);
    engineRef.current = engine;
    cursorRef.current = 0;
    firedRef.current = new Set();
    recordIdRef.current = `${ctx.session.session_id}-${Date.now()}`;
    setCursor(0);
    setPlaying(false);
    setActiveCheckpoint(null);
    setAnswers([]);
    setRegimeState(null);
    setRegimeHistory([]);
    setFinished(false);
    setRecord(null);
    bump();
  }, [ctx, bump]);

  useEffect(() => {
    reset();
  }, [reset]);

  useEffect(() => {
    engineRef.current?.updateSettings(settings);
  }, [settings]);

  const saveRecord = useCallback(
    (completed: boolean, ans: CheckpointAnswer[], hist: RegimeChange[]) => {
      const engine = engineRef.current;
      if (!ctx || !engine) return;
      const s = ctx.session;
      const rec: SessionRecord = {
        recordId: recordIdRef.current,
        sessionId: s.session_id,
        symbol: s.symbol,
        displayDateEt: s.display_date_et,
        regimeLabel: s.regime_label,
        blind,
        savedAt: new Date().toISOString(),
        userRegimeTags: hist.map((h) => h.tag),
        trades: [...engine.trades],
        checkpointAnswers: ans,
        stats: computeStats(engine.trades, settingsRef.current.tickValue),
        guardrailHit: engine.guardrailLocked,
        completed,
      };
      upsertRecord(rec);
      setRecord(rec);
    },
    [ctx, blind],
  );

  // keep latest answer/regime arrays accessible from callbacks without stale closures
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const histRef = useRef(regimeHistory);
  histRef.current = regimeHistory;

  const finish = useCallback(
    (completed: boolean) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.endSession();
      setPlaying(false);
      setFinished(true);
      saveRecord(completed, answersRef.current, histRef.current);
      bump();
    },
    [saveRecord, bump],
  );

  /**
   * Advance bar by bar up to `target`, stopping early on a checkpoint,
   * a guardrail trip, or the end of the session. Returns the index reached.
   */
  const advanceTo = useCallback(
    (target: number): number => {
      const engine = engineRef.current;
      if (!ctx || !engine || finished) return cursorRef.current;
      const bars = ctx.session.bars;
      const last = bars.length - 1;
      const goal = Math.min(target, last);
      let i = cursorRef.current;
      let stop = false;
      while (i < goal && !stop) {
        i += 1;
        const wasLocked = engine.guardrailLocked;
        engine.onBar(i);
        if (!wasLocked && engine.guardrailLocked) stop = true;
        const cp = (ctx.session.checkpoints ?? []).find((c) => !firedRef.current.has(c.id) && bars[i].ts >= c.trigger_ts);
        if (cp) {
          firedRef.current.add(cp.id);
          setActiveCheckpoint(cp);
          if (cp.lock_trading_until_answered) engine.setCheckpointLock(true);
          stop = true;
        }
      }
      cursorRef.current = i;
      setCursor(i);
      if (stop) setPlaying(false);
      bump();
      if (i >= last) finish(true);
      return i;
    },
    [ctx, finished, bump, finish],
  );

  const step = useCallback((n: number) => advanceTo(cursorRef.current + n), [advanceTo]);

  const jumpToPreComex = useCallback(() => {
    if (!ctx) return;
    if (cursorRef.current < ctx.preComexIndex) advanceTo(ctx.preComexIndex);
  }, [ctx, advanceTo]);

  // playback timer
  useEffect(() => {
    if (!playing || activeCheckpoint || finished) return;
    const id = window.setInterval(() => step(1), 1000 / speed);
    return () => window.clearInterval(id);
  }, [playing, speed, step, activeCheckpoint, finished]);

  const answerCheckpoint = useCallback(
    (cp: Checkpoint, selected: number | null, note: string) => {
      const engine = engineRef.current;
      const ans: CheckpointAnswer = {
        checkpointId: cp.id,
        title: cp.title,
        selectedOption: selected,
        selectedText: selected !== null && cp.options ? cp.options[selected] ?? null : null,
        correct: selected !== null && cp.correct_option !== undefined ? selected === cp.correct_option : null,
        note,
        replayTs: ctx ? ctx.session.bars[cursorRef.current].ts : 0,
      };
      setAnswers((a) => [...a.filter((x) => x.checkpointId !== cp.id), ans]);
      engine?.setCheckpointLock(false);
      bump();
      return ans;
    },
    [ctx, bump],
  );

  const dismissCheckpoint = useCallback(() => setActiveCheckpoint(null), []);

  const setRegime = useCallback(
    (tag: RegimeTag) => {
      setRegimeState(tag);
      if (ctx) {
        const ts = ctx.session.bars[cursorRef.current].ts;
        setRegimeHistory((h) => (h.length && h[h.length - 1].tag === tag ? h : [...h, { ts, tag }]));
      }
    },
    [ctx],
  );

  return {
    ctx,
    engine: engineRef.current,
    version,
    cursor,
    playing,
    setPlaying,
    speed,
    setSpeed,
    step,
    advanceTo,
    jumpToPreComex,
    reset,
    finish,
    finished,
    record,
    activeCheckpoint,
    answerCheckpoint,
    dismissCheckpoint,
    answers,
    regime,
    setRegime,
    regimeHistory,
    bump,
  };
}

export type ReplayApi = ReturnType<typeof useReplay>;
