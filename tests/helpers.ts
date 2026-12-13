import type { Bar } from '../src/types/session';
import type { SimSettings } from '../src/types/trading';

export const SETTINGS: SimSettings = {
  tickSize: 0.1,
  tickValue: 1,
  roundTurnFee: 1.45,
  startingEquity: 2000,
  dailyMaxLoss: 60,
  marketSlippageTicks: 1,
  stopSlippageTicks: 1,
  defaultStopTicks: 20,
  defaultTargetTicks: 40,
  autoBracket: true,
  defaultQty: 1,
};

/** Build bars at 60s spacing from [o,h,l,c] tuples. */
export function mkBars(ohlc: [number, number, number, number][], startTs = 1_765_234_800, volume = 100): Bar[] {
  return ohlc.map(([open, high, low, close], i) => ({
    ts: startTs + i * 60,
    open,
    high,
    low,
    close,
    volume,
    buy_vol: volume / 2,
    sell_vol: volume / 2,
  }));
}
