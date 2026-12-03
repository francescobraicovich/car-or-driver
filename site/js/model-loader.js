// Loads the ratings. They are computed once, when the site is published (tools/build-model.mjs), so a visit downloads data/model.json and shows it;
// no model fitting runs in the browser. Display references translate the saved strengths without changing the model. The file is revalidated on every visit (an unchanged file costs a short request that the server answers with
// "not modified"), so a new publication is never hidden behind a stored copy.
import { state } from './state.js';
import { populate } from './ratings-view.js';
import { withHistories } from '../../packages/core/src/weekend-histories.js';
import { deserialize } from '../../packages/core/src/json-serialization.js';
import { unpackRatingFile } from './rating-file-packing.js';
import { centredRatings } from './rating-reference.js';
import { withAnnualUncertainty } from './retrospective-uncertainty.js';
import { currentAddress } from './address.js';

const FILE_FORMAT = 3; // must match tools/build-model.mjs

async function fetchFile(name, format = FILE_FORMAT) {
  const response = await fetch(`/data/${name}`, { cache: 'no-cache' });
  if (!response.ok) throw Error(`${name}: HTTP ${response.status}`);
  const file = unpackRatingFile(deserialize(await response.text()));
  if (file.format !== format) throw Error(`${name} has format ${file.format}; this page reads format ${format}. Reload the page.`);
  return file;
}

/** The Ratings page at its latest weekend: the address names no other page and no particular weekend. */
function showsRatingsFirst() {
  const { path, search } = currentAddress();
  return ['', '/', '/ratings'].includes(path) && !new URLSearchParams(search).has('race');
}

/**
 * The first sign that the visitor is using the page: a touch, a click, a key, the wheel, a pointer moving over it or a move to another page.
 * The front page fetches the whole history then, not at once: a visit that only reads the front page stays light on a phone.
 */
function firstInteraction() {
  const events = ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel', 'scroll', 'hashchange', 'popstate', 'f1:address-changed'];
  return new Promise((resolve) => {
    const done = () => {
      for (const name of events) window.removeEventListener(name, done, true);
      resolve();
    };
    for (const name of events) window.addEventListener(name, done, { capture: true, passive: true });
  });
}

/**
 * Fetch the ratings, show them and tell the pages. Throws if they cannot be had.
 * A visit to the Ratings page first fetches data/model-latest.json (the latest weekend, a few tens of kilobytes) and shows it at once; the whole
 * history (data/model.json) is fetched at the visitor's first interaction, and takes over when it arrives. Any other page waits for the whole file.
 */
export async function loadModel() {
  try {
    const firstScreen = showsRatingsFirst();
    const [reference, first, firstRetrospective] = await Promise.all([
      fetchFile('rating-reference.json', 4),
      fetchFile(firstScreen ? 'model-latest.json' : 'model.json'),
      fetchFile(firstScreen ? 'retrospective-latest.json' : 'retrospective.json', 1),
    ]);
    const verify = (filtered, retrospective) => {
      if (filtered.sourceHash !== retrospective.sourceHash || String(filtered.lastRace?.date) !== String(retrospective.lastRace?.date))
        throw Error('Retrospective ratings do not match the filtered model. Rebuild the data or reload the page.');
    };
    verify(first, firstRetrospective);
    if (firstScreen) {
      state.model = first.model;
      state.displayModel = centredRatings(firstRetrospective.model, reference, firstRetrospective.refitHash);
      state.profiles = first.driverProfiles ?? {};
      populate();
      document.body.dataset.ratingsReady = '1';
      window.dispatchEvent(new CustomEvent('f1:ratings-ready'));
    }
    if (firstScreen) await firstInteraction();
    const [filtered, retrospective] = firstScreen
      ? await Promise.all([fetchFile('model.json'), fetchFile('retrospective.json', 1)])
      : [first, firstRetrospective];
    verify(filtered, retrospective);
    if (firstRetrospective.refitHash !== retrospective.refitHash || firstRetrospective.inputSha256 !== retrospective.inputSha256)
      throw Error('Retrospective rating files do not match. Reload the page.');
    const { model: shipped, driverProfiles, sourceHash } = filtered;
    const model = withHistories(shipped);
    state.model = model;
    const historicalModel = withAnnualUncertainty(retrospective.model);
    state.retrospectiveModel = withHistories(historicalModel);
    state.retrospectiveSourceHash = retrospective.refitHash;
    state.displayModel = centredRatings(historicalModel, reference, retrospective.refitHash);
    state.profiles = { ...retrospective.driverProfiles, ...driverProfiles }; // (the historical file has the drivers rated only before 1994)
    state.modelSourceHash = sourceHash;
    populate();
    document.body.dataset.ready = '1';
    window.dispatchEvent(new CustomEvent('f1:model-ready'));
  } catch (error) {
    console.error(error);
    throw error;
  }
}
