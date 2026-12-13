import { describe, expect, it } from 'vitest';
import { addBarToProfile, computeProfileStats, profileFromBins, type TickVolumeMap } from '../src/lib/indicators/volumeProfile';
import { mkBars } from './helpers';

describe('Volume Profile POC / 70% Value Area', () => {
  it('finds POC and expands the value area toward the larger neighbour', () => {
    // price: volume
    const bins = [
      { price: 100.0, volume: 5 },
      { price: 100.1, volume: 10 },
      { price: 100.2, volume: 20 },
      { price: 100.3, volume: 40 }, // POC
      { price: 100.4, volume: 15 },
      { price: 100.5, volume: 8 },
      { price: 100.6, volume: 2 },
    ];
    // total = 100, target 70. Start 40 (POC). up 15 vs down 20 → add 100.2 (60). up 15 vs down 10 → add 100.4 (75) ≥ 70.
    const s = computeProfileStats(profileFromBins(bins))!;
    expect(s.poc).toBe(100.3);
    expect(s.val).toBe(100.2);
    expect(s.vah).toBe(100.4);
    expect(s.totalVolume).toBe(100);
    expect(s.bins).toHaveLength(7);
  });

  it('value area contains at least 70% of total volume', () => {
    const bins = Array.from({ length: 41 }, (_, i) => ({ price: 3700 + i * 0.1, volume: Math.round(100 * Math.exp(-((i - 15) ** 2) / 60)) + 1 }));
    const s = computeProfileStats(profileFromBins(bins))!;
    const inVa = s.bins.filter((b) => b.price >= s.val - 1e-9 && b.price <= s.vah + 1e-9).reduce((a, b) => a + b.volume, 0);
    expect(inVa / s.totalVolume).toBeGreaterThanOrEqual(0.7);
    expect(s.poc).toBe(3701.5);
    expect(s.val).toBeLessThan(s.poc);
    expect(s.vah).toBeGreaterThan(s.poc);
  });

  it('breaks POC ties toward the middle of the range', () => {
    const bins = [
      { price: 10.0, volume: 50 },
      { price: 10.1, volume: 10 },
      { price: 10.2, volume: 50 },
      { price: 10.3, volume: 10 },
      { price: 10.4, volume: 10 },
    ];
    // ties at 10.0 and 10.2; mid of range = 10.2 → POC 10.2
    expect(computeProfileStats(profileFromBins(bins))!.poc).toBe(10.2);
  });

  it('spreads a bar’s volume evenly across its tick range ($0.10 bins)', () => {
    const map: TickVolumeMap = new Map();
    const [b] = mkBars([[3700, 3700.4, 3700, 3700.2]], 0, 50);
    addBarToProfile(map, b);
    expect([...map.keys()].sort()).toEqual([37000, 37001, 37002, 37003, 37004]);
    for (const v of map.values()) expect(v).toBeCloseTo(10, 10);
  });

  it('returns null for an empty profile', () => {
    expect(computeProfileStats(new Map())).toBeNull();
  });
});
