import { REGIME_TAGS } from '../content/setups';
import type { RegimeTag } from '../types/trading';
import { Term } from './Term';

export function RegimeSelector({ value, onChange }: { value: RegimeTag | null; onChange: (t: RegimeTag) => void }) {
  return (
    <section className="panel">
      <h2>
        1 · Classify the <Term id="regime">Market Regime</Term>
      </h2>
      <p className="muted small">Decide what kind of market this is BEFORE looking for a trade. Every trade is tagged with it.</p>
      <div className="regime-grid" role="radiogroup" aria-label="Market regime">
        {REGIME_TAGS.map((r) => (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={value === r.id}
            className={`regime-btn ${value === r.id ? 'active' : ''} regime-${r.id.split(' ')[0].toLowerCase()}`}
            onClick={() => onChange(r.id)}
            title={r.description}
          >
            <strong>{r.id}</strong>
            <small>{r.short}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
