// The page of two drivers: who is better, and who would finish ahead (the head to head). One page for any two drivers: the publishing script
// writes it for the pairs people ask about and for every pair of teammates (tools/driver-and-team-pages.mjs), and the browser draws it for any
// other pair (pair-page.js, at /head-to-head?a=…&b=…), from the same functions and the same data:
//   { path, drivers: [driver, driver], teammates, linked, graph, forecasts }
//   driver:    { id, name, forename, surname, path, first, last, current, prime: {rating, from, to, races}, allTimeRank, unranked,
//                latest: {rating, date}, rows }  (prime and allTimeRank: as the page of the driver has them; rows: [{date, rating}])
//   teammates: null if the two never raced together, or { teams: [{name, path}], first, last, races,
//                record: {qualifying: [a, b], races: [a, b]}, average: [a, b] or null }
//   linked:    whether any chain of teammates leads from one to the other
//   graph:     the drawing of the shortest chains (teammate-neighbourhood-chart.js), or null when no driver stands between the two
//   forecasts: head-to-head-forecasts.js
// The answer comes first: for two teammates under their own address (/teammates/…), who beat whom in the same car; for any other two, the chance
// that each finishes ahead, in the same car, at their prime. The first driver is red and the second blue throughout. The words never name a driver
// by a pronoun.
import { esc } from './utils.js';
import { ratingChart } from './rating-chart.js';
import { dashboardRegion } from './dashboard-region.js';
import { chainFigure } from './teammate-neighbourhood-chart.js';
import { INSIGHT_PAGES } from './insight-page-metadata.js';
import { SUSTAINED_RACES } from './sustained-peak.js';

const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const MONTH = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short', year: 'numeric' });
const at = (date) => new Date(`${date}T00:00:00Z`);
const rounded = (value) => Math.round(value);
const signed = (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(Math.round(value))}`;
const yearSpan = (first, last) => (first === last ? String(first) : `${first}–${last}`);
const listOf = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
export const percent = (p) => (p >= 0.995 ? '>99%' : p < 0.005 ? '<1%' : `${Math.round(100 * p)}%`);

export const HISTORY_HEIGHT = 210; // of the viewBox of the chart of the two careers
const SIDES = ['side-first', 'side-second'];
const RANKING = `/insights/${INSIGHT_PAGES['driver-peak-ratings'].slug}`;

/** What a sentence calls one of the two: the surname, or the whole name where they share it. */
const callName = ({ drivers }, index) => (drivers[0].surname === drivers[1].surname ? drivers[index].name : drivers[index].surname);

/** The address of the page of two drivers: their own page if they have one (`pages`: "id:id" → path), else the head to head of the two. */
export function pairAddress(pages, firstId, secondId) {
  const key = [String(firstId), String(secondId)].sort().join(':');
  return pages[key] ?? `/head-to-head?a=${encodeURIComponent(firstId)}&b=${encodeURIComponent(secondId)}`;
}

/** The moments the page can take the two drivers at. */
export const MOMENTS = {
  prime: 'Prime',
  latest: 'Current',
  next: 'Next race',
  chosen: 'Chosen dates',
};

/** The forecast shown for a moment and a car (the next race is always in their own cars). */
export const forecastFor = (forecasts, moment, car) => (moment === 'next' ? forecasts.next : forecasts[moment]?.[car]);

/** The date each driver is marked at on the chart: the middle of the prime, the last race, or the date the forecast takes. */
export function momentDates(data, forecast, moment) {
  const latest = () => data.drivers.map((driver) => driver.rows.at(-1).date);
  if (moment === 'prime')
    return data.drivers.map(({ rows, prime }) => {
      const run = rows.filter((row) => row.date >= prime.from && row.date <= prime.to);
      return run[Math.floor(run.length / 2)].date;
    });
  return moment === 'chosen' ? (forecast?.dates ?? latest()) : latest();
}

/** When a driver is taken, in a word or two: the years of the prime, or the month. */
export const momentLabel = ({ prime }, moment, date) =>
  moment === 'prime' ? yearSpan(prime.from.slice(0, 4), prime.to.slice(0, 4)) : MONTH.format(at(date));

/** The sentence that answers the question; the words naming the one ahead take the colour of that driver. */
export function answerSentence(data, forecast, moment, car) {
  if (!forecast || forecast.error) return forecast?.error ? esc(forecast.error) : 'No forecast for these two.';
  const names = [0, 1].map((index) => esc(callName(data, index)));
  const lead = forecast.p >= 0.5 ? 0 : 1;
  const p = lead ? 1 - forecast.p : forecast.p;
  const ahead = (words) => `<span class="rank-place ${SIDES[lead]}">${words}</span>`;
  const how =
    moment === 'next'
      ? 'In the next race, in their own cars'
      : `${car === 'same' ? 'In the same car' : 'Each in their own car'}, ${moment === 'prime' ? 'each at their prime' : moment === 'latest' ? 'each as last rated' : 'at the dates chosen'}`;
  if (Math.abs(forecast.p - 0.5) < 0.01)
    return `${how}, ${names[0]} and ${names[1]} would be level: each would finish ahead in half the races.`;
  if (moment === 'next') return `${how}, ${ahead(`${names[lead]} has a ${percent(p)} chance`)} of finishing ahead of ${names[1 - lead]}.`;
  return `${how}, ${ahead(`${names[lead]} would finish ahead`)} of ${names[1 - lead]} in ${percent(p)} of races.`;
}

/** When and in what each driver is taken. */
export function whenLine(data, forecast, moment) {
  if (!forecast || forecast.error) return '';
  if (moment === 'next')
    return `Before the next race · ${forecast.laps} laps${forecast.grid ? ` · from ${forecast.grid[0]} and ${forecast.grid[1]} on the grid` : ''}`;
  const taken = (index) => {
    const driver = data.drivers[index];
    const when = moment === 'prime' ? `over ${momentLabel(driver, moment)}` : `on ${DAY.format(at(forecast.dates[index]))}`;
    return `${esc(callName(data, index))} ${when}`;
  };
  // (at the primes the car is the first driver's, taken over the years of that prime)
  const years = moment === 'prime' ? momentLabel(data.drivers[0], moment) : forecast.carYear;
  const car = forecast.car ? `both in the ${esc(forecast.car)} of ${years}` : 'each in their own car';
  return `${taken(0)} · ${taken(1)} · ${car} · ${forecast.laps} laps`;
}

/** How the forecast is built: the chance after each step, the rating gap and the chance of retiring. */
export function detailsHtml(data, forecast) {
  if (!forecast || forecast.error) return '';
  const [first, second] = [0, 1].map((index) => esc(callName(data, index)));
  const steps = [
    [
      'From the ratings',
      forecast.steps.ratings,
      "The overall strength of each, driver and car, as the ratings give it: a driver's measured against the leading drivers of their time, in points worth the same in every era.",
    ],
    [
      'With their uncertainty',
      forecast.steps.calibrated,
      'The ratings are estimates: their uncertainty, and how ratings have turned into results in the past.',
    ],
    ...(Number.isFinite(forecast.steps.grid)
      ? [['With the starting grid', forecast.steps.grid, 'The two places on the grid, as earlier races weigh them.']]
      : []),
    ['With retirements', forecast.steps.full, `The chance of each retiring over ${forecast.laps} laps. This is the forecast.`],
  ];
  return `<ol class="head-to-head-steps">${steps
    .map(
      ([label, p, note]) =>
        `<li><span class="step-label">${label}<small>${note}</small></span><span class="head-to-head-split small" aria-hidden="true"><i style="flex:${p}"></i><i style="flex:${1 - p}"></i></span><b>${percent(p)}</b></li>`,
    )
    .join('')}</ol>
    <p class="head-to-head-facts">The chance is ${first}’s of finishing ahead of ${second}. Rating gap: ${signed(forecast.gap)} ± ${rounded(forecast.sd)} points, ${first} minus ${second}${forecast.car ? ', the car the same' : ', cars included'}. Chance of retiring over ${forecast.laps} laps: ${first} ${percent(forecast.risk[0])}, ${second} ${percent(forecast.risk[1])}.</p>`;
}

/** The two names, each leading to the page of its driver. */
function pairName({ drivers }) {
  const [first, second] = drivers.map(
    (driver, index) =>
      `<a class="pair-driver ${SIDES[index]}" href="${driver.path}"><span class="profile-first">${esc(driver.forename)}</span> <span class="profile-surname">${esc(driver.surname)}</span></a>`,
  );
  return `<h1 class="profile-name pair-name">${first} <span class="profile-versus">vs</span> ${second}</h1>`;
}

const historyAddress = ({ drivers: [first, second] }) =>
  `/history?v=1&amp;h=driver&amp;drivers=${first.id}%2C${second.id}&amp;from=${Math.min(first.first, second.first)}&amp;to=${Math.max(first.last, second.last)}`;

const ACTIONS = `<div class="profile-actions"><button type="button" class="document-button primary" popovertarget="pairChoices">Change drivers…</button></div>`;

/** The choice of two other drivers: it takes no room until it is opened. */
function driverChoices({ drivers }) {
  const option = (driver) => `<option value="${esc(driver.id)}" selected>${esc(driver.name)}</option>`;
  return `<div popover id="pairChoices" class="comparison-menu"><p class="panel-title">Change drivers</p>
        <form class="pair-pick" action="/head-to-head" method="get">
          <label><span class="sr-only">First driver</span><select name="a">${option(drivers[0])}</select></label>
          <span class="pair-pick-versus" aria-hidden="true">vs</span>
          <label><span class="sr-only">Second driver</span><select name="b">${option(drivers[1])}</select></label>
          <button type="submit" class="document-button">Compare</button>
        </form>
        <p><a href="/head-to-head">Head to head</a> · <a href="/teammates">Every pair of teammates</a></p></div>`;
}

/** The forecast: the chance of each, the answer in words, and the choice of the moment and the car. */
function forecastBlock(data, moment, car, { names = false } = {}) {
  const forecast = forecastFor(data.forecasts, moment, car);
  const p = forecast && !forecast.error ? forecast.p : 0.5;
  const side = (index) =>
    `<div class="${SIDES[index]}"><b data-chance="${index}">${percent(index ? 1 - p : p)}</b>${names ? `<span>${esc(data.drivers[index].name)}</span>` : ''}</div>`;
  const button = (attribute, value, label, pressed, hidden = false) =>
    `<button type="button" ${attribute}="${value}" aria-pressed="${pressed}"${hidden ? ' hidden' : ''}>${label}</button>`;
  const grid = (name, index) =>
    `<label>${esc(callName(data, index))} on the grid <input type="number" name="${name}" min="1" max="30" step="1" inputmode="numeric" placeholder="—" /></label>`;
  return `<div class="head-to-head-sides">${side(0)}${side(1)}</div>
        <div class="head-to-head-split" data-split aria-hidden="true"><i style="flex:${p}"></i><i style="flex:${1 - p}"></i></div>
        <p class="head-to-head-answer" data-answer aria-live="polite">${answerSentence(data, forecast, moment, car)}</p>
        <div class="head-to-head-choices">
          <div class="head-to-head-modes" role="group" aria-label="When">${Object.keys(MOMENTS)
            .map((name) =>
              button('data-moment', name, MOMENTS[name], name === moment, (name === 'next' && !data.forecasts.next) || name === 'chosen'),
            )
            .join('')}</div>
          <div class="head-to-head-modes" role="group" aria-label="Car">${button('data-car', 'same', 'Same car', car === 'same')}${button('data-car', 'own', 'Own cars', car === 'own')}</div>
          <button type="button" class="info-button" popovertarget="forecastExplanation" aria-label="How the forecast is built">i</button>
        </div>
        <div class="head-to-head-condition-fields" data-conditions hidden>
          <label>Laps <input type="number" name="laps" min="1" max="100" step="1" value="${data.forecasts.next?.laps ?? 60}" inputmode="numeric" /></label>
          ${grid('gridA', 0)}
          ${grid('gridB', 1)}
        </div>`;
}

const forecastExplanation = (data, moment, car) => {
  const forecast = forecastFor(data.forecasts, moment, car);
  return `<div popover id="forecastExplanation" class="comparison-menu"><p class="panel-title">How the forecast is built</p><p class="head-to-head-when" data-when>${whenLine(data, forecast, moment)}</p><div data-details>${detailsHtml(data, forecast)}</div><p class="panel-note">A prime is the one the page of the driver shows: the average over the best ${SUSTAINED_RACES} races in a row that the all-time ranking counts. For the next race, the grid counts when both places are given. Each rating measures a driver against the leading field of the day, with the car taken out; comparing eras is still a thought experiment.</p></div>`;
};

const QUALIFYING = { won: 'won qualifying', level: 'Qualifying was level', none: 'Qualifying could not be compared' };
const RACES = { won: 'won the races', level: 'The races were level', none: 'No race could be compared' };

/** Who was ahead more often in one measure of two teammates: the counts, large, the larger first, and the words under them. */
function recordTitle(data, [a, b], words) {
  const title = (side, score, sentence) => `<div class="rank-title ${side}"><b class="rank-rating">${score}</b><h2>${sentence}</h2></div>`;
  if (a + b === 0) return title('', '—', words.none);
  if (a === b) return title('', `${a}–${b}`, words.level);
  const lead = a > b ? 0 : 1;
  return title(
    SIDES[lead],
    `${Math.max(a, b)}–${Math.min(a, b)}`,
    `<span class="rank-place">${esc(callName(data, lead))}</span> ${words.won}`,
  );
}

/** The first region of two teammates: who they are, where they shared a car, and who beat whom there. */
function recordHeader(data) {
  const together = data.teammates;
  const teams = listOf(together.teams.map(({ name, path }) => `<a href="${path}">${esc(name)}</a>`));
  return `<section class="document-panel profile profile-summary pair-record">
        <div class="summary-half">
          <div class="profile-identity">
            ${pairName(data)}
            <p class="profile-meta">Teammates at ${teams} · ${yearSpan(together.first, together.last)} · ${together.races} races</p>
          </div>
          ${recordTitle(data, together.record.qualifying, QUALIFYING)}
        </div>
        <div class="summary-half">
          ${recordTitle(data, together.record.races, RACES)}
          ${ACTIONS}
        </div>
      </section>`;
}

/** The first region of any other two: the names, and who would finish ahead. */
const careerHeader = (data, moment, car) => `<section class="document-panel profile pair-career">
        ${pairName(data)}
        ${forecastBlock(data, moment, car)}
        ${ACTIONS}
      </section>`;

/** The two careers over time, each prime marked; dragging a marker (or its slider) takes the driver at another date. */
function historyRegion(data, moment, car) {
  const dates = momentDates(data, forecastFor(data.forecasts, moment, car), moment);
  const markers = data.drivers.map((driver, index) => driver.rows.findLast((row) => row.date <= dates[index]) ?? driver.rows[0]);
  const slider = (driver, index) =>
    `<label class="career-slider career-slider-${index + 1}"><span>${esc(callName(data, index))}</span><input type="range" min="0" max="${driver.rows.length - 1}" step="1" value="${Math.max(0, driver.rows.indexOf(markers[index]))}" data-slider="${index}" aria-label="The moment of ${esc(driver.name)}’s career" /><output data-slider-date="${index}">${momentLabel(driver, moment, dates[index])}</output></label>`;
  const chart = ratingChart(
    data.drivers.map((driver) => ({ label: driver.name, rows: driver.rows })),
    `The driver ratings of ${data.drivers[0].name} and ${data.drivers[1].name} after each Grand Prix`,
    'pair',
    markers,
    { height: HISTORY_HEIGHT, levels: data.drivers.map((driver) => driver.prime) },
  );
  return dashboardRegion(
    'region-chart head-to-head-careers',
    'Rating History',
    `<div data-chart data-shown="${moment}">${chart}</div>
        <div class="career-sliders">${data.drivers.map(slider).join('')}</div>`,
    {
      link: `<a href="${historyAddress(data)}">Compare in history</a>`,
      explanation:
        'The two driver ratings after each Grand Prix. The dashed line at 1000 is the level of the leading field, and each thick line is the prime of a driver. Drag a marker, or a slider, to compare the two at any moment of their careers.',
    },
  );
}

/** One measure of the two: both values, and a word on the one ahead; `order` gives the two a number each, higher better, or null. */
function measureRow(label, values, order, word = 'Ahead') {
  const lead = order && order[0] !== order[1] ? (order[0] > order[1] ? 0 : 1) : null;
  return `<tr><th scope="row">${label}</th>${values
    .map((value, index) => `<td><b>${value}</b>${index === lead ? `<span class="verdict ${SIDES[index]}">${word}</span>` : ''}</td>`)
    .join('')}</tr>`;
}

/** The measures of the two side by side, each judged apart, with the reason where one is missing. */
function measuresRegion(data, shared) {
  const { drivers, teammates } = data;
  const [first, second] = drivers;
  const rows = [];
  rows.push(
    measureRow(
      `<a href="${RANKING}">All-time place</a>`,
      drivers.map((driver) => (driver.allTimeRank ? ordinal(driver.allTimeRank) : 'None')),
      first.allTimeRank && second.allTimeRank ? drivers.map((driver) => -driver.allTimeRank) : null,
    ),
  );
  const primes = drivers.map((driver) => rounded(driver.prime.rating));
  rows.push(measureRow('Prime rating', primes, primes));
  const latest = drivers.map((driver) => rounded(driver.latest.rating));
  const bothCurrent = first.current && second.current;
  rows.push(
    measureRow(
      first.current || second.current ? `<a href="/ratings">${bothCurrent ? 'Current' : 'Latest'} rating</a>` : 'Latest rating',
      drivers.map((driver, index) => `${latest[index]}${driver.current ? '' : ` <small>${driver.latest.date.slice(0, 4)}</small>`}`),
      bothCurrent ? latest : null,
    ),
  );
  if (teammates && !shared) {
    rows.push(measureRow('Qualifying as teammates', teammates.record.qualifying, teammates.record.qualifying, 'Won'));
    rows.push(measureRow('Races as teammates', teammates.record.races, teammates.record.races, 'Won'));
  }
  if (teammates?.average) {
    const average = teammates.average.map(rounded);
    rows.push(measureRow('Average rating as teammates', average, average));
  }
  const reasons = drivers
    .filter((driver) => driver.unranked)
    .map(
      (driver) =>
        `<p class="rank-reason">${driver.unranked} Prime here is ${driver.prime.races === SUSTAINED_RACES ? `the best ${SUSTAINED_RACES} races in a row` : 'the average of every race rated'}.</p>`,
    )
    .join('');
  const head = drivers.map((driver, index) => `<th scope="col" class="${SIDES[index]}">${esc(callName(data, index))}</th>`).join('');
  return dashboardRegion(
    'region-measures',
    'Side by Side',
    `<table class="document-table pair-table"><thead><tr><th scope="col"><span class="sr-only">Measure</span></th>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>${teammates ? '' : '<p class="rank-reason">Never teammates.</p>'}${reasons}`,
    {
      explanation:
        'Ahead marks the better of the two on a line; won, the one who beat the other more often as teammates. A prime and an all-time place are those of the page of the driver. Current ratings are compared only when both drivers are on the grid.',
    },
  );
}

/** The shortest chains of teammates from one driver to the other, or why there is none. */
function graphRegion(data) {
  if (data.graph)
    return dashboardRegion(
      'region-network',
      'Teammate Graph',
      chainFigure(
        data.graph,
        [0, 1].map((index) => callName(data, index)),
      ),
      {
        explanation:
          'The shortest chains of teammates from one driver to the other, three at most, those with the most races together first. Two who were teammates are also joined through drivers who raced with both. Across: the average year raced. Up: the rating, at the prime of each driver or as last rated.',
      },
    );
  if (data.linked) return '';
  return dashboardRegion(
    'region-unlinked',
    'Teammate Graph',
    `<p class="rank-reason">No chain of teammates leads from ${esc(data.drivers[0].name)} to ${esc(data.drivers[1].name)}.</p>`,
  );
}

/** The dashboard of the page of two drivers, as first shown: at their prime, in the same car. */
export function headToHeadPanels(data, moment = 'prime', car = 'same') {
  const shared = Boolean(data.teammates && data.path?.startsWith('/teammates/'));
  const forecast = shared ? dashboardRegion('region-forecast', 'Forecast', forecastBlock(data, moment, car, { names: true })) : '';
  const graph = graphRegion(data);
  const history = historyRegion(data, moment, car);
  const measures = measuresRegion(data, shared);
  // two teammates: the careers and the measures, then the forecast and the graph; any other two: the graph takes the second column, and where
  // there is none to draw the measures do, with the reason under them
  const columns = shared ? [history + measures, forecast + graph] : data.graph ? [history + measures, graph] : [history, measures + graph];
  return `      <div class="dashboard-sheet" id="headToHead">
      ${shared ? recordHeader(data) : careerHeader(data, moment, car)}
      <div class="dashboard-body">
        ${columns.map((column) => `<div class="dashboard-column">${column}</div>`).join('')}
      </div>
      ${forecastExplanation(data, moment, car)}${driverChoices(data)}
      </div>`;
}

/** The data of the page, for its script (a script element the browser does not run). */
export const pageData = (data) => `<script type="application/json" id="pairData">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
