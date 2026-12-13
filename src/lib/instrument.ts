/** CME Micro Gold (MGC) contract constants. */
export const MGC = {
  root: 'MGC',
  name: 'CME Micro Gold',
  tickSize: 0.1,
  /** USD per tick per contract. */
  tickValue: 1.0,
  /** USD per $1.00 move per contract. */
  pointValue: 10.0,
} as const;

export const TZ_NY = 'America/New_York';
export const TZ_HOBART = 'Australia/Hobart';
