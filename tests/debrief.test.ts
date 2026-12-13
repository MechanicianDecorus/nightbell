import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildContext, marketSnapshot } from '../src/lib/indicators/context';
import { parseSessionText } from '../src/lib/sessionLoader';
import { buildDebrief } from '../src/lib/sim/debrief';
import { SimEngine } from '../src/lib/sim/engine';
import { DEFAULT_SETTINGS } from '../src/lib/storage';

describe('AI debrief export', () => {
  it('includes metadata, revealed regime, checkpoint answers and per-trade context with MAE/MFE', () => {
    const text = readFileSync(fileURLToPath(new URL('../public/sessions/mock-mgc-reversal-day.json', import.meta.url)), 'utf8');
    const { session } = parseSessionText(text, 'bundled');
    const ctx = buildContext(session);
    const e = new SimEngine({ bars: session.bars, settings: DEFAULT_SETTINGS, sessionId: session.session_id, snapshotFn: (i, p) => marketSnapshot(ctx, i, p) });
    const reclaim = ctx.comexIndex + 16; // 08:36 bar: close back below ONH
    for (let i = 0; i <= reclaim; i++) e.onBar(i);
    expect(e.placeMarket('sell', 1, { regime: 'Balanced Range', setup: 'Failed ORB / Turtle Soup' }, { stopTicks: 40, targetTicks: 50 }).ok).toBe(true);
    for (let i = reclaim + 1; i < session.bars.length && e.position; i++) e.onBar(i);
    e.endSession();
    const md = buildDebrief({
      session,
      trades: e.trades,
      answers: [{ checkpointId: 'reversal-cp1-divergence', title: 'Breakout… or trap?', selectedOption: 1, selectedText: 'Absorption', correct: true, note: 'CVD lower high', replayTs: session.bars[ctx.comexIndex + 15].ts }],
      settings: DEFAULT_SETTINGS,
      userRegimeTags: ['Balanced Range'],
      guardrailHit: false,
      blind: true,
      newsTs: ctx.anchors.usNews,
      replayEndTs: session.bars[session.bars.length - 1].ts + 60,
      completed: true,
    });
    expect(md).toContain('Failed breakout / reversal day');
    expect(md).toContain('Failed ORB / Turtle Soup');
    expect(md).toContain('MAE');
    expect(md).toContain('MFE');
    expect(md).toMatch(/Context at entry: VWAP \d+\.\d/);
    expect(md).toContain('ONH 3771.3');
    expect(md).toContain('08:36 EST / 00:36 AEDT');
    expect(md).toContain('Breakout… or trap?');
    const json = JSON.parse(md.slice(md.indexOf('```json') + 7, md.lastIndexOf('```')));
    expect(json.trades).toHaveLength(1);
    expect(json.trades[0].entryContext.onh).toBe(3771.3);
    expect(json.stats.tradeCount).toBe(1);
  });
});
