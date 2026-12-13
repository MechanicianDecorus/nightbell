# NightBell — MGC Replay Workspace

A static, browser-only replay simulator and guided trainer for **CME Micro Gold (`MGC`)** futures,
built for a beginner trading the COMEX morning window (**08:20–10:30 ET**, which is
**00:20–02:30 in Hobart** during AEDT or **22:20–00:30** during AEST).

It replays one Globex session (18:00 ET → 11:00 ET) bar by bar, draws the four playbook
methodologies plus CVD, simulates orders with conservative fill rules, and exports a debrief you
can paste into Claude for coaching.

- No backend, no accounts, no database: everything runs in the browser; your journal lives in `localStorage`.
- Every platform term (ORB, VWAP, POC, VAH/VAL, CVD, OCO, MAE/MFE…) has a plain-English label,
  a `?` tooltip and a glossary entry.

See **`CLAUDE.md`** for the architecture, the session data schema, the full trading curriculum
and the 3-pass roadmap.

## Features (Pass 1)

| Area | What you get |
|---|---|
| Chart | 1m candles with a 5m option (built from the 1m bars), volume, synced **CVD** pane |
| Levels | Overnight High/Low (18:00–08:19 ET), 5m and 15m **ORB** boxes (08:20–08:25 / 08:20–08:35), prior-day H/L/POC/VAH/VAL, markers at 08:20, 08:30 and 09:30 ET |
| VWAP | Session VWAP (resets 18:00 ET) with ±1σ and ±2σ bands, plus an optional COMEX Anchored VWAP from 08:20 |
| Volume Profile | Prior day (left), developing Overnight and COMEX-session profiles (right) with POC, VAH and VAL (70% value area) |
| Replay | Play/Pause, +1 / +5 bars, 1–20 bars/s, **Jump to Pre-COMEX (08:00 ET)**, clocks for New York and Hobart, keyboard shortcuts (Space, →, Shift+→) |
| Orders | Market, Limit, Stop, auto OCO bracket, modify (±1 tick), cancel, **Flatten All**, click the chart to set a price |
| Risk | Daily max loss guardrail (flattens and locks trading), configurable fee, slippage, equity and default bracket |
| Learning | Regime selector (required before order entry), setup tags, checkpoint questions that pause the replay, Blind Mode, glossary and quick guide |
| Journal | MAE/MFE per trade, win rate, profit factor, expectancy ($ and ticks), max drawdown, discipline notes, history saved in `localStorage`, **Copy AI Debrief Summary**, Markdown/JSON export |

### Conservative fill rules
- Orders placed on bar *N* are first checked on bar *N+1*, so nothing fills retroactively.
- Market orders fill at bar *N*'s close plus 1 tick of slippage against you.
- A limit order fills only when a later bar trades **at least 1 tick through** the price. It fills at the limit, or at the open if the bar gapped through in your favour.
- A stop order fills at the stop price plus 1 tick against you, or at the open if the bar gapped past it.
- If the stop-loss and take-profit could both have filled in the same bar, the **stop-loss is assumed to have filled first**.

## Mock sessions

The three bundled sessions in `public/sessions/` are synthetic: deterministic, seeded and around $3,700–$3,800 gold. Each has 1,020 one-minute bars.

| File | Lesson |
|---|---|
| `mock-mgc-trend-day.json` | ORB breakout above ONH and the 15m range with CVD confirming, then a trend with two-legged pullbacks. Includes 2 checkpoints. |
| `mock-mgc-reversal-day.json` | Turtle Soup: an ONH sweep at 08:25–08:35 with a CVD divergence, then a reclaim, through VWAP to the prior-day POC. |
| `mock-mgc-chop-day.json` | Overlapping range around a flat VWAP. Making **0 trades** here counts as a win. |

To regenerate them, edit `scripts/generate-mock-sessions.mjs` (not the JSON) and run `npm run gen:mock`. Add `-- --report` to print a check of each scenario's levels.

## Setup

Requires Node.js 20.19 or later. This is needed only to build; the deployed app is plain static files.

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

`npm run build` type-checks (`tsc -b`) and writes the static site to `dist/`. Run `npm run preview` to serve the build locally.

## Deployment (static hosting)

`vite.config.ts` uses `base: './'` and every fetch is relative, so `dist/` works at a domain root or under a sub-path.

**Vercel:** import the repository. Framework preset: *Vite*, build command `npm run build`, output directory `dist`. No environment variables are needed.

**GitHub Pages:** in *Settings → Pages*, choose *GitHub Actions* as the source and add `.github/workflows/pages.yml`:

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm test
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist
      - id: deployment
        uses: actions/deploy-pages@v4
```

Any other static host (Netlify, Cloudflare Pages, S3) works the same way: upload `dist/`.

## Loading your own data

Use **Load Local Session JSON** in the sidebar, or drag a file onto it. The file is parsed entirely
in your browser and never uploaded. This is how licensed Databento data is meant to be used: keep
those files out of git (`data/` and `private-sessions/` are already in `.gitignore`).

The loader checks schema `1.0` (`src/types/session.ts`), sorts and de-duplicates bars, snaps prices to the $0.10 grid, and leaves missing minutes as gaps without filling them. It lists anything it repaired.

## Next steps

### Pass 2: Databento ingestion (not built yet)
`scripts/prepare_databento.py` will be a local Python script that:
1. Reads Databento `GLBX.MDP3` MGC `trades` and `ohlcv-1m` for the front month.
2. Slices each session from 18:00 ET to 11:00 ET using IANA timezones (no fixed offsets).
3. Builds `buy_vol` and `sell_vol` from the trades' aggressor side, splitting `N` 50/50.
4. Optionally forward-fills missing minutes with flat, zero-volume bars.
5. Computes `prior_day` (H/L/C, POC, and a 70% VAH/VAL from $0.10 bins) and optionally `volume_bins.prior_day`.
6. Writes JSON that matches schema 1.0 exactly. The app's loader and the tests in `tests/session-data.test.ts` are the contract.

### Pass 3: guided lessons (hook ready)
- **3A:** scripted drills for each method.
- **3B:** annotated case studies on real Databento sessions, played blind.

Both use the existing `checkpoints` array. The replay already pauses at each checkpoint, can lock
trading until it is answered, records answers, and includes them in the AI debrief.
