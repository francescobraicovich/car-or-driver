// How far apart the drivers of each era are in rating points, measured two ways from the published historical ratings, against the drivers'
// scale the site applies (site/js/rating-reference.js):
//   1. the spread of the leading drivers: the factor the site applies (the spread of the 10 highest-rated drivers, smoothed, against 2014–2025),
//      averaged by decade;
//   2. the size of the age curve: how much a regular driver's rating changes from one season to the next, rising when young and falling when
//      old, in each era, on the ratings against the level of the field alone (without the drivers' scale). If drivers age alike in every era,
//      the size in points shows what a point is worth.
// Writes research/era-adjustment/rating-spread.json.
//   node research/era-adjustment/measure_rating_spread.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { csv } from '../../packages/core/src/csv.js';
import { deserialize } from '../../packages/core/src/json-serialization.js';
import { withAnnualUncertainty } from '../../site/js/retrospective-uncertainty.js';

const ERAS = [
  [1950, 1969],
  [1970, 1993],
  [1994, 2026],
];
const YOUNG = [18, 29];
const OLD = [34, 60];

const retrospective = deserialize(await readFile('data/retrospective.json', 'utf8'));
const reference = JSON.parse(await readFile('data/rating-reference.json', 'utf8'));
const model = withAnnualUncertainty(retrospective.model);
const byRace = new Map(reference.snapshots.map((snapshot) => [String(snapshot.raceId), snapshot]));
const born = new Map(csv(await readFile('data/drivers.csv', 'utf8')).map((driver) => [driver.driverId, driver.dob]));
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const standardError = (values) =>
  Math.sqrt(values.reduce((sum, value) => sum + (value - mean(values)) ** 2, 0) / (values.length - 1) / values.length);

// 1. The factor applied, by decade.
const factors = {};
for (const snapshot of model.snaps) {
  const decade = Math.floor(snapshot.year / 10) * 10;
  (factors[decade] ??= []).push(byRace.get(String(snapshot.raceId)).driverScale.overall);
}
const appliedFactor = Object.fromEntries(
  Object.entries(factors).map(([decade, values]) => [decade, Math.round(mean(values) * 1000) / 1000]),
);

// 2. The size of the age curve: a regular's average rating in a season (against the level of the field alone), and its change to the next.
const seasons = new Map();
for (const snapshot of model.snaps) {
  const level = byRace.get(String(snapshot.raceId)).drivers.overall;
  const season = seasons.get(snapshot.year) ?? { races: 0, drivers: new Map() };
  season.races++;
  for (const row of snapshot.drivers) {
    const sums = season.drivers.get(row.driverId) ?? [0, 0];
    sums[0] += 1000 + row.overall - level;
    sums[1]++;
    season.drivers.set(row.driverId, sums);
  }
  seasons.set(snapshot.year, season);
}
const regular = new Map();
for (const [year, season] of seasons)
  for (const [driverId, [sum, count]] of season.drivers) if (count >= season.races / 2) regular.set(`${driverId}|${year}`, sum / count);
const changes = ERAS.map(() => ({ young: [], old: [] }));
for (const [key, rating] of regular) {
  const [driverId, year] = key.split('|');
  const next = regular.get(`${driverId}|${+year + 1}`);
  const birthYear = Number(String(born.get(driverId) ?? '').slice(0, 4));
  if (next === undefined || !birthYear) continue;
  const age = +year - birthYear;
  const era = ERAS.findIndex(([first, last]) => +year >= first && +year <= last);
  if (age >= YOUNG[0] && age <= YOUNG[1]) changes[era].young.push(next - rating);
  if (age >= OLD[0] && age <= OLD[1]) changes[era].old.push(next - rating);
}
const modern = mean(changes.at(-1).young) - mean(changes.at(-1).old);
const ageCurve = ERAS.map(([first, last], index) => {
  const { young, old } = changes[index];
  const size = mean(young) - mean(old);
  return {
    seasons: `${first}–${last}`,
    youngPairs: young.length,
    oldPairs: old.length,
    riseWhenYoung: Math.round(mean(young) * 10) / 10,
    fallWhenOld: Math.round(mean(old) * 10) / 10,
    size: Math.round(size * 10) / 10,
    sizeStandardError: Math.round(Math.hypot(standardError(young), standardError(old)) * 10) / 10,
    impliedFactor: Math.round((modern / size) * 1000) / 1000, // a point of the era in points of 1994–2026
  };
});
// The factor applied, averaged over the same eras, beside what the age curve implies.
const appliedByEra = ERAS.map(([first, last]) =>
  mean(
    model.snaps
      .filter((snapshot) => snapshot.year >= first && snapshot.year <= last)
      .map((snapshot) => byRace.get(String(snapshot.raceId)).driverScale.overall),
  ),
);
const result = {
  refitHash: retrospective.refitHash,
  appliedFactorByDecade: appliedFactor,
  ageCurve: ageCurve.map((era, index) => ({
    ...era,
    appliedFactorRelativeToModern: Math.round((appliedByEra[index] / appliedByEra.at(-1)) * 1000) / 1000,
  })),
};
await writeFile('research/era-adjustment/rating-spread.json', `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
