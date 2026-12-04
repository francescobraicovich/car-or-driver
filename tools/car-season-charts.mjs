// The two plots of a car's page that set its seasons among the other cars' (tools/driver-and-team-pages.mjs). Both are drawn in percentages of their
// box, so that they take any width and height with figures of one size. The name of a dot is a data attribute, which site/js/document-page.js shows
// when the dot is pointed at.
import { escapeHtml } from './page-template.mjs';

const percent = (value) => `${value.toFixed(2)}%`;
const chanceOf = (chance) => (chance < 1 ? '&lt;1%' : `${Math.round(chance)}%`);
const yearTicks = (first, last) => {
  const step = Math.max(1, Math.ceil((last - first + 1) / 8));
  return Array.from({ length: Math.floor((last - first) / step) + 1 }, (_, index) => first + index * step);
};
const linked = (season, mark) => (season.path ? `<a href="${season.path}" aria-label="The ${season.year} season">${mark}</a>` : mark);

/** Seasons that follow one another as one: [{first, last, label}], in order, with the label "2019–21". */
export function yearSpans(years) {
  const spans = [];
  for (const year of [...years].sort((a, b) => a - b))
    if (spans.at(-1)?.last === year - 1) spans.at(-1).last = year;
    else spans.push({ first: year, last: year });
  return spans.map(({ first, last }) => {
    const end = Math.floor(first / 100) === Math.floor(last / 100) ? String(last).slice(2) : String(last);
    return { first, last, label: first === last ? String(first) : `${first}–${end}` };
  });
}

/** The class of a season of the car: one of the best, and the season on the current grid. */
const ownClass = (year, prime, current) => `field-own${prime.has(year) ? ' prime' : ''}${year === current ? ' current' : ''}`;

/**
 * Every car of each season from `first` to `last`, by the measure of the all-time car list: the others faint, this car a line.
 * @param {object} options
 * @param {{year: number, name: string, chance: number}[]} options.others  the other cars of those seasons
 * @param {{year: number, chance: number, place: number, cars: number, path: string|null}[]} options.own  the seasons of this car
 * @param {Set<number>} options.prime  its best seasons
 * @param {number|null} options.current  the season on the current grid
 */
export function fieldChart({ name, first, last, others, own, prime, current }) {
  const chances = [...others, ...own].map((season) => season.chance);
  const [low, high] = [
    Math.max(0, Math.floor((Math.min(...chances) - 3) / 10) * 10),
    Math.min(100, Math.ceil((Math.max(...chances) + 3) / 10) * 10),
  ];
  const x = (year) => percent(((year - first + 0.5) / (last - first + 1)) * 100);
  const y = (chance) => percent(((high - chance) / (high - low)) * 100);
  const step = high - low > 50 ? 20 : 10;
  const grid = [];
  for (let value = Math.ceil(low / step) * step; value <= high; value += step)
    grid.push(
      `<line class="field-grid" x1="0" x2="100%" y1="${y(value)}" y2="${y(value)}" /><text x="-8" y="${y(value)}" text-anchor="end" dominant-baseline="middle">${value}%</text>`,
    );
  const years = yearTicks(first, last).map((year) => `<text x="${x(year)}" y="100%" dy="18" text-anchor="middle">${year}</text>`);
  const rest = others.map(
    (season) =>
      `<circle class="field-car" cx="${x(season.year)}" cy="${y(season.chance)}" r="2.5" data-car-season="${escapeHtml(season.name)} ${season.year}: ${chanceOf(season.chance)}" />`,
  );
  const bySeason = new Map(own.map((season) => [season.year, season]));
  const line = own
    .filter((season) => bySeason.has(season.year - 1))
    .map(
      (season) =>
        `<line class="field-link" x1="${x(season.year - 1)}" y1="${y(bySeason.get(season.year - 1).chance)}" x2="${x(season.year)}" y2="${y(season.chance)}" />`,
    );
  const dots = own.map((season) =>
    linked(
      season,
      `<circle class="${ownClass(season.year, prime, current)}" cx="${x(season.year)}" cy="${y(season.chance)}" r="${prime.has(season.year) ? 5.5 : 3.5}" data-car-season="${escapeHtml(name)} ${season.year}: ${chanceOf(season.chance)}, ${season.place} of ${season.cars} cars" />`,
    ),
  );
  // each run of best seasons is named once, over its highest dot; a name that would cover another is set higher. The room a name takes is judged
  // on a phone's plot, about 300px wide and 320px high
  const placed = [];
  const labels = yearSpans(prime).map((span) => {
    const top = own.filter((season) => season.year >= span.first && season.year <= span.last).sort((a, b) => b.chance - a.chance)[0];
    const across = ((top.year - first + 0.5) / (last - first + 1)) * 100;
    const half = span.label.length * 1.2; // percent of the width
    const [anchor, at, centre] =
      across < half ? ['start', '0', half] : across > 100 - half ? ['end', '100%', 100 - half] : ['middle', x(top.year), across];
    const dot = ((high - top.chance) / (high - low)) * 320;
    let raised = 10;
    while (placed.some((other) => Math.abs(other.centre - centre) < other.half + half && Math.abs(other.down - (dot - raised)) < 13))
      raised += 13;
    placed.push({ centre, half, down: dot - raised });
    return `<text class="field-label" x="${at}" y="${y(top.chance)}" dy="${-raised}" text-anchor="${anchor}">${span.label}</text>`;
  });
  return `<figure class="field-chart field-every-car">
  <svg role="group" aria-label="Every car of each season from ${first} to ${last}, with the ${escapeHtml(name)} cars marked">${grid.join('')}${years.join('')}${rest.join('')}${line.join('')}${dots.join('')}${labels.join('')}</svg>
  <figcaption><span class="field-key own">${escapeHtml(name)}</span><span class="field-key prime">Best seasons</span>${current ? `<span class="field-key current">${current}</span>` : ''}<span class="field-key other">Every other car</span></figcaption>
</figure>`;
}

/**
 * Where the car stood among the cars of each of its seasons: the first place at the top, and a line down to the last place of that season.
 * @param {object} options
 * @param {{year: number, chance: number, place: number, cars: number, path: string|null}[]} options.own
 * @param {(year: number) => number} options.across  where a season stands across the plot, from 0 to 100 (as on the chart above it)
 * @param {{year: number, at: number}[]} options.years  the years written under the plot, and where (as on the chart above it)
 */
export function placeChart({ name, own, prime, current, across, years }) {
  const most = Math.max(2, ...own.map((season) => season.cars));
  const y = (place) => percent(((place - 1) / (most - 1)) * 100);
  const x = (year) => percent(across(year));
  const step = most > 20 ? 10 : most > 8 ? 5 : 2;
  const ticks = [1];
  for (let place = step; place <= most; place += step) ticks.push(place);
  const grid = ticks.map(
    (place) =>
      `<line class="field-grid" x1="0" x2="100%" y1="${y(place)}" y2="${y(place)}" /><text x="-8" y="${y(place)}" text-anchor="end" dominant-baseline="middle">${place}</text>`,
  );
  const written = years.map(({ year, at }) => `<text x="${percent(at)}" y="100%" dy="18" text-anchor="middle">${year}</text>`);
  const seasons = own.map((season) => {
    const dot = `<circle class="${ownClass(season.year, prime, current)}" cx="${x(season.year)}" cy="${y(season.place)}" r="${prime.has(season.year) ? 5 : 3.5}" data-car-season="${escapeHtml(name)} ${season.year}: ${season.place} of ${season.cars} cars" />`;
    return `<line class="field-size" x1="${x(season.year)}" x2="${x(season.year)}" y1="0" y2="${y(season.cars)}" />${linked(season, dot)}`;
  });
  return `<figure class="field-chart field-places">
  <svg role="group" aria-label="The place of the ${escapeHtml(name)} car among the cars of each season">${grid.join('')}${written.join('')}${seasons.join('')}</svg>
</figure>`;
}
