import type { Bar } from '../../types/session';
import type {
  BracketSpec,
  Direction,
  EngineEvent,
  EngineEventKind,
  ExitReason,
  Fill,
  OrderType,
  Position,
  Side,
  SimSettings,
  Trade,
  TradeTags,
  WorkingOrder,
} from '../../types/trading';
import type { MarketSnapshot } from '../indicators/context';
import { priceToTicks, roundCents, ticksToPrice } from '../ticks';

/**
 * NightBell conservative execution engine.
 *
 * Pure TypeScript, no React. All prices are integer ticks internally.
 *
 * Rules (see CLAUDE.md §3 "Fill rules" — do not relax):
 *  - Orders placed/modified while the cursor is on bar N carry placedBarIndex = N and are
 *    evaluated only on bars > N. Nothing fills retroactively on the bar it was placed.
 *  - Market orders fill immediately at bar N's close ± marketSlippageTicks (adverse).
 *  - Limit orders need a later bar to trade ≥ 1 full tick THROUGH the price.
 *    Fill at the limit, or at the bar open if it gapped through favourably.
 *  - Stop orders trigger on touch; fill at stop ± stopSlippageTicks adverse, or at the
 *    bar open if it gapped beyond that.
 *  - OCO brackets attach when the entry fills on bar M and start evaluating on bar M+1.
 *    If stop-loss and take-profit are both reachable inside one bar → stop-loss wins.
 *  - One position at a time (no pyramiding/reversal), a deliberate beginner constraint.
 *  - Daily max loss: if realized + unrealized (at close, incl. pending fees) <= -dailyMaxLoss,
 *    flatten at the close and lock trading for the rest of the session.
 */

export type SnapshotFn = (barIndex: number, price: number) => MarketSnapshot | null;

export interface PlaceResult {
  ok: boolean;
  message: string;
  orderId?: string;
}

export interface EngineState {
  cursor: number;
  position: Position | null;
  orders: WorkingOrder[];
  trades: Trade[];
  fills: Fill[];
  events: EngineEvent[];
  realizedNet: number;
  guardrailLocked: boolean;
  checkpointLocked: boolean;
}

const dirSign = (d: Direction) => (d === 'long' ? 1 : -1);
const sideToDir = (s: Side): Direction => (s === 'buy' ? 'long' : 'short');
const exitSideFor = (d: Direction): Side => (d === 'long' ? 'sell' : 'buy');

// ---------- pure fill math (exported for tests) ----------

export interface TickBar {
  open: number;
  high: number;
  low: number;
  close: number;
}

export function barToTicks(b: Bar, tickSize: number): TickBar {
  return {
    open: priceToTicks(b.open, tickSize),
    high: priceToTicks(b.high, tickSize),
    low: priceToTicks(b.low, tickSize),
    close: priceToTicks(b.close, tickSize),
  };
}

/** Market fill at the close with adverse slippage. */
export function marketFillTicks(side: Side, bar: TickBar, slippageTicks: number): number {
  return side === 'buy' ? bar.close + slippageTicks : bar.close - slippageTicks;
}

/** Limit fill price, or null if the bar did not trade one full tick through the limit. */
export function limitFillTicks(side: Side, limit: number, bar: TickBar): number | null {
  if (side === 'buy') {
    if (bar.low > limit - 1) return null;
    return Math.min(limit, bar.open);
  }
  if (bar.high < limit + 1) return null;
  return Math.max(limit, bar.open);
}

/** Stop fill price (with adverse slippage / gap handling), or null if not triggered. */
export function stopFillTicks(side: Side, stop: number, bar: TickBar, slippageTicks: number): number | null {
  if (side === 'buy') {
    if (bar.high < stop) return null;
    return Math.max(stop + slippageTicks, bar.open);
  }
  if (bar.low > stop) return null;
  return Math.min(stop - slippageTicks, bar.open);
}

export function orderFillTicks(o: Pick<WorkingOrder, 'side' | 'type' | 'priceTicks'>, bar: TickBar, stopSlip: number): number | null {
  return o.type === 'limit' ? limitFillTicks(o.side, o.priceTicks, bar) : stopFillTicks(o.side, o.priceTicks, bar, stopSlip);
}

// ---------- engine ----------

export class SimEngine {
  private bars: Bar[];
  private settings: SimSettings;
  private snapshotFn: SnapshotFn | null;
  private sessionId: string;
  private seq = 0;
  private eventSeq = 0;

  cursor = -1;
  position: Position | null = null;
  orders: WorkingOrder[] = [];
  trades: Trade[] = [];
  fills: Fill[] = [];
  events: EngineEvent[] = [];
  realizedNet = 0;
  guardrailLocked = false;
  checkpointLocked = false;

  constructor(opts: { bars: Bar[]; settings: SimSettings; sessionId: string; snapshotFn?: SnapshotFn }) {
    this.bars = opts.bars;
    this.settings = opts.settings;
    this.sessionId = opts.sessionId;
    this.snapshotFn = opts.snapshotFn ?? null;
  }

  updateSettings(s: SimSettings): void {
    this.settings = s;
  }

  get tick(): number {
    return this.settings.tickSize;
  }

  getState(): EngineState {
    return {
      cursor: this.cursor,
      position: this.position ? { ...this.position } : null,
      orders: this.orders.map((o) => ({ ...o })),
      trades: [...this.trades],
      fills: [...this.fills],
      events: [...this.events],
      realizedNet: this.realizedNet,
      guardrailLocked: this.guardrailLocked,
      checkpointLocked: this.checkpointLocked,
    };
  }

  get tradingLocked(): boolean {
    return this.guardrailLocked || this.checkpointLocked;
  }

  setCheckpointLock(locked: boolean): void {
    this.checkpointLocked = locked;
  }

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}${this.seq}`;
  }

  private log(kind: EngineEventKind, message: string): void {
    const bar = this.bars[Math.max(0, this.cursor)];
    this.eventSeq += 1;
    this.events.push({ id: this.eventSeq, ts: bar?.ts ?? 0, barIndex: this.cursor, kind, message });
    if (this.events.length > 300) this.events.splice(0, this.events.length - 300);
  }

  private reject(message: string): PlaceResult {
    this.log('reject', message);
    return { ok: false, message };
  }

  private currentBarTicks(): TickBar | null {
    const b = this.bars[this.cursor];
    return b ? barToTicks(b, this.tick) : null;
  }

  private fmt(ticks: number): string {
    return ticksToPrice(ticks, this.tick).toFixed(1);
  }

  // ----- P&L -----

  /** Gross unrealized P&L in ticks per contract at the current bar close. */
  unrealizedTicks(): number {
    const p = this.position;
    const bar = this.currentBarTicks();
    if (!p || !bar) return 0;
    return (bar.close - p.entryPriceTicks) * dirSign(p.direction);
  }

  unrealizedUsd(): number {
    const p = this.position;
    if (!p) return 0;
    return roundCents(this.unrealizedTicks() * p.qty * this.settings.tickValue);
  }

  /** Realized net + unrealized gross − fees still owed on the open position. */
  sessionPnl(): number {
    const pendingFee = this.position ? this.position.qty * this.settings.roundTurnFee : 0;
    return roundCents(this.realizedNet + this.unrealizedUsd() - pendingFee);
  }

  // ----- order entry -----

  placeMarket(side: Side, qty: number, tags: TradeTags, bracket: BracketSpec | null): PlaceResult {
    if (this.tradingLocked) return this.reject(this.lockMessage());
    if (this.position) return this.reject('A position is already open. NightBell trades one position at a time — manage or flatten it first.');
    const bar = this.currentBarTicks();
    if (!bar) return this.reject('No bar loaded yet.');
    const v = this.validateEntry(qty, bracket);
    if (v) return this.reject(v);
    const price = marketFillTicks(side, bar, this.settings.marketSlippageTicks);
    this.openPosition(side, qty, price, 'market', tags, bracket);
    return { ok: true, message: `Market ${side} ${qty} filled @ ${this.fmt(price)}` };
  }

  placeWorking(side: Side, type: 'limit' | 'stop', price: number, qty: number, tags: TradeTags, bracket: BracketSpec | null): PlaceResult {
    if (this.tradingLocked) return this.reject(this.lockMessage());
    if (this.position) return this.reject('A position is already open. NightBell trades one position at a time.');
    const bar = this.currentBarTicks();
    if (!bar) return this.reject('No bar loaded yet.');
    const v = this.validateEntry(qty, bracket);
    if (v) return this.reject(v);
    const pt = priceToTicks(price, this.tick);
    const err = this.validateWorkingPrice(side, type, pt, bar.close);
    if (err) return this.reject(err);
    const order: WorkingOrder = {
      id: this.nextId('O'),
      side,
      type,
      role: 'entry',
      qty,
      priceTicks: pt,
      placedBarIndex: this.cursor,
      placedTs: this.bars[this.cursor].ts,
      bracket,
      tags,
    };
    this.orders.push(order);
    this.log('info', `Working ${side.toUpperCase()} ${type.toUpperCase()} ${qty} @ ${this.fmt(pt)} (evaluates from next bar)`);
    return { ok: true, message: 'Order working', orderId: order.id };
  }

  private validateEntry(qty: number, bracket: BracketSpec | null): string | null {
    if (!Number.isInteger(qty) || qty < 1 || qty > 10) return 'Quantity must be a whole number of contracts (1–10).';
    if (bracket) {
      if (!Number.isInteger(bracket.stopTicks) || bracket.stopTicks < 1) return 'Bracket stop must be at least 1 tick.';
      if (!Number.isInteger(bracket.targetTicks) || bracket.targetTicks < 1) return 'Bracket target must be at least 1 tick.';
    }
    return null;
  }

  private validateWorkingPrice(side: Side, type: 'limit' | 'stop', pt: number, close: number): string | null {
    if (type === 'limit') {
      if (side === 'buy' && pt > close) return 'A Buy Limit above the market would fill instantly — use Market or a Buy Stop.';
      if (side === 'sell' && pt < close) return 'A Sell Limit below the market would fill instantly — use Market or a Sell Stop.';
    } else {
      if (side === 'buy' && pt <= close) return 'A Buy Stop must be ABOVE the current price (it buys strength).';
      if (side === 'sell' && pt >= close) return 'A Sell Stop must be BELOW the current price (it sells weakness).';
    }
    return null;
  }

  private lockMessage(): string {
    return this.guardrailLocked
      ? 'Trading locked: daily max loss reached. Review, breathe, debrief.'
      : 'Trading locked until you answer the checkpoint.';
  }

  modifyOrder(id: string, newPrice: number): PlaceResult {
    const o = this.orders.find((x) => x.id === id);
    if (!o) return this.reject('Order not found.');
    const bar = this.currentBarTicks();
    if (!bar) return this.reject('No bar loaded.');
    const pt = priceToTicks(newPrice, this.tick);
    if (o.role === 'entry') {
      if (this.tradingLocked) return this.reject(this.lockMessage());
      const err = this.validateWorkingPrice(o.side, o.type, pt, bar.close);
      if (err) return this.reject(err);
    } else if (this.position) {
      const long = this.position.direction === 'long';
      if (o.role === 'stop_loss' && (long ? pt >= bar.close : pt <= bar.close)) {
        return this.reject('That stop is through the current price — use Flatten to exit now.');
      }
      if (o.role === 'take_profit' && (long ? pt <= bar.close : pt >= bar.close)) {
        return this.reject('That target is through the current price — use Flatten to take profit now.');
      }
    }
    o.priceTicks = pt;
    o.placedBarIndex = this.cursor; // conservative: re-arms from the next bar
    o.placedTs = this.bars[this.cursor].ts;
    this.log('info', `Modified ${labelRole(o.role)} → ${this.fmt(pt)}`);
    return { ok: true, message: 'Modified', orderId: id };
  }

  cancelOrder(id: string): PlaceResult {
    const idx = this.orders.findIndex((x) => x.id === id);
    if (idx < 0) return this.reject('Order not found.');
    const [o] = this.orders.splice(idx, 1);
    this.log('cancel', `Cancelled ${labelRole(o.role)} ${o.side.toUpperCase()} ${o.type.toUpperCase()} @ ${this.fmt(o.priceTicks)}`);
    return { ok: true, message: 'Cancelled' };
  }

  /** Attach / replace a bracket on the open position (e.g. if the user entered without one). */
  attachBracket(bracket: BracketSpec): PlaceResult {
    const p = this.position;
    if (!p) return this.reject('No open position.');
    const v = this.validateEntry(p.qty, bracket);
    if (v) return this.reject(v);
    const bar = this.currentBarTicks()!;
    const sign = dirSign(p.direction);
    const sl = p.entryPriceTicks - sign * bracket.stopTicks;
    const tp = p.entryPriceTicks + sign * bracket.targetTicks;
    if (p.direction === 'long' ? sl >= bar.close : sl <= bar.close) return this.reject('Stop would be through the current price — flatten instead.');
    if (p.direction === 'long' ? tp <= bar.close : tp >= bar.close) return this.reject('Target would be through the current price — flatten instead.');
    this.orders = this.orders.filter((o) => o.role === 'entry');
    this.createBracket(p, bracket, this.cursor);
    p.plannedStopTicks = bracket.stopTicks;
    p.plannedTargetTicks = bracket.targetTicks;
    return { ok: true, message: 'Bracket attached' };
  }

  /** Close any position at the current close (market, adverse slippage) and cancel all orders. */
  flatten(reason: ExitReason = 'flatten'): PlaceResult {
    const hadOrders = this.orders.length;
    this.orders = [];
    if (hadOrders) this.log('cancel', `Cancelled ${hadOrders} working order(s)`);
    if (!this.position) return { ok: true, message: hadOrders ? 'Orders cancelled' : 'Already flat' };
    const bar = this.currentBarTicks()!;
    const exitSide = exitSideFor(this.position.direction);
    const px = marketFillTicks(exitSide, bar, this.settings.marketSlippageTicks);
    this.closePosition(px, reason, 'market');
    return { ok: true, message: 'Flattened' };
  }

  // ----- internals -----

  private openPosition(side: Side, qty: number, priceTicks: number, orderType: OrderType, tags: TradeTags, bracket: BracketSpec | null): void {
    const bar = this.bars[this.cursor];
    const tb = barToTicks(bar, this.tick);
    const direction = sideToDir(side);
    const sign = dirSign(direction);
    // Excursion on the fill bar: the close is always "after" the fill. For resting orders
    // (limit/stop) also count the bar's adverse extreme toward MAE (conservative).
    const closeEx = (tb.close - priceTicks) * sign;
    let mae = Math.max(0, -closeEx);
    if (orderType !== 'market') {
      const adverse = direction === 'long' ? priceTicks - tb.low : tb.high - priceTicks;
      mae = Math.max(mae, adverse);
    }
    this.position = {
      direction,
      qty,
      entryPriceTicks: priceTicks,
      entryTs: bar.ts,
      entryBarIndex: this.cursor,
      entryOrderType: orderType,
      maeTicks: mae,
      mfeTicks: Math.max(0, closeEx),
      tags,
      plannedStopTicks: bracket?.stopTicks ?? null,
      plannedTargetTicks: bracket?.targetTicks ?? null,
      entrySnapshot: this.snapshotFn ? this.snapshotFn(this.cursor, ticksToPrice(priceTicks, this.tick)) : null,
    };
    this.fills.push({
      id: this.nextId('F'),
      ts: bar.ts,
      barIndex: this.cursor,
      side,
      qty,
      priceTicks,
      orderType,
      role: 'entry',
    });
    this.log('fill', `Filled ${side.toUpperCase()} ${qty} ${orderType.toUpperCase()} @ ${this.fmt(priceTicks)} → ${direction.toUpperCase()}`);
    // Cancel other entry orders: one position at a time.
    const others = this.orders.filter((o) => o.role === 'entry');
    if (others.length) {
      this.orders = this.orders.filter((o) => o.role !== 'entry');
      this.log('cancel', `Cancelled ${others.length} other working entry order(s) (one position at a time)`);
    }
    if (bracket) this.createBracket(this.position, bracket, this.cursor);
  }

  private createBracket(p: Position, bracket: BracketSpec, placedBarIndex: number): void {
    const sign = dirSign(p.direction);
    const exitSide = exitSideFor(p.direction);
    const group = this.nextId('G');
    const ts = this.bars[placedBarIndex].ts;
    const sl: WorkingOrder = {
      id: this.nextId('O'),
      side: exitSide,
      type: 'stop',
      role: 'stop_loss',
      qty: p.qty,
      priceTicks: p.entryPriceTicks - sign * bracket.stopTicks,
      placedBarIndex,
      placedTs: ts,
      ocoGroup: group,
    };
    const tp: WorkingOrder = {
      id: this.nextId('O'),
      side: exitSide,
      type: 'limit',
      role: 'take_profit',
      qty: p.qty,
      priceTicks: p.entryPriceTicks + sign * bracket.targetTicks,
      placedBarIndex,
      placedTs: ts,
      ocoGroup: group,
    };
    this.orders.push(sl, tp);
    this.log('info', `OCO bracket: SL ${this.fmt(sl.priceTicks)} (−${bracket.stopTicks}t) / TP ${this.fmt(tp.priceTicks)} (+${bracket.targetTicks}t), active from next bar`);
  }

  private closePosition(exitTicks: number, reason: ExitReason, orderType: OrderType): void {
    const p = this.position!;
    const bar = this.bars[this.cursor];
    const sign = dirSign(p.direction);
    const pnlTicks = (exitTicks - p.entryPriceTicks) * sign;
    // Exit price itself bounds the excursion on the exit bar.
    p.maeTicks = Math.max(p.maeTicks, -pnlTicks);
    p.mfeTicks = Math.max(p.mfeTicks, pnlTicks);
    const gross = roundCents(pnlTicks * p.qty * this.settings.tickValue);
    const fees = roundCents(p.qty * this.settings.roundTurnFee);
    const net = roundCents(gross - fees);
    this.realizedNet = roundCents(this.realizedNet + net);
    const exitSide = exitSideFor(p.direction);
    this.fills.push({
      id: this.nextId('F'),
      ts: bar.ts,
      barIndex: this.cursor,
      side: exitSide,
      qty: p.qty,
      priceTicks: exitTicks,
      orderType,
      role: 'close',
    });
    const trade: Trade = {
      id: this.nextId('T'),
      sessionId: this.sessionId,
      direction: p.direction,
      qty: p.qty,
      entryTs: p.entryTs,
      exitTs: bar.ts,
      entryBarIndex: p.entryBarIndex,
      exitBarIndex: this.cursor,
      entryPrice: ticksToPrice(p.entryPriceTicks, this.tick),
      exitPrice: ticksToPrice(exitTicks, this.tick),
      entryOrderType: p.entryOrderType,
      regimeTag: p.tags.regime,
      setupTag: p.tags.setup,
      pnlTicks,
      grossPnl: gross,
      fees,
      netPnl: net,
      maeTicks: p.maeTicks,
      mfeTicks: p.mfeTicks,
      plannedStopTicks: p.plannedStopTicks,
      plannedTargetTicks: p.plannedTargetTicks,
      rMultiple: p.plannedStopTicks ? Math.round((pnlTicks / p.plannedStopTicks) * 100) / 100 : null,
      exitReason: reason,
      entryContext: p.entrySnapshot,
    };
    this.trades.push(trade);
    this.position = null;
    // Remove remaining bracket legs.
    this.orders = this.orders.filter((o) => o.role === 'entry');
    this.log('fill', `Closed ${p.direction.toUpperCase()} @ ${this.fmt(exitTicks)} (${labelExit(reason)}) ${pnlTicks >= 0 ? '+' : ''}${pnlTicks}t, net ${net >= 0 ? '+' : ''}$${net.toFixed(2)}`);
  }

  /**
   * Process bar `index` (the replay cursor just advanced onto it; the bar is complete).
   * Idempotent: calling with an index <= cursor does nothing.
   */
  onBar(index: number): void {
    if (index <= this.cursor || index >= this.bars.length) return;
    this.cursor = index;
    const bar = barToTicks(this.bars[index], this.tick);
    const slip = this.settings.stopSlippageTicks;

    if (this.position) {
      const p = this.position;
      const eligible = this.orders.filter((o) => o.role !== 'entry' && o.placedBarIndex < index);
      const sl = eligible.find((o) => o.role === 'stop_loss');
      const tp = eligible.find((o) => o.role === 'take_profit');
      const slPx = sl ? orderFillTicks(sl, bar, slip) : null;
      const tpPx = tp ? orderFillTicks(tp, bar, slip) : null;
      if (slPx !== null) {
        // Stop-loss first when both are reachable inside the same bar (conservative).
        this.closePosition(slPx, 'stop_loss', 'stop');
      } else if (tpPx !== null) {
        // Target filled; the bar's adverse extreme may have come first → count it for MAE.
        const adverse = p.direction === 'long' ? p.entryPriceTicks - bar.low : bar.high - p.entryPriceTicks;
        p.maeTicks = Math.max(p.maeTicks, adverse);
        this.closePosition(tpPx, 'take_profit', 'limit');
      } else if (p.entryBarIndex < index) {
        const fav = p.direction === 'long' ? bar.high - p.entryPriceTicks : p.entryPriceTicks - bar.low;
        const adv = p.direction === 'long' ? p.entryPriceTicks - bar.low : bar.high - p.entryPriceTicks;
        p.mfeTicks = Math.max(p.mfeTicks, fav);
        p.maeTicks = Math.max(p.maeTicks, adv);
      }
    } else {
      const entries = this.orders.filter((o) => o.role === 'entry' && o.placedBarIndex < index);
      for (const o of entries) {
        const px = orderFillTicks(o, bar, slip);
        if (px !== null) {
          this.orders = this.orders.filter((x) => x.id !== o.id);
          this.openPosition(o.side, o.qty, px, o.type, o.tags ?? { regime: null, setup: 'Manual / Other' }, o.bracket ?? null);
          break;
        }
      }
    }

    this.checkGuardrail();
  }

  /** Daily max-loss guardrail. Returns true if it fired. */
  checkGuardrail(): boolean {
    if (this.guardrailLocked) return false;
    const pnl = this.sessionPnl();
    if (pnl <= -this.settings.dailyMaxLoss) {
      if (this.position) this.flatten('guardrail');
      this.orders = [];
      this.guardrailLocked = true;
      this.log('guardrail', `Daily max loss ($${this.settings.dailyMaxLoss.toFixed(2)}) reached — position flattened, trading locked for this session.`);
      return true;
    }
    return false;
  }

  /** Called when the replay reaches the final bar. */
  endSession(): void {
    if (this.position) this.flatten('session_end');
    else if (this.orders.length) this.flatten('session_end');
  }
}

export function labelRole(r: WorkingOrder['role']): string {
  return r === 'entry' ? 'Entry' : r === 'stop_loss' ? 'Stop-Loss' : 'Take-Profit';
}

export function labelExit(r: ExitReason): string {
  switch (r) {
    case 'stop_loss': return 'stop-loss';
    case 'take_profit': return 'take-profit';
    case 'manual_close': return 'manual';
    case 'flatten': return 'flatten';
    case 'guardrail': return 'max-loss guardrail';
    case 'session_end': return 'session end';
  }
}
