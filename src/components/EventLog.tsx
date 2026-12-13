import type { EngineEvent } from '../types/trading';
import { fmtHM } from '../lib/time';
import { TZ_NY } from '../lib/instrument';

export function EventLog({ events }: { events: EngineEvent[] }) {
  const recent = events.slice(-8).reverse();
  return (
    <section className="panel">
      <h2>Activity</h2>
      {recent.length === 0 ? (
        <p className="muted small">Fills, cancels and guardrail events appear here.</p>
      ) : (
        <ul className="events">
          {recent.map((e) => (
            <li key={e.id} className={`ev-${e.kind}`}>
              <time>{fmtHM(e.ts + 60, TZ_NY)}</time> {e.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
