// The best cars of all time, season by season, as the Insights rank them (see car_seasons in packages/research/python/compute-findings.py, which must
// match). A car's dominance in a season is its chance of finishing ahead of each of the five highest-rated other cars, with equal drivers, averaged
// over the season in log-odds. How dominant the best cars were differs by era, so a season is measured against the three most dominant cars of every
// season within five years of it: the distance from their average, in their spread, put on the scale of 2014–2025.

export const RIVALS = 5;
export const ERA_CARS = 3;
export const ERA_YEARS = 5;
export const REFERENCE_SEASONS = [2014, 2025];
/** A season counts from this many rated Grands Prix (1950 had six), and a car from half of those of the season. */
export const MINIMUM_RACES = 6;

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const spread = (values) => Math.sqrt(mean(values.map((value) => (value - mean(values)) ** 2)));
const percentage = (logOdds) => 100 / (1 + Math.exp(-logOdds));

/**
 * Every car-season of `snaps` (weekends with their `cars`: constructorId, name and overall), the best first: { constructorId, name, year, chance,
 * ownEra }, where `chance` is the chance on the scale of 2014–2025 and `ownEra` the chance before the comparison with its era, both in percent.
 */
export function carSeasons(snaps) {
  const races = new Map();
  const seasons = new Map();
  for (const snap of snaps) {
    races.set(snap.year, (races.get(snap.year) ?? 0) + 1);
    for (const car of snap.cars) {
      const rivals = snap.cars
        .filter((other) => other !== car)
        .map((other) => other.overall)
        .sort((a, b) => b - a)
        .slice(0, RIVALS);
      const chance = mean(rivals.map((rating) => 1 / (1 + 10 ** ((rating - car.overall) / 75))));
      const key = `${car.constructorId}|${snap.year}`;
      const season = seasons.get(key) ?? { constructorId: String(car.constructorId), year: snap.year, logOdds: [] };
      season.name = car.name;
      season.logOdds.push(Math.log(chance / (1 - chance)));
      seasons.set(key, season);
    }
  }
  const counted = [...seasons.values()]
    .filter((season) => races.get(season.year) >= MINIMUM_RACES && season.logOdds.length >= races.get(season.year) / 2)
    .map((season) => ({ ...season, value: mean(season.logOdds) }));
  const dominant = new Map();
  for (const season of [...counted].sort((a, b) => b.value - a.value)) {
    const best = dominant.get(season.year) ?? [];
    if (best.length < ERA_CARS) dominant.set(season.year, [...best, season.value]);
  }
  const between = (first, last) => [...dominant].flatMap(([year, values]) => (year >= first && year <= last ? values : []));
  const reference = between(...REFERENCE_SEASONS);
  return counted
    .map(({ constructorId, name, year, value }) => {
      const era = between(year - ERA_YEARS, year + ERA_YEARS);
      const adjusted = mean(reference) + ((value - mean(era)) / spread(era)) * spread(reference);
      return { constructorId, name, year, chance: percentage(adjusted), ownEra: percentage(value) };
    })
    .sort((a, b) => b.chance - a.chance);
}
