// A small display supplement lets the first-screen file use the same dated references as the full history.
// It is built from the historical ratings that Ratings, History and Graph display, so it runs after tools/build-retrospective.mjs. The drivers'
// level and scale are those of each season's regular drivers, who started at least half its races (data/results.csv).
import { readFile, writeFile } from 'node:fs/promises';
import { deserialize } from '../packages/core/src/json-serialization.js';
import { buildRatingReference } from '../site/js/rating-reference.js';
import { startsOf } from './race-starts.mjs';

const { model, refitHash, licence } = deserialize(await readFile('data/retrospective.json', 'utf8'));
const [results, status] = await Promise.all(['data/results.csv', 'data/status.csv'].map((file) => readFile(file, 'utf8')));
const reference = { ...buildRatingReference(model, refitHash, startsOf(results, status)), licence };
await writeFile('data/rating-reference.json', `${JSON.stringify(reference)}\n`);
console.log(
  `Published ${reference.snapshots.length} rating references: the median of the season's regular drivers and of the ${reference.fieldSize.cars} highest-rated cars, with a ${reference.halfLife}-weekend half-life, and the drivers' scale.`,
);
