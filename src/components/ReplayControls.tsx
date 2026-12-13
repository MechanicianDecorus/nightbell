import { SPEEDS, type ReplayApi, type Speed } from '../state/useReplay';

export function ReplayControls({ r }: { r: ReplayApi }) {
  const ctx = r.ctx;
  if (!ctx) return null;
  const total = ctx.session.bars.length;
  const beforePre = r.cursor < ctx.preComexIndex;
  const disabled = r.finished || !!r.activeCheckpoint;
  return (
    <div className="replay-controls" role="toolbar" aria-label="Replay controls">
      <button
        type="button"
        className="btn primary"
        onClick={() => r.setPlaying(!r.playing)}
        disabled={disabled}
        aria-pressed={r.playing}
      >
        {r.playing ? '❚❚ Pause' : '▶ Play'}
      </button>
      <button type="button" className="btn" onClick={() => r.step(1)} disabled={disabled || r.playing}>
        Step +1 bar
      </button>
      <button type="button" className="btn" onClick={() => r.step(5)} disabled={disabled || r.playing}>
        Step +5 bars
      </button>
      <label className="speed">
        Speed
        <select value={r.speed} onChange={(e) => r.setSpeed(Number(e.target.value) as Speed)}>
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s}x ({s} bar{s > 1 ? 's' : ''}/s)
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className={`btn ${beforePre ? 'accent' : ''}`}
        onClick={r.jumpToPreComex}
        disabled={disabled || !beforePre}
        title="Fast-forwards through the overnight session. VWAP, ONH/ONL, CVD and the overnight profile are computed from every bar."
      >
        ⏩ Jump to Pre-COMEX (08:00 ET)
      </button>
      <div className="progress" aria-label="Replay progress">
        <div className="progress-bar" style={{ width: `${((r.cursor + 1) / total) * 100}%` }} />
        <span>
          Bar {r.cursor + 1} / {total}
        </span>
      </div>
      <button type="button" className="btn ghost" onClick={() => r.finish(false)} disabled={r.finished}>
        End &amp; Debrief
      </button>
      <button
        type="button"
        className="btn ghost"
        onClick={() => {
          if (window.confirm('Restart this session from 18:00 ET? Current trades will be discarded (finished sessions are already in the journal).')) r.reset();
        }}
      >
        Restart
      </button>
    </div>
  );
}
