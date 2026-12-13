import { useEffect, useState } from 'react';
import { SETUP_TAGS } from '../content/setups';
import type { SimEngine } from '../lib/sim/engine';
import { labelRole } from '../lib/sim/engine';
import type { AppSettings } from '../lib/storage';
import { fmtPrice, fmtUsd, roundToTick, ticksToPrice } from '../lib/ticks';
import type { BracketSpec, RegimeTag, SetupTag, Side } from '../types/trading';
import { Term } from './Term';

interface Props {
  engine: SimEngine;
  settings: AppSettings;
  regime: RegimeTag | null;
  lastPrice: number;
  clickedPrice: number | null;
  disabledReason: string | null;
  onChange: () => void;
}

/** Order ticket + position/working orders + risk meter. */
export function TradingPanel({ engine, settings, regime, lastPrice, clickedPrice, disabledReason, onChange }: Props) {
  const [setup, setSetup] = useState<SetupTag>('ORB Breakout');
  const [qty, setQty] = useState(settings.defaultQty);
  const [useBracket, setUseBracket] = useState(settings.autoBracket);
  const [sl, setSl] = useState(settings.defaultStopTicks);
  const [tp, setTp] = useState(settings.defaultTargetTicks);
  // The limit/stop price follows the last price until the user edits it or clicks the chart.
  const [priceInput, setPriceInput] = useState<string | null>(null);
  const price = priceInput ?? fmtPrice(lastPrice);
  const setPrice = (v: string) => setPriceInput(v);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const t = settings.tickSize;

  useEffect(() => {
    setSl(settings.defaultStopTicks);
    setTp(settings.defaultTargetTicks);
    setUseBracket(settings.autoBracket);
    setQty(settings.defaultQty);
  }, [settings.defaultStopTicks, settings.defaultTargetTicks, settings.autoBracket, settings.defaultQty]);

  useEffect(() => {
    if (clickedPrice !== null) setPrice(fmtPrice(clickedPrice));
  }, [clickedPrice]);

  const pos = engine.position;
  const orders = engine.orders;
  const entryOrders = orders.filter((o) => o.role === 'entry');
  const bracketOrders = orders.filter((o) => o.role !== 'entry');
  const locked = engine.tradingLocked;
  const noRegime = regime === null;
  const entryBlocked = !!disabledReason || locked || !!pos || noRegime;
  const bracket: BracketSpec | null = useBracket ? { stopTicks: sl, targetTicks: tp } : null;
  const riskUsd = sl * qty * settings.tickValue + qty * settings.roundTurnFee;
  const rr = sl > 0 ? tp / sl : 0;

  const result = (r: { ok: boolean; message: string }) => {
    setMsg({ ok: r.ok, text: r.message });
    onChange();
  };

  const market = (side: Side) => result(engine.placeMarket(side, qty, { regime, setup }, bracket));
  const working = (side: Side, type: 'limit' | 'stop') => {
    const p = Number(price);
    if (!Number.isFinite(p) || p <= 0) return setMsg({ ok: false, text: 'Enter a valid price (or click the chart).' });
    result(engine.placeWorking(side, type, roundToTick(p, t), qty, { regime, setup }, bracket));
  };
  const nudgePrice = (d: number) => {
    const p = Number(price);
    setPrice(fmtPrice(roundToTick((Number.isFinite(p) ? p : lastPrice) + d * t, t)));
  };

  const unrealTicks = engine.unrealizedTicks();
  const sessionPnl = engine.sessionPnl();
  const lossUsed = Math.max(0, -sessionPnl);
  const lossPct = Math.min(100, (lossUsed / settings.dailyMaxLoss) * 100);

  return (
    <>
      <section className="panel">
        <h2>2 · Order Ticket</h2>
        {disabledReason && <p className="lock-note">{disabledReason}</p>}
        {!disabledReason && engine.guardrailLocked && <p className="lock-note">Daily max loss reached — trading locked for this session.</p>}
        {!disabledReason && !engine.guardrailLocked && noRegime && <p className="lock-note soft">Pick a market regime above to unlock order entry.</p>}
        <label className="field">
          <span>Setup</span>
          <select value={setup} onChange={(e) => setSetup(e.target.value as SetupTag)} title={SETUP_TAGS.find((s) => s.id === setup)?.description}>
            {SETUP_TAGS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id}
              </option>
            ))}
          </select>
          <small className="muted">{SETUP_TAGS.find((s) => s.id === setup)?.short}</small>
        </label>
        <div className="row">
          <label className="field narrow">
            <span>Contracts</span>
            <input type="number" min={1} max={10} step={1} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(10, Math.round(Number(e.target.value) || 1))))} />
          </label>
          <label className="toggle compact">
            <input type="checkbox" checked={useBracket} onChange={(e) => setUseBracket(e.target.checked)} />
            <span>
              Auto <Term id="oco">OCO</Term>
            </span>
          </label>
        </div>
        {useBracket && (
          <div className="row">
            <label className="field narrow">
              <span>
                <Term id="sl">SL</Term> ticks
              </span>
              <input type="number" min={1} max={500} value={sl} onChange={(e) => setSl(Math.max(1, Math.round(Number(e.target.value) || 1)))} />
            </label>
            <label className="field narrow">
              <span>
                <Term id="tp">TP</Term> ticks
              </span>
              <input type="number" min={1} max={500} value={tp} onChange={(e) => setTp(Math.max(1, Math.round(Number(e.target.value) || 1)))} />
            </label>
            <div className="risk-readout">
              Risk ≈ {fmtUsd(riskUsd)}
              <br />
              R:R {rr.toFixed(1)}
            </div>
          </div>
        )}
        {!useBracket && <p className="warn small">No bracket = no pre-planned exit. The playbook says always use OCO.</p>}
        <div className="btn-row">
          <button type="button" className="btn buy" disabled={entryBlocked} onClick={() => market('buy')}>
            Buy Mkt
          </button>
          <button type="button" className="btn sell" disabled={entryBlocked} onClick={() => market('sell')}>
            Sell Mkt
          </button>
        </div>
        <label className="field">
          <span>
            Price for <Term id="limit">Limit</Term> / <Term id="stop">Stop</Term> <small className="muted">(click chart to set)</small>
          </span>
          <div className="price-input">
            <button type="button" className="btn small" onClick={() => nudgePrice(-1)} aria-label="Price down one tick">
              −
            </button>
            <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            <button type="button" className="btn small" onClick={() => nudgePrice(1)} aria-label="Price up one tick">
              +
            </button>
            <button type="button" className="btn small ghost" onClick={() => setPriceInput(null)} title="Follow the last price">
              Last
            </button>
          </div>
        </label>
        <div className="btn-row four">
          <button type="button" className="btn buy outline" disabled={entryBlocked} onClick={() => working('buy', 'limit')}>
            Buy Lmt
          </button>
          <button type="button" className="btn sell outline" disabled={entryBlocked} onClick={() => working('sell', 'limit')}>
            Sell Lmt
          </button>
          <button type="button" className="btn buy outline" disabled={entryBlocked} onClick={() => working('buy', 'stop')}>
            Buy Stp
          </button>
          <button type="button" className="btn sell outline" disabled={entryBlocked} onClick={() => working('sell', 'stop')}>
            Sell Stp
          </button>
        </div>
        {msg && <p className={msg.ok ? 'ok small' : 'error small'}>{msg.text}</p>}
      </section>

      <section className="panel">
        <h2>3 · Position &amp; Orders</h2>
        {pos ? (
          <div className={`position ${pos.direction}`}>
            <div className="kv">
              <strong>
                {pos.direction.toUpperCase()} {pos.qty}
              </strong>
              <span>@ {fmtPrice(ticksToPrice(pos.entryPriceTicks, t))}</span>
            </div>
            <div className="kv">
              <span>Open P&amp;L</span>
              <span className={unrealTicks >= 0 ? 'pos' : 'neg'}>
                {unrealTicks >= 0 ? '+' : ''}
                {unrealTicks}t · {fmtUsd(engine.unrealizedUsd(), true)}
              </span>
            </div>
            <div className="kv">
              <span>
                <Term id="mae">MAE</Term> / <Term id="mfe">MFE</Term>
              </span>
              <span>
                {pos.maeTicks}t / {pos.mfeTicks}t
              </span>
            </div>
            <div className="kv small muted">
              <span>{pos.tags.setup}</span>
              <span>{pos.tags.regime ?? 'no regime'}</span>
            </div>
            {bracketOrders.length === 0 && (
              <button type="button" className="btn small" onClick={() => result(engine.attachBracket({ stopTicks: sl, targetTicks: tp }))}>
                Attach bracket (SL {sl}t / TP {tp}t)
              </button>
            )}
          </div>
        ) : (
          <p className="muted small">Flat — no open position.</p>
        )}
        {orders.length > 0 && (
          <ul className="orders">
            {[...bracketOrders, ...entryOrders].map((o) => (
              <li key={o.id} className={`order role-${o.role}`}>
                <span className="order-label">
                  {labelRole(o.role)} · {o.side.toUpperCase()} {o.type.toUpperCase()} {o.qty}
                </span>
                <span className="order-price">
                  <button type="button" className="btn tiny" aria-label="Move order down one tick" onClick={() => result(engine.modifyOrder(o.id, ticksToPrice(o.priceTicks - 1, t)))}>
                    −
                  </button>
                  {fmtPrice(ticksToPrice(o.priceTicks, t))}
                  <button type="button" className="btn tiny" aria-label="Move order up one tick" onClick={() => result(engine.modifyOrder(o.id, ticksToPrice(o.priceTicks + 1, t)))}>
                    +
                  </button>
                </span>
                <button type="button" className="btn tiny ghost" onClick={() => result(engine.cancelOrder(o.id))}>
                  Cancel
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="btn flatten"
          disabled={!pos && orders.length === 0}
          onClick={() => result(engine.flatten('flatten'))}
        >
          Flatten All
        </button>
        <p className="muted small center">
          <Term id="flatten">Flatten</Term> closes the position at market and cancels every order.
        </p>
      </section>

      <section className="panel">
        <h2>Risk</h2>
        <div className="kv">
          <span>Realized (net)</span>
          <span className={engine.realizedNet >= 0 ? 'pos' : 'neg'}>{fmtUsd(engine.realizedNet, true)}</span>
        </div>
        <div className="kv">
          <span>Session P&amp;L (incl. open)</span>
          <span className={sessionPnl >= 0 ? 'pos' : 'neg'}>{fmtUsd(sessionPnl, true)}</span>
        </div>
        <div className="kv">
          <span>Equity</span>
          <span>{fmtUsd(settings.startingEquity + sessionPnl)}</span>
        </div>
        <div className="loss-meter" title="Progress toward the daily max loss guardrail">
          <div className="loss-fill" style={{ width: `${lossPct}%` }} />
          <span>
            <Term id="maxloss">Daily max loss</Term> used: {fmtUsd(lossUsed)} / {fmtUsd(settings.dailyMaxLoss)} ({Math.round(settings.dailyMaxLoss / settings.tickValue)} ticks)
          </span>
        </div>
      </section>
    </>
  );
}
