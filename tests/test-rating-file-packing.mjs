// The packed rating files the site serves (site/js/rating-file-packing.js) unpack to the files the build keeps: the same rows and fields in the same
// order, every text and integer exact, the ratings within a tenth of a point's rounding, the latest weekend exact, and only a fraction of the size.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deserialize, serialize } from '../packages/core/src/json-serialization.js';
import { packRatingFile, unpackRatingFile } from '../site/js/rating-file-packing.js';

const LISTS = ['drivers', 'cars'];
for (const name of ['model.json', 'retrospective.json']) {
  const text = await readFile(`data/${name}`, 'utf8');
  const original = deserialize(text);
  const packedText = serialize(packRatingFile(original));
  const copy = unpackRatingFile(deserialize(packedText));
  assert.ok(packedText.length < text.length / 2.5, `${name}: packed ${packedText.length} bytes of ${text.length}`);
  const { snaps, ...rest } = original.model;
  const { snaps: copies, ...restCopy } = copy.model;
  assert.deepEqual({ ...copy, model: restCopy }, { ...original, model: rest }, `${name}: everything but the weekends is unchanged`);
  assert.equal(copies.length, snaps.length);
  const last = snaps.length - 1;
  snaps.forEach((snap, index) => {
    const unpacked = copies[index];
    if (index === last) {
      assert.deepEqual(unpacked, snap, `${name}: the latest weekend, which the forecasts read, is exact`);
      return;
    }
    assert.equal(unpacked.unified, undefined);
    for (const list of LISTS) {
      assert.equal(unpacked[list].length, snap[list].length);
      snap[list].forEach((row, i) => {
        assert.deepEqual(Object.keys(unpacked[list][i]), Object.keys(row));
        for (const [key, value] of Object.entries(row)) {
          const result = unpacked[list][i][key];
          if (typeof value !== 'number' || Number.isInteger(value)) assert.equal(result, value, `${name} ${snap.raceId} ${key}`);
          else
            assert.ok(
              Math.abs(result - value) <= (Math.abs(value) >= 10 ? 0.05 + 1e-9 : Math.abs(value) * 1e-4),
              `${name} ${snap.raceId} ${key}`,
            );
        }
      });
    }
  });
}

// Rows with different fields in one list stay as they are, and a file that is not packed is returned as it is.
const uneven = {
  model: {
    snaps: [
      { drivers: [{ a: 'x' }, { b: 1.25 }], cars: [] },
      { drivers: [{ a: 'x' }], cars: [] },
    ],
  },
};
assert.deepEqual(unpackRatingFile(deserialize(serialize(packRatingFile(uneven)))), uneven);
assert.equal(unpackRatingFile(uneven), uneven);
console.log('PASS packed rating files');
