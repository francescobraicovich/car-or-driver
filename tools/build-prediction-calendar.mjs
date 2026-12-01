// Publish future race dates and typical circuit distances for the prediction page.
import { readFile, writeFile } from 'node:fs/promises';
import { format, resolveConfig } from 'prettier';
import { csv } from '../packages/core/src/csv.js';

const read = async (name) => csv(await readFile(`data/${name}.csv`, 'utf8'));
const [races, circuits, results] = await Promise.all(['races', 'circuits', 'results'].map(read));
const lastRace = JSON.parse(await readFile('data/manifest.json', 'utf8')).lastRace;
const completedLaps = new Map();
for (const result of results) {
  const laps = Number(result.laps);
  if (Number.isInteger(laps) && laps > (completedLaps.get(result.raceId) || 0)) completedLaps.set(result.raceId, laps);
}
const distances = new Map();
for (const race of races.filter((race) => race.date <= lastRace.date).sort((a, b) => b.date.localeCompare(a.date))) {
  if (!distances.has(race.circuitId) && completedLaps.has(race.raceId)) distances.set(race.circuitId, completedLaps.get(race.raceId));
}
const calendar = {
  races: races
    .filter((race) => race.date > lastRace.date)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ name, date, circuitId }) => ({ name, date, circuitId })),
  circuits: circuits
    .map(({ circuitId, name }) => ({ id: circuitId, name, laps: distances.get(circuitId) <= 100 ? distances.get(circuitId) : null }))
    .sort((a, b) => a.name.localeCompare(b.name)),
};
// Format with the settings of the repository (.prettierrc.json), which `npm run lint` checks: Prettier's own defaults lay a calendar with one
// race left out differently, and the daily refresh then failed its lint step.
const calendarPath = 'site/assets/prediction-calendar.json';
await writeFile(calendarPath, await format(JSON.stringify(calendar), { ...(await resolveConfig(calendarPath)), parser: 'json' }));
