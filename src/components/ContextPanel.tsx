import type { SessionContext } from '../lib/indicators/context';
import { developingProfiles } from '../lib/indicators/context';
import { levelsAt } from '../lib/indicators/levels';
import { bandZone } from '../lib/indicators/vwap';
import { fmtPrice, priceToTicks } from '../lib/ticks';
import { Term } from './Term';

function dist(price: number, level: number | null | undefined, tick: number): string {
  if (level === null || level === undefined) return '';
  const d = priceToTicks(price, tick) - priceToTicks(level, tick);
  return `${d >= 0 ? '+' : ''}${d}t`;
}

/** Live, plain-English market context at the replay cursor (no look-ahead). */
export function ContextPanel({ ctx, cursor }: { ctx: SessionContext; cursor: number }) {
  const bars = ctx.session.bars;
  const b = bars[cursor];
  const px = b.close;
  const t = ctx.tickSize;
  const v = ctx.vwap[cursor];
  const av = ctx.avwap[cursor];
  const lv = levelsAt(bars, ctx.anchors, cursor);
  const prof = developingProfiles(ctx, cursor);
  const dev = prof.comex ?? prof.overnight;
  const pd = ctx.session.prior_day;
  const cvd = ctx.cvd[cursor];
  const cvd10 = cursor >= 10 ? cvd - ctx.cvd[cursor - 10] : cvd;
  const vwapSlope = cursor >= 30 && v && ctx.vwap[cursor - 30] ? priceToTicks(v.vwap - ctx.vwap[cursor - 30]!.vwap, t) : null;
  const zone = v ? bandZone(px, v, t) : null;
  const vsValue = px > pd.vah ? 'above prior value (VAH)' : px < pd.val ? 'below prior value (VAL)' : 'inside prior value';

  return (
    <section className="panel context">
      <h2>Market Context</h2>
      <div className="kv big">
        <span>Last</span>
        <strong>{fmtPrice(px)}</strong>
      </div>
      <div className="kv">
        <span><Term id="vwap">VWAP</Term></span>
        <span>{v ? `${fmtPrice(round1(v.vwap))} (${dist(px, round1(v.vwap), t)})` : '—'}</span>
      </div>
      <div className="hint">{zone ? `Price is ${zone}` : ''}{vwapSlope !== null ? ` · VWAP ${Math.abs(vwapSlope) <= 3 ? 'flat' : vwapSlope > 0 ? 'rising' : 'falling'} (${vwapSlope >= 0 ? '+' : ''}${vwapSlope}t / 30 bars)` : ''}</div>
      <div className="kv">
        <span><Term id="sigma">±1σ / ±2σ</Term></span>
        <span>{v ? `${fmtPrice(round1(v.lower1))}–${fmtPrice(round1(v.upper1))} / ${fmtPrice(round1(v.lower2))}–${fmtPrice(round1(v.upper2))}` : '—'}</span>
      </div>
      <div className="kv">
        <span><Term id="avwap">AVWAP 08:20</Term></span>
        <span>{av ? `${fmtPrice(round1(av.vwap))} (${dist(px, round1(av.vwap), t)})` : 'from 08:20 ET'}</span>
      </div>
      <div className="kv">
        <span><Term id="onh">ONH</Term> / <Term id="onl">ONL</Term></span>
        <span>
          {lv.overnight ? `${fmtPrice(lv.overnight.high)} / ${fmtPrice(lv.overnight.low)}` : '—'}
          {lv.overnight && !lv.overnightComplete ? ' (developing)' : ''}
        </span>
      </div>
      <div className="kv">
        <span><Term id="orb">ORB 5m / 15m</Term></span>
        <span>
          {lv.orb5 ? `${fmtPrice(lv.orb5.low)}–${fmtPrice(lv.orb5.high)}` : '08:25'} / {lv.orb15 ? `${fmtPrice(lv.orb15.low)}–${fmtPrice(lv.orb15.high)}` : '08:35'}
        </span>
      </div>
      <div className="kv">
        <span><Term id="poc">POC</Term> {prof.comex ? 'RTH' : 'ON'} (dev.)</span>
        <span>{dev ? `${fmtPrice(dev.poc)} · VA ${fmtPrice(dev.val)}–${fmtPrice(dev.vah)}` : '—'}</span>
      </div>
      <div className="kv">
        <span>Prior <Term id="valuearea">value</Term></span>
        <span>
          POC {fmtPrice(pd.poc)} · {fmtPrice(pd.val)}–{fmtPrice(pd.vah)}
        </span>
      </div>
      <div className="hint">Price is {vsValue}.</div>
      <div className="kv">
        <span><Term id="cvd">CVD</Term></span>
        <span className={cvd10 >= 0 ? 'pos' : 'neg'}>
          {Math.round(cvd).toLocaleString()} ({cvd10 >= 0 ? '+' : ''}{Math.round(cvd10).toLocaleString()} / 10 bars)
        </span>
      </div>
    </section>
  );
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
