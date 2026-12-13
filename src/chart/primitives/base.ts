import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';

/** The canvas target type passed to IPrimitivePaneRenderer.draw (fancy-canvas). */
export type DrawTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

/**
 * Minimal base class for lightweight-charts v5 series primitives.
 * Subclasses implement `drawMedia(ctx, width, height)` in CSS-pixel (media) space.
 */
export abstract class PrimitiveBase implements ISeriesPrimitive<Time> {
  protected chart: IChartApi | null = null;
  protected series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdateFn: (() => void) | null = null;
  private readonly views: readonly IPrimitivePaneView[];

  constructor(zOrder: PrimitivePaneViewZOrder = 'normal') {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: DrawTarget) => {
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          if (!this.chart || !this.series) return;
          context.save();
          try {
            this.drawMedia(context, mediaSize.width, mediaSize.height);
          } finally {
            context.restore();
          }
        });
      },
    };
    const view: IPrimitivePaneView = { zOrder: () => zOrder, renderer: () => renderer };
    this.views = [view];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart as IChartApi;
    this.series = param.series as ISeriesApi<SeriesType, Time>;
    this.requestUpdateFn = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdateFn = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  protected requestUpdate(): void {
    this.requestUpdateFn?.();
  }

  protected y(price: number): number | null {
    return this.series ? this.series.priceToCoordinate(price) : null;
  }

  protected x(time: number): number | null {
    return this.chart ? this.chart.timeScale().timeToCoordinate(time as Time) : null;
  }

  protected abstract drawMedia(ctx: CanvasRenderingContext2D, width: number, height: number): void;
}
