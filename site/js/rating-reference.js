// Presentation only: forecasts and inference retain the model's original coordinates.
//
// A displayed rating is measured against the leading field of its own time, in two ways. Its level: the median of the 20 highest-rated drivers
// (or 10 highest-rated cars) at earlier weekends, with a 20-weekend half-life, is 1000. Its spread, for drivers: a point is the share of the
// spread of the 10 highest-rated drivers (between their quartiles, smoothed both ways with a 60-weekend half-life) that it is in the seasons of
// REFERENCE_SPREAD_SEASONS. The leading drivers of the 1950s were about twice as far apart as those of today; the same talent then shows as
// twice the points, so their points are scaled down. The size of the age curve and the gaps between teammates in the same car show the same
// compression (research/era-adjustment/). Cars keep their spread: how far one car stood from the others is what a car rating measures.
import { withHistories } from '../../packages/core/src/weekend-histories.js';

export const REFERENCE_HALF_LIFE = 20;
/** The reference field is a fixed number of the highest-rated entrants, so grid size and turnover do not move it. */
export const REFERENCE_FIELD_SIZE = { drivers: 20, cars: 10 };
/** The spread of the leading drivers: of how many, how slowly it follows them, and the seasons whose spread a point is worth. */
export const SPREAD_FIELD_SIZE = 10;
export const SPREAD_HALF_LIFE = 60;
export const REFERENCE_SPREAD_SEASONS = [2014, 2025];
const REFERENCE_WEIGHT = 1 - 2 ** (-1 / REFERENCE_HALF_LIFE);
const SPREAD_WEIGHT = 1 - 2 ** (-1 / SPREAD_HALF_LIFE);
const OUTPUTS = ['qual', 'race', 'overall'];
const KINDS = ['drivers', 'cars'];
const SD_FIELDS = ['qualSd', 'raceSd', 'overallSd', 'combinedSd'];

const highestValues = (values, count) => [...values].sort((a, b) => b - a).slice(0, count);
/** The value at quantile `p` (0 to 1) of `values`, interpolated. */
function quantile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * p;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low);
}
/** The median of the `count` highest values, or of all values when fewer are present. */
const medianOfHighest = (values, count) => quantile(highestValues(values, count), 0.5);
/** The spread of the `count` highest values: between their upper and lower quartiles. */
const spreadOfHighest = (values, count) => {
  const highest = highestValues(values, count);
  return quantile(highest, 0.75) - quantile(highest, 0.25);
};
/** A value that follows `levels` (one per weekend) with weight `weight`, frozen before each weekend; the first weekend supplies the start. */
function followed(levels, weight) {
  let value = null;
  return levels.map((level, index) => (value = value === null ? level : value + weight * (levels[index - 1] - value)));
}
/**
 * `values` smoothed forwards and then backwards with weight `weight`: no lag, and no start taken from a single weekend. (The historical ratings
 * already use every race, so a spread may use later weekends too.)
 */
function smoothedBothWays(values, weight) {
  const pass = (list) => {
    let value = list[0];
    return list.map((item) => (value += weight * (item - value)));
  };
  return pass(pass(values).reverse()).reverse();
}

/** The references of every weekend, built from the snapshots they translate: the levels of drivers and cars, and the scale of drivers. */
export function buildRatingReference(model, refitHash) {
  const levels = Object.fromEntries(
    KINDS.map((kind) => [
      kind,
      Object.fromEntries(
        OUTPUTS.map((output) => [
          output,
          followed(
            model.snaps.map((snapshot) =>
              medianOfHighest(
                snapshot[kind].map((row) => row[output]),
                REFERENCE_FIELD_SIZE[kind],
              ),
            ),
            REFERENCE_WEIGHT,
          ),
        ]),
      ),
    ]),
  );
  const inReference = model.snaps.map(
    (snapshot) => snapshot.year >= REFERENCE_SPREAD_SEASONS[0] && snapshot.year <= REFERENCE_SPREAD_SEASONS[1],
  );
  const scales = Object.fromEntries(
    OUTPUTS.map((output) => {
      const spreads = smoothedBothWays(
        model.snaps.map((snapshot) =>
          spreadOfHighest(
            snapshot.drivers.map((row) => row[output]),
            SPREAD_FIELD_SIZE,
          ),
        ),
        SPREAD_WEIGHT,
      );
      const chosen = spreads.filter((_, index) => inReference[index]);
      const reference = (chosen.length ? chosen : spreads).reduce((sum, value) => sum + value, 0) / (chosen.length || spreads.length);
      return [output, spreads.map((spread) => (spread > 0 && reference > 0 ? reference / spread : 1))]; // (a field of one has no spread to measure)
    }),
  );
  const pick = (table, index) => Object.fromEntries(OUTPUTS.map((output) => [output, table[output][index]]));
  const snapshots = model.snaps.map((snapshot, index) => ({
    raceId: snapshot.raceId,
    drivers: pick(levels.drivers, index),
    cars: pick(levels.cars, index),
    driverScale: pick(scales, index),
  }));
  return {
    format: 3,
    refitHash,
    halfLife: REFERENCE_HALF_LIFE,
    fieldSize: REFERENCE_FIELD_SIZE,
    spread: { fieldSize: SPREAD_FIELD_SIZE, halfLife: SPREAD_HALF_LIFE, seasons: REFERENCE_SPREAD_SEASONS },
    snapshots,
  };
}

/**
 * Project display rows without modifying raw ratings, calibration or forecast state: each rating against the level of its time, a driver's
 * also in points of the spread of the reference seasons, with its uncertainty (and the snapshot's covariance) on the same scale.
 */
export function centredRatings(model, reference, refitHash) {
  if (
    reference.format !== 3 ||
    reference.halfLife !== REFERENCE_HALF_LIFE ||
    KINDS.some((kind) => reference.fieldSize?.[kind] !== REFERENCE_FIELD_SIZE[kind]) ||
    reference.spread?.fieldSize !== SPREAD_FIELD_SIZE ||
    reference.spread?.halfLife !== SPREAD_HALF_LIFE ||
    reference.spread?.seasons?.join() !== REFERENCE_SPREAD_SEASONS.join() ||
    reference.refitHash !== refitHash
  )
    throw Error('Rating reference does not match this model. Rebuild the reference or reload the page.');
  const byRace = new Map(reference.snapshots.map((snapshot) => [String(snapshot.raceId), snapshot]));
  const referenceOf = (raceId) => {
    const found = byRace.get(String(raceId));
    if (!found) throw Error(`Missing rating reference for weekend ${raceId}`);
    return found;
  };
  const project = (row, kind, raceId) => {
    const found = referenceOf(raceId);
    const displayed = { ...row };
    for (const output of OUTPUTS) {
      const scale = kind === 'drivers' ? found.driverScale[output] : 1;
      displayed[output] = 1000 + (row[output] - found[kind][output]) * scale;
    }
    for (const field of SD_FIELDS)
      if (Number.isFinite(row[field])) displayed[field] = row[field] * (kind === 'drivers' ? found.driverScale.overall : 1);
    displayed.combined = displayed.overall;
    return displayed;
  };
  // The covariance of a weekend (in the model's units), on the drivers' scale of that weekend, so that a forecast from the displayed ratings is
  // consistent with them.
  const scaledCovariance = (snapshot) => {
    if (!snapshot.unified) return snapshot.unified;
    const scale = referenceOf(snapshot.raceId).driverScale.overall;
    const factors = snapshot.unified.keys.map(([kind]) => (kind === 'driver' ? scale : 1));
    return {
      ...snapshot.unified,
      covariance: snapshot.unified.covariance.map((row, i) => row.map((value, j) => value * factors[i] * factors[j])),
    };
  };
  const displayed = {
    dname: model.dname,
    cname: model.cname,
    forecastState: model.forecastState, // (the head to head forecasts from the displayed ratings)
    snaps: model.snaps.map((snapshot) => ({
      ...snapshot,
      drivers: snapshot.drivers.map((row) => project(row, 'drivers', snapshot.raceId)),
      cars: snapshot.cars.map((row) => project(row, 'cars', snapshot.raceId)),
      ...(snapshot.unified ? { unified: scaledCovariance(snapshot) } : {}),
    })),
  };
  // The first-screen file carries previous appearances that are absent from its single snapshot.
  if (model.dh && model.ch) {
    for (const [history, kind] of [
      ['dh', 'drivers'],
      ['ch', 'cars'],
    ])
      displayed[history] = new Map([...model[history]].map(([id, rows]) => [id, rows.map((row) => project(row, kind, row.raceId))]));
    return displayed;
  }
  return withHistories(displayed);
}
