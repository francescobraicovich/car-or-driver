// Are the all-time rankings balanced across eras? For each decade: how many of the 50 best drivers (and 30 best cars) peak in it, against how
// many an even chance would give each driver (or car) with a peak, and their average place. The peak is the Insights' (sustained-peak.js); a
// driver's counts after 20 Grand Prix starts. Drivers are measured as the site measures them (data/rating-reference.json) and, for
// comparison, against the 20 highest-rated entrants as before the regular drivers set the level. Cars are ranked as the site ranks them (each
// season of a car, against the dominant cars of its era: site/js/car-seasons.js; an even share is then one per season) and, for comparison, once
// per team by its best run, with and without three spread scales; none of those was adopted. Writes research/era-adjustment/decade-balance.json.
//   node research/era-adjustment/measure_decade_balance.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { csv } from '../../packages/core/src/csv.js';
import { deserialize } from '../../packages/core/src/json-serialization.js';
import { startsOf } from '../../tools/race-starts.mjs';
import { carSeasons } from '../../site/js/car-seasons.js';
import { sustainedPeak } from '../../site/js/sustained-peak.js';

const DRIVER_PEAK_MINIMUM_STARTS = 20;
const LEVEL_HALF_LIFE = 20;
const SPREAD_HALF_LIFE = 60;
const REFERENCE_SEASONS = [2014, 2025];

const retrospective = deserialize(await readFile('data/retrospective.json', 'utf8'));
const reference = JSON.parse(await readFile('data/rating-reference.json', 'utf8'));
const [resultsText, statusText, racesText] = await Promise.all(
  ['results.csv', 'status.csv', 'races.csv'].map((name) => readFile(`data/${name}`, 'utf8')),
);
const snaps = retrospective.model.snaps;
const byRace = new Map(reference.snapshots.map((snapshot) => [String(snapshot.raceId), snapshot]));
const dates = new Map(csv(racesText).map((race) => [race.raceId, race.date]));
const startDates = new Map();
for (const key of startsOf(resultsText, statusText)) {
  const [raceId, driverId] = key.split('|');
  startDates.set(driverId, [...(startDates.get(driverId) ?? []), dates.get(raceId)]);
}
const startsThrough = (driverId, date) => (startDates.get(driverId) ?? []).filter((day) => day <= date).length;

const quantile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * p;
  return sorted[Math.floor(at)] + (sorted[Math.ceil(at)] - sorted[Math.floor(at)]) * (at - Math.floor(at));
};
const followed = (values) => {
  const weight = 1 - 2 ** (-1 / LEVEL_HALF_LIFE);
  let value = null;
  return values.map((level, index) => (value = value === null ? level : value + weight * (values[index - 1] - value)));
};
const smoothedBothWays = (values) => {
  const weight = 1 - 2 ** (-1 / SPREAD_HALF_LIFE);
  const pass = (list) => {
    let value = list[0];
    return list.map((item) => (value += weight * (item - value)));
  };
  return pass(pass(values).reverse()).reverse();
};
const toReference = (spreads) => {
  const chosen = spreads.filter((_, index) => snaps[index].year >= REFERENCE_SEASONS[0] && snaps[index].year <= REFERENCE_SEASONS[1]);
  const target = chosen.reduce((sum, value) => sum + value, 0) / chosen.length;
  return spreads.map((spread) => target / spread);
};
const highest = (rows, count) =>
  rows
    .map((row) => row.overall)
    .sort((a, b) => b - a)
    .slice(0, count);
const spreadOf = (values) => quantile(values, 0.75) - quantile(values, 0.25);

/** The decades of the `count` best peaks: entities, places, the places an even chance gives, and the average place. */
function balance(kind, levels, scales, count) {
  const key = kind === 'drivers' ? 'driverId' : 'constructorId';
  const series = new Map();
  snaps.forEach((snapshot, index) => {
    for (const row of snapshot[kind]) {
      if (kind === 'drivers' && startsThrough(row.driverId, snapshot.date) < DRIVER_PEAK_MINIMUM_STARTS) continue;
      const rows = series.get(row[key]) ?? [];
      rows.push({ date: snapshot.date, year: snapshot.year, name: row.name, rating: 1000 + (row.overall - levels[index]) * scales[index] });
      series.set(row[key], rows);
    }
  });
  const peaks = [...series.values()]
    .map((rows) => sustainedPeak(rows))
    .filter(Boolean)
    .map((peak) => ({ name: peak.last.name, rating: peak.rating, decade: `${Math.floor(peak.last.year / 10) * 10}s` }))
    .sort((a, b) => b.rating - a.rating);
  const decades = [...new Set(peaks.map((peak) => peak.decade))].sort().map((decade) => {
    const places = peaks
      .slice(0, count)
      .map((peak, index) => [peak, index + 1])
      .filter(([peak]) => peak.decade === decade)
      .map(([, place]) => place);
    const entities = peaks.filter((peak) => peak.decade === decade).length;
    return {
      decade,
      withPeak: entities,
      places: places.length,
      evenChance: Math.round(((count * entities) / peaks.length) * 10) / 10,
      averagePlace: places.length ? Math.round((places.reduce((sum, place) => sum + place, 0) / places.length) * 10) / 10 : null,
    };
  });
  return { top: peaks.slice(0, 15).map((peak) => `${peak.name} ${Math.round(peak.rating)}`), decades };
}

/** The decades of the 30 most dominant car-seasons, as the site ranks them. */
function carSeasonBalance() {
  const ranking = carSeasons(snaps);
  const seasons = [...new Set(ranking.map((row) => row.year))];
  const decadeOf = (year) => `${Math.floor(year / 10) * 10}s`;
  const decades = [...new Set(seasons.map(decadeOf))].sort().map((decade) => {
    const places = ranking.slice(0, 30).flatMap((row, index) => (decadeOf(row.year) === decade ? [index + 1] : []));
    return {
      decade,
      seasons: seasons.filter((year) => decadeOf(year) === decade).length,
      places: places.length,
      evenChance: Math.round(((30 * seasons.filter((year) => decadeOf(year) === decade).length) / seasons.length) * 10) / 10,
      averagePlace: places.length ? Math.round((places.reduce((sum, place) => sum + place, 0) / places.length) * 10) / 10 : null,
    };
  });
  return { top: ranking.slice(0, 15).map((row) => `${row.name} ${row.year} ${Math.round(row.chance)}%`), decades };
}

const ones = snaps.map(() => 1);
const site = (kind) => snaps.map((snapshot) => byRace.get(String(snapshot.raceId))[kind].overall);
const driverScale = snaps.map((snapshot) => byRace.get(String(snapshot.raceId)).driverScale.overall);
const regularCars = (() => {
  const counts = new Map();
  const races = new Map();
  for (const snapshot of snaps) {
    races.set(snapshot.year, (races.get(snapshot.year) ?? 0) + 1);
    for (const car of snapshot.cars)
      counts.set(`${snapshot.year}|${car.constructorId}`, (counts.get(`${snapshot.year}|${car.constructorId}`) ?? 0) + 1);
  }
  return snaps.map((snapshot) =>
    snapshot.cars.filter((car) => counts.get(`${snapshot.year}|${car.constructorId}`) >= races.get(snapshot.year) / 2),
  );
})();
const carLevel = followed(
  regularCars.map((cars) =>
    quantile(
      cars.map((car) => car.overall),
      0.5,
    ),
  ),
);
const carScale = (count) => toReference(smoothedBothWays(regularCars.map((cars) => spreadOf(highest(cars, count)))));
const result = {
  refitHash: retrospective.refitHash,
  drivers: {
    site: balance('drivers', site('drivers'), driverScale, 50),
    twentyHighestRated: balance(
      'drivers',
      followed(snaps.map((snapshot) => quantile(highest(snapshot.drivers, 20), 0.5))),
      toReference(smoothedBothWays(snaps.map((snapshot) => spreadOf(highest(snapshot.drivers, 10))))),
      50,
    ),
  },
  cars: {
    site: carSeasonBalance(),
    oncePerTeam: balance('cars', site('cars'), ones, 30),
    regularCarsScaledBy5Best: balance('cars', carLevel, carScale(5), 30),
    regularCarsScaledBy8Best: balance('cars', carLevel, carScale(8), 30),
    regularCarsScaledByAll: balance('cars', carLevel, carScale(Infinity), 30),
  },
};
await writeFile('research/era-adjustment/decade-balance.json', `${JSON.stringify(result, null, 2)}\n`);
for (const [kind, variants] of Object.entries({ drivers: result.drivers, cars: result.cars }))
  for (const [name, { decades }] of Object.entries(variants))
    console.log(
      `${kind} ${name}: ${decades.map((row) => `${row.decade} ${row.places} (${row.evenChance}, ${row.averagePlace ?? '-'})`).join(' | ')}`,
    );
