import { useRef, useState } from 'react';
import type { ManifestEntry } from '../types/session';
import type { LoadedSession } from '../lib/sessionLoader';
import { Term } from './Term';

interface Props {
  manifest: ManifestEntry[];
  selectedFile: string | null;
  onSelectBundled: (file: string) => void;
  onLocalFile: (file: File) => void;
  loaded: LoadedSession | null;
  loading: boolean;
  error: string | null;
  blind: boolean;
  setBlind: (b: boolean) => void;
  finished: boolean;
}

export function SessionPanel(p: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  return (
    <section className="panel">
      <h2>Session</h2>
      <label className="field">
        <span>Bundled sessions</span>
        <select
          value={p.loaded?.source === 'local' ? '' : p.selectedFile ?? ''}
          onChange={(e) => e.target.value && p.onSelectBundled(e.target.value)}
        >
          <option value="" disabled>
            {p.loaded?.source === 'local' ? 'Local file loaded' : 'Choose…'}
          </option>
          {p.manifest.map((m) => (
            <option key={m.file} value={m.file}>
              {m.title}
            </option>
          ))}
        </select>
      </label>
      <div
        className={`dropzone ${drag ? 'drag' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files?.[0];
          if (f) p.onLocalFile(f);
        }}
      >
        <button type="button" className="btn small" onClick={() => inputRef.current?.click()}>
          Load Local Session JSON
        </button>
        <span className="muted">or drop a file here · stays in your browser</span>
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) p.onLocalFile(f);
            e.target.value = '';
          }}
        />
      </div>
      <label className="toggle">
        <input type="checkbox" checked={p.blind} onChange={(e) => p.setBlind(e.target.checked)} />
        <span>
          <Term id="blind">Blind Mode</Term>
          <small className="muted"> hides date, contract &amp; day type until the end</small>
        </span>
      </label>
      {p.loading && <p className="muted">Loading…</p>}
      {p.error && <p className="error">{p.error}</p>}
      {p.loaded && p.loaded.warnings.length > 0 && (
        <details className="warnings">
          <summary>{p.loaded.warnings.length} data note(s)</summary>
          <ul>
            {p.loaded.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}
      {p.loaded && (!p.blind || p.finished) && (
        <p className="muted small">
          {p.loaded.session.symbol} · {p.loaded.session.display_date_et} · {p.loaded.session.bars.length} bars
        </p>
      )}
    </section>
  );
}
