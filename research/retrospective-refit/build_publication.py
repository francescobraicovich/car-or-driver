"""Refit the history from 1950 and extract covariance for the weekends that give each year its uncertainty.

Two savings rest on the previous publication (data/retrospective.json), when there is one:
- The Newton steps start from its ratings, so that a refit after one more race converges in a few steps; the result is the same mode.
- A year's uncertainty (three weekends of covariance, most of the time of a full refit) is taken from it when the evidence of every weekend up to
  the end of that year, the settings and the fit are unchanged and the year's sample weekends are the same. Later races then change a past year's
  uncertainty by a few thousandths of a point, which the publication does not recompute. `--full-uncertainty` recomputes every year.
"""
import hashlib
import json
import sys
import time
from pathlib import Path

from retrospective_refit import fit_history

root = Path('tmp/retrospective-refit')
source = root / 'full-history-input.json'
previous_path = Path('data/retrospective.json')
full_uncertainty = '--full-uncertainty' in sys.argv[1:]
base = json.loads((root / 'input.json').read_text())
text = source.read_text()
weekends = json.loads(text)
offset = next(i for i, weekend in enumerate(weekends) if weekend['raceId'] == base[0]['raceId'])
if len(weekends) - offset != len(base):
    raise ValueError('Warm-up and production histories must align')
for expected, actual in zip(base, weekends[offset:]):
    expected_entries = {(str(row['driver']), str(row['car'])) for row in expected['entries']}
    actual_entries = {(str(row['driver']), str(row['car'])) for row in actual['entries']}
    if (expected['raceId'] != actual['raceId'] or expected['observations'] != actual['observations']
            or expected_entries != actual_entries):
        raise ValueError(f"Production evidence differs at {expected['raceId']}")
settings = json.loads(Path('packages/core/python/unified-settings.json').read_text())['parameters']
start = time.monotonic()
def progress(completed, total):
    if completed % 25 == 0 or completed == total:
        print(f'Extracted {completed}/{total} weekends ({time.monotonic()-start:.0f}s)', flush=True)

years = {}
for index in range(len(weekends) - 1):
    years.setdefault(weekends[index]['date'][:4], []).append(index)
samples_by_year = {year: sorted({indices[0], indices[len(indices) // 2], indices[-1]}) for year, indices in years.items()}

# The evidence through the end of each year, with the settings and the fit that read it.
digest = hashlib.sha256(json.dumps(settings, sort_keys=True).encode())
digest.update(Path('research/retrospective-refit/retrospective_refit.py').read_bytes())
evidence_through = {}
for index, weekend in enumerate(weekends):
    digest.update(json.dumps(weekend, sort_keys=True, separators=(',', ':')).encode())
    year = weekend['date'][:4]
    if index + 1 == len(weekends) or weekends[index + 1]['date'][:4] != year:
        evidence_through[year] = digest.copy().hexdigest()
uncertainty_samples = {year: {'weekends': [weekends[index]['raceId'] for index in samples], 'evidenceSha256': evidence_through[year]}
                       for year, samples in samples_by_year.items()}

previous = json.loads(previous_path.read_text()) if previous_path.exists() else None
starting_history, reused = None, {}
if previous is not None:
    # The last published weekend is the filtered model's own state, not the refit's: it is not a starting point.
    published = {str(snapshot['raceId']): snapshot for snapshot in previous['model']['snaps'][:-1]}
    def start_of(snapshot):
        if snapshot is None:
            return None
        return {'driver': {str(row['driverId']): [row[channel] - 1000 for channel in ('qual', 'race', 'overall')] for row in snapshot['drivers']},
                'car': {str(row['carId']): [row[channel] - 1000 for channel in ('qual', 'race', 'overall')] for row in snapshot['cars']}}
    starting_history = [start_of(published.get(str(weekend['raceId']))) for weekend in weekends]
    previous_samples = previous.get('annualUncertaintySamples', {})
    previous_uncertainty = previous['model'].get('annualUncertainty', {})
    if not full_uncertainty:
        reused = {year: previous_uncertainty[year] for year, sample in uncertainty_samples.items()
                  if previous_samples.get(year) == sample and year in previous_uncertainty}
covariance_weekends = sorted(index for year, samples in samples_by_year.items() if year not in reused for index in samples)
print(f"Refit from {'the previous publication' if starting_history else 'zero'}; uncertainty of {len(samples_by_year) - len(reused)} of "
      f'{len(samples_by_year)} years recomputed ({len(covariance_weekends)} weekends)', flush=True)
result = fit_history(weekends, settings, covariance_weekends=covariance_weekends, progress=progress, starting_history=starting_history)
result['elapsedSeconds'] = time.monotonic() - start
result['inputSha256'] = hashlib.sha256(text.encode()).hexdigest()
result['offset'] = offset
result['uncertaintySamples'] = uncertainty_samples
result['reusedUncertainty'] = reused
(root / 'publication-refit.json').write_text(json.dumps(result, separators=(',', ':'), allow_nan=False))
print(f"Completed publication refit in {result['elapsedSeconds']:.1f}s ({result['iterations']} Newton steps)", flush=True)
