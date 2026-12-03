// The rating files as the site serves them (data/model.json and data/retrospective.json, written into the site by tools/build-pages.mjs), in a
// smaller form that the browser unpacks on loading. The build keeps the full files in data/. Packing:
// - stores each weekend's rows as columns, and each repeated text (a name, an identifier) once for the whole file;
// - leaves out the fields that repeat another (`combined` is `overall`);
// - rounds the ratings and their uncertainties to a tenth of a point and the other fractions to five significant digits, except at the latest
//   weekend, which the forecasts read and which stays exact;
// - keeps the filtered model's joint uncertainty (`unified`) for the latest weekend only: no page reads it at an earlier one.
// tests/test-rating-file-packing.mjs checks that unpacking gives the rows back within the rounding.

export const PACKING_VERSION = 1;
const ROW_LISTS = ['drivers', 'cars'];
const DERIVED_FIELDS = { combined: 'overall', combinedSd: 'overallSd' };

/** A tenth of a point for ratings and their uncertainties (|value| ≥ 10), five significant digits for smaller fractions. */
function rounded(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || Number.isInteger(value)) return value;
  return Math.abs(value) >= 10 ? Math.round(value * 10) / 10 : Number(value.toPrecision(5));
}

/** The packed form of a rating file (deserialized); the result serializes as before. */
export function packRatingFile(file) {
  const snaps = file.model.snaps;
  const rows = snaps.flatMap((snap) => ROW_LISTS.flatMap((list) => snap[list]));
  const textFields = new Set(rows.flatMap((row) => Object.keys(row)));
  for (const row of rows) for (const [key, value] of Object.entries(row)) if (typeof value !== 'string') textFields.delete(key);
  const derived = Object.fromEntries(
    Object.entries(DERIVED_FIELDS).filter(([key, source]) =>
      rows.every((row) => !(key in row) || (source in row && row[key] === row[source])),
    ),
  );
  const texts = Object.fromEntries([...textFields].map((key) => [key, []]));
  const textIndex = Object.fromEntries([...textFields].map((key) => [key, new Map()]));
  const shapes = [];
  const shapeIndex = new Map();
  const code = (key, value, exact) => {
    if (!textFields.has(key)) return exact ? value : rounded(value);
    if (!textIndex[key].has(value)) textIndex[key].set(value, texts[key].push(value) - 1);
    return textIndex[key].get(value);
  };
  const pack = (list, exact) => {
    const keys = Object.keys(list[0] ?? {});
    const signature = keys.join('\n');
    // A list whose rows differ in their fields stays as it is.
    if (list.some((row) => Object.keys(row).join('\n') !== signature)) return list;
    if (!shapeIndex.has(signature)) shapeIndex.set(signature, shapes.push(keys) - 1);
    const stored = keys.filter((key) => !Object.hasOwn(derived, key));
    return {
      shape: shapeIndex.get(signature),
      length: list.length,
      columns: stored.map((key) => list.map((row) => code(key, row[key], exact))),
    };
  };
  const last = snaps.length - 1;
  const packed = snaps.map((snap, index) => {
    const { unified, ...rest } = snap;
    return {
      ...rest,
      ...(index === last && unified !== undefined ? { unified } : {}),
      ...Object.fromEntries(ROW_LISTS.map((list) => [list, pack(snap[list], index === last)])),
    };
  });
  return { ...file, packing: { version: PACKING_VERSION, shapes, texts, derived }, model: { ...file.model, snaps: packed } };
}

/** The rating file with its rows back in their usual form; a file that is not packed is returned as it is. */
export function unpackRatingFile(file) {
  if (!file.packing) return file;
  const { version, shapes, texts, derived } = file.packing;
  if (version !== PACKING_VERSION) throw Error(`Rating file packing ${version} is not supported. Reload the page.`);
  const unpack = (list) => {
    if (Array.isArray(list)) return list;
    const keys = shapes[list.shape];
    const stored = keys.filter((key) => !Object.hasOwn(derived, key));
    const rows = [];
    for (let i = 0; i < list.length; i++) {
      const row = {};
      for (const key of keys) row[key] = null; // (the fields in their original order)
      stored.forEach((key, column) => {
        const value = list.columns[column][i];
        row[key] = Object.hasOwn(texts, key) ? texts[key][value] : value;
      });
      for (const key of keys) if (Object.hasOwn(derived, key)) row[key] = row[derived[key]];
      rows.push(row);
    }
    return rows;
  };
  const { packing, ...rest } = file; // eslint-disable-line no-unused-vars
  return {
    ...rest,
    model: {
      ...file.model,
      snaps: file.model.snaps.map((snap) => ({ ...snap, ...Object.fromEntries(ROW_LISTS.map((list) => [list, unpack(snap[list])])) })),
    },
  };
}
