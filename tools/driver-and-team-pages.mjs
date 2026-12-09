// The pages of the drivers, the teams and the pairs of teammates, written by the publishing script (tools/build-pages.mjs) from the same displayed
// ratings as Ratings and History: the retrospective ratings with their yearly uncertainty, on the 20-weekend display reference
// (site/js/model-loader.js). A driver's peak counts only after 20 Grand Prix starts, as in the Insights (packages/research/python/compute-findings.py).
// Every number comes from the data, so the pages change with each Grand Prix; the words never name a driver by a pronoun.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { csv } from '../packages/core/src/csv.js';
import { deserialize } from '../packages/core/src/json-serialization.js';
import { centredRatings } from '../site/js/rating-reference.js';
import { withAnnualUncertainty } from '../site/js/retrospective-uncertainty.js';
import { pageTitle } from '../site/js/page-metadata.js';
import { INSIGHT_PAGES } from '../site/js/insight-page-metadata.js';
import { comparisonPath, seasonPath, TEAMMATE_PAGE_MINIMUM_RACES, teammatePath } from '../site/js/page-addresses.js';
import { comparedPairs, questionPool } from '../site/js/question-pool.js';
import { INSIGHTS_DATA } from '../site/js/insights-data.js';
import { carSeasons, MINIMUM_RACES } from '../site/js/car-seasons.js';
import { addressName, breadcrumbData, documentPage, escapeHtml, headTags } from './page-template.mjs';
import { CHART, chartScale, chartYears, ratingChart } from '../site/js/rating-chart.js';
import { fieldChart, placeChart, yearSpans } from './car-season-charts.mjs';
import { dashboardRegion } from '../site/js/dashboard-region.js';
import { sustainedPeak, LONGEST_BREAK_DAYS, SUSTAINED_RACES } from '../site/js/sustained-peak.js';
import {
  chainData,
  neighbourhoodData,
  neighbourhoodFigure,
  teammateChains,
  teammateLinks,
} from '../site/js/teammate-neighbourhood-chart.js';
import { FIRST_YEAR, isExcludedRace, separateEntries } from '../packages/core/src/weekends.js';
import { withHistoricalEntries } from '../packages/core/src/historical-entries.js';
import { parseQualTime } from '../packages/core/src/qualifying.js';
import { headToHeadForecasts } from '../site/js/head-to-head-forecasts.js';
import { headToHeadPanels, pageData, pairAddress, percent } from '../site/js/head-to-head-content.js';
import { driverListing, pairListing, readListingRecord, teamListing } from './search-engine-listing.mjs';

export const DRIVER_PEAK_MINIMUM_STARTS = 20; // as DRIVER_PEAK_MINIMUM_STARTS in compute-findings.py
const NOT_STARTED = ['Did not start', 'Did not qualify', 'Did not prequalify', 'Withdrew']; // as NOT_STARTED in compute-findings.py

const rounded = (value) => Math.round(value);
const signed = (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(Math.round(value))}`;
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const yearSpan = (first, last) => (first === last ? String(first) : `${first}–${last}`);
const listOf = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** Each driver's Grand Prix start dates, in order, from the results tables (a start: any result but did not start, qualify or prequalify, or withdrew). */
async function startDates(root) {
  const table = async (name) => csv(await readFile(join(root, 'data', name), 'utf8'));
  const [results, races, statuses] = await Promise.all([table('results.csv'), table('races.csv'), table('status.csv')]);
  const dateOf = new Map(races.map((race) => [race.raceId, race.date]));
  const notStarted = new Set(statuses.filter((status) => NOT_STARTED.includes(status.status)).map((status) => status.statusId));
  const dates = new Map();
  for (const result of results) {
    if (notStarted.has(result.statusId)) continue;
    if (!dates.has(result.driverId)) dates.set(result.driverId, []);
    dates.get(result.driverId).push(dateOf.get(result.raceId));
  }
  for (const list of dates.values()) list.sort();
  return dates;
}

/**
 * How often each of two teammates beat the other, over all their weekends together, as the Graph counts it (site/js/graph-view.js): in qualifying,
 * who qualified ahead; in the race, who finished ahead (or, when that cannot be compared, who was faster on matched laps). From the weekly duels in
 * data/teammate-graph.json, keyed by the two ids in order: `${low}:${high}` → { [id]: { qualifying, races } }.
 */
async function duelRecords(root) {
  const graph = JSON.parse(await readFile(join(root, 'data/teammate-graph.json'), 'utf8'));
  const records = new Map();
  for (const snapshot of graph.snapshots)
    for (const [first, second, qualifying, race] of snapshot.duels) {
      const [low, high] = [String(first), String(second)].sort();
      const sign = String(first) === low ? 1 : -1; // (a duel is told from the first driver's side)
      const key = `${low}:${high}`;
      if (!records.has(key)) records.set(key, { [low]: { qualifying: 0, races: 0 }, [high]: { qualifying: 0, races: 0 } });
      const record = records.get(key);
      if (qualifying) record[qualifying * sign > 0 ? low : high].qualifying++;
      if (race) record[race * sign > 0 ? low : high].races++;
    }
  return records;
}

/**
 * The teammate records before 1994, which the teammate graph (from 1994) does not hold, counted as it counts them: in qualifying the faster time
 * of the two in the same car, in the race the better place when both were classified. The cars are those of the historical ratings.
 */
async function historicalDuelRecords(root, records) {
  const table = async (name) => csv(await readFile(join(root, 'data', name), 'utf8'));
  const [results, races, constructors, qualifying, cars, history] = await Promise.all(
    ['results.csv', 'races.csv', 'constructors.csv', 'qualifying.csv', 'cars-1950-1993.csv', 'qualifying-1950-1993.csv'].map(table),
  );
  const raw = withHistoricalEntries({ results, constructors, qualifying }, { cars, qualifying: history });
  const raceOf = new Map(races.map((race) => [String(race.raceId), race]));
  const early = (row) => {
    const race = raceOf.get(String(row.raceId));
    return race && +race.year < FIRST_YEAR && !isExcludedRace(race);
  };
  const byRace = new Map();
  for (const row of raw.results.filter(early)) byRace.set(String(row.raceId), [...(byRace.get(String(row.raceId)) ?? []), row]);
  const times = new Map();
  for (const row of raw.qualifying.filter(early)) times.set(`${row.raceId}|${row.driverId}`, parseQualTime(row.q1));
  const add = (key, winner, kind) => {
    if (!records.has(key)) {
      const [low, high] = key.split(':');
      records.set(key, { [low]: { qualifying: 0, races: 0 }, [high]: { qualifying: 0, races: 0 } });
    }
    records.get(key)[winner][kind]++;
  };
  for (const [raceId, rows] of byRace) {
    const kept = separateEntries(rows.map((row) => ({ ...row, driverId: String(row.driverId), constructorId: String(row.constructorId) })));
    for (let i = 0; i < kept.length; i++)
      for (let j = i + 1; j < kept.length; j++) {
        const [x, y] = [kept[i], kept[j]];
        if (x.constructorId !== y.constructorId) continue;
        const key = [x.driverId, y.driverId].sort().join(':');
        const [tx, ty] = [times.get(`${raceId}|${x.driverId}`), times.get(`${raceId}|${y.driverId}`)];
        if (tx > 0 && ty > 0 && tx !== ty) add(key, tx < ty ? x.driverId : y.driverId, 'qualifying');
        const [px, py] = [x.position, y.position].map((value) => (/^\d+$/.test(String(value)) ? Number(value) : null));
        if (px && py && px !== py) add(key, px < py ? x.driverId : y.driverId, 'races');
      }
  }
  return records;
}

/** How many of `dates` (sorted) are on or before `date`. */
function countUpTo(dates, date) {
  let low = 0;
  let high = dates.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (dates[middle] <= date) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * The displayed ratings of every driver and car at every weekend, as the site shows them, and what the pages say about each.
 * @param {string} root the repository
 */
export async function readRatings(root) {
  const read = async (name) => deserialize(await readFile(join(root, 'data', name), 'utf8'));
  const [retrospective, reference, filtered] = await Promise.all([
    read('retrospective.json'),
    read('rating-reference.json'),
    read('model.json'),
  ]);
  const historical = withAnnualUncertainty(retrospective.model);
  const profiles = { ...retrospective.driverProfiles, ...filtered.driverProfiles }; // (the historical file has the drivers rated only before 1994)
  const display = centredRatings(historical, reference, retrospective.refitHash);
  const people = new Map(csv(await readFile(join(root, 'data/drivers.csv'), 'utf8')).map((person) => [person.driverId, person]));
  const starts = await startDates(root);

  const drivers = new Map();
  const teams = new Map();
  const pairs = new Map();
  for (const snapshot of display.snaps) {
    const weekend = { raceId: String(snapshot.raceId), date: snapshot.date, year: snapshot.year, grandPrix: snapshot.name };
    const carNames = new Map(snapshot.cars.map((car) => [String(car.constructorId), car.name]));
    for (const car of snapshot.cars) {
      const id = String(car.constructorId);
      if (!teams.has(id)) teams.set(id, { id, name: car.name, rows: [], drivers: new Map() });
      teams.get(id).rows.push({ ...weekend, rating: car.overall, sd: car.overallSd });
    }
    const byTeam = new Map();
    for (const row of snapshot.drivers) {
      const id = String(row.driverId);
      const teamId = String(row.constructorId);
      if (!drivers.has(id)) {
        const person = people.get(id);
        drivers.set(id, {
          id,
          name: row.name,
          forename: person?.forename || row.name.split(' ').slice(0, -1).join(' '),
          surname: person?.surname || row.name.split(' ').at(-1),
          nationality: person?.nationality,
          rows: [],
        });
      }
      const rated = { ...weekend, teamId, team: carNames.get(teamId) ?? row.car, rating: row.overall, sd: row.overallSd };
      rated.starts = countUpTo(starts.get(id) ?? [], weekend.date);
      drivers.get(id).rows.push(rated);
      teams.get(teamId)?.drivers.set(id, row.name);
      if (!byTeam.has(teamId)) byTeam.set(teamId, []);
      byTeam.get(teamId).push({ id, rating: row.overall });
    }
    for (const [teamId, mates] of byTeam)
      for (let i = 0; i < mates.length; i++)
        for (let j = i + 1; j < mates.length; j++) {
          const [a, b] = [mates[i], mates[j]].sort((x, y) => (x.id < y.id ? -1 : 1));
          const key = `${a.id}:${b.id}`;
          if (!pairs.has(key)) pairs.set(key, { a: a.id, b: b.id, races: [] });
          pairs.get(key).races.push({ ...weekend, teamId, team: carNames.get(teamId), a: a.rating, b: b.rating });
        }
  }

  // addresses, unique (a name shared by two people would take the id of the second). Those rated from 1994 are given theirs first, in the
  // order they first appear from 1994, so the ratings reaching back to 1950 changed no address; one rated only before shares a name with the
  // year it first appears (the Mercedes of 1954 is /teams/mercedes-1954).
  const assign = (entities, prefix) => {
    const taken = new Set();
    const firstFrom = (entity) => entity.rows.find((row) => row.year >= FIRST_YEAR)?.date ?? null;
    const all = [...entities];
    const modern = all.filter(firstFrom).sort((x, y) => (firstFrom(x) < firstFrom(y) ? -1 : firstFrom(x) > firstFrom(y) ? 1 : 0));
    const earlier = all.filter((entity) => !firstFrom(entity));
    for (const entity of [...modern, ...earlier]) {
      let name = addressName(entity.name);
      if (taken.has(name)) name = firstFrom(entity) ? `${name}-${entity.id}` : `${name}-${entity.rows[0].year}`;
      if (taken.has(name)) name = `${name}-${entity.id}`;
      taken.add(name);
      entity.path = `${prefix}/${name}`;
    }
  };
  assign(drivers.values(), '/drivers');
  assign(teams.values(), '/teams');
  const records = await historicalDuelRecords(root, await duelRecords(root));
  for (const pair of pairs.values()) {
    pair.record = records.get(`${pair.a}:${pair.b}`) ?? { [pair.a]: { qualifying: 0, races: 0 }, [pair.b]: { qualifying: 0, races: 0 } };
    pair.drivers = [drivers.get(pair.a), drivers.get(pair.b)].sort((x, y) => (x.path < y.path ? -1 : 1));
    pair.flip = pair.drivers[0].id !== pair.a; // the ratings of the first named are `b`
    pair.path = teammatePath(pair.drivers[0].path, pair.drivers[1].path);
  }

  for (const driver of drivers.values()) {
    const peakRows = driver.rows.filter((row) => row.starts >= DRIVER_PEAK_MINIMUM_STARTS);
    driver.peak = peakRows.length ? best(peakRows, (x, y) => y.rating - x.rating) : null;
    driver.lowest = best(driver.rows, (x, y) => x.rating - y.rating);
    driver.latest = driver.rows.at(-1);
    driver.first = driver.rows[0].year;
    driver.last = driver.latest.year;
  }
  // the all-time ranking of the Insights (/insights/best-f1-driver-of-all-time): the best run of races, counted after the same starts
  [...drivers.values()]
    .map((driver) => ({ driver, run: sustainedPeak(driver.rows.filter((row) => row.starts >= DRIVER_PEAK_MINIMUM_STARTS)) }))
    .filter(({ run }) => run)
    .sort((x, y) => y.run.rating - x.run.rating)
    .forEach(({ driver, run }, index) => (driver.prime = { ...run, rank: index + 1 }));
  for (const team of teams.values()) {
    team.peak = best(team.rows, (x, y) => y.rating - x.rating);
    team.lowest = best(team.rows, (x, y) => x.rating - y.rating);
    team.latest = team.rows.at(-1);
    team.first = team.rows[0].year;
    team.last = team.latest.year;
  }
  // a name two drivers or two cars share (the Maserati of 1950 and of 1957) is told apart by the years, in the titles of their pages
  for (const entities of [drivers, teams]) {
    const count = new Map();
    for (const entity of entities.values()) count.set(entity.name, (count.get(entity.name) ?? 0) + 1);
    for (const entity of entities.values())
      entity.titleName =
        count.get(entity.name) > 1
          ? `${entity.name} ${entity.first === entity.last ? entity.first : `${entity.first}–${entity.last}`}`
          : entity.name;
  }
  const latest = display.snaps.at(-1);
  // the pairs of drivers compared on a page of their own: the duels the questions of the front page may ask about (question-pool.js), and every
  // pair that has had a page (tools/published-comparison-addresses.json), so that no address once published is lost when the questions change (a
  // pair with a page of teammates has that page instead)
  const byPath = new Map([...drivers.values()].map((driver) => [driver.path.replace('/drivers/', ''), driver.id]));
  const published = JSON.parse(await readFile(join(root, 'tools/published-comparison-addresses.json'), 'utf8')).flatMap((path) => {
    const ids = path
      .replace('/compare/', '')
      .split('-vs-')
      .map((name) => byPath.get(name));
    const together = pairs.get([...ids].sort().join(':'))?.races.length ?? 0;
    return ids.length === 2 && ids.every(Boolean) && together < TEAMMATE_PAGE_MINIMUM_RACES ? [{ ids, path }] : [];
  });
  const compared = new Map([...comparedPairs(display, profiles, INSIGHTS_DATA.champions), ...published].map((pair) => [pair.path, pair]));
  const comparisons = [...compared.values()].map(({ ids, path }) => {
    const pair = ids.map((id) => drivers.get(id)).sort((x, y) => (x.path < y.path ? -1 : 1));
    if (comparisonPath(pair[0].path, pair[1].path) !== path) throw Error(`the front page and the build give ${path} different addresses`);
    return { path, drivers: pair };
  });
  // each finished season: the ratings after its last Grand Prix, and the average over it
  const seasons = [];
  for (const year of new Set(display.snaps.map((snapshot) => snapshot.year))) {
    if (year >= latest.year) continue;
    const last = display.snaps.findLast((snapshot) => snapshot.year === year);
    const average = (rows) => mean(rows.filter((row) => row.year === year).map((row) => row.rating));
    seasons.push({
      year,
      path: seasonPath(year),
      last: { raceId: String(last.raceId), grandPrix: last.name, date: last.date },
      drivers: [...last.drivers]
        .sort((x, y) => y.overall - x.overall)
        .map((row) => {
          const driver = drivers.get(String(row.driverId));
          return { driver, team: teams.get(String(row.constructorId)), rating: row.overall, average: average(driver.rows) };
        }),
      cars: [...last.cars]
        .sort((x, y) => y.overall - x.overall)
        .map((row) => {
          const team = teams.get(String(row.constructorId));
          return { team, rating: row.overall, average: average(team.rows) };
        }),
    });
  }
  return {
    drivers,
    teams,
    pairs,
    comparisons,
    seasons,
    listing: await readListingRecord(root),
    questions: questionPool(display, profiles, INSIGHTS_DATA.champions), // the front page's, which it reads before the ratings
    carSeasons: carSeasons(display.snaps), // the best cars of all time, season by season
    models: { historical: display, filtered: filtered.model }, // for the forecasts of the head to head: the displayed (era-adjusted) ratings
    lastRace: filtered.lastRace,
    firstDate: display.snaps[0].date,
    current: {
      weekend: { year: latest.year, grandPrix: latest.name, date: latest.date },
      drivers: [...latest.drivers]
        .sort((x, y) => y.overall - x.overall)
        .map((row) => ({
          driver: drivers.get(String(row.driverId)),
          rating: row.overall,
          sd: row.overallSd,
          team: teams.get(String(row.constructorId)),
        })),
      cars: [...latest.cars]
        .sort((x, y) => y.overall - x.overall)
        .map((row) => ({ team: teams.get(String(row.constructorId)), rating: row.overall, sd: row.overallSd })),
    },
  };
}

/** The first row by `order`; on a tie, the earliest weekend. */
function best(rows, order) {
  return rows.reduce((found, row) => (order(row, found) < 0 ? row : found));
}

// ── the parts of a page ─────────────────────────────────────────────────

const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const dayOf = (row) => DAY.format(new Date(`${row.date}T00:00:00Z`));
const shortGrandPrix = (name) => name.replace(/ Grand Prix$/, ' GP');
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
const link = (entity) => `<a href="${entity.path}">${escapeHtml(entity.name)}</a>`;
/** A year, linked to the page of its season when the season is over. */
const seasonLink = (ratings, year) => {
  const season = ratings.seasons.find((candidate) => candidate.year === year);
  return season ? `<a href="${season.path}">${year}</a>` : `${year}`;
};
const insightPath = (id) => `/insights/${INSIGHT_PAGES[id].slug}`;

/** The name of a page as the site writes names: what it is (if said), a small first line and a large second (the card of a row in the ratings). */
const nameHeading = (subject, first, second) =>
  `<h1 class="profile-name">${subject ? `<span class="profile-subject">${subject}</span>` : ''}${first ? `<span class="profile-first">${escapeHtml(first)}</span>` : ''}<span class="profile-surname">${second}</span></h1>`;

/** The two figures of a profile: where the driver or car is now, and the peak in red, with its date. */
const figures = (items) =>
  `<div class="profile-figures">${items.map(({ label, value, note, peak, tone }) => `<div class="profile-figure${peak ? ' figure-peak' : ''}${tone ? ` figure-${tone}` : ''}"><span class="figure-label">${label}</span><span class="figure-value">${value}</span><span class="figure-note">${note}</span></div>`).join('')}</div>`;

const buttons = (items) =>
  `<div class="profile-actions">${items.map(([label, href], index) => `<a class="document-button${index === 0 ? ' primary' : ''}" href="${href}">${label}</a>`).join('')}</div>`;

const panel = (title, body, note = '') =>
  `      <section class="document-panel"><h2 class="panel-title">${title}</h2>${note ? `<p class="panel-note">${note}</p>` : ''}${body}</section>`;

/** The current ratings of the drivers or of the cars, as a table (the Ratings page and the lists of drivers and teams show it). */
export function currentTable(ratings, kind) {
  const rows =
    kind === 'drivers'
      ? ratings.current.drivers.map(
          (row, index) =>
            `<tr><td class="number">${index + 1}</td><th scope="row">${link(row.driver)}</th><td>${row.team ? link(row.team) : ''}</td><td class="number rating">${rounded(row.rating)}</td></tr>`,
        )
      : ratings.current.cars.map(
          (row, index) =>
            `<tr><td class="number">${index + 1}</td><th scope="row">${link(row.team)}</th><td class="number rating">${rounded(row.rating)}</td></tr>`,
        );
  const head =
    kind === 'drivers'
      ? '<th scope="col">#</th><th scope="col">Driver</th><th scope="col">Car</th><th scope="col" class="number">Rating</th>'
      : '<th scope="col">#</th><th scope="col">Car</th><th scope="col" class="number">Rating</th>';
  return `<table class="document-table"><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

const page = ({ base, path, title, description, trail, content, data = [], type, listed = true, index = true, layout }) => ({
  path,
  listed,
  html: documentPage({
    head: headTags({ base, path, title, description, type, data: [breadcrumbData(base, trail), ...data], index }),
    content,
    layout,
  }),
});

function teammatesOf(ratings, driver) {
  return [...ratings.pairs.values()]
    .filter((pair) => pair.a === driver.id || pair.b === driver.id)
    .map((pair) => {
      const own = pair.a === driver.id ? 'a' : 'b';
      const other = ratings.drivers.get(own === 'a' ? pair.b : pair.a);
      return {
        pair,
        other,
        qualifying: [pair.record[driver.id].qualifying, pair.record[other.id].qualifying],
        races: [pair.record[driver.id].races, pair.record[other.id].races],
        teams: [...new Set(pair.races.map((race) => ratings.teams.get(race.teamId)))],
        years: yearSpan(pair.races[0].year, pair.races.at(-1).year),
        gap: mean(pair.races.map((race) => race[own] - race[own === 'a' ? 'b' : 'a'])),
        last: pair.races.at(-1).date,
      };
    })
    .sort((x, y) => (x.last < y.last ? 1 : x.last > y.last ? -1 : 0));
}

const GAP_SCALE = 60; // rating points that fill half of a gap bar

const sideOfGap = (gap) => (gap > 0.5 ? 'ahead' : gap < -0.5 ? 'behind' : 'level');

/** Who was ahead more often, qualifying or racing against a teammate: "Won", "Lost" or "Level", with the count ("12–3"). */
function verdict([won, lost]) {
  if (won + lost === 0) return '<span class="verdict-none">—</span>';
  const [side, word] = won > lost ? ['ahead', 'Won'] : won < lost ? ['behind', 'Lost'] : ['level', 'Level'];
  return `<span class="verdict ${side}">${word}</span><b>${won}–${lost}</b>`;
}

/** Every teammate of a driver: qualifying and races each won or lost, and the gap between the ratings; all teammates together first. */
function teammateTable(mates) {
  const total = (kind) => mates.reduce(([won, lost], mate) => [won + mate[kind][0], lost + mate[kind][1]], [0, 0]);
  const together =
    mates.length > 1
      ? `<tr class="teammate-total"><th scope="row">All teammates</th><td>${verdict(total('qualifying'))}</td><td>${verdict(total('races'))}</td><td></td></tr>`
      : '';
  const rows = mates.map(({ other, teams, years, pair, qualifying, races, gap }) => {
    const compare = pair.races.length >= TEAMMATE_PAGE_MINIMUM_RACES ? ` · <a href="${pair.path}">Compare</a>` : '';
    return `<tr><th scope="row">${link(other)}<span class="versus-meta">${listOf(teams.map(link))} · ${years} · ${plural(pair.races.length, 'race')}${compare}</span></th><td>${verdict(qualifying)}</td><td>${verdict(races)}</td><td class="number versus-gap ${sideOfGap(gap)}">${signed(gap)}</td></tr>`;
  });
  return `<table class="document-table teammate-table"><thead><tr><th scope="col">Teammate</th><th scope="col">Qualifying</th><th scope="col">Races</th><th scope="col" class="number">Rating gap</th></tr></thead><tbody>${together}${rows.join('')}</tbody></table>`;
}

/** A list of pairs of teammates: who, where and when, and the gap as a bar either side of level. */
const versusList = (rows) =>
  `<ol class="versus-list">${rows
    .map(({ name, meta, gap }) => {
      const side = sideOfGap(gap);
      return `<li class="versus-row"><span class="versus-who">${name}<span class="versus-meta">${meta}</span></span><span class="versus-bar" aria-hidden="true"><i class="${side}" style="width:${((Math.min(Math.abs(gap), GAP_SCALE) / GAP_SCALE) * 50).toFixed(1)}%"></i></span><span class="versus-gap ${side}">${signed(gap)}</span><span></span></li>`;
    })
    .join('')}</ol>`;

/** The teammates of every driver, by the driver's id. */
function teammatesById(ratings) {
  if (!ratings.teammatesById) {
    ratings.teammatesById = new Map();
    for (const { a, b } of ratings.pairs.values())
      for (const [own, other] of [
        [a, b],
        [b, a],
      ]) {
        if (!ratings.teammatesById.has(own)) ratings.teammatesById.set(own, []);
        ratings.teammatesById.get(own).push(ratings.drivers.get(other));
      }
  }
  return ratings.teammatesById;
}

/**
 * The prime of a driver, the one definition every page uses: the races the all-time ranking takes (the best run of races in a row, after the starts
 * it asks for); for a driver outside the ranking, the best run of as many races, or else every race.
 * @returns {{rating: number, from: string, to: string, races: number}} the average rating, and the first and last date it is taken over
 */
export function primeRun(driver) {
  const run = driver.prime ?? sustainedPeak(driver.rows);
  if (run) return { rating: run.rating, from: run.first.date, to: run.last.date, races: SUSTAINED_RACES };
  const { rows } = driver;
  return { rating: mean(rows.map((row) => row.rating)), from: rows[0].date, to: rows.at(-1).date, races: rows.length };
}

/** A rating, large, and under it where it puts the driver, in words, with the reason where there is no place and the link to the ranking. */
const rankTitle = (kind, rating, title, ranking = '', reason = '') =>
  `<div class="rank-title rank-${kind}">${rating === null ? '' : `<b class="rank-rating">${rating}</b>`}<h2>${title}</h2>${reason ? `<p class="rank-reason">${reason}</p>` : ''}${ranking ? `<p>${ranking}</p>` : ''}</div>`;
/** The words of a rank sentence that take the colour of its rating. */
const rankPlace = (words) => `<span class="rank-place">${words}</span>`;

/** Why a driver has no place in the all-time ranking: the part of its rule (see readRatings, driver.prime) that the career falls short of. */
function unrankedReason(driver) {
  const rule = `The ranking needs ${DRIVER_PEAK_MINIMUM_STARTS} Grand Prix starts, then ${SUSTAINED_RACES} races in a row`;
  const surname = escapeHtml(driver.surname);
  const { starts } = driver.latest;
  if (starts < DRIVER_PEAK_MINIMUM_STARTS) return `${rule}. ${surname} has ${starts || 'no'} start${starts === 1 ? '' : 's'}.`;
  const counted = driver.rows.filter((row) => row.starts >= DRIVER_PEAK_MINIMUM_STARTS).length;
  if (counted < SUSTAINED_RACES)
    return `${rule}. ${surname} has ${starts} starts: only ${counted} race${counted === 1 ? '' : 's'} from the ${ordinal(DRIVER_PEAK_MINIMUM_STARTS)} on.`;
  return `${rule} with no break of more than ${LONGEST_BREAK_DAYS} days. ${surname} never had such a run.`;
}

/** Where a driver stands, as [among every driver at their best, on the current grid (or when the career ended)]. */
function rankTitles(ratings, driver) {
  const surname = escapeHtml(driver.surname);
  const { prime } = driver;
  const allTimeLink = `<a href="${insightPath('driver-peak-ratings')}">All-time ranking</a>`;
  const allTime = prime
    ? rankTitle(
        'prime',
        rounded(prime.rating),
        `Prime ${surname} is the ${rankPlace(`${prime.rank === 1 ? '' : `${ordinal(prime.rank)} `}best driver in F1 history`)}`,
        allTimeLink,
      )
    : rankTitle('prime', null, `${surname} is not in the all-time ranking`, allTimeLink, unrankedReason(driver));
  const place = ratings.current.drivers.findIndex((row) => row.driver === driver);
  const now =
    place >= 0
      ? rankTitle(
          'current',
          rounded(driver.latest.rating),
          `Currently, ${surname} is ${rankPlace(`${ordinal(place + 1)} on the grid`)}`,
          '<a href="/ratings">Current ratings</a>',
        )
      : rankTitle('current', rounded(driver.latest.rating), `${surname} last raced in ${driver.last}`);
  return [allTime, now];
}

/**
 * The ways to the head to head: a link to the latest teammate's, or, for a driver with comparisons of their own, a button that opens the list of
 * them. The list takes no room until it is opened, and its links are in the page for search engines.
 */
function headToHeadChoices(ratings, driver, latestMate) {
  const href = latestMate ? pairAddress(pairPagesByKey(ratings), driver.id, latestMate.id).replace(/&/g, '&amp;') : '/head-to-head';
  const compared = ratings.comparisons.filter((comparison) => comparison.drivers.includes(driver));
  if (!compared.length)
    return {
      control: `<a class="document-button primary" href="${href}">${latestMate ? `Head to head with ${escapeHtml(latestMate.surname)}` : 'Head to head'}</a>`,
      list: '',
    };
  const entries = [
    ...(latestMate
      ? [`<li><a href="${href}">${escapeHtml(latestMate.name)}</a> <span class="versus-meta">latest teammate</span></li>`]
      : []),
    ...compared.map(({ path, drivers }) => `<li><a href="${path}">${escapeHtml(drivers.find((other) => other !== driver).name)}</a></li>`),
  ];
  return {
    control: '<button type="button" class="document-button primary" popovertarget="headToHeadChoices">Head to head with…</button>',
    list: `<div popover id="headToHeadChoices" class="comparison-menu"><p class="panel-title">Head to head with</p><ul class="driver-list">${entries.join('')}</ul><p><a href="/head-to-head">Any other two drivers</a></p></div>`,
  };
}

// ── the pages ───────────────────────────────────────────────────────────

function driverPage(ratings, driver, base) {
  const mates = teammatesOf(ratings, driver);
  const rank = ratings.current.drivers.findIndex((row) => row.driver === driver);
  const surname = escapeHtml(driver.surname);
  const latestMate = mates[0]?.other;
  const historyHref = `/history?v=1&amp;h=driver&amp;drivers=${[driver.id, latestMate?.id].filter(Boolean).join('%2C')}&amp;from=${driver.first}&amp;to=${driver.last}`;
  const chart = dashboardRegion(
    'region-chart',
    'Rating History',
    ratingChart([{ label: driver.name, rows: driver.rows }], `${driver.name}'s driver rating after each Grand Prix`, 'driver', [], {
      height: 210,
    }),
    {
      link: `<a href="${historyHref}">Compare in history</a>`,
      explanation: 'The driver rating after each Grand Prix. The dashed line at 1000 is the level of the leading field.',
    },
  );
  const teammates = mates.length
    ? dashboardRegion('region-teammates', 'Against every teammate', teammateTable(mates), {
        explanation: `Teammates share the car, so beating a teammate is the cleanest measure of a driver. Qualifying counts who qualified ahead; races, who finished ahead (or, when that cannot be compared, who was faster on matched laps). Won or lost goes to whoever was ahead more often. The rating gap is ${surname}’s average rating minus the teammate’s, in their races together.`,
      })
    : '';
  let network = '';
  if (mates.length) {
    const neighbourhood = neighbourhoodData({
      driver,
      teammates: mates.map((mate) => ({ other: mate.other, gap: mate.gap, races: mate.pair.races.length })),
      teammatesOf: (person) => teammatesById(ratings).get(person.id),
      primeOf: (person) => primeRun(person).rating,
    });
    network = dashboardRegion('region-network', 'Teammate Graph', neighbourhoodFigure(neighbourhood), {
      explanation: `${surname}’s teammates and their teammates, and no one further. Across: the average year raced. Up: the rating. Current is the latest rating, or the final one of a driver who has stopped; prime is the best ${SUSTAINED_RACES} races in a row (a driver who never raced that many in a row is placed at the average of all their races).`,
      link: driver.rows.some((row) => row.year >= FIRST_YEAR) ? `<a href="/graph?v=1&amp;driver=${driver.id}">Open in the Graph</a>` : '',
    });
  }
  const headToHead = headToHeadChoices(ratings, driver, latestMate);
  const [allTime, now] = rankTitles(ratings, driver);
  // two halves, so that the line between the two ranks stands over the line between the two columns below
  const content = `      <div class="dashboard-sheet">
      <section class="document-panel profile profile-summary">
        <div class="summary-half">
          <div class="profile-identity">
            ${nameHeading('', driver.forename, surname)}
          </div>
          ${allTime}
        </div>
        <div class="summary-half">
          ${now}
          <div class="profile-actions">${headToHead.control}<a class="document-button" href="${historyHref}">Compare in history</a></div>
        </div>${headToHead.list}
      </section>
      <div class="dashboard-body">
        <div class="dashboard-column">${chart}${teammates}</div>
        ${network}
      </div>
      </div>`;
  return page({
    ...driverListing(ratings.listing, driver, rank >= 0, content),
    base,
    path: driver.path,
    title: pageTitle(`${driver.titleName} F1 driver rating`),
    description: `How good is ${driver.name} with the car taken out? ${driver.name}'s Formula 1 driver rating ${yearSpan(driver.first, driver.last)}, the peak, and the gap to every teammate.`,
    trail: [
      ['Drivers', '/drivers'],
      [driver.name, driver.path],
    ],
    content,
    layout: 'driver',
    type: 'profile',
    data: [
      {
        '@context': 'https://schema.org',
        '@type': 'ProfilePage',
        name: pageTitle(`${driver.titleName} F1 driver rating`),
        url: new URL(driver.path, base).href,
        mainEntity: { '@type': 'Person', name: driver.name, ...(driver.nationality ? { nationality: driver.nationality } : {}) },
      },
    ],
  });
}

// ── the page of a car ───────────────────────────────────────────────────

const PRIME_SEASONS = 5; // the prime of a car: so many of its best seasons
const PRIME_TITLES = ['Best Season', 'Two Best Seasons', 'Three Best Seasons', 'Four Best Seasons', 'Five Best Seasons'];
const FIELD_SEASONS = 10; // the comparison with every car is drawn over so many seasons at least

/**
 * Every counted car-season (site/js/car-seasons.js), the best first, each with its place among all of them (`rank`), its place among those of its
 * season (`place`, of `cars`); and the same by the team's id.
 */
function carStandings(ratings) {
  if (!ratings.carStandings) {
    const counted = new Map(); // by year
    const all = ratings.carSeasons.map((season, index) => {
      counted.set(season.year, (counted.get(season.year) ?? 0) + 1);
      return { ...season, rank: index + 1, place: counted.get(season.year) };
    });
    for (const season of all) season.cars = counted.get(season.year);
    ratings.carStandings = { all, byTeam: Map.groupBy(all, (season) => season.constructorId) };
  }
  return ratings.carStandings;
}

const bestOf = (place, words) => `${place === 1 ? '' : `${ordinal(place)} `}best ${words}`;
const chanceOf = (chance) => (chance < 1 ? '&lt;1%' : `${Math.round(chance)}%`);

/** Where the car stands in the season being run, or stood in its latest counted one: the chance, large, and its place among that season's cars. */
function carStandingNow(ratings, team, seasons, onGrid) {
  const name = escapeHtml(team.name);
  if (!seasons.length) return rankTitle('current', null, onGrid ? `${name} is on the current grid` : `${name} last raced in ${team.last}`);
  const latest = best(seasons, (x, y) => y.year - x.year);
  const { year } = ratings.current.weekend;
  const percent = chanceOf(latest.chance);
  const standing = rankPlace(latest.place === latest.cars ? `last of ${latest.cars} cars` : bestOf(latest.place, `of ${latest.cars} cars`));
  if (onGrid && latest.year === year)
    return rankTitle('current', percent, `In ${year}, ${name} is the ${standing}`, '<a href="/ratings">Current ratings</a>');
  const final = !onGrid && latest.year === team.last;
  const reason = onGrid
    ? `The ${year} season counts from its ${ordinal(MINIMUM_RACES)} rated Grand Prix.`
    : final
      ? ''
      : `${name} last raced in ${team.last}.`;
  return rankTitle('current', percent, `In ${latest.year}${final ? ', its last season' : ''}, ${name} was the ${standing}`, '', reason);
}

/** Why a car has no counted season: what its fullest season falls short of (site/js/car-seasons.js). */
function uncountedReason(ratings, team) {
  const byYear = (rows) => rows.reduce((count, row) => count.set(row.year, (count.get(row.year) ?? 0) + 1), new Map());
  const held = byYear(ratings.models.historical.snaps);
  const [year, raced] = [...byYear(team.rows)].sort(([x, m], [y, n]) => n / held.get(y) - m / held.get(x))[0];
  return `The ranking counts a season of ${MINIMUM_RACES} rated Grands Prix or more, and a car that raced half of them. This car’s fullest season, ${year}, had ${raced} of ${held.get(year)}.`;
}

/** The prime of a car: its best seasons by the all-time list of cars, each with its chance and its place in that list. */
function carPrime(ratings, team, prime) {
  const items = prime.map(
    (season) =>
      `<li><b class="rank-rating">${chanceOf(season.chance)}</b><p>${seasonLink(ratings, season.year)}: ${rankPlace(bestOf(season.rank, 'car'))} in F1 history</p></li>`,
  );
  return dashboardRegion(
    'region-prime rank-prime',
    prime.length ? `Prime: ${PRIME_TITLES[prime.length - 1]}` : 'Not in the all-time ranking',
    prime.length ? `<ol class="prime-seasons">${items.join('')}</ol>` : `<p class="rank-reason">${uncountedReason(ratings, team)}</p>`,
    {
      note: prime.length ? 'Average chance of finishing ahead of one of the five best other cars, with equal drivers.' : '',
      link: `<a href="${insightPath('car-peak-ratings')}">All-time ranking</a>`,
      explanation: `With equal drivers, the car is set against each of the five highest-rated other cars, one at a time. Its chances of finishing ahead are averaged over those five cars and over the Grands Prix of a season. The result is then adjusted by the leading cars of the years around it, so that eras compare: a score in percent, not a literal chance. A season counts from ${MINIMUM_RACES} rated Grands Prix, and a car from half of those of its season. The place is among every counted car of every season.`,
    },
  );
}

/** The rating of the car after each Grand Prix, with its best seasons and the current one drawn over the line. */
function carHistory(team, prime, current) {
  const years = new Set(prime.map((season) => season.year));
  const highlights = [
    ...yearSpans(years).map((span) => ({ ...span, tone: 'prime' })),
    ...(current && !years.has(current) ? [{ first: current, last: current, label: `${current}`, tone: 'current' }] : []),
  ];
  return dashboardRegion(
    'region-chart',
    'Rating History',
    ratingChart([{ label: team.name, rows: team.rows }], `The ${team.name} car rating after each Grand Prix`, 'car', [], {
      height: 196,
      highlights,
    }),
    {
      explanation:
        'The car rating after each Grand Prix, with the drivers taken out. The dashed line at 1000 is the level of the leading field. In red, the best seasons; in blue, the season being run.',
    },
  );
}

/** The place of the car in each of its counted seasons, under the years of the chart of its rating. */
function carPlaces(ratings, team, own, prime, current) {
  const scale = chartScale([{ rows: team.rows }]);
  const width = CHART.width - CHART.left - CHART.right;
  const at = (date) => Math.min(100, Math.max(0, ((scale.x(date) - CHART.left) / width) * 100));
  // a season stands at the middle of its races, as on the line of the rating
  const across = (year) => {
    const rows = team.rows.filter((row) => row.year === year);
    return mean(rows.map((row) => at(row.date)));
  };
  return dashboardRegion(
    'region-places',
    'Place Each Season',
    placeChart({
      name: team.name,
      own,
      prime,
      current,
      across,
      years: chartYears(scale).map(({ year, date }) => ({ year, at: at(date) })),
    }),
    {
      explanation:
        'Where the car stood among the cars of each season, by the measure of its best seasons; the grey line reaches down to the last place of that season. A season the car raced too little of to count is left out.',
    },
  );
}

/** Every car of the seasons of this one, and of enough seasons around a short life to compare with. */
function carField(ratings, team, own, prime, current) {
  const { all } = carStandings(ratings);
  const every = all.map((season) => season.year);
  const [earliest, latest] = [Math.min(...every), Math.max(...every)];
  let first = Math.min(...own.map((season) => season.year));
  let last = Math.max(...own.map((season) => season.year));
  const short = FIELD_SEASONS - (last - first + 1);
  if (short > 0) {
    first = Math.max(earliest, first - Math.floor(short / 2));
    last = Math.min(latest, first + FIELD_SEASONS - 1);
    first = Math.max(earliest, last - FIELD_SEASONS + 1);
  }
  const others = all.filter((season) => season.year >= first && season.year <= last && season.constructorId !== team.id);
  return dashboardRegion('region-field', 'Against Every Car', fieldChart({ name: team.name, first, last, others, own, prime, current }), {
    explanation:
      'Each dot is a car in one season, by its average chance of finishing ahead of one of the five best other cars, with equal drivers, adjusted for era. The higher, the further ahead of its time.',
  });
}

function teamPage(ratings, team, base) {
  const drivers = new Map(); // the drivers of the car, with their seasons in it
  for (const driver of ratings.drivers.values())
    for (const row of driver.rows)
      if (row.teamId === team.id) {
        if (!drivers.has(driver)) drivers.set(driver, []);
        drivers.get(driver).push(row);
      }
  const rank = ratings.current.cars.findIndex((row) => row.team === team);
  const name = escapeHtml(team.name);
  const driverRows = [...drivers]
    .sort(([, x], [, y]) => (x.at(-1).date < y.at(-1).date ? 1 : -1))
    .map(([driver, rows]) => `<li>${link(driver)} <span class="versus-meta">${yearSpan(rows[0].year, rows.at(-1).year)}</span></li>`)
    .join('');
  const historyHref = `/history?v=1&amp;h=car&amp;cars=${team.id}&amp;from=${team.first}&amp;to=${team.last}`;

  const seasons = carStandings(ratings).byTeam.get(team.id) ?? []; // the best first
  const best5 = seasons.slice(0, PRIME_SEASONS);
  const prime = new Set(best5.map((season) => season.year));
  const current = rank >= 0 ? ratings.current.weekend.year : null;
  const own = seasons
    .map((season) => ({ ...season, path: ratings.seasons.find((finished) => finished.year === season.year)?.path ?? null }))
    .sort((x, y) => x.year - y.year);

  // the halves of the first region are as wide as the columns below, so that the line before the current standing stands over the line between them
  const content = `      <div class="dashboard-sheet">
      <section class="document-panel profile profile-summary">
        <div class="summary-half">
          <div class="profile-identity${team.name.length > 24 ? ' long-name' : ''}">
            ${nameHeading('', '', name)}
          </div>
        </div>
        <div class="summary-half">
          ${carStandingNow(ratings, team, seasons, rank >= 0)}
          <div class="profile-actions"><button type="button" class="document-button primary" popovertarget="carDrivers">Drivers…</button><a class="document-button" href="${historyHref}">Compare in history</a></div>
        </div>
        <div popover id="carDrivers" class="comparison-menu"><p class="panel-title">Who drove the ${name}</p><ul class="driver-list">${driverRows}</ul></div>
      </section>
      ${carPrime(ratings, team, best5)}
      <div class="dashboard-body">
        <div class="dashboard-column">${carHistory(team, best5, current)}${own.length ? carPlaces(ratings, team, own, prime, current) : ''}</div>
        ${own.length ? `<div class="dashboard-column">${carField(ratings, team, own, prime, current)}</div>` : ''}
      </div>
      </div>`;
  return page({
    ...teamListing(ratings.listing, team, rank >= 0),
    base,
    path: team.path,
    title: pageTitle(`${team.titleName} F1 car rating`),
    description: `How fast was the ${team.titleName} car with the drivers taken out? The ${team.name} Formula 1 car rating ${yearSpan(team.first, team.last)}, its peak and its drivers.`,
    trail: [
      ['Teams', '/teams'],
      [team.name, team.path],
    ],
    content,
    layout: 'team',
  });
}

/** The first panel of a list: its name and what it lists. */
const listHeading = (title, lead) => `      <section class="document-panel profile">
        <h1 class="list-title">${title}</h1>
        <p class="profile-meta">${lead}</p>
      </section>`;

/** The ten highest peaks of all time, with the weekend of each. */
function topTenDrivers(entities) {
  const best = entities
    .filter((entity) => entity.peak)
    .sort((x, y) => y.peak.rating - x.peak.rating)
    .slice(0, 10);
  return `<table class="document-table"><thead><tr><th scope="col" class="place">#</th><th scope="col">Driver</th><th scope="col">Peak</th><th scope="col" class="number">Rating</th></tr></thead><tbody>${best
    .map(
      (entity, index) =>
        `<tr><td class="number place">${index + 1}</td><th scope="row">${link(entity)}</th><td>${dayOf(entity.peak)} · ${escapeHtml(shortGrandPrix(entity.peak.grandPrix))}</td><td class="number rating">${rounded(entity.peak.rating)}</td></tr>`,
    )
    .join('')}</tbody></table>`;
}

/** The ten best cars of all time, each with its season, as the Insights rank them (site/js/car-seasons.js). */
const topTenCars = (ratings) =>
  `<table class="document-table"><thead><tr><th scope="col" class="place">#</th><th scope="col">Car</th><th scope="col">Season</th><th scope="col" class="number">Era-adjusted</th></tr></thead><tbody>${ratings.carSeasons
    .slice(0, 10)
    .map(
      (season, index) =>
        `<tr><td class="number place">${index + 1}</td><th scope="row">${link(ratings.teams.get(season.constructorId))}</th><td>${season.year}</td><td class="number rating">${Math.round(season.chance)}%</td></tr>`,
    )
    .join('')}</tbody></table>`;

/** Every entry, as links to their pages, behind a search field (site/js/search-list.js shows only what matches what is typed). */
function searchList(entities, noun, plural) {
  return `<div class="search-list" data-search-list>
        <label class="search-field"><span class="sr-only">Find ${noun === 'driver' ? 'a driver' : 'a team'}</span><input type="search" placeholder="Find any of the ${entities.length} ${plural}" autocomplete="off" spellcheck="false" /></label>
        <p class="search-status" role="status"></p>
        <ul class="driver-list">${entities.map((entity) => `<li>${link(entity)} <span class="search-years">${yearSpan(entity.first, entity.last)}</span></li>`).join('')}</ul>
      </div>`;
}

function driverIndex(ratings, base) {
  const everyone = [...ratings.drivers.values()].sort(
    (x, y) => x.surname.localeCompare(y.surname, 'en') || x.name.localeCompare(y.name, 'en'),
  );
  const content = [
    listHeading(
      'F1 driver ratings',
      `Every Formula 1 driver since 1950, rated with the car taken out. Who is the best of all time? <a href="${insightPath('driver-peak-ratings')}">The ranking</a>.`,
    ),
    panel('The current grid', currentTable(ratings, 'drivers')),
    panel(
      'The ten best of all time',
      topTenDrivers(everyone),
      `By the highest rating, counted after ${DRIVER_PEAK_MINIMUM_STARTS} Grand Prix starts. <a href="${insightPath('driver-peak-ratings')}">The full ranking</a>.`,
    ),
    panel(
      'Every driver since 1950',
      searchList(everyone, 'driver', 'drivers'),
      'Two drivers side by side: <a href="/head-to-head">head to head</a>. Every pair of teammates: <a href="/teammates">teammates compared</a>.',
    ),
  ].join('\n');
  return page({
    base,
    path: '/drivers',
    title: pageTitle('F1 driver ratings: every driver since 1950'),
    description: `Every Formula 1 driver since 1950 rated with the car taken out: the current grid, the ten best of all time and all ${everyone.length} drivers.`,
    trail: [['Drivers', '/drivers']],
    content,
  });
}

function teamIndex(ratings, base) {
  const all = [...ratings.teams.values()].sort((x, y) => x.name.localeCompare(y.name, 'en'));
  const content = [
    listHeading(
      'F1 car ratings',
      `Every Formula 1 car since 1950, rated with the drivers taken out. Which was the best of all time? <a href="${insightPath('car-peak-ratings')}">The ranking</a>.`,
    ),
    panel('The current cars', currentTable(ratings, 'cars')),
    panel(
      'The ten best of all time',
      topTenCars(ratings),
      `By the average chance of finishing ahead of one of the five best other cars, with equal drivers. <a href="${insightPath('car-peak-ratings')}">The full ranking</a>. The fastest car of each season: <a href="/seasons">the seasons since 1950</a>.`,
    ),
    panel('Every team since 1950', searchList(all, 'team', 'teams')),
  ].join('\n');
  return page({
    base,
    path: '/teams',
    title: pageTitle('F1 car ratings: every team since 1950'),
    description: `Every Formula 1 car since 1950 rated with the drivers taken out: the current cars, the ten best of all time and all ${all.length} teams.`,
    trail: [['Teams', '/teams']],
    content,
  });
}

function teammateIndex(ratings, base) {
  const pairs = [...ratings.pairs.values()]
    .filter((pair) => pair.races.length >= TEAMMATE_PAGE_MINIMUM_RACES)
    .sort((x, y) =>
      x.races.at(-1).date < y.races.at(-1).date ? 1 : x.races.at(-1).date > y.races.at(-1).date ? -1 : y.races.length - x.races.length,
    );
  const content = [
    listHeading(
      'F1 teammates compared',
      `Every pair of Formula 1 teammates since 1950 with at least ${TEAMMATE_PAGE_MINIMUM_RACES} races together, most recent first. Who beat a teammate by the most? <a href="${insightPath('teammate-gaps')}">The biggest gaps</a>.`,
    ),
    panel(
      'Every pair of teammates',
      versusList(
        pairs.map((pair) => {
          const gap = mean(pair.races.map((race) => (pair.flip ? race.b - race.a : race.a - race.b)));
          return {
            name: `<a href="${pair.path}">${escapeHtml(pair.drivers[0].name)} vs ${escapeHtml(pair.drivers[1].name)}</a>`,
            meta: `${escapeHtml(listOf([...new Set(pair.races.map((race) => race.team))]))} · ${yearSpan(pair.races[0].year, pair.races.at(-1).year)} · ${pair.races.length} races`,
            gap,
          };
        }),
      ),
      'The bar is the first-named driver’s average rating minus the second’s.',
    ),
  ].join('\n');
  return page({
    base,
    path: '/teammates',
    title: pageTitle('F1 teammates compared: every pair since 1950'),
    description: `Every pair of Formula 1 teammates since 1950 compared by driver rating: ${pairs.length} pairings, and who was the better driver in the same car.`,
    trail: [['Teammates', '/teammates']],
    content,
  });
}

const tenth = (value) => Math.round(value * 10) / 10;

/**
 * What the page of two drivers says about one of them (site/js/head-to-head-content.js). The prime and the latest rating are kept unrounded, so
 * that the page rounds them as the page of the driver does.
 */
export function driverSummary(ratings, driver) {
  return {
    id: driver.id,
    name: driver.name,
    forename: driver.forename,
    surname: driver.surname,
    path: driver.path,
    first: driver.first,
    last: driver.last,
    current: ratings.current.drivers.some((row) => row.driver === driver),
    year: tenth(mean(driver.rows.map((row) => row.year))),
    prime: primeRun(driver),
    allTimeRank: driver.prime?.rank ?? null,
    unranked: driver.prime ? '' : unrankedReason(driver),
    latest: { rating: driver.latest.rating, date: driver.latest.date },
  };
}

/** Two teammates in their races together: the teams, the years, the record and the average rating of each; null if they never raced together. */
function teammatesSummary(ratings, drivers) {
  const pair = ratings.pairs.get(
    drivers
      .map((driver) => driver.id)
      .sort()
      .join(':'),
  );
  if (!pair) return null;
  const record = (kind) => drivers.map((driver) => pair.record[driver.id][kind]);
  return {
    teams: [...new Set(pair.races.map((race) => race.teamId))].map((id) => {
      const { name, path } = ratings.teams.get(id);
      return { name, path };
    }),
    first: pair.races[0].year,
    last: pair.races.at(-1).year,
    races: pair.races.length,
    record: { qualifying: record('qualifying'), races: record('races') },
    average: drivers.map((driver) => mean(pair.races.map((race) => (driver.id === pair.a ? race.a : race.b)))),
  };
}

/**
 * Every pair of teammates, for the head to head drawn in the browser: [first id, second id, races together, first year, last year, then the
 * qualifying record of each and the race record of each].
 */
export const teammateRows = (ratings) =>
  [...ratings.pairs.values()].map(({ a, b, races, record }) => [
    a,
    b,
    races.length,
    races[0].year,
    races.at(-1).year,
    record[a].qualifying,
    record[b].qualifying,
    record[a].races,
    record[b].races,
  ]);

/** The pages of two drivers: the pairs the front page asks about (/compare/…) and every pair of teammates with enough races (/teammates/…). */
export function pairPages(ratings) {
  const teammates = [...ratings.pairs.values()]
    .filter((pair) => pair.races.length >= TEAMMATE_PAGE_MINIMUM_RACES)
    .map((pair) => ({ path: pair.path, drivers: pair.drivers, pair }));
  return [...ratings.comparisons.map((comparison) => ({ ...comparison, pair: null })), ...teammates];
}

/** The address of the page of each pair that has one, keyed by the two ids in order ("1:830"). */
export function pairPagesByKey(ratings) {
  ratings.pairPages ??= Object.fromEntries(
    pairPages(ratings).map((entry) => [
      entry.drivers
        .map((driver) => driver.id)
        .sort()
        .join(':'),
      entry.path,
    ]),
  );
  return ratings.pairPages;
}

/** Everything the page of two drivers shows (site/js/head-to-head-content.js), with the forecasts worked out here. */
function pairData(ratings, { path, drivers }) {
  const summaries = drivers.map((driver) => driverSummary(ratings, driver));
  ratings.teammateLinks ??= teammateLinks(teammateRows(ratings));
  const chains = teammateChains(ratings.teammateLinks, drivers[0].id, drivers[1].id);
  return {
    path,
    drivers: summaries.map((summary, index) => ({
      ...summary,
      rows: drivers[index].rows.map((row) => ({ date: row.date, rating: tenth(row.rating) })),
    })),
    teammates: teammatesSummary(ratings, drivers),
    linked: chains.length > 0,
    graph: chainData(chains, (id) => driverSummary(ratings, ratings.drivers.get(id))),
    forecasts: headToHeadForecasts(ratings.models, summaries),
  };
}

/** What search results say of a comparison: the answer the page opens with, in plain words; the question alone where there is no forecast. */
function comparisonDescription([first, second], forecast) {
  if (forecast.error)
    return `Who is the better Formula 1 driver, ${first.name} or ${second.name}? In the same car, each at their prime: who would finish ahead, with their ratings compared.`;
  const opening = `${first.name} vs ${second.name}: in the same car, each at their prime,`;
  if (Math.abs(forecast.p - 0.5) < 0.01) return `${opening} the two would be level, each ahead in half the races.`;
  const [ahead, behind, p] = forecast.p >= 0.5 ? [first, second, forecast.p] : [second, first, 1 - forecast.p];
  const call = (driver) => (first.surname === second.surname ? driver.name : driver.surname);
  return `${opening} ${call(ahead)} would finish ahead of ${call(behind)} in ${percent(p)} of races.`;
}

function headToHeadPage(ratings, entry, base) {
  const [first, second] = entry.drivers;
  const teams = entry.pair ? listOf([...new Set(entry.pair.races.map((race) => race.team))]) : null;
  const data = pairData(ratings, entry);
  return page({
    ...pairListing(ratings.listing, entry.path, entry.drivers),
    base,
    path: entry.path,
    title: pageTitle(
      teams
        ? `${first.name} vs ${second.name}: who was better at ${teams}?`
        : `${first.name} vs ${second.name}: who is the better F1 driver?`,
    ),
    description: teams
      ? `${first.name} vs ${second.name}: who was the better driver when they were teammates at ${teams}? Their head to head, their record and their ratings, race by race.`
      : comparisonDescription(data.drivers, data.forecasts.prime.same),
    trail: [
      ['Head to head', '/head-to-head'],
      [`${first.name} vs ${second.name}`, entry.path],
    ],
    content: `${headToHeadPanels(data)}\n      ${pageData(data)}`,
    layout: 'pair',
  });
}

/** The head to head of any two drivers: the choice of two, the pairs most asked about, and every comparison that is listed in the site map. */
function headToHeadIndex(ratings, base) {
  const grid = ratings.current.drivers.map((row) => row.driver);
  const others = [...ratings.drivers.values()]
    .filter((driver) => !grid.includes(driver))
    .sort((x, y) => x.name.localeCompare(y.name, 'en'));
  const options = (selected) =>
    `<optgroup label="${ratings.current.weekend.year} grid">${grid.map((driver) => `<option value="${driver.id}"${driver === selected ? ' selected' : ''}>${escapeHtml(driver.name)}</option>`).join('')}</optgroup><optgroup label="Other drivers, A–Z">${others.map((driver) => `<option value="${driver.id}">${escapeHtml(driver.name)}</option>`).join('')}</optgroup>`;
  const pairLink = ({ path, drivers: [first, second] }) =>
    `<li><a href="${path}">${escapeHtml(first.name)} vs ${escapeHtml(second.name)}</a></li>`;
  const currentTeammates = pairPages(ratings).filter(
    (entry) => entry.pair && entry.pair.races.at(-1).year === ratings.current.weekend.year,
  );
  const listedComparisons = ratings.comparisons
    .filter(({ path, drivers }) => pairListing(ratings.listing, path, drivers).listed)
    .sort((x, y) => (x.path < y.path ? -1 : 1));
  const content = [
    `      <section class="document-panel profile" id="headToHeadIndex">
        <h1 class="list-title">F1 head to head</h1>
        <p class="profile-meta">Any two Formula 1 drivers since 1950: who is better, and who would finish ahead in the same car. Choose two.</p>
        <form class="pair-pick" action="/head-to-head" method="get">
          <label><span class="sr-only">First driver</span><select name="a">${options(grid[0])}</select></label>
          <span class="pair-pick-versus" aria-hidden="true">vs</span>
          <label><span class="sr-only">Second driver</span><select name="b">${options(grid[1])}</select></label>
          <button type="submit" class="document-button primary">Compare</button>
        </form>
      </section>`,
    panel('The most asked', `<ul class="driver-list">${ratings.comparisons.slice(0, 24).map(pairLink).join('')}</ul>`),
    panel(
      `Teammates in ${ratings.current.weekend.year}`,
      `<ul class="driver-list">${currentTeammates.map(pairLink).join('')}</ul>`,
      'Every pair since 1950: <a href="/teammates">teammates compared</a>.',
    ),
    panel(
      'Every comparison',
      `<details><summary class="document-button">All ${listedComparisons.length} comparisons</summary><ul class="driver-list">${listedComparisons.map(pairLink).join('')}</ul></details>`,
      'Drivers who were never teammates for long, each at their prime in the same car.',
    ),
  ].join('\n');
  return page({
    base,
    path: '/head-to-head',
    title: pageTitle('F1 head to head: compare any two drivers'),
    description:
      'Who is the better Formula 1 driver? Any two drivers since 1950, compared with the car taken out: who would finish ahead in the same car, each at their prime.',
    trail: [['Head to head', '/head-to-head']],
    content,
  });
}

function seasonPage(ratings, season, index, base) {
  const [first, second, third] = season.drivers;
  const car = season.cars[0];
  const [previous, next] = [ratings.seasons[index - 1], ratings.seasons[index + 1]];
  const driverRows = season.drivers
    .map(
      (row, place) =>
        `<tr><td class="number place">${place + 1}</td><th scope="row">${link(row.driver)}</th><td>${row.team ? link(row.team) : ''}</td><td class="number rating">${rounded(row.rating)}</td><td class="number">${rounded(row.average)}</td></tr>`,
    )
    .join('');
  const carRows = season.cars
    .map(
      (row, place) =>
        `<tr><td class="number place">${place + 1}</td><th scope="row">${link(row.team)}</th><td class="number rating">${rounded(row.rating)}</td><td class="number">${rounded(row.average)}</td></tr>`,
    )
    .join('');
  const content = [
    `      <section class="document-panel profile">
        <p class="profile-subject">F1 season ${season.year}</p>
        <h1 class="list-title">Who was the best F1 driver in ${season.year}?</h1>
        <p class="profile-meta">By driver rating at the end of the season, with the car taken out, ${link(first.driver)} led, ahead of ${link(second.driver)} and ${link(third.driver)}. The fastest car was the ${link(car.team)}.</p>
        ${figures([
          { label: 'Best driver', value: rounded(first.rating), note: escapeHtml(first.driver.name), tone: 'second' },
          { label: 'Fastest car', value: rounded(car.rating), note: escapeHtml(car.team.name), tone: 'first' },
        ])}
        ${buttons([
          [`The ratings at the end of ${season.year}`, `/ratings?v=1&amp;race=${season.last.raceId}`],
          [
            'Compare in history',
            `/history?v=1&amp;h=driver&amp;drivers=${[first, second, third].map((row) => row.driver.id).join('%2C')}&amp;from=${season.year}&amp;to=${season.year}`,
          ],
        ])}
      </section>`,
    panel(
      `The drivers at the end of ${season.year}`,
      `<table class="document-table"><thead><tr><th scope="col" class="place">#</th><th scope="col">Driver</th><th scope="col">Car</th><th scope="col" class="number">Rating</th><th scope="col" class="number">Season average</th></tr></thead><tbody>${driverRows}</tbody></table>`,
      `The driver ratings after the ${escapeHtml(season.last.grandPrix)}, the last race of the season, and the average over the season.`,
    ),
    panel(
      `The cars at the end of ${season.year}`,
      `<table class="document-table"><thead><tr><th scope="col" class="place">#</th><th scope="col">Car</th><th scope="col" class="number">Rating</th><th scope="col" class="number">Season average</th></tr></thead><tbody>${carRows}</tbody></table>`,
    ),
    `      <section class="document-panel"><nav class="document-neighbours" aria-label="Other seasons">${previous ? `<a rel="prev" href="${previous.path}">← ${previous.year}</a>` : '<span></span>'}<a href="/seasons">Every season</a>${next ? `<a rel="next" href="${next.path}">${next.year} →</a>` : '<span></span>'}</nav></section>`,
  ].join('\n');
  return page({
    base,
    path: season.path,
    title: pageTitle(`Who was the best F1 driver in ${season.year}? Driver and car ratings`),
    description: `The best Formula 1 drivers and cars of the ${season.year} season, rated with the car and the driver separated: the ratings at the end of the season and the average over it.`,
    trail: [
      ['Seasons', '/seasons'],
      [String(season.year), season.path],
    ],
    content,
  });
}

function seasonIndex(ratings, base) {
  const rows = [...ratings.seasons]
    .reverse()
    .map(
      (season) =>
        `<tr><th scope="row"><a href="${season.path}">${season.year}</a></th><td>${link(season.drivers[0].driver)}</td><td>${link(season.cars[0].team)}</td></tr>`,
    )
    .join('');
  const content = [
    listHeading(
      'Who was the best F1 driver of each season?',
      `Every Formula 1 season since ${ratings.seasons[0].year}, with the best driver and the fastest car by rating at its end, the car and the driver separated.`,
    ),
    panel(
      'Every season',
      `<table class="document-table"><thead><tr><th scope="col">Season</th><th scope="col">Best driver</th><th scope="col">Fastest car</th></tr></thead><tbody>${rows}</tbody></table>`,
    ),
  ].join('\n');
  return page({
    base,
    path: '/seasons',
    title: pageTitle('The best F1 driver of each season since 1950'),
    description: `Who was the best Formula 1 driver of each season, and the fastest car? Every season since ${ratings.seasons[0].year}, rated with the car and the driver separated.`,
    trail: [['Seasons', '/seasons']],
    content,
  });
}

/** Every page of the drivers, the teams, the teammates, the comparisons and the seasons. */
export function driverAndTeamPages(ratings, base) {
  return [
    driverIndex(ratings, base),
    teamIndex(ratings, base),
    teammateIndex(ratings, base),
    headToHeadIndex(ratings, base),
    seasonIndex(ratings, base),
    ...pairPages(ratings).map((entry) => headToHeadPage(ratings, entry, base)),
    ...ratings.seasons.map((season, index) => seasonPage(ratings, season, index, base)),
    ...[...ratings.drivers.values()].map((driver) => driverPage(ratings, driver, base)),
    ...[...ratings.teams.values()].map((team) => teamPage(ratings, team, base)),
  ];
}
