"""Joint maximum-posterior fit of the existing model's complete history.

Research prototype: joint modes and selected local Laplace covariance blocks.
It does not produce a forecast state. Latent states are retained only when an entity appears;
Gaussian increments between appearances are integrated analytically.
"""
from datetime import date
import sys
import time
from pathlib import Path

import numpy as np
from scipy.linalg import cho_solve, cholesky, solve_triangular
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'packages/core/python'))
from unified_model import DEFAULTS, POINTS, TIME_UNIT, correlation, measurement_terms, UnifiedModel


def chronological_fronts(transitions, snapshots):
    """The order of elimination: one front per weekend that creates states, as (first, end, later).

    A front eliminates the states [first, end) its weekend created. `later` are the states after them that the elimination connects to them: the
    next appearance of every entity still active, and the rest of a field whose states were created on more than one weekend."""
    following = {previous: index for index, (_, previous, _) in enumerate(transitions) if previous is not None}
    shared = {}
    ends = []
    for snapshot in snapshots:
        states = set(snapshot.values())
        shared.setdefault(min(states), set()).update(states)
        ends.append(max(states) + 1)
    fronts, first, later = [], 0, set()
    for end in ends:
        if end <= first:
            continue
        for state in range(first, end):
            later |= shared.get(state, set())
            if state in following:
                later.add(following[state])
        later = {state for state in later if state >= end}
        fronts.append((3 * first, 3 * end, np.array([3 * state + channel for state in sorted(later) for channel in range(3)], dtype=int)))
        first = end
    return fronts


class ChronologicalFactor:
    """Cholesky factor of the joint Hessian, with the weekends eliminated in date order.

    Only entities that will appear again connect a weekend to later ones, so every front is a small dense matrix (at most about 300 wide) and the
    factor grows linearly with the length of the history. A general sparse ordering does not find this order and fills in ten times as much."""

    def __init__(self, hessian, fronts):
        self.dimension = hessian.shape[0]
        self.fronts = fronts
        self.factors = []
        self.position = np.empty(self.dimension, dtype=int)
        remainder, previous = np.zeros((0, 0)), np.zeros(0, dtype=int)
        for first, end, later in fronts:
            width = end - first
            states = np.concatenate([np.arange(first, end), later])
            self.position[states] = np.arange(len(states))
            front = np.zeros((len(states), len(states)), order='F')
            start, stop = hessian.indptr[first], hessian.indptr[end]
            rows = hessian.indices[start:stop]
            columns = np.repeat(np.arange(width), np.diff(hessian.indptr[first:end + 1]))
            kept = rows >= first
            front[self.position[rows[kept]], columns[kept]] = hessian.data[start:stop][kept]
            carried = self.position[previous]
            front[np.ix_(carried, carried)] += remainder
            diagonal = cholesky(front[:width, :width], lower=True)
            coupling = solve_triangular(diagonal, front[width:, :width].T, lower=True)
            self.factors.append((diagonal, coupling))
            remainder, previous = front[width:, width:] - coupling.T @ coupling, later
        self.nonzeros = sum(len(diagonal) * (len(diagonal) + 1) // 2 + coupling.size for diagonal, coupling in self.factors)

    def solve(self, right):
        values = np.array(right, dtype=float)
        for (first, end, later), (diagonal, coupling) in zip(self.fronts, self.factors):
            values[first:end] = solve_triangular(diagonal, values[first:end], lower=True)
            values[later] -= coupling.T @ values[first:end]
        for (first, end, later), (diagonal, coupling) in zip(reversed(self.fronts), reversed(self.factors)):
            values[first:end] = solve_triangular(diagonal, values[first:end] - coupling @ values[later], lower=True, trans='T')
        return values

    def covariance_blocks(self, requested):
        """Blocks of the inverse Hessian in one backward pass; `requested` maps a key to the positions of states that share a front."""
        ends = np.array([end for _, end, _ in self.fronts])
        wanted = {}
        for key, positions in requested.items():
            wanted.setdefault(int(np.searchsorted(ends, np.min(positions), side='right')), []).append(key)
        blocks, covariance = {}, np.zeros((0, 0))
        for index in range(len(self.fronts) - 1, min(wanted, default=len(self.fronts)) - 1, -1):
            first, end, later = self.fronts[index]
            diagonal, coupling = self.factors[index]
            # `position` still describes the following front, which holds every state this one connects to.
            held = self.position[later]
            remainder = covariance[np.ix_(held, held)]
            gain = solve_triangular(diagonal, coupling, lower=True, trans='T')
            cross = -gain @ remainder
            own = cho_solve((diagonal, True), np.eye(end - first)) - cross @ gain.T
            covariance = np.block([[own, cross], [cross.T, remainder]])
            self.position[np.concatenate([np.arange(first, end), later])] = np.arange(len(covariance))
            for key in wanted.get(index, ()):
                local = self.position[requested[key]]
                blocks[key] = covariance[np.ix_(local, local)]
        return blocks


def fit_history(weekends, parameters=None, maxiter=40, covariance_weekends=(), covariance_pairs=(), initial_sd=None, progress=None, rhs_batch_size=8, permutation='CHRONOLOGICAL', noise_multipliers=None, starting_history=None):
    """`noise_multipliers` (research only; one per weekend, default 1) widens a weekend's timing noise and flattens its finishing-order odds by
    that factor, as if its races were that much more random (research/era-adjustment/noise_by_era.py).

    `starting_history` (optional; one entry per weekend, or None) is where the Newton steps start, in the form of `history` in the result: the
    previous publication's fit of the same weekends lets a refit after one more race converge in a few steps instead of a dozen. The mode the
    steps converge to does not depend on it; entities and weekends it lacks start at zero.

    `permutation` is the elimination order: by date (ChronologicalFactor), or a general ordering of SciPy's sparse LU, which gives the same
    result far more slowly and serves as an independent check. `rhs_batch_size` applies to covariance extracted by solving for columns."""
    if noise_multipliers is not None and (len(noise_multipliers) != len(weekends) or any(not np.isfinite(value) or value <= 0 for value in noise_multipliers)):
        raise ValueError('Noise multipliers must be one positive value per weekend')
    if not isinstance(rhs_batch_size, int) or isinstance(rhs_batch_size, bool) or rhs_batch_size <= 0:
        raise ValueError('Right-hand-side batch size must be a positive integer')
    if permutation not in ('CHRONOLOGICAL', 'COLAMD', 'MMD_AT_PLUS_A', 'MMD_ATA', 'NATURAL'):
        raise ValueError('Unsupported sparse permutation')
    covariance_weekends = list(covariance_weekends)
    covariance_pairs = list(covariance_pairs)
    if any(not isinstance(pair, (tuple, list)) or len(pair) != 2 or
           any(not isinstance(index, int) or index < 0 or index >= len(weekends) for index in pair) or
           pair[0] >= pair[1] for pair in covariance_pairs):
        raise ValueError('Covariance pairs must be distinct increasing weekend indices in range')
    covariance_pairs = [tuple(pair) for pair in covariance_pairs]
    if len(set(covariance_pairs)) != len(covariance_pairs):
        raise ValueError('Covariance pairs must be unique')
    if any(not isinstance(index, int) or index < 0 or index >= len(weekends) for index in covariance_weekends):
        raise ValueError('Covariance weekend indices must be in range')
    if len(set(covariance_weekends)) != len(covariance_weekends):
        raise ValueError('Covariance weekend indices must be unique')
    if initial_sd is None:
        initial_sd = {'driver': 20, 'car': 50}
    if set(initial_sd) != {'driver', 'car'} or any(not np.isfinite(value) or value <= 0 for value in initial_sd.values()):
        raise ValueError('Initial standard deviations must be positive for driver and car')
    parameters = {**DEFAULTS, **(parameters or {})}
    # Reuse the production parameter validation.
    UnifiedModel(parameters)
    if not weekends:
        raise ValueError('At least one weekend is required')
    coordinates, transitions, snapshots = {}, [], []
    previous_date = None
    pending = {}
    for weekend in weekends:
        day = date.fromisoformat(weekend['date'])
        if day.isoformat() != weekend['date'] or (previous_date and day < previous_date):
            raise ValueError('Weekends must have chronological ISO dates')
        elapsed = (day - previous_date).days / 365.25 if previous_date else 0
        winter = previous_date is not None and day.year != previous_date.year
        current_cars = {str(row['car']) for row in weekend['entries']}
        for (kind, identity) in coordinates:
            if kind == 'driver':
                increment = (4 * parameters['driver_multiplier'] / POINTS) ** 2 * elapsed
            else:
                increment = ((9 if identity in current_cars else 0) + (225 if winter else 0)) * (parameters['car_multiplier'] / POINTS) ** 2
            pending[(kind, identity)] += increment
        current = {}
        for row in weekend['entries']:
            for kind in ('driver', 'car'):
                key = (kind, str(row[kind]))
                if key in current:
                    continue
                old = coordinates.get(key)
                variance = pending.get(key, 0)
                if old is None or variance > 0:
                    index = len(transitions)
                    initial = (initial_sd[kind] / POINTS) ** 2
                    transitions.append((kind, old, initial if old is None else variance))
                    coordinates[key] = index
                    pending[key] = 0
                current[key] = coordinates[key]
        snapshots.append(current)
        previous_date = day

    dimension = 3 * len(transitions)
    prior_rows, prior_cols, prior_values = [], [], []
    inverse_correlation = {kind: np.linalg.inv(correlation(parameters[kind + '_correlation'])) for kind in ('driver', 'car')}
    for index, (kind, previous, variance) in enumerate(transitions):
        precision = inverse_correlation[kind] / variance
        for a in range(3):
            for b in range(3):
                for left, right, sign in ((index, index, 1), (previous, previous, 1),
                                          (index, previous, -1), (previous, index, -1)):
                    if left is not None and right is not None:
                        prior_rows.append(3 * left + a)
                        prior_cols.append(3 * right + b)
                        prior_values.append(sign * precision[a, b])
    precision = coo_matrix((prior_values, (prior_rows, prior_cols)), shape=(dimension, dimension)).tocsr()
    design_rows, design_cols, design_values = [], [], []
    targets, channels, weights, scales = [], [], [], []
    for weekend_index, (weekend, snapshot) in enumerate(zip(weekends, snapshots)):
        multiplier = 1.0 if noise_multipliers is None else float(noise_multipliers[weekend_index])
        seen = set()
        for row in weekend['observations']:
            channel = row['channel']
            identity = (min(str(row['a']), str(row['b'])), max(str(row['a']), str(row['b'])), channel)
            if channel not in (0, 1, 2) or row['a'] == row['b'] or identity in seen:
                raise ValueError('Invalid or duplicate comparison')
            seen.add(identity)
            if not np.isfinite(row['target']) or not np.isfinite(row['weight']) or row['weight'] <= 0:
                raise ValueError('Invalid observation value or weight')
            if channel == 2 and row['target'] not in (0, 1):
                raise ValueError('Order must be binary')
            for kind, entity, sign in (('driver', row['a'], 1), ('driver', row['b'], -1),
                                       ('car', row['ca'], 1), ('car', row['cb'], -1)):
                design_rows.append(len(targets))
                design_cols.append(3 * snapshot[(kind, str(entity))] + channel)
                design_values.append(sign if channel < 2 else sign / multiplier)
            targets.append(row['target'] / TIME_UNIT if channel < 2 else row['target'])
            channels.append(channel)
            weights.append(row['weight'])
            scales.append(parameters['noise'][channel] * multiplier if channel < 2 else 1)
    design = coo_matrix((design_values, (design_rows, design_cols)), shape=(len(targets), dimension)).tocsr()
    targets, channels, weights, scales = map(np.asarray, (targets, channels, weights, scales))

    fronts = chronological_fronts(transitions, snapshots)

    def factorise(hessian):
        return ChronologicalFactor(hessian, fronts) if permutation == 'CHRONOLOGICAL' else splu(hessian, permc_spec=permutation)

    def objective(values):
        prior = precision @ values
        loss, gradient, _ = measurement_terms(design @ values, targets, channels, scales)
        return float(values @ prior / 2 + weights @ loss), prior + design.T @ (weights * gradient)

    values = np.zeros(dimension)
    if starting_history is not None:
        if len(starting_history) != len(weekends):
            raise ValueError('The starting history must have one entry per weekend')
        for snapshot, start in zip(snapshots, starting_history):
            for (kind, identity), index in snapshot.items():
                known = (start or {}).get(kind, {}).get(identity)
                if known is not None:
                    if len(known) != 3 or not np.isfinite(known).all():
                        raise ValueError('Invalid starting value')
                    values[3 * index:3 * index + 3] = np.asarray(known) / POINTS
    for iteration in range(maxiter):
        loss, gradient = objective(values)
        if np.max(np.abs(gradient)) < 1e-6:
            break
        _, _, curvature = measurement_terms(design @ values, targets, channels, scales)
        hessian = precision + design.T @ diags(weights * curvature) @ design
        step = factorise(hessian.tocsc()).solve(gradient)
        if not np.isfinite(step).all():
            raise ArithmeticError('Invalid joint-fit Newton step')
        scale = 1.0
        while scale > 2 ** -25 and objective(values - scale * step)[0] > loss + 1e-12:
            scale /= 2
        values -= scale * step
    else:
        raise ArithmeticError(f'Joint fit did not converge; gradient {np.max(np.abs(gradient)):.6g}')
    history = []
    for snapshot in snapshots:
        history.append({kind: {identity: (values[3 * index:3 * index + 3] * POINTS).tolist()
                               for (entity_kind, identity), index in snapshot.items() if entity_kind == kind}
                        for kind in ('driver', 'car')})
    covariance, cross_covariance = {}, {}
    solver_diagnostics = {}
    if covariance_weekends or covariance_pairs:
        # Conditional local Laplace covariance: inverse Hessian at the joint mode.
        # Extract only requested blocks, avoiding a dense full-history inverse.
        _, _, curvature = measurement_terms(design @ values, targets, channels, scales)
        hessian = (precision + design.T @ diags(weights * curvature) @ design).tocsc()
        factor_start = time.monotonic()
        factor = factorise(hessian)
        solver_diagnostics = {'permutation': permutation, 'rhsBatchSize': rhs_batch_size,
                              'factorizationSeconds': time.monotonic() - factor_start,
                              'factorNonzeros': factor.nonzeros if permutation == 'CHRONOLOGICAL' else factor.L.nnz + factor.U.nnz}
        extraction_start = time.monotonic()

        def indices_for(weekend_index):
            snapshot = snapshots[weekend_index]
            keys = list(snapshot)
            positions = np.array([3 * snapshot[key] + channel for key in keys for channel in range(3)])
            return keys, positions

        def extract(rows, columns):
            block = np.empty((len(rows), len(columns)))
            for start in range(0, len(columns), rhs_batch_size):
                positions = columns[start:start + rhs_batch_size]
                rhs = np.zeros((dimension, len(positions)))
                rhs[positions, np.arange(len(positions))] = 1
                block[:, start:start + len(positions)] = factor.solve(rhs)[rows, :]
            if not np.isfinite(block).all():
                raise ArithmeticError('Invalid joint-fit covariance')
            return block

        blocks = (factor.covariance_blocks({index: indices_for(index)[1] for index in covariance_weekends})
                  if permutation == 'CHRONOLOGICAL' else {})
        for completed, weekend_index in enumerate(covariance_weekends, 1):
            keys, indices = indices_for(weekend_index)
            block = blocks[weekend_index] if weekend_index in blocks else extract(indices, indices)
            block = (block + block.T) / 2
            if len(indices) and np.min(np.diag(block)) <= 0:
                raise ArithmeticError('Invalid joint-fit covariance')
            deviations = np.sqrt(np.diag(block)).reshape(-1, 3) * POINTS
            standard_deviation = {kind: {identity: deviations[i].tolist()
                                         for i, (entity_kind, identity) in enumerate(keys) if entity_kind == kind}
                                  for kind in ('driver', 'car')}
            covariance[weekend_index] = {'keys': [list(key) for key in keys], 'matrix': block.tolist(),
                                         'standardDeviation': standard_deviation}
            if progress is not None:
                progress(completed, len(covariance_weekends))
        for first, second in covariance_pairs:
            first_keys, first_indices = indices_for(first)
            second_keys, second_indices = indices_for(second)
            cross_covariance[f'{first}:{second}'] = {
                'firstKeys': [list(key) for key in first_keys], 'secondKeys': [list(key) for key in second_keys],
                'matrix': extract(first_indices, second_indices).tolist()}
        solver_diagnostics['extractionSeconds'] = time.monotonic() - extraction_start
    return {'history': history, 'solverDiagnostics': solver_diagnostics, 'covariance': covariance, 'crossCovariance': cross_covariance, 'objective': float(loss),
            'maximumGradient': float(np.max(np.abs(gradient))), 'iterations': iteration,
            'states': dimension, 'observations': len(targets)}
