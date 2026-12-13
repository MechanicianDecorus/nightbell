#!/usr/bin/env node
/**
 * NightBell mock session generator (Pass 1, dev-time only).
 *
 * Produces 3 deterministic (seeded) MGC sessions in public/sessions/ that follow
 * the schema v1.0 contract in src/types/session.ts:
 *   18:00 ET (prior evening) → 10:59 ET bar = 1,020 one-minute bars.
 *
 * Each scenario is scripted with price waypoints (ET wall-clock) plus mean-reverting
 * noise, then specific bars are overridden to stage the lesson (ORB breakout,
 * ONH sweep with CVD divergence, whipsaw chop). Run: `npm run gen:mock`.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sessions');
const TICK = 0.1;
const N_BARS = 1020;

// ---------- helpers ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(rng) {
  const u = Math.max(rng(), 1e-12);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const r1 = (x) => Math.round(Math.round(x / TICK) * TICK * 10) / 10; // snap to $0.10 grid
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Wall-clock (America/New_York) → UTC epoch seconds via Intl (no hardcoded offsets). */
function nyToUtc(y, mo, d, h, mi) {
  const naive = Date.UTC(y, mo - 1, d, h, mi) / 1000;
  const off = (ts) => {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const p = Object.fromEntries(f.formatToParts(new Date(ts * 1000)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) / 1000 - ts;
  };
  let g = naive - off(naive);
  g = naive - off(g);
  return g;
}

/** "HH:MM" ET → minute index from 18:00 ET (prior evening). */
function mi(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h >= 18 ? (h - 18) * 60 + m : (h + 6) * 60 + m;
}

/** Baseline volume by minute-of-session (realistic MGC intraday shape). */
function baseVolume(m) {
  const t = m; // minutes from 18:00
  const at = (hhmm) => mi(hhmm);
  if (t < at('18:30')) return 140 - (t / 30) * 70; // reopen burst
  if (t < at('20:00')) return 70;
  if (t < at('21:00')) return 60;
  if (t < at('21:30')) return 95; // Shanghai/China open
  if (t < at('02:00')) return 55;
  if (t < at('03:00')) return 80;
  if (t < at('03:15')) return 260 - (t - at('03:00')) * 6; // London open
  if (t < at('05:00')) return 170;
  if (t < at('07:00')) return 125;
  if (t < at('08:00')) return 150;
  if (t < at('08:20')) return 210;
  if (t < at('08:30')) return 950 - (t - at('08:20')) * 40; // COMEX open
  if (t < at('08:45')) return 2100 - (t - at('08:30')) * 95; // US news
  if (t < at('09:30')) return 520 - (t - at('08:45')) * 2.5;
  if (t < at('09:45')) return 950 - (t - at('09:30')) * 30; // US equity open
  return 420 - (t - at('09:45')) * 1.4;
}

function interp(waypoints, m) {
  for (let i = 0; i < waypoints.length - 1; i++) {
    const [m0, p0] = waypoints[i];
    const [m1, p1] = waypoints[i + 1];
    if (m >= m0 && m <= m1) return p0 + ((p1 - p0) * (m - m0)) / Math.max(1, m1 - m0);
  }
  return waypoints[waypoints.length - 1][1];
}

/** Noise sigma ($ per minute) by time of day. */
function sigmaAt(m, scale) {
  let s;
  if (m < mi('03:00')) s = 0.16;
  else if (m < mi('08:20')) s = 0.22;
  else if (m < mi('08:30')) s = 0.45;
  else if (m < mi('08:40')) s = 0.65;
  else if (m < mi('09:30')) s = 0.38;
  else if (m < mi('09:45')) s = 0.5;
  else s = 0.32;
  return s * scale;
}

// ---------- value area (mirror of src/lib/indicators/volumeProfile.ts) ----------
function profileStats(bins) {
  const sorted = [...bins].sort((a, b) => a.price - b.price);
  const ticks = sorted.map((b) => Math.round(b.price / TICK));
  const vol = new Map(ticks.map((t, i) => [t, sorted[i].volume]));
  const minT = ticks[0];
  const maxT = ticks[ticks.length - 1];
  const v = (t) => vol.get(t) ?? 0;
  let total = 0;
  for (const b of sorted) total += b.volume;
  const mid = (minT + maxT) / 2;
  let poc = minT;
  let pv = -1;
  for (let t = minT; t <= maxT; t++) {
    if (v(t) > pv + 1e-9 || (Math.abs(v(t) - pv) <= 1e-9 && Math.abs(t - mid) < Math.abs(poc - mid))) {
      pv = v(t);
      poc = t;
    }
  }
  let lo = poc, hi = poc, acc = pv;
  const target = total * 0.7;
  while (acc < target - 1e-9 && (lo > minT || hi < maxT)) {
    const up = hi < maxT ? v(hi + 1) : -1;
    const dn = lo > minT ? v(lo - 1) : -1;
    if (up > dn) { hi++; acc += up; } else if (dn > up) { lo--; acc += dn; } else {
      if (hi < maxT) { hi++; acc += up; }
      if (lo > minT) { lo--; acc += dn; }
    }
  }
  return { poc: r1(poc * TICK), vah: r1(hi * TICK), val: r1(lo * TICK) };
}

/** Synthetic prior-day profile: mixture of bell curves between low and high. */
function priorDayBins({ low, high, peaks }, rng) {
  const bins = [];
  for (let p = low; p <= high + 1e-9; p = r1(p + TICK)) {
    let v = 6;
    for (const k of peaks) v += k.weight * Math.exp(-((p - k.price) ** 2) / (2 * k.sd ** 2));
    v *= 1 + 0.12 * gauss(rng);
    bins.push({ price: r1(p), volume: Math.max(1, Math.round(v)) });
  }
  return bins;
}

// ---------- session builder ----------
function buildSession(cfg) {
  const rng = mulberry32(cfg.seed);
  const [y, mo, d] = cfg.tradeDate.split('-').map(Number);
  const prev = new Date(Date.UTC(y, mo - 1, d - 1));
  const startTs = nyToUtc(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate(), 18, 0);
  const wps = cfg.waypoints.map(([hhmm, p]) => [mi(hhmm), p]);
  const ov = Object.fromEntries(Object.entries(cfg.overrides ?? {}).map(([k, v]) => [mi(k), v]));

  // 1) closes = scripted path + Ornstein-Uhlenbeck deviation
  const closes = new Array(N_BARS);
  let dev = 0;
  for (let m = 0; m < N_BARS; m++) {
    const sig = sigmaAt(m, cfg.noiseScale ?? 1);
    dev = dev * (1 - (cfg.theta ?? 0.25)) + sig * gauss(rng);
    closes[m] = r1(interp(wps, m) + dev);
    if (ov[m]?.c !== undefined) {
      closes[m] = r1(ov[m].c);
      dev = 0;
    }
  }
  // 2) bars
  const bars = [];
  let prevClose = cfg.openPrice;
  for (let m = 0; m < N_BARS; m++) {
    const o = ov[m]?.o !== undefined ? r1(ov[m].o) : r1(prevClose);
    const c = closes[m];
    const wickScale = sigmaAt(m, cfg.noiseScale ?? 1) * 0.7;
    let h = r1(Math.max(o, c) + Math.abs(gauss(rng)) * wickScale);
    let l = r1(Math.min(o, c) - Math.abs(gauss(rng)) * wickScale);
    if (ov[m]?.h !== undefined) h = r1(Math.max(ov[m].h, o, c));
    if (ov[m]?.l !== undefined) l = r1(Math.min(ov[m].l, o, c));
    if (cfg.clampHigh && cfg.clampHigh(m) !== null && ov[m]?.h === undefined) h = r1(Math.max(Math.min(h, cfg.clampHigh(m)), o, c));
    if (cfg.clampLow && cfg.clampLow(m) !== null && ov[m]?.l === undefined) l = r1(Math.min(Math.max(l, cfg.clampLow(m)), o, c));
    const range = Math.max(h - l, TICK);
    const body = c - o;
    let volume = baseVolume(m) * (cfg.volScale ?? 1) * (1 + (0.8 * Math.abs(body)) / (range + 0.3)) * Math.exp(0.28 * gauss(rng));
    volume *= ov[m]?.volMult ?? 1;
    volume = Math.max(4, Math.round(volume));
    let buyFrac = 0.5 + 0.32 * Math.tanh(body / 0.35) + 0.05 * gauss(rng) + (cfg.deltaBias ? cfg.deltaBias(m) : 0);
    if (ov[m]?.buyFrac !== undefined) buyFrac = ov[m].buyFrac;
    buyFrac = clamp(buyFrac, 0.08, 0.92);
    const buy = Math.round(volume * buyFrac);
    bars.push({ ts: startTs + m * 60, open: o, high: h, low: l, close: c, volume, buy_vol: buy, sell_vol: volume - buy });
    prevClose = c;
  }

  const pdBins = priorDayBins(cfg.prior, rng);
  const st = profileStats(pdBins);
  const prior_day = { high: cfg.prior.high, low: cfg.prior.low, close: cfg.prior.close, poc: st.poc, vah: st.vah, val: st.val };

  const at = (hhmm) => startTs + mi(hhmm) * 60;
  const checkpoints = (cfg.checkpoints ?? []).map((c) => ({ ...c, trigger_ts: at(c.at), at: undefined })).map(({ at: _a, ...rest }) => rest);

  return {
    schema_version: '1.0',
    session_id: cfg.id,
    symbol: cfg.symbol,
    display_date_et: cfg.tradeDate,
    regime_label: cfg.regime,
    description: cfg.description,
    tick_size: TICK,
    prior_day,
    bars,
    volume_bins: { prior_day: pdBins },
    ...(checkpoints.length ? { checkpoints } : {}),
  };
}

// ---------- quick report (sanity-check scripted features) ----------
function report(s) {
  const b = s.bars;
  const idx = (hhmm) => mi(hhmm);
  const hl = (from, to) => {
    let h = -Infinity, l = Infinity, hm = '', lm = '';
    for (let i = idx(from); i < idx(to); i++) {
      if (b[i].high > h) { h = b[i].high; hm = i; }
      if (b[i].low < l) { l = b[i].low; lm = i; }
    }
    const t = (i) => { const mm = (i + 18 * 60) % 1440; return `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`; };
    return `${h.toFixed(1)}@${t(hm)} / ${l.toFixed(1)}@${t(lm)}`;
  };
  let cvd = 0, sv = 0, spv = 0;
  const cv = [], vw = [];
  for (const x of b) { cvd += x.buy_vol - x.sell_vol; cv.push(cvd); sv += x.volume; spv += ((x.high + x.low + x.close) / 3) * x.volume; vw.push(spv / sv); }
  console.log(`\n== ${s.session_id} (${s.regime_label}) bars=${b.length}`);
  console.log(`prior`, s.prior_day);
  console.log(`ON  H/L: ${hl('18:00', '08:20')}`);
  console.log(`ORB5 H/L: ${hl('08:20', '08:25')}  ORB15 H/L: ${hl('08:20', '08:35')}`);
  console.log(`08:35-11:00 H/L: ${hl('08:35', '10:59')}`);
  for (const t of ['03:00', '08:00', '08:19', '08:24', '08:29', '08:31', '08:34', '08:40', '08:50', '09:00', '09:15', '09:30', '09:45', '10:00', '10:30', '10:59']) {
    const i = idx(t);
    console.log(`${t} c=${b[i].close.toFixed(1)} h=${b[i].high.toFixed(1)} l=${b[i].low.toFixed(1)} v=${b[i].volume} cvd=${cv[i]} vwap=${vw[i].toFixed(2)}`);
  }
}

// ---------- scenarios ----------

const trendDay = {
  id: 'mock-mgc-trend-01',
  file: 'mock-mgc-trend-day.json',
  title: 'Mock Session A',
  symbol: 'MGCG7',
  tradeDate: '2026-12-08',
  regime: 'trend',
  seed: 11,
  description:
    'Initiative ORB breakout: price closes above the 15m opening range AND the Overnight High after the 08:30 news, with expanding volume and CVD making new highs. Value migrates above prior-day VAH; pullbacks hold the anchored VWAP / +1σ (two-legged pullbacks at ~08:55–09:06 and ~09:50–10:05).',
  openPrice: 3731.4,
  prior: { low: 3712.0, high: 3748.5, close: 3731.2, peaks: [{ price: 3728.4, sd: 4.2, weight: 520 }, { price: 3739.5, sd: 3.0, weight: 180 }, { price: 3718.0, sd: 2.5, weight: 110 }] },
  waypoints: [
    ['18:00', 3731.4], ['19:10', 3733.6], ['20:30', 3730.4], ['22:30', 3728.6], ['00:30', 3731.0], ['02:30', 3732.4],
    ['03:20', 3737.2], ['04:05', 3739.0], ['05:00', 3735.8], ['06:30', 3733.2], ['07:30', 3735.0], ['08:00', 3736.0], ['08:19', 3736.6],
    ['08:21', 3738.6], ['08:23', 3736.2], ['08:24', 3737.2], ['08:27', 3737.6], ['08:29', 3736.8],
    ['08:31', 3734.0], ['08:33', 3738.6], ['08:35', 3739.0],
    ['08:36', 3740.4], ['08:38', 3742.6], ['08:40', 3744.6], ['08:47', 3748.4],
    ['08:52', 3746.0], ['08:55', 3745.4], ['08:59', 3747.2], ['09:06', 3744.6], ['09:12', 3748.0], ['09:22', 3751.8],
    ['09:30', 3753.6], ['09:33', 3756.4], ['09:41', 3758.8], ['09:47', 3755.4], ['09:52', 3754.6], ['09:57', 3756.6], ['10:05', 3753.8],
    ['10:14', 3758.4], ['10:25', 3763.8], ['10:35', 3765.2], ['10:45', 3768.0], ['10:52', 3766.2], ['10:59', 3766.8],
  ],
  overrides: {
    '08:20': { volMult: 1.2 },
    '08:30': { o: 3736.8, h: 3739.4, l: 3733.1, c: 3734.2, volMult: 1.3, buyFrac: 0.44 },
    '08:31': { l: 3733.0 },
    '08:36': { volMult: 1.5, buyFrac: 0.66 },
    '08:37': { c: 3741.6, h: 3741.9, volMult: 2.0, buyFrac: 0.72 },
    '08:38': { volMult: 1.8, buyFrac: 0.7 },
    '08:39': { volMult: 1.6, buyFrac: 0.68 },
    '08:40': { volMult: 1.5, buyFrac: 0.66 },
    '09:30': { volMult: 1.2, buyFrac: 0.64 },
    '09:31': { volMult: 1.3, buyFrac: 0.66 },
  },
  // Keep the overnight from printing above the scripted ONH (~3740) before COMEX, and keep news-bar wicks under it.
  clampHigh: (m) => (m < mi('08:36') ? 3740.1 : null),
  clampLow: (m) => (m >= mi('08:36') && m < mi('09:15') ? 3741.0 : m < mi('08:20') ? 3727.6 : null),
  deltaBias: (m) => (m >= mi('08:36') && m < mi('10:59') ? 0.04 : 0),
  checkpoints: [
    {
      id: 'trend-cp1-plan',
      at: '08:19',
      title: 'Pre-COMEX game plan',
      prompt:
        'It is 08:19 ET (00:19 in Hobart). Gold has spent the night inside / just above yesterday’s Value Area, and is sitting a little below the Overnight High (ONH). The COMEX bell rings in 1 minute and US news drops at 08:30. What is the disciplined plan?',
      options: [
        'Buy now, before the bell, to get ahead of any breakout.',
        'Mark ONH/ONL and prior-day POC/VAH/VAL, stand aside through the 08:30 news, and let the 15-minute opening range (08:20–08:35) form first.',
        'Short right now because price is close to the Overnight High.',
        'Place a market order both ways so you catch whichever direction wins.',
      ],
      correct_option: 1,
      explanation:
        'Method 1 + news discipline: the opening range and the 08:30 release create the structure. Pre-bell entries are gambling on direction, and news bars can sweep both sides. Let the 15m ORB finish (08:35), then look for a CLOSE outside the ORB and ONH with expanding volume and CVD confirming (Initiative ORB Breakout) — or a failed sweep (Turtle Soup).',
      lock_trading_until_answered: true,
    },
    {
      id: 'trend-cp2-breakout',
      at: '08:41',
      title: 'What just happened?',
      prompt:
        'Since 08:36 ET price has CLOSED above both the 15-minute ORB high and the Overnight High on the biggest volume of the morning, and CVD (bottom pane) is making new highs with price. How would you classify this, and what is the plan?',
      options: [
        'Initiative ORB breakout with CVD confirmation — wait for a pullback/retest (ONH, AVWAP or +1σ) to buy, stop under the ORB midpoint, target 1.5–2R.',
        'Failed breakout (Turtle Soup) — short it immediately.',
        'Chop — the day has no direction yet.',
        'Price is far above VWAP so fade it back to VWAP with a ±2σ fade.',
      ],
      correct_option: 0,
      explanation:
        'Closes (not just wicks) outside the ORB and ONH, expanding volume, and CVD confirming new highs = acceptance, not a trap. Price is also now accepting ABOVE prior-day VAH (value migration, Method 2B). Don’t chase the extended candle and NEVER fade ±2σ on a day like this. Wait for the first pullback (often two-legged) into ONH / anchored VWAP / +1σ and use an OCO bracket.',
      lock_trading_until_answered: true,
    },
  ],
};

const reversalDay = {
  id: 'mock-mgc-reversal-01',
  file: 'mock-mgc-reversal-day.json',
  title: 'Mock Session B',
  symbol: 'MGCG7',
  tradeDate: '2026-12-09',
  regime: 'breakout_reversal',
  seed: 23,
  description:
    'Turtle Soup: London builds the Overnight High; at 08:25–08:34 ET price sweeps above ONH (incl. a news spike) with long upper wicks while CVD makes LOWER highs (absorption). Price reclaims back below ONH at ~08:36, breaks VWAP and rotates down to the prior-day POC by ~09:45.',
  openPrice: 3760.8,
  prior: { low: 3741.5, high: 3779.0, close: 3760.4, peaks: [{ price: 3757.6, sd: 4.6, weight: 560 }, { price: 3768.5, sd: 2.6, weight: 150 }, { price: 3748.0, sd: 2.4, weight: 120 }] },
  waypoints: [
    ['18:00', 3760.8], ['19:00', 3762.4], ['20:30', 3759.0], ['21:30', 3756.8], ['23:30', 3758.6], ['01:30', 3760.4], ['02:40', 3762.6],
    ['03:15', 3766.8], ['03:40', 3770.6], ['04:30', 3768.0], ['06:00', 3765.8], ['07:20', 3768.2], ['08:00', 3769.2], ['08:19', 3769.8],
    ['08:21', 3771.0], ['08:23', 3769.4], ['08:24', 3770.0],
    ['08:26', 3771.8], ['08:28', 3771.6], ['08:29', 3771.2],
    ['08:30', 3771.0], ['08:32', 3772.2], ['08:34', 3771.0],
    ['08:36', 3769.2], ['08:40', 3767.4], ['08:45', 3766.4], ['08:50', 3767.6], ['08:56', 3765.4], ['09:02', 3763.6],
    ['09:10', 3764.4], ['09:20', 3761.2], ['09:30', 3760.6], ['09:36', 3758.8], ['09:45', 3757.8], ['09:55', 3759.6],
    ['10:10', 3761.0], ['10:25', 3759.0], ['10:40', 3760.6], ['10:59', 3759.8],
  ],
  overrides: {
    '08:21': { c: 3770.5, h: 3770.9 },
    '08:22': { c: 3770.1 },
    '08:25': { h: 3772.6, volMult: 1.2, buyFrac: 0.5 },
    '08:26': { h: 3773.6, c: 3771.7, volMult: 1.3, buyFrac: 0.46 },
    '08:27': { h: 3773.2, c: 3771.4, buyFrac: 0.44 },
    '08:28': { h: 3772.9, c: 3771.5, buyFrac: 0.45 },
    '08:29': { h: 3772.4, c: 3771.1, buyFrac: 0.44 },
    '08:30': { o: 3771.1, h: 3775.4, l: 3769.6, c: 3771.2, volMult: 1.25, buyFrac: 0.47 },
    '08:31': { h: 3774.1, c: 3772.0, buyFrac: 0.43 },
    '08:32': { h: 3773.8, c: 3772.3, buyFrac: 0.44 },
    '08:33': { h: 3773.3, c: 3771.6, buyFrac: 0.4 },
    '08:34': { h: 3772.7, c: 3771.0, buyFrac: 0.38 },
    '08:35': { c: 3770.4, h: 3771.6, buyFrac: 0.36, volMult: 1.2 },
    '08:36': { c: 3769.0, buyFrac: 0.3, volMult: 1.5 },
    '08:37': { volMult: 1.4, buyFrac: 0.32 },
    '08:38': { volMult: 1.3, buyFrac: 0.34 },
  },
  clampHigh: (m) => (m < mi('08:20') ? 3771.8 : m < mi('08:25') ? 3771.1 : m >= mi('08:36') && m < mi('09:30') ? 3769.9 : null),
  clampLow: (m) => (m >= mi('08:20') && m < mi('08:36') ? 3768.8 : m >= mi('09:45') ? 3757.6 : null),
  deltaBias: (m) => (m >= mi('03:00') && m < mi('04:00') ? 0.08 : m >= mi('08:36') && m < mi('09:45') ? -0.04 : 0),
  checkpoints: [
    {
      id: 'reversal-cp1-divergence',
      at: '08:35',
      title: 'Breakout… or trap?',
      prompt:
        'The 15-minute opening range just completed. Price poked ABOVE the Overnight High several times (and spiked on the 08:30 news), but every push left a long upper wick, and CVD made a LOWER high than earlier. What is the order flow telling you?',
      options: [
        'Genuine breakout — buyers are in control, buy the next push.',
        'Absorption / exhaustion divergence: passive sellers are absorbing buyers above ONH. Watch for a reclaim back below ONH → Failed Breakout (Turtle Soup) short, stop above the sweep high, target VWAP then POC.',
        'Nothing useful — CVD only matters on trend days.',
      ],
      correct_option: 1,
      explanation:
        'Price higher high + CVD lower high above an obvious level = buyers getting absorbed (Method 5). The trade is NOT to short the first wick, but to wait for acceptance back INSIDE (a close back below ONH), then enter with a stop just beyond the sweep extreme. First target: VWAP. Second: POC (fair value).',
      lock_trading_until_answered: false,
    },
  ],
};

const chopDay = {
  id: 'mock-mgc-chop-01',
  file: 'mock-mgc-chop-day.json',
  title: 'Mock Session C',
  symbol: 'MGCG7',
  tradeDate: '2026-12-10',
  regime: 'chop',
  seed: 37,
  description:
    'Ugly overlapping range inside prior-day value around a flat VWAP. The 08:30 news whipsaws both sides of the opening range, breakouts above/below the 15m ORB fail within minutes, and swings are too small for a 15–50 tick plan after fees. The disciplined result is 0 trades.',
  openPrice: 3726.0,
  noiseScale: 0.8,
  volScale: 0.85,
  prior: { low: 3709.5, high: 3741.0, close: 3726.3, peaks: [{ price: 3725.4, sd: 4.0, weight: 560 }, { price: 3733.0, sd: 2.2, weight: 90 }, { price: 3716.0, sd: 2.6, weight: 90 }] },
  waypoints: [
    ['18:00', 3726.0], ['19:30', 3727.8], ['21:00', 3724.6], ['22:30', 3722.6], ['00:30', 3725.2], ['02:00', 3727.4],
    ['03:10', 3729.6], ['04:00', 3726.4], ['05:30', 3728.6], ['07:00', 3725.4], ['08:00', 3726.6], ['08:19', 3726.2],
    ['08:21', 3728.4], ['08:23', 3725.8], ['08:24', 3726.8], ['08:27', 3727.6], ['08:29', 3726.4],
    ['08:30', 3729.2], ['08:31', 3724.6], ['08:33', 3727.8], ['08:35', 3726.4],
    ['08:41', 3728.6], ['08:47', 3725.6], ['08:53', 3728.2], ['08:59', 3726.0], ['09:04', 3729.8], ['09:07', 3726.6],
    ['09:13', 3725.0], ['09:19', 3727.6], ['09:25', 3725.8], ['09:31', 3728.6], ['09:36', 3725.0], ['09:42', 3726.8],
    ['09:48', 3724.4], ['09:51', 3723.6], ['09:54', 3726.4], ['10:01', 3727.8], ['10:08', 3725.2], ['10:15', 3727.4],
    ['10:23', 3725.6], ['10:30', 3727.6], ['10:38', 3725.0], ['10:45', 3727.2], ['10:52', 3725.8], ['10:59', 3726.6],
  ],
  overrides: {
    '08:30': { o: 3726.6, h: 3731.2, l: 3725.9, c: 3729.0, volMult: 1.15, buyFrac: 0.58 },
    '08:31': { o: 3729.0, h: 3729.4, l: 3722.5, c: 3724.4, volMult: 1.1, buyFrac: 0.4 },
    '09:04': { h: 3731.7, c: 3730.4, buyFrac: 0.55 },
    '09:05': { h: 3731.5, c: 3729.0, buyFrac: 0.42 },
    '09:51': { l: 3721.9, c: 3722.8, buyFrac: 0.45 },
    '09:52': { l: 3722.2, c: 3724.6, buyFrac: 0.58 },
  },
  clampHigh: (m) => (m < mi('08:30') ? 3730.0 : m > mi('08:31') ? 3731.0 : null),
  clampLow: (m) => (m < mi('08:30') ? 3721.6 : m > mi('08:31') ? 3722.8 : null),
  checkpoints: [
    {
      id: 'chop-cp1-regime',
      at: '09:08',
      title: 'Name the regime',
      prompt:
        'It is 09:08 ET. Since the bell, bars overlap heavily, VWAP is flat, price keeps crossing it, and a push above the 15m ORB high just failed within two bars. Which regime is this?',
      options: ['Trending', 'Balanced Range', 'Volatile / News', 'Choppy — Sit Out'],
      correct_option: 3,
      explanation:
        'Overlapping, directionless bars straddling a flat VWAP inside prior-day value = chop (Method 4B). Swings of 20–30 ticks with whipsaws mean a 15–50 tick bracket plan has no edge after fees and slippage. The professional decision is to sit on your hands — 0 trades today is scored as a WIN in your journal.',
      lock_trading_until_answered: false,
    },
  ],
};

mkdirSync(OUT, { recursive: true });
const manifest = { schema_version: '1.0', sessions: [] };
for (const cfg of [trendDay, reversalDay, chopDay]) {
  const s = buildSession(cfg);
  writeFileSync(join(OUT, cfg.file), JSON.stringify(s));
  manifest.sessions.push({ file: cfg.file, session_id: cfg.id, title: cfg.title, blurb: 'Synthetic MGC session · 18:00→11:00 ET · 1,020 one-minute bars' });
  if (process.argv.includes('--report')) report(s);
}
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Wrote ${manifest.sessions.length} sessions + manifest to ${OUT}`);
