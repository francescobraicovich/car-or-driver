// The chart of one or two ratings over time, as an SVG written into the page (no script draws it): the pages of the drivers, the teams and two
// drivers (tools/driver-and-team-pages.mjs), and the head to head of any two drivers (pair-page.js), which draws it in the browser from the same
// function. A chart may carry a marker for a moment of each line: the head to head moves them (chartScale says where a date and a rating fall).
import { esc } from './utils.js';

export const CHART = { width: 760, height: 260, left: 46, right: 14, top: 14, bottom: 28 };
const GAP_DAYS = 300; // a break in the line where a driver or car missed more than this (a season; the delayed start of 2020 was 217 days)
const time = (date) => Date.parse(date);

/** Where the dates and the ratings of `series` fall on the chart: x(date) and y(rating), in the units of its viewBox, and the date at an x. */
export function chartScale(series, height = CHART.height) {
  const all = series.flatMap((entry) => entry.rows);
  const [start, end] = [Math.min(...all.map((row) => time(row.date))), Math.max(...all.map((row) => time(row.date)))];
  const low = Math.floor(Math.min(1000, ...all.map((row) => row.rating)) / 25) * 25;
  const high = Math.ceil(Math.max(1000, ...all.map((row) => row.rating)) / 25) * 25;
  const plotWidth = CHART.width - CHART.left - CHART.right;
  const plotHeight = height - CHART.top - CHART.bottom;
  return {
    start,
    end,
    low,
    high,
    x: (date) => CHART.left + (end === start ? plotWidth / 2 : ((time(date) - start) / (end - start)) * plotWidth),
    y: (value) => CHART.top + ((high - value) / (high - low)) * plotHeight,
    timeAt: (x) => start + ((x - CHART.left) / plotWidth) * (end - start),
  };
}

/** The years written under the chart: each with the date it is written at, as near its first day as the dates of the chart allow. */
export function chartYears({ start, end }) {
  const [firstYear, lastYear] = [new Date(start).getUTCFullYear(), new Date(end).getUTCFullYear()];
  const step = Math.max(1, Math.ceil((lastYear - firstYear + 1) / 8));
  const years = [];
  for (let year = firstYear; year <= lastYear; year += step)
    years.push({ year, date: new Date(Math.max(start, Math.min(end, time(`${year}-01-01`)))).toISOString().slice(0, 10) });
  return years;
}

/** A marker on the chart: a line across it and a dot on the rating, at `row` ({date, rating}). */
export function markerAttributes(scale, row) {
  const [x, y] = [scale.x(row.date).toFixed(1), scale.y(row.rating).toFixed(1)];
  return { x, y };
}

/**
 * An SVG chart of one or two ratings over time, with the level of the leading field (1000).
 * @param {{label: string, rows: {date: string, rating: number}[]}[]} series
 * @param {string} title  what the chart shows, for screen readers
 * @param {'driver'|'car'|'pair'} kind  whose: a driver's line is blue, a car's red, and of two drivers the first red and the second blue
 * @param {{date: string, rating: number}[]} [markers] a moment of each line, marked
 * @param {object} [options]
 * @param {number} [options.height] of the viewBox, for a flatter chart
 * @param {{from: string, to: string, rating: number}[]} [options.levels] a level of each line over a stretch of dates (a prime)
 * @param {{first: number, last: number, label: string, tone: 'prime'|'current'}[]} [options.highlights] seasons of the first line to draw over
 *   it, each named above its highest rating (the rows need their `year`); given, even if empty, the line itself is drawn plain
 */
export function ratingChart(series, title, kind, markers = [], { height = CHART.height, levels = [], highlights = null } = {}) {
  const scale = chartScale(series, height);
  const { low, high } = scale;
  const x = (date) => scale.x(date).toFixed(1);
  const y = (value) => scale.y(value).toFixed(1);
  const runs = (rows) => {
    const parts = [[]];
    rows.forEach((row, index) => {
      if (index && time(row.date) - time(rows[index - 1].date) > GAP_DAYS * 864e5) parts.push([]);
      parts.at(-1).push(row);
    });
    return parts;
  };
  const step = high - low > 300 ? 100 : high - low > 120 ? 50 : 25;
  const ticks = [];
  for (let value = 1000 - Math.floor((1000 - low) / step) * step; value <= high; value += step) ticks.push(value); // (1000 among them)
  const drawn = series
    .map((entry, index) =>
      runs(entry.rows)
        .map((run) =>
          run.length === 1
            ? `<circle class="chart-point chart-series-${index + 1}" cx="${x(run[0].date)}" cy="${y(run[0].rating)}" r="3" />`
            : `<polyline class="chart-line chart-series-${index + 1}" points="${run.map((row) => `${x(row.date)},${y(row.rating)}`).join(' ')}" />`,
        )
        .join(''),
    )
    .join('');
  const marks = levels
    .map(
      ({ from, to, rating }, index) =>
        `<line class="chart-level chart-series-${index + 1}" x1="${x(from)}" x2="${x(to)}" y1="${y(rating)}" y2="${y(rating)}" />`,
    )
    .join('');
  const marked = markers
    .map((row, index) => {
      if (!row) return '';
      const at = markerAttributes(scale, row);
      return `<g class="chart-marker chart-series-${index + 1}" data-series="${index}" transform="translate(${at.x} 0)"><line x1="0" x2="0" y1="${CHART.top}" y2="${height - CHART.bottom}" /><circle cx="0" cy="${at.y}" r="5.5" /></g>`;
    })
    .join('');
  // the seasons drawn over the line; a name that would cover one already written is set above it
  const named = [];
  const lit = (highlights ?? [])
    .map(({ first, last, label, tone }) => {
      const rows = series[0].rows.filter((row) => row.year >= first && row.year <= last);
      const lines = runs(rows).map((run) =>
        run.length === 1
          ? `<circle class="chart-highlight-point ${tone}" cx="${x(run[0].date)}" cy="${y(run[0].rating)}" r="4" />`
          : `<polyline class="chart-highlight ${tone}" points="${run.map((row) => `${x(row.date)},${y(row.rating)}`).join(' ')}" />`,
      );
      // the name stays within the sides of the plot; the room it is given is that of the larger names of a phone
      const half = label.length * 7;
      const middle = (scale.x(rows[0].date) + scale.x(rows.at(-1).date)) / 2;
      const [anchor, nameX, centre] =
        middle - half < CHART.left
          ? ['start', CHART.left + 4, CHART.left + 4 + half]
          : middle + half > CHART.width
            ? ['end', CHART.width, CHART.width - half]
            : ['middle', middle, middle];
      const at = { x: centre, y: scale.y(Math.max(...rows.map((row) => row.rating))) - 8 };
      while (named.some((other) => Math.abs(other.x - at.x) < 62 && Math.abs(other.y - at.y) < 22)) at.y -= 22;
      named.push(at);
      return `${lines.join('')}<text class="chart-highlight-name ${tone}" x="${nameX.toFixed(1)}" y="${at.y.toFixed(1)}" text-anchor="${anchor}">${label}</text>`;
    })
    .join('');
  const legend =
    series.length > 1
      ? `<p class="chart-legend">${series.map((entry, index) => `<span class="chart-key chart-series-${index + 1}">${esc(entry.label)}</span>`).join('')}</p>`
      : '';
  return `<figure class="rating-chart rating-chart-${kind}${highlights ? ' rating-chart-highlighted' : ''}">
  <svg viewBox="0 0 ${CHART.width} ${height}" role="img" aria-label="${esc(title)}" preserveAspectRatio="xMidYMid meet">
    ${ticks.map((value) => `<line class="chart-grid${value === 1000 ? ' chart-field' : ''}" x1="${CHART.left}" x2="${CHART.width - CHART.right}" y1="${y(value)}" y2="${y(value)}" /><text class="chart-tick" x="${CHART.left - 8}" y="${y(value)}" text-anchor="end" dominant-baseline="middle">${value}</text>`).join('')}
    ${chartYears(scale)
      .map(({ year, date }) => `<text class="chart-tick" x="${x(date)}" y="${height - 8}" text-anchor="middle">${year}</text>`)
      .join('')}
    ${drawn}${lit}${marks}${marked}
  </svg>
  ${legend}<figcaption>1000, the dashed line, is the level of the leading field.</figcaption>
</figure>`;
}
