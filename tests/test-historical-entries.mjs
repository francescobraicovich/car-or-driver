// The history before 1994: the races left out, the entries kept, the cars and qualifying times imported from F1DB, and the race-time evidence
// of the years without lap times.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { csv } from '../packages/core/src/csv.js';
import { isExcludedRace, prepareWeekends, separateEntries } from '../packages/core/src/weekends.js';
import { withHistoricalEntries } from '../packages/core/src/historical-entries.js';
import { measurementRows } from '../packages/core/node/unified-evidence.mjs';
import { importHistory } from '../tools/import-f1db-history.mjs';

// The Indianapolis 500 is left out; a Grand Prix is not.
assert.equal(isExcludedRace({ name: 'Indianapolis 500' }), true);
assert.equal(isExcludedRace({ name: 'United States Grand Prix' }), false);

// A shared car gives no result; a driver in two cars keeps the better-classified one; a row without a number is an entry of its own.
const row = (driverId, constructorId, number, positionOrder) => ({ driverId, constructorId, number, positionOrder });
assert.deepEqual(
  separateEntries([
    row('1', 'a', '2', 1),
    row('2', 'a', '2', 1),
    row('3', 'b', '4', 2),
    row('3', 'c', '6', 5),
    row('4', 'd', '\\N', 3),
    row('5', 'd', '\\N', 4),
  ]).map((kept) => `${kept.driverId}${kept.constructorId}`),
  ['3b', '4d', '5d'],
);

// The imported tables give each entry its car and add qualifying times to the races without any; the races with times keep theirs. A withdrawn
// entry without a car in them is left out.
const raw = {
  results: [
    { raceId: '1', driverId: '10', constructorId: '7', number: '3' },
    { raceId: '1', driverId: '11', constructorId: '7', number: '4' },
    { raceId: '1', driverId: '12', constructorId: '7', number: '5', statusId: '54' },
  ],
  status: [{ statusId: '54', status: 'Withdrew' }],
  constructors: [{ constructorId: '7', name: 'Cooper-Climax' }],
  qualifying: [{ raceId: '2', driverId: '10', q1: '1:30.000' }],
};
const joined = withHistoricalEntries(raw, {
  cars: [
    { raceId: '1', driverId: '10', number: '3', constructorId: '10001', constructorName: 'Cooper' },
    { raceId: '1', driverId: '11', number: '4', constructorId: '10002', constructorName: 'Cooper (R.R.C. Walker Racing Team)' },
  ],
  qualifying: [
    { raceId: '1', driverId: '10', q1: '1:40.000' },
    { raceId: '2', driverId: '11', q1: '1:31.000' },
  ],
});
assert.deepEqual(
  joined.results.map((result) => result.constructorId),
  ['10001', '10002'],
);
assert.deepEqual(
  joined.constructors.map((constructor) => constructor.name),
  ['Cooper-Climax', 'Cooper', 'Cooper (R.R.C. Walker Racing Team)'],
);
assert.deepEqual(
  joined.qualifying.map((time) => `${time.raceId}:${time.driverId}`),
  ['2:10', '1:10'],
);

// Without lap times, before 1994, two drivers on the lead lap are compared by race time; from 1994 they are not.
const weekend = (year) => ({
  year,
  info: { raceId: '1' },
  rows: [],
  qrows: [],
  replayObs: [],
  rawRows: [
    { driverId: '10', constructorId: '7', laps: '60', milliseconds: '6000000' },
    { driverId: '11', constructorId: '8', laps: '60', milliseconds: '6060000' },
    { driverId: '12', constructorId: '8', laps: '59', milliseconds: '' },
  ],
});
const [timed] = measurementRows(weekend(1960), new Map(), new Map());
assert.equal(timed.source, 'raceTime');
assert.equal(timed.channel, 1);
assert.ok(Math.abs(timed.target - (2 * 60000) / 12060000) < 1e-12, 'the race-time margin is the relative gap');
assert.deepEqual(measurementRows(weekend(1994), new Map(), new Map()), []);

// The weekends start in the year asked for, without the Indianapolis 500, and from FIRST_YEAR by default.
const races = [
  { raceId: '1', year: '1960', round: '1', name: 'Argentine Grand Prix', date: '1960-02-07' },
  { raceId: '2', year: '1960', round: '2', name: 'Indianapolis 500', date: '1960-05-30' },
  { raceId: '3', year: '1994', round: '1', name: 'Brazilian Grand Prix', date: '1994-03-27' },
];
const results = races.map((race) => ({
  raceId: race.raceId,
  driverId: '10',
  constructorId: '7',
  number: '3',
  positionOrder: '1',
  statusId: '1',
}));
const data = { results, qualifying: [], races, drivers: [{ driverId: '10' }], constructors: [{ constructorId: '7' }], status: [] };
assert.deepEqual(
  prepareWeekends(data, { firstYear: 1950 }).weekends.map((prepared) => prepared.rid),
  ['1', '3'],
);
assert.deepEqual(
  prepareWeekends(data).weekends.map((prepared) => prepared.rid),
  ['3'],
);

// The importer: drivers matched on car number and surname; the works team keeps the chassis maker's car, another team's car is its own; a maker
// that raced on into 1994 keeps the id of the race tables.
const f1db = {
  'f1db-drivers.csv': [
    { id: 'jim-clark', lastName: 'Clark' },
    { id: 'stirling-moss', lastName: 'Moss' },
    { id: 'mika-hakkinen', lastName: 'Häkkinen' },
  ],
  'f1db-constructors.csv': [{ id: 'lotus', name: 'Lotus' }],
  'f1db-entrants.csv': [
    { id: 'team-lotus', name: 'Team Lotus' },
    { id: 'rob-walker', name: 'R.R.C. Walker Racing Team' },
  ],
  'f1db-seasons-entrants-drivers.csv': [
    { year: '1961', entrantId: 'team-lotus', constructorId: 'lotus', driverId: 'jim-clark', rounds: '1;2', testDriver: 'false' },
    { year: '1961', entrantId: 'rob-walker', constructorId: 'lotus', driverId: 'stirling-moss', rounds: '1', testDriver: 'false' },
  ],
  'f1db-races-race-results.csv': [
    { year: '1961', round: '1', driverNumber: '28', driverId: 'jim-clark', constructorId: 'lotus' },
    { year: '1961', round: '1', driverNumber: '20', driverId: 'stirling-moss', constructorId: 'lotus' },
    { year: '1994', round: '1', driverNumber: '7', driverId: 'mika-hakkinen', constructorId: 'lotus' },
  ],
  'f1db-races-qualifying-results.csv': [
    {
      year: '1961',
      round: '1',
      driverNumber: '28',
      driverId: 'jim-clark',
      constructorId: 'lotus',
      positionNumber: '3',
      timeMillis: '100500',
    },
    {
      year: '1961',
      round: '1',
      driverNumber: '20',
      driverId: 'stirling-moss',
      constructorId: 'lotus',
      positionNumber: '1',
      timeMillis: '99000',
    },
  ],
};
const local = {
  'races.csv': [
    { raceId: '100', year: '1961', round: '1', name: 'Monaco Grand Prix' },
    { raceId: '200', year: '1994', round: '1', name: 'Brazilian Grand Prix' },
  ],
  'drivers.csv': [
    { driverId: '1', surname: 'Clark' },
    { driverId: '2', surname: 'Moss' },
    { driverId: '3', surname: 'Häkkinen' },
  ],
  'constructors.csv': [
    { constructorId: '9', name: 'Lotus-Climax' },
    { constructorId: '32', name: 'Team Lotus' },
  ],
  'results.csv': [
    { raceId: '100', driverId: '1', constructorId: '9', number: '28' },
    { raceId: '100', driverId: '2', constructorId: '9', number: '20' },
    { raceId: '200', driverId: '3', constructorId: '32', number: '7' },
  ],
};
const imported = importHistory(f1db, local);
assert.deepEqual(
  imported.carRows.map((car) => [car.driverId, car.constructorId, car.constructorName]),
  [
    ['1', '32', 'Team Lotus'],
    ['2', '10001', 'Lotus (R.R.C. Walker Racing Team)'],
  ],
);
assert.deepEqual(
  imported.qualifyingRows.map((time) => [time.driverId, time.constructorId, time.q1]),
  [
    ['1', '32', '1:40.500'],
    ['2', '10001', '1:39.000'],
  ],
);

// The committed tables: every row names a race before 1994 that is not the Indianapolis 500, and the times parse.
const [cars, times, allRaces] = await Promise.all(
  ['data/cars-1950-1993.csv', 'data/qualifying-1950-1993.csv', 'data/races.csv'].map(async (file) => csv(await readFile(file, 'utf8'))),
);
const raceOf = new Map(allRaces.map((race) => [race.raceId, race]));
for (const entry of [...cars, ...times]) {
  const race = raceOf.get(entry.raceId);
  assert.ok(race && +race.year >= 1950 && +race.year < 1994 && !isExcludedRace(race), `historical row in race ${entry.raceId}`);
}
assert.ok(
  times.every((time) => /^\d+:\d{2}\.\d{3}$/.test(time.q1)),
  'every historical qualifying time is m:ss.sss',
);
assert.ok(cars.length > 13000 && times.length > 13000, 'the historical tables cover the entries of 1950 to 1993');
console.log('historical entries: ok');
