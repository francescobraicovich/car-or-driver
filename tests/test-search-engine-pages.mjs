// The pages written for search engines (tools/build-pages.mjs): every address in the site map has a page that names itself as that address, with
// a title and description of its own; the site map keeps what it listed before, and the pages left out of search results are never in it;
// every link between the pages leads somewhere; the drivers' and teams' extremes are the Insights' own; the
// generated words name drivers, never a pronoun; robots.txt, the 404 page and the redirects from /site/ are published.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { readFile, readdir, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DRIVER_PEAK_MINIMUM_STARTS, readRatings } from '../tools/driver-and-team-pages.mjs';
import { sustainedPeak } from '../site/js/sustained-peak.js';
import { neighbourhoodDrawing } from '../site/js/teammate-neighbourhood-chart.js';
import { yearSpans } from '../tools/car-season-charts.mjs';
import { INSIGHTS_DATA } from '../site/js/insights-data.js';
import { csv } from '../packages/core/src/csv.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BASE = 'https://example.test/';
const DIST = join(ROOT, 'dist');

async function walk(folder) {
  const found = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) found.push(...(await walk(path)));
    else found.push(path);
  }
  return found;
}

/** The file Cloudflare Pages serves at an address path: /ratings is ratings.html, a file is itself. */
const fileAt = (path) =>
  [join(DIST, path), join(DIST, path === '/' ? 'index.html' : `${path}.html`)].find((file) => existsSync(file) && statSync(file).isFile());

const run = spawnSync(process.execPath, ['tools/build-pages.mjs', BASE], { cwd: ROOT, encoding: 'utf8' });
assert.equal(run.status, 0, run.stderr);
const ratings = await readRatings(ROOT);
try {
  // /sitemap.xml is the index of one site map for each kind of page, each dated by the latest Grand Prix
  const locations = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  const index = await readFile(join(DIST, 'sitemap.xml'), 'utf8');
  assert.ok(index.includes('<sitemapindex '), '/sitemap.xml is an index of site maps');
  const siteMaps = [index];
  const addresses = [];
  for (const child of locations(index)) {
    const kind = child.match(new RegExp(`^${BASE}sitemap-([a-z]+)\\.xml$`))?.[1];
    assert.ok(kind, `${child} is a site map of the site`);
    const xml = await readFile(join(DIST, `sitemap-${kind}.xml`), 'utf8');
    siteMaps.push(xml);
    for (const address of locations(xml)) {
      const [section, name] = address.slice(BASE.length).split('/');
      const sections = ['drivers', 'teams', 'teammates', 'compare', 'seasons', 'insights'];
      const expected = name && sections.includes(section) ? section.replace('compare', 'comparisons') : 'main';
      assert.equal(kind, expected, `${address} is in the site map of its kind`);
      addresses.push(address);
    }
  }
  const dates = new Set(siteMaps.flatMap((xml) => [...xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((match) => match[1])));
  assert.deepEqual([...dates], [ratings.lastRace.date], 'the site maps are dated by the latest Grand Prix');
  assert.ok(addresses.length > 400, `the site map lists the pages (${addresses.length})`);
  assert.equal(new Set(addresses).size, addresses.length, 'the site map lists each page once');
  const titles = new Map();
  const descriptions = new Map();
  for (const address of addresses) {
    assert.ok(address.startsWith(BASE), `${address} is on the site`);
    const path = `/${address.slice(BASE.length)}`;
    const file = fileAt(path);
    assert.ok(file, `${address} has a page`);
    const html = await readFile(file, 'utf8');
    const canonical = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(canonical, [address], `${path} names itself as its address, once`);
    assert.ok(html.includes(`<meta property="og:url" content="${address}"`), `${path} gives its address to link previews`);
    assert.ok(html.includes(`<meta property="og:image" content="${BASE}assets/share-image.jpg"`), `${path} has the share image`);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
    assert.ok(title && description, `${path} has a title and a description`);
    assert.ok(!titles.has(title), `${path} and ${titles.get(title)} share the title ${title}`);
    assert.ok(!descriptions.has(description), `${path} and ${descriptions.get(description)} share a description`);
    titles.set(title, path);
    descriptions.set(description, path);
    assert.equal((html.match(/<h1(?![^>]*stage-title)[\s>]/g) || []).length, 1, `${path} has one main heading of its own`); // (besides the stage's title, which the site shows)
    for (const data of html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)) JSON.parse(data[1]);
  }
  assert.equal(titles.get('Who is the best Car or Driver in F1?'), '/', 'the front page has the title of the site');

  // every link from one page to another, or to a file, leads somewhere
  const pages = (await walk(DIST)).filter((file) => file.endsWith('.html'));
  const broken = new Set();
  for (const file of pages) {
    const html = await readFile(file, 'utf8');
    for (const [, href] of html.matchAll(/\b(?:href|src)="(\/[^"#]*)"/g)) {
      const path = href.split('?')[0].replace(/&amp;.*$/, '');
      if (!fileAt(path)) broken.add(`${relative(DIST, file)} → ${href}`);
    }
  }
  assert.deepEqual([...broken].slice(0, 10), [], 'every link between the pages leads to a page or a file');

  // the site map keeps every address it listed before and lists every race winner and the current grid
  const listed = new Set(addresses.map((address) => `/${address.slice(BASE.length)}`));
  const published = JSON.parse(await readFile(join(ROOT, 'tools/published-sitemap-addresses.json'), 'utf8'));
  assert.deepEqual(
    published.filter((path) => !listed.has(path) && !listed.has(path.replace('/compare/', '/teammates/'))),
    [],
    'no address leaves the site map',
  );
  const kept = new Set(JSON.parse(await readFile(join(ROOT, 'tools/published-comparison-addresses.json'), 'utf8')));
  assert.deepEqual(
    [...listed].filter((path) => path.startsWith('/compare/') && !kept.has(path)),
    [],
    'every comparison in the site map has a page that is kept',
  );
  const results = csv(await readFile(join(ROOT, 'data/results.csv'), 'utf8'));
  const winners = results.filter((result) => result.positionOrder === '1').map((result) => ratings.drivers.get(result.driverId));
  const mustList = [...winners, ...ratings.current.drivers.map((row) => row.driver), ...ratings.current.cars.map((row) => row.team)];
  assert.deepEqual(
    mustList.filter((entity) => entity && !listed.has(entity.path)).map((entity) => entity.path),
    [],
    'the site map lists every race winner and the current grid',
  );
  // the car pages in the site map are a fixed record and the current grid, whatever is written on them
  const listedCars = JSON.parse(await readFile(join(ROOT, 'tools/listed-car-addresses.json'), 'utf8'));
  const carRecord = [...published, ...listedCars, ...ratings.current.cars.map((row) => row.team.path)];
  assert.deepEqual(
    [...listed].filter((path) => path.startsWith('/teams/')).sort(),
    [...new Set(carRecord.filter((path) => path.startsWith('/teams/')))].sort(),
    'the car pages listed are those of the record and of the current grid',
  );
  // thin pages of drivers and teams ask search engines to leave them out, and no other page does; none of them is in the site map
  const excluded = [];
  for (const file of pages)
    if ((await readFile(file, 'utf8')).includes('<meta name="robots" content="noindex" />'))
      excluded.push(`/${relative(DIST, file).replace(/\.html$/, '')}`);
  assert.ok(excluded.length > 1, 'thin pages ask to be left out');
  assert.deepEqual(
    excluded.filter((path) => path !== '/404' && !/^\/(drivers|teams)\//.test(path)),
    [],
    'only pages of drivers and teams are left out',
  );
  assert.deepEqual(
    excluded.filter((path) => listed.has(path)),
    [],
    'no page in the site map asks to be left out',
  );

  // the generated words about drivers use their names
  for (const file of pages.filter((name) => /\/(drivers|teams|teammates|compare|seasons)\//.test(name))) {
    const text = (await readFile(file, 'utf8')).replace(/<[^>]+>/g, ' ');
    assert.ok(!/\b(he|him|his|she|her|hers)\b/i.test(text), `${relative(DIST, file)} refers to a driver by a pronoun`);
  }

  // the page for an address that does not exist, and the files search engines read first
  const notFound = await readFile(join(DIST, '404.html'), 'utf8');
  assert.ok(
    notFound.includes('<meta name="robots" content="noindex" />') && !notFound.includes('rel="canonical"'),
    'the 404 page is left out',
  );
  assert.equal(await readFile(join(DIST, 'robots.txt'), 'utf8'), `User-agent: *\nAllow: /\n\nSitemap: ${BASE}sitemap.xml\n`);
  assert.equal(await readFile(join(DIST, '_redirects'), 'utf8'), '/site / 301\n/site/* /:splat 301\n/compare /head-to-head 301\n');
  assert.ok(
    (await readFile(join(DIST, '_headers'), 'utf8')).includes('https://:project.pages.dev/*\n  X-Robots-Tag: noindex'),
    'the copy at pages.dev is left out',
  );
  // the text of the page for readers without scripts, which the site removes when it starts
  const ratingsPage = await readFile(fileAt('/ratings'), 'utf8');
  assert.ok(
    /<article class="page-text" id="pageText"><h1>F1 driver and car ratings<\/h1>/.test(ratingsPage),
    'the Ratings page has its text',
  );
  assert.ok(ratingsPage.includes('<a href="/drivers/max-verstappen">Max Verstappen</a>'), 'the Ratings page links to the drivers');
  // a driver's page: the way to History beside the rating as well as at the top
  const hamilton = await readFile(fileAt('/drivers/lewis-hamilton'), 'utf8');
  assert.equal((hamilton.match(/>Compare in history</g) || []).length, 2, 'History is offered at the top and beside the rating chart');
  // the record against each teammate, as the Graph counts it (Verstappen against Pérez: 81–6 in qualifying, 75–7 in races), each marked won or lost
  const verstappen = await readFile(fileAt('/drivers/max-verstappen'), 'utf8');
  const perez = await readFile(fileAt('/drivers/sergio-perez'), 'utf8');
  const record = (page, teammate, side, word, qualifying, races) =>
    new RegExp(
      `${teammate}</a><span class="versus-meta">.*?</th><td><span class="verdict ${side}">${word}</span><b>${qualifying}</b></td><td><span class="verdict ${side}">${word}</span><b>${races}</b>`,
    ).test(page);
  assert.ok(
    record(verstappen, 'Sergio Pérez', 'ahead', 'Won', '81–6', '75–7') && record(perez, 'Max Verstappen', 'behind', 'Lost', '6–81', '7–75'),
    'a driver page says whether qualifying and races against each teammate were won or lost, with the count',
  );
  assert.ok(
    verstappen.includes('Sergio Pérez</a><span class="versus-meta"><a href="/teams/red-bull">Red Bull</a> · '),
    'the car named with a teammate leads to the page of that car',
  );
  // where a driver stands, in words: among all drivers as the Insights rank them, and on the current grid
  for (const index of [0, 10]) {
    const { name } = INSIGHTS_DATA.ratingExtremes.driverHigh[index];
    const driver = [...ratings.drivers.values()].find((candidate) => candidate.name === name);
    const rank = (await readFile(fileAt(driver.path), 'utf8')).match(
      /<h2>Prime [^<]+ is the <span class="rank-place">(?:(\d+)(?:st|nd|rd|th) )?best driver in F1 history<\/span><\/h2>/,
    );
    assert.ok(rank && Number(rank[1] ?? 1) === index + 1, `${name} is ranked ${index + 1} as in the Insights`);
  }
  const [{ driver: first }] = ratings.current.drivers;
  assert.ok(
    (await readFile(fileAt(first.path), 'utf8')).includes(
      `<h2>Currently, ${first.surname} is <span class="rank-place">1st on the grid</span></h2>`,
    ),
    'a driver page gives the place on the current grid',
  );
  // the graph on a driver's page: the teammates and their teammates, and no one further
  const teammatesOf = (id) => [...ratings.pairs.values()].filter(({ a, b }) => a === id || b === id).map(({ a, b }) => (a === id ? b : a));
  const { id } = [...ratings.drivers.values()].find((driver) => driver.name === 'Lewis Hamilton');
  const near = teammatesOf(id);
  assert.equal(
    (hamilton.match(/class="network-node /g) || []).length,
    new Set([id, ...near, ...near.flatMap(teammatesOf)]).size,
    'the graph of a driver reaches two teammates away and no further',
  );
  const graph = JSON.parse(hamilton.match(/<figure class="teammate-network">.*?<script type="application\/json">([^<]*)<\/script>/s)[1]);
  assert.equal(
    String(Math.round(graph.nodes[0].prime)),
    hamilton.match(/class="rank-title rank-prime"><b class="rank-rating">(\d+)</)?.[1],
    'the prime rating of a driver is the same in the graph as above the all-time ranking',
  );
  // at either setting the rating axis fits the drivers shown: the highest dot near the top of the drawing (540 tall), the lowest near its foot
  for (const moment of ['current', 'prime']) {
    const heights = [...neighbourhoodDrawing(graph, moment).matchAll(/ cy="([\d.]+)"/g)].map((match) => Number(match[1]));
    assert.ok(Math.min(...heights) < 60 && Math.max(...heights) > 460, `the ${moment} ratings fill the height of the graph`);
  }
  assert.deepEqual(
    [...hamilton.matchAll(/<h2 class="panel-title">([^<]*)<\/h2>/g)].map((match) => match[1]),
    ['Rating History', 'Against every teammate', 'Teammate Graph'],
    'the sections of a driver page are named without the driver',
  );
  assert.ok(
    !/class="chart-span"|class="team-spans"|class="profile-subject"/.test(hamilton),
    'the career chart has no shading and no list of teams, and no label stands over the name',
  );
  // a driver without a place in the all-time ranking is told why: too few starts, too few races after them, or a long break among those
  for (const [path, reason] of [
    ['/drivers/domenico-schiattarella', 'Schiattarella has 6 starts.'],
    ['/drivers/wolfgang-von-trips', 'von Trips has 27 starts: only 8 races from the 20th on.'],
    ['/drivers/jan-lammers', 'with no break of more than 400 days. Lammers never had such a run.'],
  ])
    assert.match(
      await readFile(fileAt(path), 'utf8'),
      new RegExp(`<p class="rank-reason">The ranking needs 20 Grand Prix starts, then 10 races in a row[^<]*${reason}</p>`),
      `${path} says why it is not in the all-time ranking`,
    );
  // a car's page: its prime is its five best seasons by the all-time list of cars, drawn over its rating history and among every other car
  const ferrari = await readFile(fileAt('/teams/ferrari'), 'utf8');
  const { id: ferrariId } = [...ratings.teams.values()].find((team) => team.path === '/teams/ferrari');
  const fiveBest = ratings.carSeasons
    .map((season, index) => ({ ...season, rank: index + 1 }))
    .filter((season) => season.constructorId === ferrariId)
    .slice(0, 5);
  assert.deepEqual(
    [
      ...ferrari.matchAll(
        /<p>(?:<a href="\/seasons\/\d+">)?(\d{4})(?:<\/a>)?: <span class="rank-place">(?:(\d+)(?:st|nd|rd|th) )?best car<\/span> in F1 history<\/p>/g,
      ),
    ].map(([, year, place]) => [Number(year), Number(place ?? 1)]),
    fiveBest.map((season) => [season.year, season.rank]),
    'the page of a car names its five best seasons, the best first, with their places among every car of every season',
  );
  assert.deepEqual(
    [...ferrari.matchAll(/class="chart-highlight-name prime"[^>]*>([^<]+)</g)].map((match) => match[1]),
    yearSpans(fiveBest.map((season) => season.year)).map((span) => span.label),
    'the best seasons of a car are named on its rating history',
  );
  const everyCar = ferrari.match(/<figure class="field-chart field-every-car">.*?<\/figure>/s)[0];
  assert.equal(
    (everyCar.match(/data-car-season=/g) || []).length,
    ratings.carSeasons.length,
    'a car that raced in every season is set against every car of every season',
  );
  const ownDots = [...everyCar.matchAll(/class="(field-own[^"]*)" cx="[^"]*" cy="([\d.]+)%"/g)].map(([, classes, height]) => ({
    prime: classes.includes('prime'),
    height: Number(height),
  }));
  assert.ok(
    ownDots.filter((dot) => dot.prime).length === 5 &&
      [...ownDots]
        .sort((x, y) => x.height - y.height)
        .slice(0, 5)
        .every((dot) => dot.prime),
    'the five best seasons are the five highest of the car among the others',
  );
  const inSeason = ratings.carSeasons.filter((season) => season.year === ratings.current.weekend.year);
  const standing = ferrari.match(/Ferrari is the <span class="rank-place">(?:(\d+)(?:st|nd|rd|th) )?best of (\d+) cars<\/span>/);
  assert.deepEqual(
    [Number(standing?.[1] ?? 1), Number(standing?.[2])],
    [inSeason.findIndex((season) => season.constructorId === ferrariId) + 1, inSeason.length],
    'a car on the current grid says where it stands among the cars of the season, by the same measure',
  );
  assert.ok(
    !ferrari.includes('<table') && /popovertarget="carDrivers".*id="carDrivers"[^>]*>.*<a href="\/drivers\//s.test(ferrari),
    'the page of a car has no table, and its drivers behind one button',
  );
  const maki = await readFile(fileAt('/teams/maki'), 'utf8');
  assert.ok(
    maki.includes('This car’s fullest season, 1975, had 5 of 14.') && !maki.includes('field-chart'),
    'a car with no counted season says why, and has no plot among the others',
  );
  const duel = await readFile(fileAt('/teammates/lewis-hamilton-vs-nico-rosberg'), 'utf8');
  assert.ok(duel.includes('>42–34</b>') && duel.includes('>44–29</b>'), 'a teammates page gives their qualifying and race record');
  assert.ok(
    ['won qualifying', 'won the races'].every((words) => duel.includes(`<span class="rank-place">Hamilton</span> ${words}</h2>`)),
    'and says in words who won each',
  );
  assert.ok(
    /<nav class="document-links[^"]*"[^>]*>.*<a href="\/drivers">drivers<\/a><a href="\/teams">cars<\/a>/.test(hamilton),
    'the menu leads to the drivers and the cars',
  );
  // the pages of the questions on the front page: two drivers who were not teammates (for long), and each season that is over
  const figure = (html, tone) => {
    const value = html.match(
      new RegExp(`profile-figure ${tone}"><span class="figure-label">[^<]*</span><span class="figure-value">(\\d+)<`),
    )?.[1];
    assert.ok(value, `the page has its ${tone}`);
    return value;
  };
  assert.ok(
    ['head-to-head', 'compare/lewis-hamilton-vs-max-verstappen', 'seasons', 'seasons/2021'].every((path) =>
      addresses.includes(`${BASE}${path}`),
    ),
    'the site map lists the head to head, the comparisons and the seasons',
  );
  // the page of two drivers is their head to head: the answer first (who would finish ahead in the same car, at their prime), worked out when the page
  // is written, then the figures; its script has the page's data, and no page shows the trail of pages that led to it
  const answer = (html) =>
    html
      .match(/<b data-chance="0">(\d+)%<\/b>.*<b data-chance="1">(\d+)%<\/b>/)
      ?.slice(1)
      .map(Number);
  const compared = await readFile(fileAt('/compare/lewis-hamilton-vs-max-verstappen'), 'utf8');
  assert.ok(
    compared.includes('<title>Lewis Hamilton vs Max Verstappen: who is the better F1 driver?'),
    'a comparison is named as the question',
  );
  assert.ok(
    answer(compared) &&
      answer(compared)[0] + answer(compared)[1] === 100 &&
      compared.indexOf('data-chance') < compared.indexOf('Side by Side'),
    'a comparison opens with the head to head of the two, in the same car at their prime',
  );
  const [hamiltonShare, verstappenShare] = answer(compared);
  const [ahead, behind] = hamiltonShare > verstappenShare ? ['Hamilton', 'Verstappen'] : ['Verstappen', 'Hamilton'];
  assert.equal(
    compared.match(/<meta name="description" content="([^"]+)"/)[1],
    `Lewis Hamilton vs Max Verstappen: in the same car, each at their prime, ${ahead} would finish ahead of ${behind} in ${Math.max(hamiltonShare, verstappenShare)}% of races.`,
    'the description of a comparison in search results gives the answer of the page',
  );
  const data = JSON.parse(compared.match(/<script type="application\/json" id="pairData">([^<]*)<\/script>/)[1]);
  assert.ok(
    data.drivers.length === 2 &&
      ['prime', 'latest'].every((moment) => data.forecasts[moment].same.p > 0 && data.forecasts[moment].own.p > 0) &&
      data.forecasts.next.p > 0,
    'the page carries the forecasts it can switch between',
  );
  assert.ok(!/document-trail|aria-label="Breadcrumb"/.test(compared + hamilton), 'no page shows a trail of pages');
  // one prime for a driver everywhere: over the all-time ranking on the page of the driver, on a comparison, and in the forecast of a comparison
  const primes = [...compared.match(/<th scope="row">Prime rating<\/th>(.*?)<\/tr>/)[1].matchAll(/<b>(\d+)<\/b>/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(
    primes,
    [hamilton, verstappen].map((page) => page.match(/class="rank-title rank-prime"><b class="rank-rating">(\d+)</)?.[1]),
    'a comparison gives the prime of each driver as the page of the driver does',
  );
  // (in the same car the car cancels: the gap the forecast is made from is the gap between the two primes)
  assert.ok(
    Math.abs(data.forecasts.prime.same.gap - (data.drivers[0].prime.rating - data.drivers[1].prime.rating)) < 0.051,
    'the forecast of two primes is made from the two primes shown',
  );
  assert.equal((compared.match(/>Compare in history</g) || []).length, 1, 'a comparison offers History once');
  assert.ok(compared.includes('<p class="rank-reason">Never teammates.</p>'), 'two who never shared a car are said not to have');
  assert.deepEqual(
    [...compared.matchAll(/class="network-node (centre|opposite)"/g)].map((match) => match[1]).sort(),
    ['centre', 'opposite'],
    'and the chains of teammates between them are drawn, from the one to the other',
  );
  assert.match(
    await readFile(fileAt('/compare/alessandro-zanardi-vs-taki-inoue'), 'utf8'),
    /<p class="rank-reason">The ranking needs 20 Grand Prix starts, then 10 races in a row\. Inoue has 18 starts\. Prime here is [^<]+<\/p>/,
    'a comparison says why a driver has no all-time place, and what the prime shown is',
  );
  assert.ok(
    hamilton.includes('<a href="/compare/lewis-hamilton-vs-max-verstappen">'),
    'a driver page leads to the comparisons of the driver',
  );
  const teammates = await readFile(fileAt('/teammates/lewis-hamilton-vs-nico-rosberg'), 'utf8');
  assert.ok(
    answer(teammates) && teammates.includes('Teammates at <a href="/teams/mercedes">Mercedes</a>'),
    'two teammates have the same page, with their record together and the way to their car',
  );
  const headToHead = await readFile(fileAt('/head-to-head'), 'utf8');
  assert.ok(
    /<form class="pair-pick" action="\/head-to-head" method="get">/.test(headToHead) &&
      (headToHead.match(/<option value=/g) || []).length > 300,
    'the head to head offers any two drivers',
  );
  const listedComparisons = addresses.filter((address) => address.startsWith(`${BASE}compare/`));
  assert.ok(
    listedComparisons.length > 100 &&
      listedComparisons.every((address) => headToHead.includes(`<a href="/${address.slice(BASE.length)}">`)),
    'the head to head links every comparison in the site map, so that search engines find them',
  );
  const teammatePages = new Set((await readdir(join(DIST, 'teammates'))).filter((name) => name.endsWith('.html')));
  const comparisonPages = (await readdir(join(DIST, 'compare'))).filter((name) => name.endsWith('.html'));
  assert.ok(comparisonPages.length > 100, `many comparisons (${comparisonPages.length})`);
  assert.deepEqual(
    comparisonPages.filter((name) => teammatePages.has(name)),
    [],
    'two drivers with a teammates page are compared there, not twice',
  );
  const seasonPages = (await readdir(join(DIST, 'seasons'))).filter((name) => name.endsWith('.html')).sort();
  assert.equal(seasonPages[0], '1950.html', 'the seasons start with the ratings');
  assert.equal(seasonPages.length, Number(seasonPages.at(-1).slice(0, 4)) - 1949, 'every season has a page');
  const season = await readFile(fileAt('/seasons/2021'), 'utf8');
  assert.ok(season.includes('<h1 class="list-title">Who was the best F1 driver in 2021?</h1>'), 'a season is named as the question');
  const [, leader] =
    season.match(
      /<tbody><tr><td class="number place">1<\/td><th scope="row"><a href="[^"]+">[^<]+<\/a><\/th><td>.*?<\/td><td class="number rating">(\d+)</,
    ) ?? [];
  assert.equal(figure(season, 'figure-second'), leader, 'the best driver of a season heads its table');
} finally {
  await rm(DIST, { recursive: true, force: true });
}

// the drivers' and the cars' highest and lowest ratings are those of the Insights (the same displayed ratings; the highest a run of races, a
// driver's after the same 20 starts; the lowest a single weekend)
for (const [list, entities, highest] of [
  ['driverHigh', ratings.drivers, true],
  ['driverLow', ratings.drivers, false],
  ['carLow', ratings.teams, false],
])
  for (const entry of INSIGHTS_DATA.ratingExtremes[list]) {
    // (two cars of different eras can share a name: the one whose peak or low is this entry)
    const found = [...entities.values()]
      .filter((entity) => entity.name === entry.name)
      .map((entity) => {
        if (!highest) return { rating: entity.lowest.rating, last: entity.lowest };
        const minimum = entities === ratings.drivers ? DRIVER_PEAK_MINIMUM_STARTS : 0;
        return sustainedPeak(entity.rows.filter((row) => (row.starts ?? minimum) >= minimum));
      })
      .find((value) => value?.last.year === entry.year && value.last.grandPrix === entry.grandPrix);
    assert.ok(
      found && Math.round(found.rating * 10) / 10 === entry.rating,
      `${list}: ${entry.name} ${entry.rating} after the ${entry.year} ${entry.grandPrix}`,
    );
  }
// the best cars of the Cars page and of each decade are those of the Insights
assert.deepEqual(
  INSIGHTS_DATA.ratingExtremes.carHigh.map((row) => [row.constructorId, row.year]),
  ratings.carSeasons.slice(0, 25).map((row) => [row.constructorId, row.year]),
);
console.log(
  `PASS search engine pages: every page in the site map names itself, has its own title and description, and links only to pages that exist`,
);
