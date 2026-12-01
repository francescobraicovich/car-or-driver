// The evidence of every weekend from 1950 for the published historical refit: the production weekend and evidence builders, started in 1950, with
// the cars and the qualifying times imported from F1DB for the years before 1994 (data/cars-1950-1993.csv, data/qualifying-1950-1993.csv;
// tools/import-f1db-history.mjs). From 1994 the evidence is the production model's own, which the publication checks. Writes
//   tmp/retrospective-refit/full-history-input.json      the refit input, one entry per weekend
//   tmp/retrospective-refit/full-history-snapshots.json  for the weekends before 1994, which the filtered model does not have, the skeleton of each
//                                                        weekend's ratings (the entrants, their names and hazards) and the names of the cars
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { csv } from '../../packages/core/src/csv.js';
import { loadData } from '../../packages/research/node/common.mjs';
import { collectExam } from '../../packages/core/src/state-space/exam.js';
import { FIRST_YEAR, prepareWeekends } from '../../packages/core/src/weekends.js';
import { withHistoricalEntries } from '../../packages/core/src/historical-entries.js';
import { entrants, measurementRows, retainedLaps } from '../../packages/core/node/unified-evidence.mjs';

export const HISTORY_FIRST_YEAR = 1950;
export const HISTORY_FILES = ['data/cars-1950-1993.csv', 'data/qualifying-1950-1993.csv'];

const data = await loadData();
const [cars, qualifying] = await Promise.all(HISTORY_FILES.map(async (file) => csv(await readFile(file, 'utf8'))));
const raw = withHistoricalEntries(data.raw, { cars, qualifying });
const prep = prepareWeekends(raw, { firstYear: HISTORY_FIRST_YEAR });
const { model, weekends } = collectExam(raw, data.lapSnapshots, data.maps, {}, data.lapPace, { prep });
const laps = await retainedLaps();
const settings = JSON.parse(await readFile('packages/core/python/unified-settings.json', 'utf8'));
const inputs = weekends.map((weekend) => ({
  raceId: String(weekend.info.raceId),
  date: weekend.info.date,
  entries: entrants(weekend),
  observations: measurementRows(weekend, data.lapPace, laps, settings.refinements),
}));

// The skeleton of the ratings of each weekend before 1994, as the production build completes it (packages/core/node/build-unified.mjs).
const snapshots = model.snaps.flatMap((snap, index) => {
  if (snap.year >= FIRST_YEAR) return [];
  const entries = new Map(inputs[index].entries.map((entry) => [entry.driver, entry]));
  const carIds = new Map(inputs[index].entries.map((entry) => [entry.constructor, entry.car]));
  const { audit, qualAudit, diag, ...info } = snap; // eslint-disable-line no-unused-vars
  return [
    {
      ...info,
      drivers: snap.drivers.map((row) => {
        const races = entries.get(row.driverId).appearances + 1;
        return { ...row, kind: 'driver', races, newDriver: races < 10, clean: (1 - row.q) ** 60 };
      }),
      cars: snap.cars.map((row) => ({ ...row, kind: 'car', carId: carIds.get(row.constructorId), survival: (1 - row.q) ** 60 })),
    },
  ];
});
await mkdir('tmp/retrospective-refit', { recursive: true });
await writeFile('tmp/retrospective-refit/full-history-input.json', JSON.stringify(inputs));
await writeFile(
  'tmp/retrospective-refit/full-history-snapshots.json',
  JSON.stringify({ snapshots, constructorNames: Object.fromEntries(model.cname) }),
);
const counts = {};
for (const input of inputs) {
  const decade = `${input.date.slice(0, 3)}0s`;
  counts[decade] ??= { weekends: 0, qual: 0, pace: 0, raceTime: 0, finish: 0, partial: 0 };
  counts[decade].weekends++;
  for (const row of input.observations) counts[decade][row.source] = (counts[decade][row.source] ?? 0) + 1;
}
console.log(`Exported ${inputs.length} weekends beginning ${inputs[0].date}, ${snapshots.length} before ${FIRST_YEAR}`);
console.table(counts);
