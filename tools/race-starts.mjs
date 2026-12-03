// Every Grand Prix start, from the race tables: an entry counts unless its status says the driver did not start, did not qualify or
// prequalify, or withdrew. The display reference counts a season's regular drivers by their starts (site/js/rating-reference.js).
import { csv } from '../packages/core/src/csv.js';

const NOT_STARTED = ['Did not start', 'Did not qualify', 'Did not prequalify', 'Withdrew'];

/** Every start, as `raceId|driverId`, from the text of results.csv and status.csv. */
export function startsOf(resultsText, statusText) {
  const notStarted = new Set(
    csv(statusText)
      .filter((row) => NOT_STARTED.includes(row.status))
      .map((row) => row.statusId),
  );
  return new Set(
    csv(resultsText)
      .filter((row) => !notStarted.has(row.statusId))
      .map((row) => `${row.raceId}|${row.driverId}`),
  );
}
