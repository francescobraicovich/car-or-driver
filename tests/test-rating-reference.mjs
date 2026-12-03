import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deserialize } from '../packages/core/src/json-serialization.js';
import { withHistories } from '../packages/core/src/weekend-histories.js';
import { prepareUnifiedForecast } from '../packages/core/src/unified/forecast.js';
import { scenarioForecast } from '../packages/core/src/unified/scenario.js';
import {
  buildRatingReference,
  centredRatings,
  REFERENCE_FIELD_SIZE,
  REFERENCE_HALF_LIFE,
  REFERENCE_SPREAD_SEASONS,
  REGULAR_SHARE,
  SPREAD_FIELD_SIZE,
} from '../site/js/rating-reference.js';
import { startsOf } from '../tools/race-starts.mjs';
import { withAnnualUncertainty } from '../site/js/retrospective-uncertainty.js';
import { ratingRows } from '../site/js/ratings-view.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const row = (value, id = '1') => ({ driverId: id, constructorId: id, name: id, qual: value, race: value + 20, overall: value - 10 });
const fixture = {
  snaps: Array.from({ length: 23 }, (_, index) => ({
    raceId: index,
    year: index < 10 ? 2000 : 2001,
    round: index + 1,
    drivers: [row(index ? 1020 : 1000)],
    cars: [row(index ? 1080 : 1040)],
  })),
};
const reference = buildRatingReference(fixture, 'fixture');
assert.equal(REFERENCE_HALF_LIFE, 20);
assert.deepEqual(REFERENCE_FIELD_SIZE, { drivers: 'regulars', cars: 10 });
assert.equal(REGULAR_SHARE, 0.5);
for (const [kind, origin, change] of [
  ['drivers', 1000, 20],
  ['cars', 1040, 40],
]) {
  close(reference.snapshots[1][kind].qual, origin); // current observations do not move the reference
  close(reference.snapshots[21][kind].qual, origin + change / 2); // exactly 20 updates; no winter reset
  close(reference.snapshots[21][kind].race, origin + change / 2 + 20);
  close(reference.snapshots[21][kind].overall, origin + change / 2 - 10);
}
const altered = structuredClone(fixture);
altered.snaps[10].drivers.push(row(500, 'newcomer'));
altered.snaps[10].cars.push(row(500, 'newcar'));
const alteredReference = buildRatingReference(altered, 'fixture');
// (the levels; the drivers' scale follows the spread of the leading drivers both ways, by design, so it is checked below)
const levels = (snapshots) => snapshots.map(({ drivers, cars }) => ({ drivers, cars }));
assert.deepEqual(
  levels(alteredReference.snapshots.slice(0, 11)),
  levels(reference.snapshots.slice(0, 11)),
  'lineup changes have no immediate effect',
);
assert.notDeepEqual(alteredReference.snapshots[11], reference.snapshots[11], 'the following weekend incorporates the new field slowly');
const prefix = buildRatingReference({ snaps: fixture.snaps.slice(0, 10) }, 'fixture');
assert.deepEqual(levels(prefix.snapshots), levels(reference.snapshots.slice(0, 10)), 'future weekends do not revise the levels');
// The drivers' field is the season's regular drivers (in at least half its races); the cars' is the 10 highest-rated, ranked for each output.
const field = (prefix, count, start, step) => Array.from({ length: count }, (_, index) => row(start + step * index, `${prefix}${index}`));
const season = (drivers, cars, weekends = 4) =>
  Array.from({ length: weekends }, (_, index) => ({
    raceId: index,
    year: 2000,
    drivers: structuredClone(drivers),
    cars: structuredClone(cars),
  }));
const fullGrid = { snaps: season(field('d', 20, 1000, 2), field('c', 10, 1000, 4)) };
const largeGrid = structuredClone(fullGrid);
largeGrid.snaps[0].drivers.push(...field('part-timer', 8, 900, 1)); // in one race of four: not regulars
largeGrid.snaps[0].cars.push(...field('backmarker', 4, 900, 1)); // below the 10 highest-rated cars
const fullGridReference = buildRatingReference(fullGrid, 'fixture').snapshots[0];
assert.deepEqual(
  buildRatingReference(largeGrid, 'fixture').snapshots[0],
  fullGridReference,
  'part-time drivers and cars below the reference field do not move it',
);
const regularBackmarkers = structuredClone(fullGrid);
for (const snapshot of regularBackmarkers.snaps) snapshot.drivers.push(...field('backmarker', 8, 900, 1));
assert.ok(
  buildRatingReference(regularBackmarkers, 'fixture').snapshots[0].drivers.qual < fullGridReference.drivers.qual,
  'regular backmarkers are part of the field of the drivers',
);
// With the starts given, a driver who entered every race but started none (did not qualify) is not a regular.
const withNonStarters = structuredClone(regularBackmarkers);
const started = new Set(
  withNonStarters.snaps.flatMap((snapshot) =>
    snapshot.drivers.filter((driver) => driver.driverId.startsWith('d')).map((driver) => `${snapshot.raceId}|${driver.driverId}`),
  ),
);
assert.deepEqual(
  buildRatingReference(withNonStarters, 'fixture', started).snapshots[0].drivers,
  fullGridReference.drivers,
  'non-starters are not regulars',
);
close(fullGridReference.drivers.qual, 1019);
close(fullGridReference.drivers.race, 1039);
close(fullGridReference.drivers.overall, 1009);
close(fullGridReference.cars.qual, 1018);
const smallGrid = {
  snaps: [{ raceId: 0, drivers: [row(1000, 'a'), row(1010, 'b'), row(1050, 'c')], cars: [row(1000, 'a'), row(1100, 'b')] }],
};
const smallGridReference = buildRatingReference(smallGrid, 'fixture').snapshots[0];
close(smallGridReference.drivers.qual, 1010); // a median, not the mean of 1,020
close(smallGridReference.cars.qual, 1050);
const displayedFixture = centredRatings(fixture, reference, 'fixture');
close(displayedFixture.snaps[0].drivers[0].qual, 1000);
close(displayedFixture.snaps[1].drivers[0].qual, 1020); // no forced field mean
// The drivers' scale: the spread of the 10 leading drivers in the reference seasons over their spread at the time, so that a field twice as
// spread out shows half the points (a spread that is constant gives 1).
const spreadField = (year, step) => ({ raceId: `${year}`, year, drivers: field('d', 10, 1000, step), cars: field('c', 10, 1000, 4) });
const eras = buildRatingReference({ snaps: [spreadField(1955, 8), spreadField(REFERENCE_SPREAD_SEASONS[0], 4)] }, 'fixture');
assert.equal(SPREAD_FIELD_SIZE, 10);
assert.ok(eras.snapshots[0].driverScale.overall < 1 && eras.snapshots[1].driverScale.overall > eras.snapshots[0].driverScale.overall);
const steady = buildRatingReference({ snaps: [spreadField(1955, 4), spreadField(REFERENCE_SPREAD_SEASONS[0], 4)] }, 'fixture');
for (const snapshot of steady.snapshots) for (const output of ['qual', 'race', 'overall']) close(snapshot.driverScale[output], 1);
const scaledEra = centredRatings(
  { snaps: eras.snapshots.map((_, index) => [spreadField(1955, 8), spreadField(REFERENCE_SPREAD_SEASONS[0], 4)][index]) },
  eras,
  'fixture',
);
const [best, second] = scaledEra.snaps[0].drivers.slice(-2).reverse();
close(best.overall - second.overall, 8 * eras.snapshots[0].driverScale.overall); // a gap of the 1950s, in points of the reference seasons
assert.throws(() => centredRatings(fixture, { ...reference, spread: { ...reference.spread, fieldSize: 20 } }, 'fixture'), /match/);
assert.throws(() => centredRatings(fixture, reference, 'wrong'), /match/);
assert.throws(() => centredRatings(fixture, { ...reference, halfLife: 10 }, 'fixture'), /match/);
assert.throws(() => centredRatings(fixture, { ...reference, format: 1 }, 'fixture'), /match/);
assert.throws(() => centredRatings(fixture, { ...reference, fieldSize: { drivers: 22, cars: 10 } }, 'fixture'), /match/);
assert.throws(() => centredRatings(fixture, { ...reference, snapshots: [] }, 'fixture'), /Missing/);

// The site centres the historical ratings, whose latest weekend is the filtered one; forecasts read the filtered model.
const filtered = deserialize(await readFile('data/model.json', 'utf8'));
const retrospective = deserialize(await readFile('data/retrospective.json', 'utf8'));
const referenceFile = JSON.parse(await readFile('data/rating-reference.json', 'utf8'));
assert.deepEqual(
  referenceFile,
  {
    ...buildRatingReference(
      retrospective.model,
      retrospective.refitHash,
      startsOf(await readFile('data/results.csv', 'utf8'), await readFile('data/status.csv', 'utf8')),
    ),
    licence: retrospective.licence,
  },
  'saved reference is current',
);
const model = withHistories(filtered.model);
const historicalModel = withAnnualUncertainty(retrospective.model);
const historical = withHistories(historicalModel);
const original = structuredClone(model);
const originalHistorical = structuredClone(historical);
const latest = model.snaps.at(-1);
const predictions = (raw) => {
  const forecast = prepareUnifiedForecast(raw);
  return latest.drivers.flatMap((a, index) =>
    latest.drivers.slice(index + 1).map((b) => ({
      beforeWeekend: forecast(a.driverId, b.driverId),
      withGrid: forecast(a.driverId, b.driverId, { gridA: 1, gridB: 5 }),
    })),
  );
};
const scenarios = (raw) => {
  const [a, b] = latest.drivers;
  return ['latest', 'prime', 'date'].map((kind) =>
    scenarioForecast(
      raw,
      { driverId: a.driverId, when: kind === 'date' ? { kind, date: raw.dh.get(a.driverId)[0].date } : { kind } },
      { driverId: b.driverId, when: { kind: 'latest' } },
    ),
  );
};
const forecastsBefore = predictions(model);
const scenariosBefore = scenarios(historical);
const displayed = centredRatings(historicalModel, referenceFile, retrospective.refitHash);
assert.equal(
  displayed.forecastState,
  historicalModel.forecastState,
  'the displayed ratings carry the forecast state, for the head to head',
);
assert.deepEqual(model, original, 'projection does not mutate any model value');
assert.deepEqual(historical, originalHistorical, 'projection does not mutate any historical value');
assert.deepEqual(
  predictions(model),
  forecastsBefore,
  'all current forecasts, timing intervals and known-grid forecasts are exactly unchanged',
);
assert.deepEqual(scenarios(historical), scenariosBefore, 'latest, peak and mixed-date scenarios are exactly unchanged');

let pairs = 0;
let maximumGapDifference = 0;
for (const [index, snapshot] of historical.snaps.entries())
  for (const kind of ['drivers', 'cars']) {
    const rows = displayed.snaps[index][kind];
    for (const [position, raw] of snapshot[kind].entries()) {
      const scales = referenceFile.snapshots.find((item) => String(item.raceId) === String(snapshot.raceId)).driverScale;
      const scaleOf = (output) => (kind === 'drivers' ? scales[output] : 1);
      for (const [key, value] of Object.entries(raw))
        if (!['qual', 'race', 'overall', 'combined', 'qualSd', 'raceSd', 'overallSd', 'combinedSd'].includes(key))
          assert.deepEqual(rows[position][key], value, `${kind}.${key} unchanged`);
      assert.equal(rows[position].combined, rows[position].overall);
      close(rows[position].overallSd, raw.overallSd * scaleOf('overall'));
      for (let other = 0; other < position; other++)
        for (const output of ['qual', 'race', 'overall']) {
          // a gap of the weekend is the model's, in points of the reference seasons (drivers) or as it is (cars)
          const difference = Math.abs(
            rows[position][output] - rows[other][output] - (raw[output] - snapshot[kind][other][output]) * scaleOf(output),
          );
          maximumGapDifference = Math.max(maximumGapDifference, difference);
          assert.ok(difference < 1e-9);
          pairs++;
        }
    }
  }

const latestFile = deserialize(await readFile('data/retrospective-latest.json', 'utf8'));
const firstScreen = centredRatings(latestFile.model, referenceFile, latestFile.refitHash);
for (const [type, history, kind] of [
  ['driver', 'dh', 'drivers'],
  ['car', 'ch', 'cars'],
]) {
  assert.deepEqual(firstScreen.snaps[0][kind], displayed.snaps.at(-1)[kind]);
  for (const output of ['qual', 'race', 'overall']) {
    const earlyRows = ratingRows(firstScreen, 0, type, output);
    const fullRows = ratingRows(displayed, displayed.snaps.length - 1, type, output);
    for (const [index, early] of earlyRows.entries()) {
      const full = fullRows[index];
      assert.equal(early.id, full.id);
      assert.equal(early.value, full.value);
      assert.equal(early.change, full.change, 'no value or change flash when full history loads');
    }
  }
  for (const [id, points] of displayed[history]) {
    const rawPoints = historical[history].get(id);
    for (const [index, point] of points.entries()) {
      const datedReference = referenceFile.snapshots.find((snapshot) => String(snapshot.raceId) === String(point.raceId));
      close(
        point.overall,
        1000 + (rawPoints[index].overall - datedReference[kind].overall) * (kind === 'drivers' ? datedReference.driverScale.overall : 1),
      );
    }
  }
}
// Return after an absence: changes compare the two actual appearance dates, not adjacent field references.
const returning = structuredClone(fixture);
returning.snaps[1].drivers = [row(1500, '2')];
const returningReference = buildRatingReference(returning, 'fixture');
const returningDisplay = centredRatings(returning, returningReference, 'fixture');
close(
  ratingRows(returningDisplay, 2, 'driver', 'overall')[0].change,
  returningDisplay.snaps[2].drivers[0].overall - returningDisplay.snaps[0].drivers[0].overall,
);

console.log(
  JSON.stringify(
    {
      result: 'PASS',
      refitHash: retrospective.refitHash,
      halfLife: REFERENCE_HALF_LIFE,
      fieldSize: REFERENCE_FIELD_SIZE,
      weekends: historical.snaps.length,
      channelPairGapsChecked: pairs,
      maximumGapDifference,
      currentPairsWithUnchangedForecasts: forecastsBefore.length,
      knownGridPairsWithUnchangedForecasts: forecastsBefore.length,
      unchangedScenarioModes: ['latest', 'prime', 'mixed-date'],
      underlyingModelUnchanged: true,
      firstScreenMatchesFullHistory: true,
      latestOverallMeans: Object.fromEntries(
        ['drivers', 'cars'].map((kind) => [
          kind,
          displayed.snaps.at(-1)[kind].reduce((sum, row) => sum + row.overall, 0) / displayed.snaps.at(-1)[kind].length,
        ]),
      ),
    },
    null,
    2,
  ),
);
