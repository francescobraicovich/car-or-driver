// Drivers linked as teammates, as an SVG with a switch between the current and the prime ratings: on the page of a driver, the driver, the teammates
// and their teammates, and no one further; on the page of two drivers, the shortest chains of teammates from one to the other. Written into the page
// by the build (tools/driver-and-team-pages.mjs) and drawn again in the browser when the switch is pressed. It keeps the axes of
// the Graph (site/js/graph-view.js): across, the average year raced; up, the rating. The rating axis runs from the lowest to the highest rating shown,
// with a margin at each end, so each setting has a scale of its own. The browser draws it as wide as the shape of its box asks, so that no band is
// left empty at the sides. Each dot leads to the page of its driver. A line from the driver says who was
// rated higher in their races together; the other lines say only that two drivers shared a car. The driver and the teammates are named where there
// is room; every other name shows when the dot is pointed at.
import { esc } from './utils.js';

const NEIGHBOURHOOD = { width: 640, height: 540, left: 44, right: 14, top: 14, bottom: 28 };
const LABEL = { size: 13, characterWidth: 7.1 }; // in units of the viewBox
const RADIUS = { centre: 9, opposite: 9, first: 6, chain: 6, second: 4 };
const CHAINS = 3; // the most chains drawn from one driver to another
const MOMENTS = { current: 'Current', prime: 'Prime' };
const RATING_MARGIN = { share: 0.06, minimum: 3 }; // above the highest and below the lowest: a share of the span, at least this many points
const RATING_STEPS = [2, 5, 10, 20, 25, 50, 100]; // between grid lines: the first that gives no more than eight of them

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const tenth = (value) => Math.round(value * 10) / 10;

/** The name written beside each of `people`: the surname, with the initial where two of them share it. */
function shortNames(people) {
  const surnames = new Map();
  for (const person of people) surnames.set(person.surname, (surnames.get(person.surname) ?? 0) + 1);
  return people.map((person) => (surnames.get(person.surname) > 1 ? `${person.forename[0] ?? ''}. ${person.surname}` : person.surname));
}

/** Where a label may sit beside its dot, in order of preference: [anchor, offset across, offset of the baseline]. */
const positions = (r) => [
  ['start', r + 4, 4],
  ['end', -r - 4, 4],
  ['middle', 0, -r - 5],
  ['middle', 0, r + LABEL.size],
  ['start', r, -r - 2],
  ['start', r, r + LABEL.size - 3],
  ['end', -r, -r - 2],
  ['end', -r, r + LABEL.size - 3],
];

const boxOf = (node, text, [anchor, dx, dy]) => {
  const width = text.length * LABEL.characterWidth;
  const left = node.x + dx - (anchor === 'start' ? 0 : anchor === 'end' ? width : width / 2);
  return { left, right: left + width, top: node.y + dy - LABEL.size * 0.8, bottom: node.y + dy + LABEL.size * 0.25 };
};
const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const inside = (box, width, height) => box.left >= 0 && box.right <= width && box.top >= 0 && box.bottom <= height;
const dotBox = ({ x, y, radius }) => ({ left: x - radius, right: x + radius, top: y - radius, bottom: y + radius });

/**
 * Gives each of `named` (in order of importance) the first position where its name covers no earlier name and no larger dot; a name with no such
 * position is left to show when its dot is pointed at.
 */
function placeLabels(named, width, height) {
  const taken = named.map(dotBox);
  for (const node of named) {
    const place = positions(node.radius).find((candidate) => {
      const box = boxOf(node, node.name, candidate);
      return inside(box, width, height) && !taken.some((other) => overlaps(box, other));
    });
    if (!place) continue;
    node.place = place;
    taken.push(boxOf(node, node.name, place));
  }
}

/**
 * What the drawing needs, small enough to be written into the page.
 * @param {object} options
 * @param {object} options.driver                            the driver at the centre, as readRatings gives it
 * @param {{other: object, gap: number, races: number}[]} options.teammates  the teammates, with the driver's average rating minus each one's
 * @param {(driver: object) => object[]} options.teammatesOf the teammates of any driver
 * @param {(driver: object) => number} options.primeOf       the rating of any driver at their best
 * @returns {{name: string, surname: string, nodes: object[], links: [number, number, string][]}}  the driver is the first node; a link names two
 *   nodes by their places in the list, and for the driver's own says how the driver was rated beside the teammate
 */
export function neighbourhoodData({ driver, teammates, teammatesOf, primeOf }) {
  const first = new Set(teammates.map((mate) => mate.other.id));
  const second = new Map();
  const shared = new Map(); // between a teammate and another of the same teammate's, keyed by the two ids in order
  for (const { other } of teammates)
    for (const next of teammatesOf(other)) {
      if (next.id === driver.id) continue;
      if (!first.has(next.id)) second.set(next.id, next);
      shared.set([other.id, next.id].sort().join(':'), [other.id, next.id]);
    }

  const mostRacesFirst = [...teammates].sort((x, y) => y.races - x.races).map((mate) => mate.other);
  const people = [driver, ...mostRacesFirst, ...second.values()];
  const names = shortNames(people);
  const index = new Map(people.map((person, place) => [person.id, place]));
  return {
    name: driver.name,
    surname: driver.surname,
    nodes: people.map((person, place) => ({
      kind: person.id === driver.id ? 'centre' : first.has(person.id) ? 'first' : 'second',
      name: names[place],
      path: person.path,
      year: tenth(mean(person.rows.map((row) => row.year))),
      current: tenth(person.latest.rating),
      prime: tenth(primeOf(person)),
    })),
    links: [
      ...[...shared.values()].map(([a, b]) => [index.get(a), index.get(b), '']),
      ...teammates.map(({ other, gap }) => [0, index.get(other.id), gap > 0.5 ? 'ahead' : gap < -0.5 ? 'behind' : 'level']),
    ],
  };
}

/**
 * For each driver, each teammate and their races together.
 * @param {[string, string, number][]} rows  every pair of teammates: the two ids and their races together
 * @returns {Map<string, Map<string, number>>}
 */
export function teammateLinks(rows) {
  const links = new Map();
  for (const [first, second, races] of rows)
    for (const [own, mate] of [
      [first, second],
      [second, first],
    ]) {
      if (!links.has(own)) links.set(own, new Map());
      links.get(own).set(mate, races);
    }
  return links;
}

/**
 * The shortest chains of teammates from one driver to another, at most CHAINS of them: those whose weakest link has the most races together come
 * first. Two who were teammates themselves are also joined through drivers who raced with both.
 * @param {Map<string, Map<string, number>>} links  for each driver, each teammate and their races together
 * @returns {string[][]} each chain from `from` to `to`; none when no teammates link the two
 */
export function teammateChains(links, from, to) {
  const matesOf = (id) => [...(links.get(id) ?? [])];
  const distance = new Map([[to, 0]]);
  for (let edge = [to]; edge.length && !distance.has(from);) {
    const next = [];
    for (const id of edge)
      for (const [mate] of matesOf(id))
        if (!distance.has(mate)) {
          distance.set(mate, distance.get(id) + 1);
          next.push(mate);
        }
    edge = next;
  }
  if (!distance.has(from)) return [];
  const stronger = (x, y) => y.weakest - x.weakest || y.total - x.total;
  const found = new Map([[to, [{ path: [to], weakest: Infinity, total: 0 }]]]);
  const chainsFrom = (id) => {
    if (!found.has(id))
      found.set(
        id,
        matesOf(id)
          .filter(([mate]) => distance.get(mate) === distance.get(id) - 1)
          .flatMap(([mate, races]) =>
            chainsFrom(mate).map((chain) => ({
              path: [id, ...chain.path],
              weakest: Math.min(races, chain.weakest),
              total: chain.total + races,
            })),
          )
          .sort(stronger)
          .slice(0, CHAINS),
      );
    return found.get(id);
  };
  const shortest = chainsFrom(from).map((chain) => chain.path);
  if (distance.get(from) > 1) return shortest;
  const shared = matesOf(from)
    .filter(([mate]) => mate !== to && links.get(to)?.has(mate))
    .map(([mate, races]) => ({ path: [from, mate, to], weakest: Math.min(races, links.get(to).get(mate)), total: races }))
    .sort(stronger)
    .slice(0, CHAINS);
  return [...shortest, ...shared.map((chain) => chain.path)];
}

/**
 * What the drawing of the chains between two drivers needs, or null when there is no driver between the two to show.
 * @param {string[][]} chains  from teammateChains
 * @param {(id: string) => {forename: string, surname: string, path: string, year: number, latest: {rating: number}, prime: {rating: number}}} personOf
 */
export function chainData(chains, personOf) {
  const ids = chains.length ? [...new Set([chains[0][0], chains[0].at(-1), ...chains.flat()])] : [];
  if (ids.length < 3) return null;
  const people = ids.map(personOf);
  const names = shortNames(people);
  const links = new Map();
  for (const chain of chains)
    for (let i = 1; i < chain.length; i++) {
      const ends = [ids.indexOf(chain[i - 1]), ids.indexOf(chain[i])];
      links.set(ends.join(':'), [...ends, 'chain']);
    }
  return {
    name: `${people[0].surname} and ${people[1].surname}`,
    pixelUnits: true, // its box may be short: drawn at its own size, so that the names stay legible
    nodes: people.map((person, place) => ({
      kind: place === 0 ? 'centre' : place === 1 ? 'opposite' : 'chain',
      name: names[place],
      path: person.path,
      year: tenth(person.year),
      current: tenth(person.latest.rating),
      prime: tenth(person.prime.rating),
    })),
    links: [...links.values()],
  };
}

/** The inside of the SVG, with every driver at the current or at the prime rating, in a viewBox `width` by `height`. */
export function neighbourhoodDrawing(data, moment, width = NEIGHBOURHOOD.width, height = NEIGHBOURHOOD.height) {
  const { left, right, top, bottom } = NEIGHBOURHOOD;
  const years = data.nodes.map((node) => node.year);
  const ratings = data.nodes.map((node) => node[moment]);
  const [yearLow, yearHigh] = [Math.floor(Math.min(...years)) - 1, Math.ceil(Math.max(...years)) + 1];
  const [lowest, highest] = [Math.min(...ratings), Math.max(...ratings)];
  const margin = Math.max(RATING_MARGIN.minimum, (highest - lowest) * RATING_MARGIN.share);
  const [low, high] = [lowest - margin, highest + margin];
  const xOf = (year) => left + ((year - yearLow) / (yearHigh - yearLow)) * (width - left - right);
  const yOf = (rating) => top + ((high - rating) / (high - low)) * (height - top - bottom);
  const nodes = data.nodes.map((node) => ({ ...node, radius: RADIUS[node.kind], x: xOf(node.year), y: yOf(node[moment]) }));
  placeLabels(
    nodes.filter((node) => node.kind !== 'second'),
    width,
    height,
  );

  const yearStep = yearHigh - yearLow > 40 ? 10 : yearHigh - yearLow > 14 ? 5 : 2;
  const ratingStep = RATING_STEPS.find((step) => (high - low) / step <= 8) ?? RATING_STEPS.at(-1);
  const grid = [];
  for (let year = Math.ceil(yearLow / yearStep) * yearStep; year <= yearHigh; year += yearStep)
    grid.push(`<text class="chart-tick" x="${xOf(year).toFixed(1)}" y="${height - 8}" text-anchor="middle">${year}</text>`);
  for (let rating = Math.ceil(low / ratingStep) * ratingStep; rating <= high; rating += ratingStep)
    grid.push(
      `<line class="chart-grid${rating === 1000 ? ' chart-field' : ''}" x1="${left}" x2="${width - right}" y1="${yOf(rating).toFixed(1)}" y2="${yOf(rating).toFixed(1)}" /><text class="chart-tick" x="${left - 8}" y="${yOf(rating).toFixed(1)}" text-anchor="end" dominant-baseline="middle">${rating}</text>`,
    );

  const lines = data.links.map(([a, b, side]) => {
    const [from, to] = [nodes[a], nodes[b]];
    return `<line class="network-link${side ? ` ${side}` : ''}" x1="${from.x.toFixed(1)}" y1="${from.y.toFixed(1)}" x2="${to.x.toFixed(1)}" y2="${to.y.toFixed(1)}" />`;
  });
  const dot = (node) => {
    const [anchor, dx, dy] = node.place ?? positions(node.radius)[node.x > width * 0.7 ? 1 : 0];
    const text = esc(node.place ? node.name : `${node.name} ${Math.round(node[moment])}`);
    return `<a class="network-node ${node.kind}" href="${esc(node.path)}"><circle cx="${node.x.toFixed(1)}" cy="${node.y.toFixed(1)}" r="${node.radius}" /><text${node.place ? ' class="shown"' : ''} x="${(node.x + dx).toFixed(1)}" y="${(node.y + dy).toFixed(1)}" text-anchor="${anchor}">${text}</text></a>`;
  };
  // the dots furthest from the driver first, so that the driver's is drawn over the others
  return `${grid.join('')}${lines.join('')}${nodes.reverse().map(dot).join('')}`;
}

/** The switch, the drawing at `moment`, its key, and the data to draw it again. */
function graphFigure(data, moment, label, key) {
  const buttons = Object.entries(MOMENTS)
    .map(([name, text]) => `<button type="button" data-network-moment="${name}" aria-pressed="${name === moment}">${text}</button>`)
    .join('');
  return `<figure class="teammate-network">
  <div class="network-moments" role="group" aria-label="Ratings shown">${buttons}</div>
  <svg viewBox="0 0 ${NEIGHBOURHOOD.width} ${NEIGHBOURHOOD.height}" role="group" aria-label="${label}">${neighbourhoodDrawing(data, moment)}</svg>
  <figcaption>${key}</figcaption>
  <script type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
</figure>`;
}

/** The figure of a driver's page, opened at the current ratings. */
export function neighbourhoodFigure(data) {
  const surname = esc(data.surname);
  return graphFigure(
    data,
    'current',
    `${esc(data.name)}, the teammates and their teammates, by average year raced and rating`,
    `<span class="network-key centre">${surname}</span><span class="network-key first">Teammate</span><span class="network-key second">Teammate of a teammate</span><span class="network-lines"><span class="network-key ahead">${surname} rated higher as teammates</span><span class="network-key behind">lower</span></span>`,
  );
}

/** The figure of the page of two drivers, opened at the prime ratings, as the page is; the two are keyed in the colours the page gives them. */
export function chainFigure(data, surnames) {
  const [first, second] = surnames.map(esc);
  return graphFigure(
    data,
    'prime',
    `Teammates linking ${esc(data.name)}, by average year raced and rating`,
    `<span class="network-key centre">${first}</span><span class="network-key opposite">${second}</span><span class="network-key chain">Teammate between them</span>`,
  );
}

/** Draws the graph of the page again when its box changes shape, and when its switch between current and prime is pressed. */
export function initTeammateGraph() {
  const figure = document.querySelector('.teammate-network');
  const svg = figure.querySelector('svg');
  const data = JSON.parse(figure.querySelector('script').textContent);
  const buttons = figure.querySelectorAll('[data-network-moment]');
  let moment = figure.querySelector('[data-network-moment][aria-pressed="true"]').dataset.networkMoment;
  const draw = () => {
    const box = svg.getBoundingClientRect();
    // one unit to a pixel where asked and the box is lower than the drawing; otherwise the drawing is scaled to the box
    const height = data.pixelUnits && box.height ? Math.min(NEIGHBOURHOOD.height, Math.round(box.height)) : NEIGHBOURHOOD.height;
    const width = box.height ? Math.round((height * box.width) / box.height) : NEIGHBOURHOOD.width;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.innerHTML = neighbourhoodDrawing(data, moment, width, height);
  };
  new ResizeObserver(draw).observe(svg);
  for (const button of buttons)
    button.addEventListener('click', () => {
      moment = button.dataset.networkMoment;
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
      draw();
    });
}
