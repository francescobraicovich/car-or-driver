import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { deserialize } from '../packages/core/src/json-serialization.js';
import { centredRatings } from '../site/js/rating-reference.js';
import { INSIGHTS_DATA } from '../site/js/insights-data.js';
import { INSIGHT_CARDS, INSIGHT_TOPICS } from '../site/js/insights-cards.js';
import { SUSTAINED_RACES, sustainedPeak } from '../site/js/sustained-peak.js';
import { carSeasons } from '../site/js/car-seasons.js';

const manifest = JSON.parse(await readFile('data/manifest.json', 'utf8'));
const modelBytes = await readFile('data/model.json');
const model = JSON.parse(modelBytes);
const retrospectiveBytes = await readFile('data/retrospective.json');
const referenceBytes = await readFile('data/rating-reference.json');
const retrospective = deserialize(retrospectiveBytes.toString());
const reference = JSON.parse(referenceBytes);
// Grand Prix starts through each date, with the findings' definition of a start.
const NOT_STARTED = new Set(['Did not start', 'Did not qualify', 'Did not prequalify', 'Withdrew']);
const statusNames = new Map(
  (await readFile('data/status.csv', 'utf8'))
    .trim()
    .split('\n')
    .slice(1)
    .map((line) =>
      line
        .trim()
        .split(',')
        .map((cell) => cell.replaceAll('"', '')),
    ),
);
const raceDates = new Map(
  (await readFile('data/races.csv', 'utf8'))
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => [line.split(',')[0], line.match(/\d{4}-\d{2}-\d{2}/)[0]]),
);
const startDates = new Map();
for (const line of (await readFile('data/results.csv', 'utf8')).trim().split('\n').slice(1)) {
  const cells = line.trim().split(',');
  if (NOT_STARTED.has(statusNames.get(cells.at(-1)))) continue;
  if (!startDates.has(cells[2])) startDates.set(cells[2], []);
  startDates.get(cells[2]).push(raceDates.get(cells[1]));
}
const startsThrough = (driverId, date) => (startDates.get(String(driverId)) ?? []).filter((day) => day <= date).length;
assert.deepEqual(INSIGHTS_DATA.dataThrough, manifest.lastRace, 'findings match the race data');
assert.equal(INSIGHTS_DATA.modelSourceHash, model.sourceHash, 'findings match the model source');
assert.equal(INSIGHTS_DATA.modelFileHash, createHash('sha256').update(modelBytes).digest('hex'), 'rebuild findings after any model change');
assert.equal(
  INSIGHTS_DATA.retrospectiveFileHash,
  createHash('sha256').update(retrospectiveBytes).digest('hex'),
  'rebuild findings after retrospective changes',
);
assert.equal(
  INSIGHTS_DATA.ratingReferenceHash,
  createHash('sha256').update(referenceBytes).digest('hex'),
  'rebuild findings after the display reference changes',
);
assert.deepEqual(
  INSIGHT_CARDS.map((card) => card.id),
  [
    'driver-peak-ratings',
    'driver-low-ratings',
    'car-peak-ratings',
    'car-low-ratings',
    'explained-share',
    'circuit-weights',
    'champions',
    'equal-car-titles',
    'career-driver-and-car',
    'teammate-gaps',
    'qualifying-versus-race',
    'ageing',
    'upsets',
  ],
);
for (const card of INSIGHT_CARDS) {
  assert.ok(INSIGHT_TOPICS.some((topic) => topic.id === card.topic));
  assert.ok(card.label.length <= 30);
  assert.ok(card.title.endsWith('?') && card.label.endsWith('?'), `${card.id}: every insight is named as a question`);
  for (const text of [card.title, card.lead(INSIGHTS_DATA), card.body(INSIGHTS_DATA), card.how(INSIGHTS_DATA)]) {
    assert.equal(typeof text, 'string');
    assert.ok(!/undefined|NaN|\[object|null/.test(text), `${card.id}: ${text}`);
  }
}
assert.equal(INSIGHT_TOPICS.length, 3, 'findings have three categories');
assert.deepEqual(
  INSIGHT_TOPICS.flatMap((topic) => INSIGHT_CARDS.filter((card) => card.topic === topic.id).map((card) => card.id)).slice(0, 4),
  ['driver-peak-ratings', 'driver-low-ratings', 'car-peak-ratings', 'car-low-ratings'],
  'the four extremes lead the displayed insights',
);
for (const topic of INSIGHT_TOPICS) assert.ok(INSIGHT_CARDS.some((card) => card.topic === topic.id));
// Compare each extreme with the same displayed weekends used by Ratings and History.
const displayed = centredRatings(retrospective.model, reference, retrospective.refitHash);
// The four extremes are titled "since 1950".
assert.equal(displayed.snaps[0].date.slice(0, 4), '1950', 'the displayed ratings start in 1950');
assert.equal(INSIGHTS_DATA.ratingExtremes.firstYear, 1950, 'the rating extremes say where their data starts');
for (const [kind, identity, keys] of [
  ['drivers', 'driverId', ['driverHigh', 'driverLow']],
  ['cars', 'constructorId', [null, 'carLow']], // (the best cars are ranked by season, below)
]) {
  const ratings = displayed.snaps.flatMap((snap) =>
    snap[kind].map((row) => ({
      id: row[identity],
      name: row.name,
      date: snap.date,
      rating: row.overall,
    })),
  );
  for (const [index, key] of keys.entries()) {
    if (!key) continue;
    const extremes = INSIGHTS_DATA.ratingExtremes[key];
    assert.equal(extremes.length, 25, `${key} lists 25 entities`);
    // (each entity once, checked below by id: two cars of different eras can share a name, as the Mercedes of 1955 and of 2019 do)
    assert.equal(new Set(extremes.map((row) => `${row.name}|${row.date}`)).size, extremes.length);
    const minimumStarts = INSIGHTS_DATA.ratingExtremes[`${key}MinimumStarts`];
    const eligible = minimumStarts ? ratings.filter((rating) => startsThrough(rating.id, rating.date) >= minimumStarts) : ratings;
    if (index === 0) {
      // the highest: each entity's best run of SUSTAINED_RACES weekends (sustained-peak.js, as compute-findings.py computes it)
      assert.equal(INSIGHTS_DATA.ratingExtremes.sustainedRaces, SUSTAINED_RACES);
      const byId = new Map();
      for (const rating of eligible) byId.set(rating.id, [...(byId.get(rating.id) ?? []), rating]);
      const expected = [...byId.values()]
        .map((records) => sustainedPeak(records))
        .filter(Boolean)
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 25);
      assert.deepEqual(
        extremes.map((row) => [row.name, row.date, row.fromYear]),
        expected.map((run) => [run.last.name, run.last.date, run.first.date.slice(0, 4) * 1]),
        `${key}: top 25 sustained peaks`,
      );
      for (const [position, row] of extremes.entries()) {
        assert.ok(Math.abs(row.rating - expected[position].rating) < 0.056, `${key}: ${row.name}`);
        assert.ok(row.places[0] <= position + 1 && position + 1 <= row.places[1], `${key}: ${row.name} is within its range of places`);
        assert.ok(row.dominance > 0 && row.dominance < 100, `${key}: ${row.name} has a dominance`);
      }
    } else {
      const bestById = new Map();
      for (const rating of eligible) {
        const previous = bestById.get(rating.id);
        if (!previous || rating.rating < previous.rating) bestById.set(rating.id, rating);
      }
      const expected = [...bestById.values()].sort((a, b) => a.rating - b.rating).slice(0, 25);
      assert.deepEqual(
        extremes.map((row) => [row.name, row.date]),
        expected.map((row) => [row.name, row.date]),
        `${key}: lowest 25 entities`,
      );
      for (const [position, row] of extremes.entries())
        assert.ok(Math.abs(row.rating - expected[position].rating) < 0.056, `${key}: ${row.name}`);
    }
    for (let position = 1; position < extremes.length; position++)
      assert.ok(
        index === 0
          ? extremes[position - 1].rating >= extremes[position].rating
          : extremes[position - 1].rating <= extremes[position].rating,
      );
  }
}
assert.equal(INSIGHTS_DATA.ratingExtremes.driverHighMinimumStarts, 20, 'driver peaks count from 20 Grand Prix starts');
// The best cars, season by season: the findings match the module the pages use, and a car's chance is measured against its own era.
const bestCars = INSIGHTS_DATA.ratingExtremes.carHigh;
const expectedCars = carSeasons(displayed.snaps).slice(0, 25);
assert.deepEqual(
  bestCars.map((row) => [row.constructorId, row.name, row.year]),
  expectedCars.map((row) => [row.constructorId, row.name, row.year]),
  'the 25 most dominant car-seasons',
);
for (const [position, row] of bestCars.entries())
  for (const field of ['chance', 'ownEra'])
    assert.ok(Math.abs(row[field] - expectedCars[position][field]) < 0.06, `${row.name} ${row.year}`);
{
  // A made-up history: a season twice as spread out as the others, with the same standing, ranks its best car with theirs.
  const weekend = (year, gap) => ({
    year,
    cars: Array.from({ length: 8 }, (_, i) => ({ constructorId: `${i}`, name: `Car ${i}`, overall: 1000 - i * gap - (i ? gap : 0) })),
  });
  const history = (gapOf) =>
    Array.from({ length: 40 }, (_, i) => 1990 + i).flatMap((year) => Array.from({ length: 8 }, () => weekend(year, gapOf(year))));
  const even = carSeasons(history(() => 10)).filter((row) => row.constructorId === '0');
  assert.ok(Math.max(...even.map((row) => row.chance)) - Math.min(...even.map((row) => row.chance)) < 1e-6, 'equal eras rank alike');
  const spreadOut = carSeasons(history((year) => (year < 2010 ? 30 : 10))).filter((row) => row.constructorId === '0');
  const at = (year) => spreadOut.find((row) => row.year === year);
  assert.ok(at(1995).ownEra - at(2020).ownEra > 10, 'the earlier cars were further ahead in their time');
  assert.ok(Math.abs(at(1995).chance - at(2020).chance) < 1, 'and are level once measured against their era');
  assert.equal(carSeasons(history(() => 10).slice(0, 5)).length, 0, 'a season counts from its sixth race');
}
for (const key of ['driverLow', 'carHigh', 'carLow'])
  assert.equal(INSIGHTS_DATA.ratingExtremes[`${key}MinimumStarts`], undefined, `${key} has no minimum`);
const highestDriver = INSIGHT_CARDS.find((card) => card.id === 'driver-peak-ratings');
assert.match(highestDriver.how(INSIGHTS_DATA), /count after 20 Grand Prix starts/);
assert.match(highestDriver.how(INSIGHTS_DATA), /over 10 rated Grands Prix in a row/);
assert.match(INSIGHT_CARDS.find((card) => card.id === 'driver-low-ratings').how(INSIGHTS_DATA), /even short careers/);
const revisedExtremes = {
  ...INSIGHTS_DATA,
  ratingExtremes: {
    ...INSIGHTS_DATA.ratingExtremes,
    driverHigh: [{ name: 'Example Driver', year: 2025, fromYear: 2024, grandPrix: 'Example Grand Prix', rating: 1150 }],
  },
};
assert.match(highestDriver.lead(revisedExtremes), /Example Driver/);
const circuitCard = INSIGHT_CARDS.find((card) => card.id === 'circuit-weights');
const altered = {
  ...INSIGHTS_DATA,
  circuitWeights: [{ name: 'Example Circuit', carWeight: 1, driverWeight: 9 }, ...INSIGHTS_DATA.circuitWeights],
};
assert.match(circuitCard.lead(altered), /Example/);
assert.notEqual(circuitCard.lead(altered), circuitCard.lead(INSIGHTS_DATA), 'circuit headline follows changed model estimates');
const rows = INSIGHTS_DATA.eraTiming;
for (const row of rows) assert.ok(row.minimum <= row.median && row.median <= row.maximum);
console.log('PASS insight selection, current model fingerprint and data-dependent headlines');
