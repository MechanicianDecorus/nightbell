import type { MarketSnapshot } from '../lib/indicators/context';

export type Side = 'buy' | 'sell';
export type Direction = 'long' | 'short';
export type OrderType = 'market' | 'limit' | 'stop';
export type OrderRole = 'entry' | 'stop_loss' | 'take_profit';
export type ExitReason = 'stop_loss' | 'take_profit' | 'manual_close' | 'flatten' | 'guardrail' | 'session_end';

/** User's pre-trade regime classification (Method 4). */
export type RegimeTag = 'Trending' | 'Balanced Range' | 'Volatile / News' | 'Choppy — Sit Out';

export type SetupTag =
  | 'ORB Breakout'
  | 'Failed ORB / Turtle Soup'
  | 'VWAP Pullback'
  | 'VWAP ±2σ Fade'
  | 'Value Area Rotation'
  | 'Two-Legged Pullback'
  | 'Manual / Other';

export interface TradeTags {
  regime: RegimeTag | null;
  setup: SetupTag;
}

/** Distances in ticks from the entry fill price. */
export interface BracketSpec {
  stopTicks: number;
  targetTicks: number;
}

export interface SimSettings {
  tickSize: number;
  tickValue: number;
  /** USD per contract per round trip. */
  roundTurnFee: number;
  startingEquity: number;
  /** Positive USD amount; trading locks when session P&L <= -dailyMaxLoss. */
  dailyMaxLoss: number;
  marketSlippageTicks: number;
  stopSlippageTicks: number;
  defaultStopTicks: number;
  defaultTargetTicks: number;
  autoBracket: boolean;
  defaultQty: number;
}

export interface WorkingOrder {
  id: string;
  side: Side;
  type: 'limit' | 'stop';
  role: OrderRole;
  qty: number;
  priceTicks: number;
  /** Bar index (replay cursor) when placed or last modified; evaluated only on later bars. */
  placedBarIndex: number;
  placedTs: number;
  ocoGroup?: string;
  /** Entry orders only: bracket to attach when filled. */
  bracket?: BracketSpec | null;
  tags?: TradeTags;
}

export interface Position {
  direction: Direction;
  qty: number;
  entryPriceTicks: number;
  entryTs: number;
  entryBarIndex: number;
  entryOrderType: OrderType;
  /** Worst adverse excursion so far, ticks (>= 0). */
  maeTicks: number;
  /** Best favourable excursion so far, ticks (>= 0). */
  mfeTicks: number;
  tags: TradeTags;
  plannedStopTicks: number | null;
  plannedTargetTicks: number | null;
  entrySnapshot: MarketSnapshot | null;
}

export interface Fill {
  id: string;
  ts: number;
  barIndex: number;
  side: Side;
  qty: number;
  priceTicks: number;
  orderType: OrderType;
  role: OrderRole | 'close';
}

export interface Trade {
  id: string;
  sessionId: string;
  direction: Direction;
  qty: number;
  entryTs: number;
  exitTs: number;
  entryBarIndex: number;
  exitBarIndex: number;
  entryPrice: number;
  exitPrice: number;
  entryOrderType: OrderType;
  regimeTag: RegimeTag | null;
  setupTag: SetupTag;
  /** Gross P&L in ticks per contract. */
  pnlTicks: number;
  grossPnl: number;
  fees: number;
  netPnl: number;
  maeTicks: number;
  mfeTicks: number;
  plannedStopTicks: number | null;
  plannedTargetTicks: number | null;
  /** pnlTicks / plannedStopTicks when a stop was planned. */
  rMultiple: number | null;
  exitReason: ExitReason;
  entryContext: MarketSnapshot | null;
}

export type EngineEventKind = 'fill' | 'cancel' | 'reject' | 'guardrail' | 'info';

export interface EngineEvent {
  id: number;
  ts: number;
  barIndex: number;
  kind: EngineEventKind;
  message: string;
}
