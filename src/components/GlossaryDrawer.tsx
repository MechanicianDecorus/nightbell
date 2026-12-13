import { useEffect, useMemo, useRef, useState } from 'react';
import { GLOSSARY, QUICK_GUIDE } from '../content/glossary';
import { REGIME_TAGS, SETUP_TAGS } from '../content/setups';

export function GlossaryDrawer({ focusId, onClose }: { focusId: string | null; onClose: () => void }) {
  const [q, setQ] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusId) return;
    const el = listRef.current?.querySelector(`[data-term="${focusId}"]`);
    el?.scrollIntoView({ block: 'center' });
  }, [focusId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? GLOSSARY.filter((g) => `${g.term} ${g.plain} ${g.body}`.toLowerCase().includes(s)) : GLOSSARY;
  }, [q]);
  const cats = [...new Set(items.map((g) => g.category))];
  return (
    <aside className="drawer left" role="dialog" aria-label="Beginner glossary and quick guide">
      <div className="drawer-head">
        <h2>Beginner Glossary &amp; Quick Guide</h2>
        <button type="button" className="btn ghost" onClick={onClose} aria-label="Close glossary">
          ✕
        </button>
      </div>
      <div className="drawer-body" ref={listRef}>
        {!q && (
          <>
            <h3>How to use a session</h3>
            <ol className="guide">
              {QUICK_GUIDE.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ol>
            <h3>Market regimes</h3>
            <dl className="glossary">
              {REGIME_TAGS.map((r) => (
                <div key={r.id}>
                  <dt>{r.id} <span className="plain">— {r.short}</span></dt>
                  <dd>{r.description}</dd>
                </div>
              ))}
            </dl>
            <h3>Playbook setups</h3>
            <dl className="glossary">
              {SETUP_TAGS.map((r) => (
                <div key={r.id}>
                  <dt>{r.id} <span className="plain">— {r.short}</span></dt>
                  <dd>{r.description}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        <input className="search" placeholder="Search terms (e.g. POC, stop, CVD)…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search glossary" />
        {cats.map((c) => (
          <div key={c}>
            <h3>{c}</h3>
            <dl className="glossary">
              {items
                .filter((g) => g.category === c)
                .map((g) => (
                  <div key={g.id} data-term={g.id} className={focusId === g.id ? 'focus' : ''}>
                    <dt>
                      {g.term} <span className="plain">— {g.plain}</span>
                    </dt>
                    <dd>{g.body}</dd>
                  </div>
                ))}
            </dl>
          </div>
        ))}
      </div>
    </aside>
  );
}
