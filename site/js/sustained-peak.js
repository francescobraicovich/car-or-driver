// A sustained peak: the best average displayed rating over a run of weekends in a row, as the Insights rank drivers and cars by it (see
// rating_extremes in packages/research/python/compute-findings.py, which these constants must match). One weekend can flatter a rating; a run of
// them cannot, and counted in races rather than seasons it asks the same of a season of seven Grands Prix as of one of twenty-four.

/** How many rated weekends in a row a peak averages. */
export const SUSTAINED_RACES = 10;
/** The longest break inside a run: a season out, not a return decades later (Alfa Romeo raced in 1951 and again in 1979). */
export const LONGEST_BREAK_DAYS = 400;
const DAY = 24 * 60 * 60 * 1000;

/**
 * The best run of `records` (in date order, each with `date` and the value `field`): its average, and its first and last records; null when no
 * run is long enough.
 */
export function sustainedPeak(records, field = 'rating') {
  let best = null;
  for (let first = 0; first + SUSTAINED_RACES <= records.length; first++) {
    const run = records.slice(first, first + SUSTAINED_RACES);
    if (run.some((record, index) => index > 0 && (Date.parse(record.date) - Date.parse(run[index - 1].date)) / DAY > LONGEST_BREAK_DAYS))
      continue;
    const value = run.reduce((sum, record) => sum + record[field], 0) / SUSTAINED_RACES;
    if (!best || value > best.rating) best = { rating: value, first: run[0], last: run.at(-1) };
  }
  return best;
}
