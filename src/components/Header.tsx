import { TZ_HOBART, TZ_NY } from '../lib/instrument';
import { fmtDayDate, fmtHMS, sessionPhase, tzAbbrev, type SessionAnchors } from '../lib/time';

interface Props {
  ts: number | null;
  anchors: SessionAnchors | null;
  title: string;
  blind: boolean;
  onGlossary: () => void;
  onJournal: () => void;
  onSettings: () => void;
}

/** Bar ts is the bar OPEN; the replay clock shows the bar CLOSE (open + 60s). */
export function Header({ ts, anchors, title, blind, onGlossary, onJournal, onSettings }: Props) {
  const clockTs = ts !== null ? ts + 60 : null;
  const phase = ts !== null && anchors ? sessionPhase(ts, anchors) : null;
  return (
    <header className="app-header">
      <div className="brand">
        <span className="brand-mark" aria-hidden>
          ◐
        </span>
        <span className="brand-name">NightBell</span>
        <span className="brand-sub">MGC Replay Workspace</span>
      </div>
      <div className="session-title" title={title}>
        {title}
      </div>
      <div className="clocks" aria-live="off">
        <Clock label="New York" ts={clockTs} tz={TZ_NY} blind={blind} />
        <Clock label="Hobart" ts={clockTs} tz={TZ_HOBART} blind={blind} />
        {phase && <span className={`phase phase-${phase.replace(/[^a-z]/gi, '').toLowerCase()}`}>{phase}</span>}
      </div>
      <nav className="header-actions">
        <button type="button" className="btn ghost" onClick={onGlossary}>
          Glossary / Guide
        </button>
        <button type="button" className="btn ghost" onClick={onJournal}>
          Journal
        </button>
        <button type="button" className="btn ghost" onClick={onSettings}>
          Settings
        </button>
      </nav>
    </header>
  );
}

function Clock({ label, ts, tz, blind }: { label: string; ts: number | null; tz: string; blind: boolean }) {
  return (
    <div className="clock">
      <span className="clock-label">{label}</span>
      <span className="clock-time">{ts !== null ? fmtHMS(ts, tz) : '--:--:--'}</span>
      <span className="clock-tz">
        {ts !== null ? tzAbbrev(ts, tz) : ''}
        {ts !== null && !blind ? ` · ${fmtDayDate(ts, tz)}` : ''}
      </span>
    </div>
  );
}
