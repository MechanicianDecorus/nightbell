import { createContext, useContext, type ReactNode } from 'react';
import { glossary } from '../content/glossary';

export const GlossaryContext = createContext<(id?: string) => void>(() => {});

/**
 * A platform term with a plain-English descriptor and a "?" tooltip.
 * Clicking the "?" opens the glossary drawer at that entry.
 */
export function Term({ id, children, plain = false }: { id: string; children?: ReactNode; plain?: boolean }) {
  const open = useContext(GlossaryContext);
  const g = glossary(id);
  if (!g) return <>{children}</>;
  return (
    <span className="term">
      {children ?? g.term}
      {plain && <span className="term-plain"> ({g.plain})</span>}
      <button
        type="button"
        className="term-q"
        aria-label={`What is ${g.term}?`}
        onClick={(e) => {
          e.stopPropagation();
          open(id);
        }}
      >
        ?
        <span className="term-tip" role="tooltip">
          <strong>
            {g.term} — {g.plain}
          </strong>
          <span>{g.body}</span>
        </span>
      </button>
    </span>
  );
}
