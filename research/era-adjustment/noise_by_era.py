"""Were the races of the early decades more random? If so, part of the wide spread of their drivers' ratings is chance, not talent.

The historical refit is run on the weekends from 1950 to 1993 with the noise of the weekends before 1980 widened by a factor (the timing
noise widened and the finishing-order odds flattened alike: retrospective_refit.fit_history's noise_multipliers), for several factors. Every
fourth weekend of 1950–1979 is held out: its comparisons are left out of the fit and scored afterwards, with the factor's own noise, from the
ratings the fit gives that weekend. The factor that predicts the held-out comparisons best is the one the data support. For each factor the
spread of the 10 highest-rated drivers (between their quartiles) is also measured, in the 1950s and in 1980–1993, to see how much of the
1950s spread the extra noise would explain.

Reads tmp/retrospective-refit/full-history-input.json (research/retrospective-refit/export_full_history.mjs) and writes
research/era-adjustment/noise-by-era.json.

    OPENBLAS_NUM_THREADS=1 python3 research/era-adjustment/noise_by_era.py
"""
import json
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'retrospective-refit'))
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'packages/core/python'))
from retrospective_refit import fit_history  # noqa: E402
from unified_model import DEFAULTS, POINTS, TIME_UNIT, measurement_terms  # noqa: E402

FACTORS = [1.0, 1.25, 1.5, 2.0, 2.5]
NOISY_BEFORE = '1980'
LAST_SEASON = '1993'
HELD_OUT_EVERY = 4

weekends = [weekend for weekend in json.loads(Path('tmp/retrospective-refit/full-history-input.json').read_text())
            if weekend['date'][:4] <= LAST_SEASON]
early = [index for index, weekend in enumerate(weekends) if weekend['date'] < NOISY_BEFORE]
held_out = set(early[HELD_OUT_EVERY - 1::HELD_OUT_EVERY])
training = [{**weekend, 'observations': [] if index in held_out else weekend['observations']} for index, weekend in enumerate(weekends)]
settings = json.loads(Path('packages/core/python/unified-settings.json').read_text())['parameters']
parameters = {**DEFAULTS, **settings}


def spread_of_leaders(history, first, last):
    """The average spread of the 10 highest-rated drivers (overall, between their quartiles) over the weekends of these seasons."""
    spreads = []
    for weekend, ratings in zip(weekends, history):
        if first <= weekend['date'][:4] <= last:
            leaders = sorted((values[2] for values in ratings['driver'].values()), reverse=True)[:10]
            spreads.append(np.percentile(leaders, 75) - np.percentile(leaders, 25))
    return float(np.mean(spreads))


def evaluate(factor):
    multipliers = [factor if weekend['date'] < NOISY_BEFORE else 1.0 for weekend in weekends]
    history = fit_history(training, settings, maxiter=60, noise_multipliers=multipliers)['history']
    losses, weights = {0: [], 1: [], 2: []}, {0: [], 1: [], 2: []}
    for index in sorted(held_out):
        ratings = history[index]
        for row in weekends[index]['observations']:
            channel = row['channel']
            values = [ratings['driver'][str(row['a'])], ratings['car'][str(row['ca'])], ratings['driver'][str(row['b'])], ratings['car'][str(row['cb'])]]
            gap = (values[0][channel] + values[1][channel] - values[2][channel] - values[3][channel]) / POINTS
            target = row['target'] / TIME_UNIT if channel < 2 else row['target']
            scale = parameters['noise'][channel] * factor if channel < 2 else 1
            loss, _, _ = measurement_terms(np.array([gap if channel < 2 else gap / factor]), np.array([target]), np.array([channel]), np.array([scale]))
            losses[channel].append(float(loss[0]))
            weights[channel].append(row['weight'])
    held_out_loss = {name: float(np.average(losses[channel], weights=weights[channel])) for channel, name in enumerate(('qualifying', 'racePace', 'order'))}
    return {
        'factor': factor,
        'heldOutLoss': held_out_loss,
        'heldOutLossTotal': float(sum(np.average(losses[channel], weights=weights[channel]) for channel in losses)),
        'leaderSpread1950s': spread_of_leaders(history, '1950', '1959'),
        'leaderSpread1980To1993': spread_of_leaders(history, '1980', '1993'),
    }


if __name__ == '__main__':
    with Pool(len(FACTORS)) as pool:
        results = pool.map(evaluate, FACTORS)
    for result in results:
        result['spreadRatio'] = result['leaderSpread1950s'] / result['leaderSpread1980To1993']
    best = min(results, key=lambda result: result['heldOutLossTotal'])
    output = {
        'weekends': len(weekends),
        'heldOutWeekends': len(held_out),
        'noisyBefore': NOISY_BEFORE,
        'results': results,
        'bestFactor': best['factor'],
    }
    Path('research/era-adjustment/noise-by-era.json').write_text(json.dumps(output, indent=2) + '\n')
    print(json.dumps(output, indent=2))
