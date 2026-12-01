# data/

**Licence and credits: see [NOTICE.md](NOTICE.md). The data is non-commercial.**

Race data (the RaceData CSVs) read by the Node scripts and by `tools/build-model.mjs`, which computes the ratings the site downloads (`model-latest.json` and `model.json`, generated, committed), and by `tools/build-race-laps.mjs`, which writes every driver's lap times for each season (`race-laps/`, generated, committed), from which the front page replays the real race. `source/f1-circuits/` holds the circuit outlines (not ours: bacinger/f1-circuits, MIT) that `tools/build-tracks.mjs` turns into `site/assets/tracks.json`. The CSVs are committed so the research is repeatable; the site does not read them.

- `results.csv`, `qualifying.csv`, `races.csv`, `drivers.csv`, `constructors.csv`, `status.csv` (required)
- `lap_times.csv` (required; enables lap pace and last-lap retirement snapshots)
- `circuits.csv` (optional; circuit names and countries)
- `cars-1950-1993.csv` and `qualifying-1950-1993.csv` (the historical ratings only): the team and chassis of every entry and every entry's qualifying time before 1994, which the race tables lack. They are imported once from [F1DB](https://github.com/f1db/f1db) (CC BY 4.0) with `node tools/import-f1db-history.mjs <folder of the unpacked f1db-csv.zip>`; the daily refresh does not touch them. The release and its checksum are in [NOTICE.md](NOTICE.md).

Fetch a candidate snapshot with `node tools/fetch-data.mjs tmp/gp-fetch`, then validate and append new weekends with `node tools/refresh-gp-data.mjs tmp/gp-fetch`. The fetcher also writes the candidate's `manifest.json`; the refresh tool updates the committed manifest after accepting new records. The manifest records a version hash of the files and the latest race with results; `tests/test-data-manifest.mjs` checks it, and `node tools/make-data-manifest.mjs` regenerates it after a deliberate manual correction.

The scheduled `Refresh Grand Prix data` GitHub Action checks those mirrors daily. It fetches into `tmp/`, accepts a new race only when results, qualifying and lap times are present, and appends its records while preserving published rows. Source corrections to older records are logged and require separate review. It then rebuilds the site data and runs every test. A passing update is committed to `main`, which makes Cloudflare Pages rebuild the site. A failed check leaves the published data unchanged and needs a person to review the workflow log. You can also run the workflow manually from GitHub's Actions tab.

After a refresh, in this order:

1. Install `requirements-model.txt`, then run `npm run build:data` to rebuild the unified ratings in `model-latest.json` and `model.json`, the retrospective historical files `retrospective.json` and `retrospective-latest.json`, the dated teammate network in `teammate-graph.json`, the display references in `rating-reference.json`, and the replay assets. The reference supplement is derived from the saved model with a lagged 20-weekend half-life; `node tools/build-rating-reference.mjs` can rebuild it without fitting or changing the model. The filtered ratings record a fingerprint of the data and model code; the retrospective files add a fingerprint of the joint refit and publication code. The graph file carries the filtered fingerprint and `tests/test-teammate-graph.mjs` compares it with a fresh forward-only build.
2. `npm run build:findings` rewrites `site/js/insights-data.js`, which `tests/test-insights.mjs` checks against the manifest.
3. Run `npm test` and `npm run lint`. Update `tests/golden.json` deliberately with `node tests/golden.mjs --update` when accepting a data or model change; never update it just to silence a refactor regression.
4. Model changes also require reviewing the current evidence in `research/unified-ratings/`; `npm run evaluate` reproduces that study. `bash research/evaluation/regenerate.sh` regenerates archived filter comparisons, not validation of the production unified model.
