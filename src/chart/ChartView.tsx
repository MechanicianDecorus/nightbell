import { useEffect, useMemo, useRef } from 'react';
import {
  BaselineSeries,
  CandlestickSeries,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { aggregateBars, type Timeframe } from '../lib/aggregate';
import type { SessionContext } from '../lib/indicators/context';
import { developingProfiles } from '../lib/indicators/context';
import { levelsAt } from '../lib/indicators/levels';
import { fmtHM, tzAbbrev } from '../lib/time';
import { roundToTick, ticksToPrice } from '../lib/ticks';
import type { Fill, Position, WorkingOrder } from '../types/trading';
import { SessionOverlayPrimitive, type RangeBox, type TimeMarker } from './primitives/SessionOverlayPrimitive';
import { VolumeProfilePrimitive, type ProfileLayer } from './primitives/VolumeProfilePrimitive';

export interface IndicatorToggles {
  vwap: boolean;
  bands: boolean;
  avwap: boolean;
  profilePrior: boolean;
  profileOvernight: boolean;
  profileComex: boolean;
  levels: boolean;
  orb: boolean;
  priorLevels: boolean;
  volume: boolean;
  timeMarkers: boolean;
}

export const DEFAULT_TOGGLES: IndicatorToggles = {
  vwap: true,
  bands: true,
  avwap: false,
  profilePrior: true,
  profileOvernight: true,
  profileComex: true,
  levels: true,
  orb: true,
  priorLevels: true,
  volume: true,
  timeMarkers: true,
};

interface Props {
  ctx: SessionContext;
  cursor: number;
  timeframe: Timeframe;
  toggles: IndicatorToggles;
  axisTz: string;
  orders: WorkingOrder[];
  position: Position | null;
  fills: Fill[];
  onPriceClick?: (price: number) => void;
}

const C = {
  bg: '#0e1218',
  text: '#8d97a5',
  grid: 'rgba(160,170,190,0.05)',
  up: '#4c9e83',
  down: '#c06565',
  vwap: '#d9b75b',
  band1: 'rgba(150,140,220,0.55)',
  band2: 'rgba(185,110,200,0.55)',
  avwap: '#5aa6d6',
  onh: '#b7a25e',
  prior: '#7d8aa3',
};

type LineKey = 'vwap' | 'u1' | 'l1' | 'u2' | 'l2' | 'avwap';

interface SeriesRefs {
  candles: ISeriesApi<'Candlestick'>;
  volume: ISeriesApi<'Histogram'>;
  lines: Record<LineKey, ISeriesApi<'Line'>>;
  cvd: ISeriesApi<'Baseline'>;
  markers: ISeriesMarkersPluginApi<Time>;
  profile: VolumeProfilePrimitive;
  overlay: SessionOverlayPrimitive;
}

const asTime = (ts: number) => ts as UTCTimestamp;

export function ChartView({ ctx, cursor, timeframe, toggles, axisTz, orders, position, fills, onPriceClick }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<SeriesRefs | null>(null);
  const renderedRef = useRef<{ key: string; len: number }>({ key: '', len: 0 });
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const orderLinesRef = useRef<IPriceLine[]>([]);
  const clickRef = useRef(onPriceClick);
  clickRef.current = onPriceClick;
  const tzRef = useRef(axisTz);
  tzRef.current = axisTz;

  // ---- create chart once ----
  useEffect(() => {
    const el = containerRef.current!;
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { color: C.bg },
        textColor: C.text,
        fontSize: 11,
        fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
        panes: { separatorColor: 'rgba(160,170,190,0.12)', separatorHoverColor: 'rgba(160,170,190,0.25)', enableResize: true },
        attributionLogo: true,
      },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: 'rgba(160,170,190,0.12)' },
      timeScale: {
        borderColor: 'rgba(160,170,190,0.12)',
        rightOffset: 12,
        barSpacing: 7,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (time: Time) => fmtHM(time as number, tzRef.current),
      },
      localization: {
        timeFormatter: (time: Time) => `${fmtHM(time as number, tzRef.current)} ${tzAbbrev(time as number, tzRef.current)}`,
        priceFormatter: (p: number) => p.toFixed(1),
      },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: C.up,
      downColor: C.down,
      borderUpColor: C.up,
      borderDownColor: C.down,
      wickUpColor: C.up,
      wickDownColor: C.down,
      priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
    });
    const volume = chart.addSeries(HistogramSeries, {
      priceScaleId: 'vol',
      priceFormat: { type: 'volume' },
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 }, visible: false });
    const line = (color: string, width: 1 | 2, style: LineStyle, title = '') =>
      chart.addSeries(LineSeries, {
        color,
        lineWidth: width,
        lineStyle: style,
        priceLineVisible: false,
        lastValueVisible: !!title,
        crosshairMarkerVisible: false,
        title,
        priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
      });
    const lines: Record<LineKey, ISeriesApi<'Line'>> = {
      u2: line(C.band2, 1, LineStyle.Dashed),
      u1: line(C.band1, 1, LineStyle.Solid),
      vwap: line(C.vwap, 2, LineStyle.Solid, 'VWAP'),
      l1: line(C.band1, 1, LineStyle.Solid),
      l2: line(C.band2, 1, LineStyle.Dashed),
      avwap: line(C.avwap, 1, LineStyle.Solid, 'AVWAP'),
    };
    const cvd = chart.addSeries(
      BaselineSeries,
      {
        baseValue: { type: 'price', price: 0 },
        topLineColor: C.up,
        bottomLineColor: C.down,
        topFillColor1: 'rgba(76,158,131,0.22)',
        topFillColor2: 'rgba(76,158,131,0.02)',
        bottomFillColor1: 'rgba(192,101,101,0.02)',
        bottomFillColor2: 'rgba(192,101,101,0.22)',
        lineWidth: 2,
        priceLineVisible: false,
        title: 'CVD',
        priceFormat: { type: 'volume' },
      },
      1,
    );
    const panes = chart.panes();
    panes[0]?.setStretchFactor(3.2);
    panes[1]?.setStretchFactor(1);
    const markers = createSeriesMarkers(candles, []);
    const profile = new VolumeProfilePrimitive();
    const overlay = new SessionOverlayPrimitive();
    candles.attachPrimitive(profile);
    candles.attachPrimitive(overlay);
    chart.subscribeClick((param) => {
      if (!param.point || !clickRef.current) return;
      if (param.paneIndex !== undefined && param.paneIndex !== 0) return;
      const p = candles.coordinateToPrice(param.point.y);
      if (p !== null) clickRef.current(roundToTick(p));
    });
    chartRef.current = chart;
    seriesRef.current = { candles, volume, lines, cvd, markers, profile, overlay };
    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      renderedRef.current = { key: '', len: 0 };
      priceLinesRef.current = [];
      orderLinesRef.current = [];
    };
  }, []);

  // ---- axis timezone changes ----
  useEffect(() => {
    chartRef.current?.applyOptions({
      timeScale: { tickMarkFormatter: (time: Time) => fmtHM(time as number, axisTz) },
      localization: { timeFormatter: (time: Time) => `${fmtHM(time as number, axisTz)} ${tzAbbrev(time as number, axisTz)}` },
    });
  }, [axisTz]);

  // ---- derived display data ----
  const bars = ctx.session.bars;
  const agg = useMemo(() => aggregateBars(bars, timeframe, cursor), [bars, timeframe, cursor]);

  // ---- series data sync (incremental where possible) ----
  useEffect(() => {
    const s = seriesRef.current;
    if (!s) return;
    const key = `${ctx.session.session_id}|${timeframe}`;
    const prev = renderedRef.current;
    // Full reset on session/timeframe change, rewind, or a large jump (e.g. Jump to Pre-COMEX),
    // so the view is re-framed on the latest bars; otherwise append incrementally.
    const fullReset = prev.key !== key || agg.length < prev.len || prev.len === 0 || agg.length - prev.len > 30;
    const from = fullReset ? 0 : Math.max(0, prev.len - 1);

    const candle = (i: number) => {
      const b = agg[i];
      return { time: asTime(b.ts), open: b.open, high: b.high, low: b.low, close: b.close };
    };
    const vol = (i: number) => {
      const b = agg[i];
      return { time: asTime(b.ts), value: b.volume, color: b.close >= b.open ? 'rgba(76,158,131,0.35)' : 'rgba(192,101,101,0.35)' };
    };
    const lineVal = (i: number, k: LineKey) => {
      const b = agg[i];
      const p = k === 'avwap' ? ctx.avwap[b.lastIndex] : ctx.vwap[b.lastIndex];
      if (!p) return { time: asTime(b.ts) };
      const v = k === 'vwap' || k === 'avwap' ? p.vwap : k === 'u1' ? p.upper1 : k === 'l1' ? p.lower1 : k === 'u2' ? p.upper2 : p.lower2;
      return { time: asTime(b.ts), value: v };
    };
    const cvdVal = (i: number) => ({ time: asTime(agg[i].ts), value: ctx.cvd[agg[i].lastIndex] });
    const keys: LineKey[] = ['vwap', 'u1', 'l1', 'u2', 'l2', 'avwap'];

    if (fullReset) {
      s.candles.setData(agg.map((_, i) => candle(i)));
      s.volume.setData(agg.map((_, i) => vol(i)));
      for (const k of keys) s.lines[k].setData(agg.map((_, i) => lineVal(i, k)));
      s.cvd.setData(agg.map((_, i) => cvdVal(i)));
      const ts = chartRef.current?.timeScale();
      if (ts && agg.length) {
        const visible = timeframe === 1 ? 160 : 90;
        ts.setVisibleLogicalRange({ from: Math.max(0, agg.length - visible), to: agg.length + 10 });
      }
    } else {
      for (let i = from; i < agg.length; i++) {
        s.candles.update(candle(i));
        s.volume.update(vol(i));
        for (const k of keys) s.lines[k].update(lineVal(i, k));
        s.cvd.update(cvdVal(i));
      }
    }
    renderedRef.current = { key, len: agg.length };
  }, [agg, ctx, timeframe]);

  // ---- visibility toggles ----
  useEffect(() => {
    const s = seriesRef.current;
    if (!s) return;
    s.lines.vwap.applyOptions({ visible: toggles.vwap });
    for (const k of ['u1', 'l1', 'u2', 'l2'] as const) s.lines[k].applyOptions({ visible: toggles.vwap && toggles.bands });
    s.lines.avwap.applyOptions({ visible: toggles.avwap });
    s.volume.applyOptions({ visible: toggles.volume });
  }, [toggles]);

  // ---- snap a timestamp to the displayed bar containing it ----
  const snap = useMemo(() => {
    const span = timeframe * 60;
    return (ts: number) => Math.floor(ts / span) * span;
  }, [timeframe]);

  // ---- overlays: levels, ORB boxes, time markers, volume profiles ----
  useEffect(() => {
    const s = seriesRef.current;
    if (!s || !agg.length) return;
    const lastTs = agg[agg.length - 1].ts;
    const lv = levelsAt(bars, ctx.anchors, cursor);
    const a = ctx.anchors;

    // price lines (full-width levels with axis labels)
    for (const pl of priceLinesRef.current) s.candles.removePriceLine(pl);
    priceLinesRef.current = [];
    const addLine = (price: number, title: string, color: string, style: LineStyle = LineStyle.Dashed) => {
      priceLinesRef.current.push(
        s.candles.createPriceLine({ price, title, color, lineStyle: style, lineWidth: 1, axisLabelVisible: true }),
      );
    };
    if (toggles.levels && lv.overnight) {
      const dev = lv.overnightComplete ? '' : '*';
      addLine(lv.overnight.high, `ONH${dev}`, C.onh, LineStyle.Solid);
      addLine(lv.overnight.low, `ONL${dev}`, C.onh, LineStyle.Solid);
    }
    if (toggles.priorLevels) {
      const pd = ctx.session.prior_day;
      addLine(pd.poc, 'pPOC', '#c9a0dc', LineStyle.Dotted);
      addLine(pd.vah, 'pVAH', C.prior, LineStyle.Dotted);
      addLine(pd.val, 'pVAL', C.prior, LineStyle.Dotted);
      addLine(pd.high, 'PDH', 'rgba(125,138,163,0.6)', LineStyle.SparseDotted);
      addLine(pd.low, 'PDL', 'rgba(125,138,163,0.6)', LineStyle.SparseDotted);
    }

    // boxes + markers
    const boxes: RangeBox[] = [];
    if (toggles.orb) {
      if (lv.orb15) boxes.push({ key: 'orb15', label: 'ORB15', startTs: snap(a.comexOpen), endTs: lastTs, high: lv.orb15.high, low: lv.orb15.low, rgb: '90,166,214', showMid: true });
      if (lv.orb5) boxes.push({ key: 'orb5', label: 'ORB5', startTs: snap(a.comexOpen), endTs: lastTs, high: lv.orb5.high, low: lv.orb5.low, rgb: '217,183,91', labelRight: true });
    }
    const markers: TimeMarker[] = [];
    if (toggles.timeMarkers) {
      const add = (ts: number, label: string, color: string) => {
        if (ts <= lastTs) markers.push({ key: label, ts: snap(ts), label, color });
      };
      add(a.preComex, 'Pre-COMEX', 'rgba(141,151,165,0.45)');
      add(a.comexOpen, 'COMEX 08:20', 'rgba(217,183,91,0.8)');
      add(a.usNews, 'NEWS 08:30', 'rgba(210,110,110,0.8)');
      add(a.equityOpen, 'NYSE 09:30', 'rgba(90,166,214,0.8)');
    }
    s.overlay.setData(boxes, markers);

    const layers: ProfileLayer[] = [];
    if (toggles.profilePrior && ctx.priorProfile) {
      layers.push({ key: 'prior', label: 'pd', stats: ctx.priorProfile, side: 'left', widthFrac: 0.12, offsetFrac: 0, rgb: '125,138,163', pocColor: 'rgba(201,160,220,0.75)' });
    }
    const dev = developingProfiles(ctx, cursor);
    const showComex = toggles.profileComex && dev.comex;
    if (toggles.profileOvernight && dev.overnight) {
      layers.push({ key: 'on', label: 'ON', stats: dev.overnight, side: 'right', widthFrac: 0.11, offsetFrac: showComex ? 0.13 : 0.005, rgb: '183,162,94', pocColor: 'rgba(217,183,91,0.85)' });
    }
    if (showComex && dev.comex) {
      layers.push({ key: 'comex', label: 'RTH', stats: dev.comex, side: 'right', widthFrac: 0.12, offsetFrac: 0.005, rgb: '90,166,214', pocColor: 'rgba(120,190,235,0.9)' });
    }
    s.profile.setLayers(layers, ctx.tickSize);
  }, [agg, bars, ctx, cursor, toggles, snap]);

  // ---- orders, position and fill markers ----
  useEffect(() => {
    const s = seriesRef.current;
    if (!s) return;
    for (const pl of orderLinesRef.current) s.candles.removePriceLine(pl);
    orderLinesRef.current = [];
    const t = ctx.tickSize;
    if (position) {
      orderLinesRef.current.push(
        s.candles.createPriceLine({
          price: ticksToPrice(position.entryPriceTicks, t),
          title: `${position.direction === 'long' ? 'LONG' : 'SHORT'} ${position.qty}`,
          color: position.direction === 'long' ? '#6fc3a3' : '#e08a8a',
          lineStyle: LineStyle.Solid,
          lineWidth: 2,
          axisLabelVisible: true,
        }),
      );
    }
    for (const o of orders) {
      const label = o.role === 'stop_loss' ? 'SL' : o.role === 'take_profit' ? 'TP' : `${o.side === 'buy' ? 'BUY' : 'SELL'} ${o.type === 'limit' ? 'LMT' : 'STP'}`;
      const color = o.role === 'stop_loss' ? '#e06c6c' : o.role === 'take_profit' ? '#5fc29a' : '#d9b75b';
      orderLinesRef.current.push(
        s.candles.createPriceLine({ price: ticksToPrice(o.priceTicks, t), title: label, color, lineStyle: LineStyle.LargeDashed, lineWidth: 1, axisLabelVisible: true }),
      );
    }
    const span = timeframe * 60;
    const m: SeriesMarker<Time>[] = fills
      .filter((f) => f.barIndex <= cursor)
      .map((f) => ({
        time: asTime(Math.floor(f.ts / span) * span),
        position: f.side === 'buy' ? 'belowBar' : 'aboveBar',
        color: f.side === 'buy' ? '#6fc3a3' : '#e08a8a',
        shape: f.side === 'buy' ? 'arrowUp' : 'arrowDown',
        text: `${f.side === 'buy' ? 'B' : 'S'} ${ticksToPrice(f.priceTicks, t).toFixed(1)}`,
      }));
    s.markers.setMarkers(m);
  }, [orders, position, fills, ctx, cursor, timeframe]);

  return <div className="chart-host" ref={containerRef} />;
}
