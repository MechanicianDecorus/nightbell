import type { ProfileStats } from '../../lib/indicators/volumeProfile';
import { PrimitiveBase } from './base';

export interface ProfileLayer {
  key: string;
  label: string;
  stats: ProfileStats;
  /** Which chart edge the histogram grows from. */
  side: 'left' | 'right';
  /** Max histogram width as a fraction of the pane width. */
  widthFrac: number;
  /** Offset from the edge as a fraction of pane width (to place two right-side profiles). */
  offsetFrac: number;
  /** RGB triplet, e.g. "120,140,170". */
  rgb: string;
  pocColor: string;
}

/**
 * Horizontal price-by-volume histogram(s) drawn behind the candles.
 * Value-area rows are brighter; POC row is highlighted; VAH/VAL/POC get small tags.
 * Bins are grouped dynamically so rows stay >= ~3px tall at any zoom.
 */
export class VolumeProfilePrimitive extends PrimitiveBase {
  private layers: ProfileLayer[] = [];
  private tickSize = 0.1;

  constructor() {
    super('bottom');
  }

  setLayers(layers: ProfileLayer[], tickSize: number): void {
    this.layers = layers;
    this.tickSize = tickSize;
    this.requestUpdate();
  }

  protected drawMedia(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    for (const layer of this.layers) this.drawLayer(ctx, layer, width, height);
  }

  private drawLayer(ctx: CanvasRenderingContext2D, L: ProfileLayer, width: number, height: number): void {
    const { stats } = L;
    if (!stats.bins.length) return;
    const y0 = this.y(stats.bins[0].price);
    const y1 = this.y(stats.bins[0].price + this.tickSize);
    if (y0 === null || y1 === null) return;
    const pxPerTick = Math.max(0.01, Math.abs(y0 - y1));
    const group = Math.max(1, Math.ceil(3 / pxPerTick));
    const maxW = width * L.widthFrac;
    const edgeOffset = width * L.offsetFrac;

    // group bins
    const rows: { lo: number; hi: number; vol: number; inVa: boolean; poc: boolean }[] = [];
    for (let i = 0; i < stats.bins.length; i += group) {
      let vol = 0;
      let inVa = false;
      let poc = false;
      const lo = stats.bins[i].price;
      let hi = lo;
      for (let j = i; j < Math.min(i + group, stats.bins.length); j++) {
        const b = stats.bins[j];
        vol += b.volume;
        hi = b.price;
        if (b.price >= stats.val - 1e-9 && b.price <= stats.vah + 1e-9) inVa = true;
        if (Math.abs(b.price - stats.poc) < 1e-9) poc = true;
      }
      rows.push({ lo, hi, vol, inVa, poc });
    }
    const maxVol = rows.reduce((m, r) => Math.max(m, r.vol), 0) || 1;

    for (const r of rows) {
      const yTop = this.y(r.hi + this.tickSize / 2);
      const yBot = this.y(r.lo - this.tickSize / 2);
      if (yTop === null || yBot === null) continue;
      if (yBot < -5 || yTop > height + 5) continue;
      const w = (r.vol / maxVol) * maxW;
      const h = Math.max(1, Math.abs(yBot - yTop) - 1);
      const x = L.side === 'left' ? edgeOffset : width - edgeOffset - w;
      ctx.fillStyle = r.poc ? L.pocColor : `rgba(${L.rgb},${r.inVa ? 0.34 : 0.14})`;
      ctx.fillRect(x, Math.min(yTop, yBot), w, h);
    }

    // POC / VAH / VAL tags along the histogram
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const tag = (price: number, text: string, color: string) => {
      const y = this.y(price);
      if (y === null || y < 0 || y > height) return;
      const x0 = L.side === 'left' ? edgeOffset : width - edgeOffset - maxW;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x0, Math.round(y) + 0.5);
      ctx.lineTo(x0 + maxW, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.textAlign = L.side === 'left' ? 'left' : 'right';
      ctx.fillText(text, L.side === 'left' ? x0 + maxW + 4 : x0 - 4, y);
    };
    tag(stats.vah, `${L.label} VAH`, `rgba(${L.rgb},0.9)`);
    tag(stats.val, `${L.label} VAL`, `rgba(${L.rgb},0.9)`);
    tag(stats.poc, `${L.label} POC`, L.pocColor);
  }
}
