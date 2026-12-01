// Imports from F1DB (github.com/f1db/f1db, CC BY 4.0) what the race tables lack before 1994, for the historical ratings only:
//   data/cars-1950-1993.csv        the car of every entry: the chassis and the team that ran it (the race tables give only the chassis maker,
//                                  often with the engine, so a privateer Cooper and the works Cooper would count as teammates)
//   data/qualifying-1950-1993.csv  the qualifying time of every entry, in the layout of qualifying.csv (the race tables have none before 1994)
// The ids are the race tables' own: drivers are matched race by race on the car number and the surname. The car of the team that ran a chassis
// most in a season (the works team) keeps the chassis maker's identity, and the race tables' id where the maker raced on into 1994 (a maker that
// stopped and came back later, as Mercedes or Renault did, is not the later team); any other team's car of that chassis is a car of its own. The Indianapolis 500 is left out, as the ratings leave it out.
//   node tools/import-f1db-history.mjs <F1DB CSV folder> [data folder]
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { csv } from '../packages/core/src/csv.js';
import { FIRST_YEAR, isExcludedRace } from '../packages/core/src/weekends.js';

export const HISTORY_FIRST_YEAR = 1950;
const SYNTHETIC_CONSTRUCTOR_START = 10001;
/**
 * The seasons in which another team entered a chassis more often than its maker's own team (year|chassis: the works team). Yeoman Credit ran
 * three Coopers in 1960, the year the Cooper Car Company won both titles.
 */
const WORKS_TEAMS = { '1960|cooper': 'cooper-car-company' }; // ids of the cars of the years before 1994 that the race tables do not have

const plain = (text) =>
  String(text || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
const sameSurname = (a, b) => {
  const [x, y] = [plain(a), plain(b)];
  return Boolean(x && y && (x.includes(y) || y.includes(x)));
};
const clock = (milliseconds) => {
  const minutes = Math.floor(milliseconds / 60000);
  const seconds = (milliseconds - minutes * 60000) / 1000;
  return `${minutes}:${seconds.toFixed(3).padStart(6, '0')}`;
};
const cell = (value) => (/[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value));
const table = (header, rows) => `${[header, ...rows].map((row) => row.map(cell).join(',')).join('\n')}\n`;

/** The two tables, from the F1DB tables and the race tables (each a map of file name to rows). */
export function importHistory(f1db, local) {
  const localRaces = local['races.csv'];
  const raceByRound = new Map(localRaces.map((race) => [`${+race.year}|${+race.round}`, race]));
  const localDrivers = new Map(local['drivers.csv'].map((driver) => [String(driver.driverId), driver]));
  const localConstructors = new Map(local['constructors.csv'].map((row) => [String(row.constructorId), row.name]));
  const resultsByRace = new Map();
  for (const row of local['results.csv']) {
    const rows = resultsByRace.get(String(row.raceId)) ?? [];
    rows.push(row);
    resultsByRace.set(String(row.raceId), rows);
  }
  const f1dbDrivers = new Map(f1db['f1db-drivers.csv'].map((driver) => [driver.id, driver]));
  const entries = [
    ...f1db['f1db-races-race-results.csv'].map((entry) => ({ ...entry, session: 'race' })),
    ...f1db['f1db-races-qualifying-results.csv'].map((entry) => ({ ...entry, session: 'qualifying' })),
  ];

  // The drivers: each F1DB driver is the local driver its entries match most often (car number and surname, or the surname alone).
  const votes = new Map();
  for (const entry of entries) {
    const race = raceByRound.get(`${+entry.year}|${+entry.round}`);
    if (!race) continue;
    const surname = f1dbDrivers.get(entry.driverId)?.lastName;
    const rows = resultsByRace.get(String(race.raceId)) ?? [];
    const named = (candidates) => candidates.filter((row) => sameSurname(localDrivers.get(String(row.driverId))?.surname, surname));
    let found = named(rows.filter((row) => String(row.number) === String(entry.driverNumber)));
    if (!found.length) found = named(rows);
    const ids = new Set(found.map((row) => String(row.driverId)));
    if (ids.size !== 1) continue;
    const tally = votes.get(entry.driverId) ?? new Map();
    const [id] = ids;
    tally.set(id, (tally.get(id) ?? 0) + 1);
    votes.set(entry.driverId, tally);
  }
  const driverOf = new Map([...votes].map(([id, tally]) => [id, [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]]));

  // The team that ran each entry, from the season entry lists (a driver's rounds with each team and chassis).
  const teamOf = new Map();
  const runs = new Map(); // year|chassis -> team -> driver-rounds
  for (const row of f1db['f1db-seasons-entrants-drivers.csv']) {
    if (row.testDriver === 'true') continue;
    for (const round of row.rounds.split(';').filter(Boolean)) {
      const key = `${row.year}|${round}|${row.driverId}|${row.constructorId}`;
      if (!teamOf.has(key)) teamOf.set(key, row.entrantId);
      const counts = runs.get(`${row.year}|${row.constructorId}`) ?? new Map();
      counts.set(row.entrantId, (counts.get(row.entrantId) ?? 0) + 1);
      runs.set(`${row.year}|${row.constructorId}`, counts);
    }
  }
  const works = new Map([
    ...[...runs].map(([key, counts]) => [key, [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]]),
    ...Object.entries(WORKS_TEAMS),
  ]);

  // The chassis makers that raced on into 1994 keep the race tables' id there (the id their cars most often carry in 1994).
  const laterVotes = new Map();
  for (const entry of f1db['f1db-races-race-results.csv']) {
    if (+entry.year !== FIRST_YEAR) continue;
    const race = raceByRound.get(`${+entry.year}|${+entry.round}`);
    const driver = driverOf.get(entry.driverId);
    const row = race && (resultsByRace.get(String(race.raceId)) ?? []).find((result) => String(result.driverId) === driver);
    if (!row) continue;
    const tally = laterVotes.get(entry.constructorId) ?? new Map();
    tally.set(String(row.constructorId), (tally.get(String(row.constructorId)) ?? 0) + 1);
    laterVotes.set(entry.constructorId, tally);
  }
  const laterId = new Map([...laterVotes].map(([id, tally]) => [id, [...tally].sort((a, b) => b[1] - a[1])[0][0]]));

  const chassisNames = new Map(f1db['f1db-constructors.csv'].map((row) => [row.id, row.name]));
  const teamNames = new Map(f1db['f1db-entrants.csv'].map((row) => [row.id, row.name]));
  const carKey = (year, chassis, team) => (team && works.get(`${year}|${chassis}`) !== team ? `${chassis}|${team}` : chassis);
  const keys = new Set();
  const historicalEntries = entries.filter((entry) => +entry.year >= HISTORY_FIRST_YEAR && +entry.year < FIRST_YEAR);
  for (const entry of historicalEntries)
    keys.add(carKey(entry.year, entry.constructorId, teamOf.get(`${entry.year}|${entry.round}|${entry.driverId}|${entry.constructorId}`)));
  let next = SYNTHETIC_CONSTRUCTOR_START;
  const carIds = new Map([...keys].sort().map((key) => [key, key.includes('|') || !laterId.has(key) ? String(next++) : laterId.get(key)]));
  const carName = (key) => {
    const [chassis, team] = key.split('|');
    if (!team && laterId.has(chassis)) return localConstructors.get(laterId.get(chassis)) ?? chassisNames.get(chassis);
    return team ? `${chassisNames.get(chassis)} (${teamNames.get(team) ?? team})` : chassisNames.get(chassis);
  };

  const carRows = [];
  const qualifyingRows = [];
  const unmatched = { drivers: 0, entries: 0, qualifying: 0 };
  const placed = new Set();
  const carsOf = new Map(); // race|driver -> the cars F1DB gives the driver in that race
  for (const entry of historicalEntries) {
    const race = raceByRound.get(`${+entry.year}|${+entry.round}`);
    if (!race || isExcludedRace(race)) continue;
    const driverId = driverOf.get(entry.driverId);
    if (!driverId) {
      unmatched.drivers++;
      continue;
    }
    const team = teamOf.get(`${entry.year}|${entry.round}|${entry.driverId}|${entry.constructorId}`) ?? '';
    const key = carKey(entry.year, entry.constructorId, team);
    const constructorId = carIds.get(key);
    const qualifying = entry.session === 'qualifying';
    const cars = carsOf.get(`${race.raceId}|${driverId}`) ?? new Map();
    carsOf.set(`${race.raceId}|${driverId}`, cars.set(key, team));
    if (qualifying) {
      if (entry.timeMillis)
        qualifyingRows.push({
          raceId: String(race.raceId),
          driverId,
          constructorId,
          number: entry.driverNumber,
          position: entry.positionNumber || '\\N',
          q1: clock(+entry.timeMillis),
        });
    }
    const row = (resultsByRace.get(String(race.raceId)) ?? []).find(
      (result) => String(result.driverId) === driverId && String(result.number) === String(entry.driverNumber),
    );
    if (!row) {
      if (!qualifying) unmatched.entries++;
      continue;
    }
    const placeKey = `${race.raceId}|${driverId}|${row.number}`;
    if (placed.has(placeKey)) continue;
    placed.add(placeKey);
    carRows.push({
      raceId: String(race.raceId),
      driverId,
      number: String(row.number),
      constructorId,
      constructorName: carName(key),
      team: team ? (teamNames.get(team) ?? team) : '',
    });
  }
  // An entry of the race tables whose car number F1DB records differently has the car F1DB gives that driver in that race, when there is one.
  for (const race of localRaces) {
    if (+race.year < HISTORY_FIRST_YEAR || +race.year >= FIRST_YEAR || isExcludedRace(race)) continue;
    for (const row of resultsByRace.get(String(race.raceId)) ?? []) {
      const cars = carsOf.get(`${race.raceId}|${row.driverId}`);
      if (placed.has(`${race.raceId}|${row.driverId}|${row.number}`) || cars?.size !== 1) continue;
      const [[key, team]] = cars;
      placed.add(`${race.raceId}|${row.driverId}|${row.number}`);
      carRows.push({
        raceId: String(race.raceId),
        driverId: String(row.driverId),
        number: String(row.number),
        constructorId: carIds.get(key),
        constructorName: carName(key),
        team: team ? (teamNames.get(team) ?? team) : '',
      });
    }
  }
  // A qualifying row of a driver with a car of the race tables carries that car (the race tables are the canonical identity of an entry).
  const carOf = new Map(carRows.map((row) => [`${row.raceId}|${row.driverId}`, row.constructorId]));
  for (const row of qualifyingRows) {
    row.constructorId = carOf.get(`${row.raceId}|${row.driverId}`) ?? row.constructorId;
    if (!carOf.has(`${row.raceId}|${row.driverId}`)) unmatched.qualifying++;
  }
  const order = (a, b) => +a.raceId - +b.raceId || +a.driverId - +b.driverId;
  carRows.sort(order);
  qualifyingRows.sort((a, b) => order(a, b) || +a.position - +b.position);
  const names = new Map(carRows.map((row) => [row.constructorId, row.constructorName]));
  return { carRows, qualifyingRows, names, unmatched, drivers: driverOf.size };
}

export async function readTables(folder, names) {
  return Object.fromEntries(await Promise.all(names.map(async (name) => [name, csv(await readFile(`${folder}/${name}`, 'utf8'))])));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [source, folder = 'data'] = process.argv.slice(2);
  if (!source) throw Error('Usage: node tools/import-f1db-history.mjs <F1DB CSV folder> [data folder]');
  const f1db = await readTables(source, [
    'f1db-drivers.csv',
    'f1db-constructors.csv',
    'f1db-entrants.csv',
    'f1db-seasons-entrants-drivers.csv',
    'f1db-races-race-results.csv',
    'f1db-races-qualifying-results.csv',
  ]);
  const local = await readTables(folder, ['races.csv', 'drivers.csv', 'constructors.csv', 'results.csv']);
  const { carRows, qualifyingRows, unmatched, drivers } = importHistory(f1db, local);
  await writeFile(
    `${folder}/cars-1950-1993.csv`,
    table(
      ['raceId', 'driverId', 'number', 'constructorId', 'constructorName', 'team'],
      carRows.map((row) => [row.raceId, row.driverId, row.number, row.constructorId, row.constructorName, row.team]),
    ),
  );
  await writeFile(
    `${folder}/qualifying-1950-1993.csv`,
    table(
      ['qualifyId', 'raceId', 'driverId', 'constructorId', 'number', 'position', 'q1', 'q2', 'q3'],
      qualifyingRows.map((row, index) => [
        index + 1,
        row.raceId,
        row.driverId,
        row.constructorId,
        row.number,
        row.position,
        row.q1,
        '\\N',
        '\\N',
      ]),
    ),
  );
  console.log(
    `${drivers} drivers matched; ${carRows.length} entries with their cars, ${qualifyingRows.length} qualifying times; unmatched: ${JSON.stringify(unmatched)}`,
  );
}
