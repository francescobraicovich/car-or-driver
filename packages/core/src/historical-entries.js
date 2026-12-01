// The tables imported from F1DB for the years before 1994 (tools/import-f1db-history.mjs), joined to the race tables for the historical refit:
// each entry's car becomes the chassis and the team that ran it, those cars get their names, and the qualifying times are added for the races
// that have none in qualifying.csv. An entry withdrawn before the weekend, which F1DB does not list, is left out: it took no part. Pure: the
// caller reads the files.

/** `raw` with the historical cars and qualifying times in it (`cars` and `qualifying` are the rows of the two imported tables). */
export function withHistoricalEntries(raw, { cars, qualifying }) {
  const carOf = new Map(cars.map((row) => [`${row.raceId}|${row.driverId}|${row.number}`, String(row.constructorId)]));
  const known = new Set(raw.constructors.map((row) => String(row.constructorId)));
  const added = new Map();
  for (const row of cars) if (!known.has(String(row.constructorId))) added.set(String(row.constructorId), row.constructorName);
  const timedRaces = new Set(raw.qualifying.map((row) => String(row.raceId)));
  const historicalRaces = new Set(cars.map((row) => String(row.raceId)));
  const withdrew = new Set((raw.status ?? []).filter((row) => row.status === 'Withdrew').map((row) => String(row.statusId)));
  return {
    ...raw,
    results: raw.results.flatMap((row) => {
      const constructorId = carOf.get(`${row.raceId}|${row.driverId}|${row.number}`);
      if (!constructorId && historicalRaces.has(String(row.raceId)) && withdrew.has(String(row.statusId))) return [];
      return [constructorId ? { ...row, constructorId } : row];
    }),
    constructors: [...raw.constructors, ...[...added].map(([constructorId, name]) => ({ constructorId, name }))],
    qualifying: [...raw.qualifying, ...qualifying.filter((row) => !timedRaces.has(String(row.raceId)))],
  };
}
