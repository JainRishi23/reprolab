/**
 * All money in the shop is a whole number of cents.
 *
 * Decimal numbers cannot store most prices exactly (0.1 + 0.2 is not 0.3 in
 * JavaScript), so sums of dollars drift. Whole cents never do.
 */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(Math.round(cents));
  const dollars = Math.floor(absolute / 100);
  const rest = String(absolute % 100).padStart(2, '0');
  return `${sign}$${String(dollars)}.${rest}`;
}
