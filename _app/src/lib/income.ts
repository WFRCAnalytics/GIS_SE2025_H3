// The three income groups, as index.R draws them. When new Census data moves a limit,
// tests/parity.test.ts fails until it is changed here.

/** Where the middle and the higher income group start, in dollars. */
export const INCOME_LIMITS = [60000, 125000] as const;

/** Where each bracket of Census table B19001 starts, in dollars. The first one is B19001_002. */
const BRACKETS = [0, 10000, 15000, 20000, 25000, 30000, 35000, 40000, 45000, 50000, 60000, 75000, 100000, 125000, 150000, 200000];
const column = (limit: number) => BRACKETS.indexOf(limit) + 2;
const [middle, higher] = INCOME_LIMITS.map(column);

/** The first and last B19001 column of each group. */
export const INCOME_COLUMNS = { low: [2, middle - 1], mid: [middle, higher - 1], high: [higher, 17] } as const;

const dollars = (v: number) => `$${v.toLocaleString('en-US')}`;
/** The range of each group, in words. */
export const INCOME_RANGES = {
  low: `under ${dollars(INCOME_LIMITS[0])}`,
  mid: `${dollars(INCOME_LIMITS[0])} to ${dollars(INCOME_LIMITS[1])}`,
  high: `${dollars(INCOME_LIMITS[1])} or more`,
} as const;
