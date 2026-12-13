# CLAUDE.md — NightBell (MGC Replay Workspace)

This file is the source of truth for every future session. Read it fully before changing code.
If you change architecture, schemas or the curriculum, update this file in the same commit.

## 1. What NightBell is

A **100% static, client-side** React + TypeScript + Vite web app that replays 1-minute
CME Micro Gold (`MGC`) futures sessions bar by bar, lets a **total beginner** practise
four methodologies (+ CVD confirmation) with a conservative order simulator, and exports
a debrief for AI coaching.

- HTML `<title>`: `NightBell — MGC Replay Workspace`
- Target trading window: COMEX/US morning `08:20–10:30 America/New_York`
  (= `00:20–02:30 Australia/Hobart` in AEDT, `22:20–00:30` in AEST). The user lives in Hobart.
- **Hard constraints**
  - Zero runtime backend. No auth, no database, no server calls other than fetching static
    files under `public/`. Persistence = `localStorage` only.
  - Must work when deployed to Vercel / GitHub Pages / any static host, under any base path
    (`vite.config.ts` uses `base: './'`; all fetches are relative).
  - No drawing toolbars or feature bloat.
- **Tone**: keep the real platform terms (ORB, VWAP, POC, VAH/VAL, CVD, OCO, MAE/MFE …) so the
  user recognises them in brokers like Optimus Web, but every term gets a plain-English
  descriptor, a `?` tooltip (`<Term id="poc" />`) and a glossary entry (`src/content/glossary.ts`).

## 2. Instrument constants (`src/lib/instrument.ts`)

| Item | Value |
|---|---|
| Tick size | `$0.10` |
| Tick value | `$1.00` per tick per contract (`$10` per `$1.00` move) |
| Round-turn fee | `$1.45` per contract (setting) |
| Default equity | `$2,000` (setting) |
| Daily max loss | `-$60` (setting) |
| Market-order slippage | `1` tick adverse (setting) |
| Default bracket | SL `20` ticks / TP `40` ticks (setting) |

**Float safety rule**: all simulation math works in **integer ticks** (`priceToTicks`,
`ticksToPrice` in `src/lib/ticks.ts`). Prices are only converted back to dollars for display.
Never compare raw float prices in the simulator.

## 3. Architecture

```
src/
  types/session.ts        Versioned session JSON schema (v1.0) + runtime validator
  types/trading.ts        Orders, positions, fills, trades, settings
  lib/instrument.ts       MGC constants
  lib/ticks.ts            Tick <-> price conversion, rounding
  lib/time.ts             IANA tz helpers (America/New_York, Australia/Hobart), session anchors
  lib/sessionLoader.ts    manifest + fetch + local-file parsing, gap handling, validation
  lib/aggregate.ts        1m -> 5m aggregation
  lib/indicators/
    vwap.ts               Session VWAP (18:00 ET reset) + ±1σ/±2σ; anchored VWAP (08:20 ET)
    volumeProfile.ts      Price-by-volume bins ($0.10), POC, 70% VAH/VAL
    cvd.ts                Cumulative delta (18:00 ET reset)
    levels.ts             ONH/ONL (18:00–08:19 ET), 5m/15m ORB (08:20–08:25 / 08:20–08:35)
    context.ts            Precomputes all indicator series once per session
  lib/sim/
    engine.ts             Pure, deterministic order/bracket/fill engine (bar-by-bar)
    analytics.ts          Session stats (win rate, PF, expectancy, max DD)
    debrief.ts            "Copy AI Debrief Summary" markdown/JSON builder
  lib/storage.ts          localStorage journal + settings
  chart/
    ChartView.tsx         lightweight-charts v5 wrapper (price pane + CVD pane)
    primitives/           ISeriesPrimitive implementations: VolumeProfilePrimitive,
                          LevelsPrimitive (ONH/ONL/ORB boxes/prior-day lines), TimeMarkersPrimitive
  components/             Header (dual clock), ReplayControls, OrderPanel, RegimeSelector,
                          PositionPanel, JournalPanel, CheckpointModal, GlossaryDrawer,
                          SettingsDialog, SessionPicker, Term (tooltip)
  content/glossary.ts     Beginner glossary + tooltip text (single source)
  content/setups.ts       Setup tags + regime tags with plain-English definitions
  state/useReplay.ts      Replay state machine (cursor, playback, checkpoints, sim engine)
public/sessions/          manifest.json + mock session JSON files
scripts/generate-mock-sessions.mjs   Deterministic (seeded) mock data generator (dev-time only)
tests/                    Vitest unit tests
```

### Data flow
1. `SessionPicker` loads `sessions/manifest.json` → fetches a session JSON, or the user drops a
   local JSON file (private Databento exports never get committed).
2. `validateSession()` checks the schema and sorts/dedupes bars; gaps (missing minutes) are
   allowed and handled (no forward-fill in the app — Pass 2's script forward-fills).
3. `buildContext()` precomputes per-bar indicator arrays (VWAP, bands, anchored VWAP, CVD,
   running ONH/ONL, ORB, developing profiles). Everything is indexed by bar index, so the
   replay cursor just slices — no look-ahead is possible because the chart only receives
   `bars[0..cursor]` and indicator values computed from bars `<= cursor`.
4. `useReplay` owns the cursor. Each step: advance cursor → `engine.onBar(bar)` → check
   guardrail → check checkpoints (auto-pause, optional trading lock).
5. On session end (or "End & Debrief"), the session + trades are saved to `localStorage`
   and the regime/date are revealed if Blind Mode was on.

### Fill rules (engine.ts) — do NOT relax these
- Orders placed while the cursor is on bar `N` are stamped `placedBarIndex = N` and are
  evaluated only on bars `> N` (no retroactive fills).
- **Market**: fills immediately at bar `N` close ± slippage ticks (adverse).
- **Limit**: fills only if a later bar trades ≥1 full tick through (`low <= limit - 1 tick`
  for buys, `high >= limit + 1 tick` for sells). If the bar opens through the limit
  favourably → fill at `open`, else at limit.
- **Stop (entry or stop-loss)**: triggers when `high >= stop` (buy) / `low <= stop` (sell);
  fill at `stop ± 1 tick` adverse, or at `open` (± slippage) if the bar gapped through.
- **OCO bracket**: SL + TP are created when the entry fills (bar `N`); they begin evaluating
  on bar `N+1`. If both SL and TP are touchable within the same bar → **SL wins**.
- **Guardrail**: after each bar, if realized + unrealized (marked at close, fees included)
  ≤ `-dailyMaxLoss`, flatten at the close with slippage and lock trading for the session.
- Fees: `roundTurnFee` per contract per round trip, charged on trade close.
- MAE/MFE: tracked in ticks from entry using each later bar's high/low while the position is
  open. On the fill bar only the close counts for MFE; for resting (limit/stop) entries the fill
  bar's adverse extreme also counts toward MAE (conservative). On a take-profit exit bar the
  bar's adverse extreme counts toward MAE; on a stop-loss exit bar MFE is not extended.
- One position at a time (no pyramiding/reversal); when an entry fills, other working entry
  orders are cancelled. Order entry requires a regime classification first (Method 4).
- Checkpoint lock blocks new entries only; flatten/cancel/modify stay available.
- Times shown to the user are **bar-close** times (bar `ts` + 60s), matching the header clock,
  because fills are simulated at the close of a 1-minute bar.

## 4. Session JSON schema v1.0 (`src/types/session.ts`)

```jsonc
{
  "schema_version": "1.0",
  "session_id": "mock-mgc-trend-01",
  "symbol": "MGCG7",
  "display_date_et": "2026-11-17",          // hidden in Blind Mode
  "regime_label": "trend",                   // trend | range | breakout_reversal | chop; hidden in Blind Mode
  "description": "optional free text",       // optional, hidden in Blind Mode
  "tick_size": 0.1,                          // optional, defaults to 0.1
  "prior_day": { "high": 0, "low": 0, "close": 0, "poc": 0, "vah": 0, "val": 0 },
  "bars": [ { "ts": 1763420400, "open": 0, "high": 0, "low": 0, "close": 0,
              "volume": 0, "buy_vol": 0, "sell_vol": 0 } ],   // ts = UTC epoch SECONDS, bar OPEN time
  "volume_bins": {                           // optional; app computes from bars if absent
    "prior_day":  [ { "price": 0, "volume": 0 } ],
    "overnight":  [ ... ],
    "session":    [ ... ]
  },
  "checkpoints": [ {                         // optional (Pass 3 hook)
    "id": "cp1", "trigger_ts": 1763472000, "title": "", "prompt": "",
    "options": ["..."], "correct_option": 0, "explanation": "",
    "lock_trading_until_answered": true
  } ]
}
```
- Session window: `18:00 ET` (prior evening Globex open) → `11:00 ET`. Mock files have 1,020 bars.
- Timestamps are UTC epoch seconds. **Never hardcode UTC offsets** — use `Intl` with IANA zones
  (`src/lib/time.ts`). Session anchors (18:00, 08:20, 08:30, 09:30 ET …) are derived from the
  first bar's ET calendar date at runtime, so DST works automatically.
- `buy_vol + sell_vol` should equal `volume` (Databento: aggressor side `B`/`A`; `N` split evenly).
- Missing minutes (Databento omits zero-volume bars) are tolerated everywhere.
- Prices must be on the `$0.10` grid; the loader rounds to the grid defensively.
- Bump `schema_version` only with a migration in `sessionLoader.ts`.

## 5. Trading curriculum & playbook (base ALL scenarios, checkpoints, tags, lessons on this)

**Curriculum goal**: disciplined, methodical execution of four complementary short-term
methodologies (+ CVD confirmation) on MGC around the COMEX open (`08:20–10:30 ET` /
`00:20–02:30 AEDT`), targeting clean `15–50 tick` intraday moves with strict risk control.

### Method 1 — Opening Range Breakout (ORB) & Failed Breakouts (Crabel / Raschke)
- Concepts: volatility compression → expansion at the `08:20 ET` COMEX bell (5m and 15m ORB)
  relative to Overnight High/Low (ONH/ONL).
- **Setup A — Initiative ORB Breakout** (tag `ORB Breakout`): price breaks and **closes** outside
  the ORB or ONH/ONL with expanding bar volume and confirming CVD momentum. Entry on
  break/retest; stop inside the ORB midpoint or opposite extreme; target 1.5R–2R+.
- **Setup B — Failed Breakout / "Turtle Soup"** (tag `Failed ORB / Turtle Soup`): price sweeps
  past ONH/ONL or the ORB extreme (triggering stops), fails to gain acceptance (stalling candle /
  long wick / flat or diverging CVD), and snaps back inside. Enter on the reclaim; stop just beyond
  the sweep extreme; target VWAP or the opposite range edge.

### Method 2 — Auction Market Theory & Volume Profile (Steidlmayer / Dalton)
- Concepts: two-way auction seeking fair value (POC), 70% Value Area (VAH/VAL),
  **Acceptance** (time + volume outside value) vs **Rejection** (fast wick / snap-back).
- **Setup A — Value Area Rotation** (tag `Value Area Rotation`): on balanced/range days, price tests
  outside VAH/VAL, is rejected back inside → target POC (then opposite VA edge).
- **Setup B — Value Migration / Initiative Drive**: clean acceptance outside prior-day value
  (holding above VAH / below VAL on retest) → institutional repricing, Trend regime.
  (Traded via `ORB Breakout`, `VWAP Pullback` or `Two-Legged Pullback` tags.)

### Method 3 — Session VWAP & Standard Deviation Bands
- Concepts: Session VWAP (18:00 ET reset) and COMEX Anchored VWAP (08:20 ET) as institutional
  fair-value benchmarks.
- **Setup A — Trend Pullback to VWAP / ±1σ** (tag `VWAP Pullback`): on clear trend days (sloping
  VWAP, acceptance outside prior value) don't chase; wait for a pullback to VWAP or 1σ and enter
  with the trend on price-action confirmation.
- **Setup B — ±2σ Mean-Reversion Fade** (tag `VWAP ±2σ Fade`): **only on balanced/range days**
  (flat VWAP). Fade overextension into ±2σ back toward VWAP/POC when momentum stalls and CVD
  diverges. **Never fade ±2σ against an aggressive trend day.**

### Method 4 — Bar-by-Bar Price Action & Market Regime (Brooks / Grimes)
- Concepts: classify regime **before** choosing a setup (`Trending`, `Balanced Range`,
  `Volatile / News`, `Choppy — Sit Out`). Patience; avoid low-edge chop.
- **Setup A — Two-Legged Pullback / Second Entry** (tag `Two-Legged Pullback`): in an established
  trend, wait for an ABC counter-trend pullback to fail near VWAP/structure, then enter with trend.
- **Setup B — "No-Trade" Chop Discipline**: overlapping, directionless bars straddling a flat VWAP
  inside value → sit out. **0 trades on `mock-mgc-chop-day.json` is scored as a success.**

### Order-flow confirmation — CVD
- **Confirmation**: new price high + new CVD high (or lows).
- **Absorption / Exhaustion divergence**: marginal higher high above ONH/ORB while CVD fails to make
  a higher high or turns down → passive supply absorbing buyers (mirror for lows).

### Session risk & news discipline
- Flatten / stand aside into the `08:30 ET` (`00:30 AEDT`) US macro release; wait 5–10 minutes for
  post-news structure.
- Always use OCO brackets; targets 15–50 ticks; respect the daily max loss.

### Tags
- Regime (user pre-trade classification): `Trending`, `Balanced Range`, `Volatile / News`,
  `Choppy — Sit Out`.
- Setup: `ORB Breakout`, `Failed ORB / Turtle Soup`, `VWAP Pullback`, `VWAP ±2σ Fade`,
  `Value Area Rotation`, `Two-Legged Pullback`, `Manual / Other`.
- Session `regime_label` (ground truth): `trend`, `range`, `breakout_reversal`, `chop`.

## 6. Three-pass roadmap

- **Pass 1 (DONE in this codebase)**: static app, charting (candles 1m/5m, ONH/ONL, ORB boxes,
  time markers, VWAP ±1σ/±2σ, anchored VWAP, volume profiles, CVD pane), replay engine,
  checkpoint hook, conservative simulator + guardrail, journal + analytics + AI debrief export,
  glossary/tooltips, 3 mock sessions, Vitest suite.
- **Pass 2 (NOT built)**: `scripts/prepare_databento.py` — local Python script that reads Databento
  `GLBX.MDP3` MGC `trades` + `ohlcv-1m` (front month by volume/roll), slices `18:00 ET → 11:00 ET`
  using IANA tz, computes `buy_vol`/`sell_vol` from trades aggressor side (`side` = `B` buy / `A` sell /
  `N` split), forward-fills missing minutes (flat bar at prior close, zero volume) if desired,
  computes `prior_day` stats (prior 18:00→17:00 ET session profile, $0.10 bins, 70% VA) and writes
  schema v1.0 JSON. Must not change the schema; the app's loader is the contract. Output files stay
  local (licensed data) and are loaded via "Load Local Session JSON".
- **Pass 3 (NOT built, hook ready)**: guided lessons. 3A scripted textbook drills per method;
  3B annotated real Databento blind case studies. Both are expressed only via the `checkpoints`
  array (plus optional future `lesson` metadata — add as an optional field, bump to `1.1`).
  The checkpoint modal, auto-pause, trading lock and answer log already exist.

## 7. Implementation notes
- `lightweight-charts` **5.4.0**: series via `chart.addSeries(CandlestickSeries|LineSeries|HistogramSeries|BaselineSeries, opts, paneIndex)`;
  CVD lives in pane 1; markers via `createSeriesMarkers`; custom drawing via `ISeriesPrimitive`
  (`src/chart/primitives/base.ts` wraps `useMediaCoordinateSpace`). Price lines (`createPriceLine`)
  are used for ONH/ONL, prior-day levels and order/position lines.
- The chart appends bars incrementally with `series.update`; a session/timeframe change, rewind or
  a jump of >30 bars triggers a full `setData` and re-frames the visible range.
- Overlays (modals z-index 1000, drawers 900) must stay above the chart's pane separator.
- TypeScript 7 (`tsc -b`) with three projects: `tsconfig.app.json` (src, DOM only),
  `tsconfig.node.json` (vite config), `tsconfig.test.json` (tests + pure libs, Node types).

## 8. Conventions
- `npm test` (Vitest) and `npm run build` must pass before any commit.
- Pure logic lives in `src/lib/**` with no React imports, so it is unit-testable.
- Dark, low-glare UI; colours live in `src/styles.css` CSS variables.
- Mock data is generated by `npm run gen:mock` (seeded, deterministic). Edit the generator, not the JSON.
- Do not add runtime dependencies without strong reason; never add a backend.
