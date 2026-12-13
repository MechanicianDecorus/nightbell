import { PrimitiveBase } from './base';

export interface RangeBox {
  key: string;
  label: string;
  startTs: number;
  /** Box extends to this time (usually the latest displayed bar). */
  endTs: number;
  high: number;
  low: number;
  rgb: string;
  showMid?: boolean;
  labelRight?: boolean;
}

export interface TimeMarker {
  key: string;
  ts: number;
  label: string;
  color: string;
}

/**
 * Opening-range boxes (with high/low extensions) and vertical session-time markers
 * (COMEX open, US news, equity open). Times must be bar times present in the series.
 */
export class SessionOverlayPrimitive extends PrimitiveBase {
  private boxes: RangeBox[] = [];
  private markers: TimeMarker[] = [];

  constructor() {
    super('bottom');
  }

  setData(boxes: RangeBox[], markers: TimeMarker[]): void {
    this.boxes = boxes;
    this.markers = markers;
    this.requestUpdate();
  }

  protected drawMedia(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const spacing = this.chart?.timeScale().options().barSpacing ?? 6;
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';

    // Stagger labels into rows so close markers (e.g. 08:20 and 08:30 on a 5m chart) stay readable.
    const rowEnds: number[] = [];
    for (const m of this.markers) {
      const x = this.x(m.ts);
      if (x === null) continue;
      const xx = Math.round(x - spacing / 2) + 0.5;
      ctx.strokeStyle = m.color;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(xx, 0);
      ctx.lineTo(xx, height);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = m.color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const w = ctx.measureText(m.label).width;
      let row = rowEnds.findIndex((end) => xx + 3 > end + 6);
      if (row === -1) {
        row = rowEnds.length;
        rowEnds.push(0);
      }
      rowEnds[row] = xx + 3 + w;
      ctx.fillText(m.label, xx + 3, 4 + row * 13);
    }

    for (const b of this.boxes) {
      const xs = this.x(b.startTs);
      const xe = this.x(b.endTs);
      const yh = this.y(b.high);
      const yl = this.y(b.low);
      if (xs === null || yh === null || yl === null) continue;
      const left = xs - spacing / 2;
      const right = Math.min(width, (xe ?? xs) + spacing / 2);
      ctx.fillStyle = `rgba(${b.rgb},0.07)`;
      ctx.fillRect(left, yh, right - left, yl - yh);
      ctx.strokeStyle = `rgba(${b.rgb},0.75)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, Math.round(yh) + 0.5);
      ctx.lineTo(right, Math.round(yh) + 0.5);
      ctx.moveTo(left, Math.round(yl) + 0.5);
      ctx.lineTo(right, Math.round(yl) + 0.5);
      ctx.stroke();
      if (b.showMid) {
        const ym = this.y((b.high + b.low) / 2);
        if (ym !== null) {
          ctx.setLineDash([2, 3]);
          ctx.strokeStyle = `rgba(${b.rgb},0.45)`;
          ctx.beginPath();
          ctx.moveTo(left, Math.round(ym) + 0.5);
          ctx.lineTo(right, Math.round(ym) + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      ctx.fillStyle = `rgba(${b.rgb},0.95)`;
      // Labels on the left edge, or right edge when requested (avoids ORB5/ORB15 overlap).
      const atRight = b.labelRight === true;
      ctx.textAlign = atRight ? 'right' : 'left';
      const lx = atRight ? right - 2 : left + 2;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${b.label} H`, lx, yh - 1);
      ctx.textBaseline = 'top';
      ctx.fillText(`${b.label} L`, lx, yl + 1);
    }
  }
}
