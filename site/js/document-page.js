// What every document page does (tools/page-template.mjs): the head (the tyre lets out the name of the site, and on a phone the links open from a
// button), and a press on the drawing around the panels closes the page, back to the front page, as a press beside a card does there. A list
// with a search field (the drivers, the teams) finds an entry as it is typed, the page of two drivers runs the head to head, the graph on a
// driver's page switches between the current and the prime ratings, and a dot in the plots of a car's page says which car it is.
import { initSiteHead } from './site-head.js';

initSiteHead(document.getElementById('siteHead'))(false);

// a press beside an open menu (a popover) closes the menu and does nothing else: no link under it is followed, and the page stays
let pressedBesideMenu = false;
document.addEventListener(
  'pointerdown',
  (event) => {
    const menu = CSS.supports('selector(:popover-open)') && document.querySelector(':popover-open');
    pressedBesideMenu = Boolean(menu) && !menu.contains(event.target) && !event.target.closest('[popovertarget]');
  },
  true,
);
document.addEventListener(
  'click',
  (event) => {
    if (!pressedBesideMenu || event.detail === 0) return; // (a click from the keyboard has no press before it)
    pressedBesideMenu = false;
    event.preventDefault();
    event.stopPropagation();
  },
  true,
);

const main = document.getElementById('content');
document.addEventListener('click', (event) => {
  if (event.button !== 0 || getSelection()?.toString()) return; // (a press that selected text closes nothing)
  if (event.target === main || event.target === document.body || event.target === document.documentElement) location.assign('/');
});

if (document.querySelector('[data-search-list]')) import('./search-list.js').then(({ initSearchLists }) => initSearchLists());
if (document.querySelector('#headToHead, #headToHeadIndex')) import('./pair-page.js').then(({ initPairPage }) => initPairPage());
if (document.querySelector('.teammate-network'))
  import('./teammate-neighbourhood-chart.js').then(({ initTeammateGraph }) => initTeammateGraph());
// the name of a dot in the plots of a car's page (tools/car-season-charts.mjs) is shown when the dot is pointed at
for (const dot of document.querySelectorAll('[data-car-season]')) {
  const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
  title.textContent = dot.dataset.carSeason;
  dot.append(title);
}
