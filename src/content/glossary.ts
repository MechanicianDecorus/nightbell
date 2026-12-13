/**
 * Beginner glossary — the single source for tooltips (<Term id="..."/>) and the
 * Glossary / Quick Guide drawer. Keep the real platform term, add plain English.
 */
export interface GlossaryEntry {
  id: string;
  term: string;
  /** Plain-English descriptor shown next to the term, e.g. "Fairest Price". */
  plain: string;
  /** 1–3 sentence explanation. */
  body: string;
  category: 'Basics' | 'Levels' | 'Indicators' | 'Orders & Risk' | 'Concepts' | 'Sessions';
}

export const GLOSSARY: GlossaryEntry[] = [
  // Basics
  { id: 'mgc', term: 'MGC', plain: 'Micro Gold futures', category: 'Basics',
    body: 'CME Micro Gold: a futures contract on 10 troy ounces of gold. Every $0.10 move = 1 tick = $1.00 per contract; a $1.00 move = $10.' },
  { id: 'tick', term: 'Tick', plain: 'Smallest price step', category: 'Basics',
    body: 'MGC moves in $0.10 steps. One tick = $1.00 profit or loss per contract. Stops and targets in NightBell are measured in ticks.' },
  { id: 'bar', term: '1m / 5m bar (candle)', plain: 'One minute of trading', category: 'Basics',
    body: 'Each candle shows Open, High, Low, Close for its time slice. Green = closed higher than it opened, red = lower. 5m bars are built from five 1m bars.' },
  { id: 'globex', term: 'Globex', plain: 'Nearly 24h electronic session', category: 'Sessions',
    body: 'CME’s electronic market. Gold trades from 18:00 ET (evening) to 17:00 ET next day. NightBell replays 18:00 → 11:00 ET.' },
  { id: 'comex', term: 'COMEX Open (08:20 ET)', plain: 'The “bell” for gold', category: 'Sessions',
    body: 'When the traditional gold pit session opens (08:20 ET = 00:20 Hobart in AEDT). Volume and volatility jump — the focus window for this trainer.' },
  { id: 'news', term: 'US Macro News (08:30 ET)', plain: 'Data release spike', category: 'Sessions',
    body: 'Jobs, CPI and other US data often release at 08:30 ET (00:30 AEDT). Prices can jump violently. Flatten or stand aside and wait 5–10 minutes.' },
  { id: 'equityopen', term: 'US Equity Open (09:30 ET)', plain: 'Stock market opens', category: 'Sessions',
    body: 'The NYSE/Nasdaq open brings another wave of volume that can start or end a move in gold.' },
  { id: 'overnight', term: 'Overnight (ON) session', plain: 'Asia + London hours', category: 'Sessions',
    body: 'Trading from 18:00 ET until COMEX opens at 08:20 ET. Usually quieter; London (from ~03:00 ET) adds volume.' },
  { id: 'regime', term: 'Market Regime', plain: 'What kind of day is it?', category: 'Concepts',
    body: 'Trending, Balanced Range, Volatile/News, or Choppy. Decide this BEFORE picking a setup — the same signal can be good on one day type and terrible on another.' },

  // Levels
  { id: 'onh', term: 'ONH', plain: 'Overnight High', category: 'Levels',
    body: 'Highest price traded between 18:00 ET and 08:19 ET. Stops cluster just above it — a classic breakout or “stop-run” level.' },
  { id: 'onl', term: 'ONL', plain: 'Overnight Low', category: 'Levels',
    body: 'Lowest price traded between 18:00 ET and 08:19 ET. Mirror of ONH.' },
  { id: 'orb', term: 'ORB', plain: 'Opening Range (first 5 or 15 min)', category: 'Levels',
    body: 'High and low of 08:20–08:25 ET (5m) and 08:20–08:35 ET (15m). A close outside can start a move (breakout); a quick failure back inside can reverse it.' },
  { id: 'pdh', term: 'PDH / PDL', plain: 'Prior Day High / Low', category: 'Levels',
    body: 'Yesterday’s extremes. Reference levels where buyers/sellers previously stopped.' },
  { id: 'poc', term: 'POC', plain: 'Fairest Price', category: 'Levels',
    body: 'Point of Control: the price where the most volume traded. Markets often return to it when they are balanced. “pPOC” = prior day’s POC.' },
  { id: 'vah', term: 'VAH', plain: 'Top of Fair Value', category: 'Levels',
    body: 'Value Area High: top edge of the zone where ~70% of volume traded. Above VAH = price is “expensive” vs recent value.' },
  { id: 'val', term: 'VAL', plain: 'Bottom of Fair Value', category: 'Levels',
    body: 'Value Area Low: bottom edge of the 70% volume zone. Below VAL = price is “cheap” vs recent value.' },
  { id: 'valuearea', term: 'Value Area (70%)', plain: 'Where most business was done', category: 'Levels',
    body: 'The price band containing 70% of volume, centred on POC. Inside = fair; outside = the market is testing new prices.' },

  // Indicators
  { id: 'vwap', term: 'VWAP', plain: 'Average price paid today', category: 'Indicators',
    body: 'Volume-Weighted Average Price from the 18:00 ET open. Institutions benchmark fills against it. Sloping VWAP = trend; flat VWAP = balance.' },
  { id: 'avwap', term: 'Anchored VWAP (08:20)', plain: 'Average price since COMEX bell', category: 'Indicators',
    body: 'Same as VWAP but starts at the 08:20 ET COMEX open, so it shows who is winning since the bell.' },
  { id: 'sigma', term: '±1σ / ±2σ bands', plain: 'How stretched price is', category: 'Indicators',
    body: 'Standard-deviation bands around VWAP. ±1σ = normal swing zone (trend pullbacks). ±2σ = stretched — fade only on range days, never against a strong trend.' },
  { id: 'profile', term: 'Volume Profile', plain: 'Volume at each price', category: 'Indicators',
    body: 'Sideways histogram showing how much traded at each price. Fat areas = acceptance (fair value); thin areas = prices the market moved through quickly.' },
  { id: 'cvd', term: 'CVD', plain: 'Buyers vs sellers running total', category: 'Indicators',
    body: 'Cumulative Volume Delta = running total of (aggressive buy volume − aggressive sell volume) since 18:00 ET. Rising CVD = buyers pushing; falling = sellers.' },
  { id: 'delta', term: 'Delta', plain: 'Buy minus sell volume', category: 'Indicators',
    body: 'For one bar: volume that lifted the offer minus volume that hit the bid.' },
  { id: 'divergence', term: 'CVD Divergence / Absorption', plain: 'Price up, buyers not really', category: 'Concepts',
    body: 'Price makes a new high but CVD does not (or falls). Aggressive buyers are being absorbed by passive sellers — a warning a breakout may fail.' },
  { id: 'acceptance', term: 'Acceptance vs Rejection', plain: 'Did price stay or bounce?', category: 'Concepts',
    body: 'Acceptance = price spends time and volume outside a level (new value). Rejection = a quick wick through and snap back (the level held).' },
  { id: 'turtlesoup', term: 'Turtle Soup', plain: 'Failed breakout trap', category: 'Concepts',
    body: 'Price pokes beyond an obvious high/low to trigger stops, then fails and reverses back inside. Named by Linda Raschke.' },
  { id: 'twoleg', term: 'Two-Legged Pullback (ABC)', plain: 'Second chance entry', category: 'Concepts',
    body: 'In a trend, the counter-move often comes in two pushes (A down, B bounce, C down). The trend resumes when leg C fails near VWAP/support.' },

  // Orders & risk
  { id: 'market', term: 'Market Order', plain: 'Fill me now', category: 'Orders & Risk',
    body: 'Executes immediately. NightBell fills at the current bar’s close plus 1 tick of adverse slippage.' },
  { id: 'limit', term: 'Limit Order', plain: 'Only at this price or better', category: 'Orders & Risk',
    body: 'Buy Limit below price / Sell Limit above price. NightBell only fills when a LATER bar trades at least 1 tick through your price (no “touch” fills).' },
  { id: 'stop', term: 'Stop Order', plain: 'Triggered when price reaches it', category: 'Orders & Risk',
    body: 'Buy Stop above price / Sell Stop below price. Becomes a market order when touched; fills 1 tick worse (or at the open if price gapped past).' },
  { id: 'oco', term: 'OCO Bracket', plain: 'Stop + target that cancel each other', category: 'Orders & Risk',
    body: 'One-Cancels-Other: a stop-loss and a take-profit attached to your entry. When one fills, the other is cancelled. If both are hit in one bar, NightBell assumes the stop hit first.' },
  { id: 'sl', term: 'SL', plain: 'Stop-Loss', category: 'Orders & Risk',
    body: 'Your pre-planned exit if wrong. Distance from entry = your risk (1R).' },
  { id: 'tp', term: 'TP', plain: 'Take-Profit', category: 'Orders & Risk',
    body: 'Your pre-planned exit if right. The playbook targets 15–50 ticks.' },
  { id: 'r', term: 'R (R-multiple)', plain: 'Profit in units of risk', category: 'Orders & Risk',
    body: '1R = the amount you risk (entry to stop). A +2R trade made twice what it risked.' },
  { id: 'flatten', term: 'Flatten', plain: 'Close everything now', category: 'Orders & Risk',
    body: 'Closes any open position at market and cancels all working orders.' },
  { id: 'slippage', term: 'Slippage', plain: 'Worse fill than expected', category: 'Orders & Risk',
    body: 'The difference between the price you wanted and the price you got. NightBell adds 1 tick against you on market and stop fills.' },
  { id: 'fees', term: 'Round-turn fee', plain: 'Commission in + out', category: 'Orders & Risk',
    body: 'Broker + exchange fees for one entry and one exit. Default $1.45 per contract.' },
  { id: 'mae', term: 'MAE', plain: 'Worst point during the trade', category: 'Orders & Risk',
    body: 'Maximum Adverse Excursion: how many ticks the trade went against you before closing. Large MAE on winners = entries too early.' },
  { id: 'mfe', term: 'MFE', plain: 'Best point during the trade', category: 'Orders & Risk',
    body: 'Maximum Favourable Excursion: peak open profit in ticks. MFE far above your exit = targets too tight or exits too early.' },
  { id: 'maxloss', term: 'Daily Max Loss', plain: 'Stop-for-the-day limit', category: 'Orders & Risk',
    body: 'If session P&L (closed + open) hits this limit, NightBell flattens and locks trading. Professional tilt protection.' },
  { id: 'pf', term: 'Profit Factor', plain: 'Won $ ÷ lost $', category: 'Orders & Risk',
    body: 'Gross winning dollars divided by gross losing dollars. Above 1.0 = profitable; 1.5+ is healthy.' },
  { id: 'expectancy', term: 'Expectancy', plain: 'Average result per trade', category: 'Orders & Risk',
    body: 'Net P&L divided by number of trades (shown in $ and ticks). Positive expectancy is the goal, not a high win rate.' },
  { id: 'drawdown', term: 'Max Drawdown', plain: 'Biggest dip in your P&L', category: 'Orders & Risk',
    body: 'Largest fall from a P&L peak to a later low during the session.' },
  { id: 'blind', term: 'Blind Mode', plain: 'Hide the answer', category: 'Concepts',
    body: 'Hides the date, contract and the day-type label until the session ends, so you have to read the chart honestly.' },
];

const byId = new Map(GLOSSARY.map((g) => [g.id, g]));

export function glossary(id: string): GlossaryEntry | undefined {
  return byId.get(id);
}

/** Quick-start guide shown at the top of the glossary drawer. */
export const QUICK_GUIDE: string[] = [
  'Load a session, keep Blind Mode on, then press “Jump to Pre-COMEX (08:00 ET)”.',
  'Before 08:20 ET: note ONH/ONL, prior-day POC/VAH/VAL, and where price sits vs VWAP.',
  'Pick a Market Regime in the sidebar BEFORE thinking about a trade.',
  'Stand aside through the 08:30 ET news spike; let the 15-minute opening range finish (08:35).',
  'Only take a setup from the playbook. Use the auto OCO bracket (stop + target) every time.',
  'Targets 15–50 ticks. Respect the daily max loss. Zero trades on a chop day is a win.',
  'At the end, open the Journal and press “Copy AI Debrief Summary” — paste it to Claude for coaching.',
];
