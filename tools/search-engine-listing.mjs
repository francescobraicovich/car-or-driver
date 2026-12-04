// Which pages the site map lists, which unlisted pages ask search engines to leave them out, and the site map files (tools/build-pages.mjs).
// Listed: every page of the site and of its findings and seasons; a driver with enough Grand Prix entries, a win or a place on the current grid;
// a team on the current grid or in tools/listed-car-addresses.json; a pair of drivers who both have the entries or a win (a comparison only if its
// page is kept, tools/published-comparison-addresses.json); and every address in tools/published-sitemap-addresses.json, the site map as it was
// before this rule. An unlisted driver page with little to read, and every unlisted team page, asks to be left out.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { csv } from '../packages/core/src/csv.js';

const LISTED_DRIVER_MINIMUM_ENTRIES = 20;
const MINIMUM_WORDS = 150;

/**
 * The addresses listed before, the comparisons kept, the cars listed besides (a fixed list, so that no change of the words on their pages moves
 * one), and the ids of the drivers listed on their record (entries in the results table, or a win).
 */
export async function readListingRecord(root) {
  const addresses = async (name) => new Set(JSON.parse(await readFile(join(root, 'tools', name), 'utf8')));
  const published = await addresses('published-sitemap-addresses.json');
  const keptComparisons = await addresses('published-comparison-addresses.json');
  const listedCars = await addresses('listed-car-addresses.json');
  const entries = new Map();
  const winners = new Set();
  for (const result of csv(await readFile(join(root, 'data/results.csv'), 'utf8'))) {
    if (!entries.has(result.driverId)) entries.set(result.driverId, new Set());
    entries.get(result.driverId).add(result.raceId);
    if (result.positionOrder === '1') winners.add(result.driverId);
  }
  const regular = [...entries].filter(([, races]) => races.size >= LISTED_DRIVER_MINIMUM_ENTRIES).map(([id]) => id);
  return { published, keptComparisons, listedCars, established: new Set([...regular, ...winners]) };
}

/** Whether the main part of a page (chart labels included) has enough words to be worth a search result. */
const substantial = (content) =>
  content
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 1).length >= MINIMUM_WORDS;

export function driverListing(record, driver, onCurrentGrid, content) {
  const listed = onCurrentGrid || record.established.has(driver.id) || record.published.has(driver.path);
  return { listed, index: listed || substantial(content) };
}

export function teamListing(record, team, onCurrentGrid) {
  const listed = onCurrentGrid || record.published.has(team.path) || record.listedCars.has(team.path);
  return { listed, index: listed };
}

/**
 * A comparison that is not kept lasts only while the front page asks about it, so the site map does not list it. An address listed before as a
 * comparison stays listed when the two have since raced together and have a page of teammates instead.
 */
export function pairListing(record, path, drivers) {
  const lasting = !path.startsWith('/compare/') || record.keptComparisons.has(path);
  const listed =
    (lasting && drivers.every((driver) => record.established.has(driver.id))) ||
    record.published.has(path) ||
    record.published.has(path.replace('/teammates/', '/compare/'));
  return { listed };
}

// The sections whose pages have a site map of their own, so that Search Console reports each kind; every other page is in sitemap-main.xml.
const SITEMAP_SECTIONS = {
  drivers: 'drivers',
  teams: 'teams',
  teammates: 'teammates',
  compare: 'comparisons',
  seasons: 'seasons',
  insights: 'insights',
};

/** The site map, as [[file name, XML]]: /sitemap.xml is the index of one file for each kind of page. */
export function sitemapFiles({ base, paths, lastModified }) {
  const document = (root, element, addresses) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${addresses
      .map((address) => `  <${element}><loc>${address}</loc><lastmod>${lastModified}</lastmod></${element}>`)
      .join('\n')}\n</${root}>\n`;
  const kinds = Map.groupBy(paths, (path) => {
    const [, section, name] = path.split('/');
    return (name && SITEMAP_SECTIONS[section]) || 'main';
  });
  const files = [...kinds].map(([kind, members]) => [
    `sitemap-${kind}.xml`,
    document(
      'urlset',
      'url',
      members.map((path) => new URL(path, base).href),
    ),
  ]);
  const index = document(
    'sitemapindex',
    'sitemap',
    files.map(([name]) => new URL(name, base).href),
  );
  return [['sitemap.xml', index], ...files];
}
