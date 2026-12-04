// One region of a dashboard (site/css/dashboard.css): the pages of the drivers and the cars (tools/driver-and-team-pages.mjs) and of two drivers
// (head-to-head-content.js).

/**
 * @param {string} classes  what the region holds ("region-seasons")
 * @param {string} title    HTML
 * @param {string} body     HTML; on a large window it scrolls within the region
 * @param {object} [options]
 * @param {string} [options.note]        a short line under the title
 * @param {string} [options.explanation] a long one, behind an "i" beside the title
 * @param {string} [options.link]        a link beside the title
 */
export const dashboardRegion = (classes, title, body, { note = '', explanation = '', link = '' } = {}) =>
  `<section class="document-panel dashboard-region ${classes}"><header class="region-head"><h2 class="panel-title">${title}</h2>${link}${explanation ? `<details class="region-explanation"><summary aria-label="How these figures are worked out">i</summary><p class="panel-note">${explanation}</p></details>` : ''}</header>${note ? `<p class="panel-note">${note}</p>` : ''}<div class="region-body" tabindex="0">${body}</div></section>`;
