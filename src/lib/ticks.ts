import { MGC } from './instrument';

/**
 * Integer-tick helpers. All simulator math uses integer ticks so that
 * $0.10 increments never suffer from binary floating-point drift
 * (e.g. 0.1 + 0.2 !== 0.3).
 */

/** Convert a price to the nearest integer tick count. */
export function priceToTicks(price: number, tickSize: number = MGC.tickSize): number {
  // Divide then round; the small epsilon nudge is unnecessary because we round to
  // the nearest integer, which absorbs representation error (e.g. 3712.3 / 0.1 = 37122.99999).
  return Math.round(price / tickSize);
}

/** Convert an integer tick count back to a price rounded to the tick's decimals. */
export function ticksToPrice(ticks: number, tickSize: number = MGC.tickSize): number {
  const decimals = tickDecimals(tickSize);
  return Number((ticks * tickSize).toFixed(decimals));
}

/** Round an arbitrary price to the nearest valid tick. */
export function roundToTick(price: number, tickSize: number = MGC.tickSize): number {
  return ticksToPrice(priceToTicks(price, tickSize), tickSize);
}

export function tickDecimals(tickSize: number): number {
  const s = tickSize.toString();
  const i = s.indexOf('.');
  return i === -1 ? 0 : s.length - i - 1;
}

/** Format a price for display with the instrument's decimals. */
export function fmtPrice(price: number | null | undefined, tickSize: number = MGC.tickSize): string {
  if (price === null || price === undefined || !Number.isFinite(price)) return '—';
  return price.toFixed(tickDecimals(tickSize));
}

/** Round USD to cents (for P&L display/aggregation). */
export function roundCents(usd: number): number {
  return Math.round(usd * 100) / 100;
}

export function fmtUsd(usd: number, withSign = false): string {
  const v = roundCents(usd);
  const sign = v < 0 ? '-' : withSign && v > 0 ? '+' : '';
  return `${sign}$${Math.abs(v).toFixed(2)}`;
}
