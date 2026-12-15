# Weekend effects: protocol

Declared on 15 December 2026, before any model with weekend effects was fitted or scored.

## Question

When all of the unified model's settings were fitted together, the car drift multiplier rose from 2 to 5.25. Ratings then moved 57% more than the previous ratings allow ([joint settings fit](../joint-settings-fit/README.md)). One explanation is that a car's pace varies from circuit to circuit by an amount that lasts a single weekend. The model can absorb such a variation only by moving the car's persistent rating, and moving it back later. This study adds the one-weekend variation to the model and tests whether the drift then falls back.

## Model

For each channel, a car's strength at weekend _t_ is _C_ + _u_ₜ and a driver's is _D_ + _v_ₜ:

- _u_ₜ ~ N(0, τ_car² R_car) and _v_ₜ ~ N(0, τ_driver² R_driver);
- R is the cross-channel correlation matrix of the entity's kind, as for its persistent state;
- the effects are independent across entities, across weekends and of every persistent state.

The effects enter the weekend's Laplace update as additional states, and are discarded after it, so nothing carries forward to later weekends. A car effect cancels between teammates exactly; a driver effect does not. Pre-weekend predictions include the effects' variance. The evidence, pair weights, likelihoods, hazards, calibration and exam are unchanged.

## Fits

The training score, training window (2002–2007 after 1994–2001 warm-up), evidence and optimiser are those of the joint settings fit. Each effect deviation starts at 10 points, with search limits of 0.5 and 100 points.

| Variant | Fitted | Held at their published values |
| --- | --- | --- |
| `effects` | the two effect deviations | all eight settings |
| `effects-and-drift` | the effect deviations and the two drift multipliers | correlations, noise scales, initial deviations |
| `effects-and-observation-settings` | the effect deviations, correlations and noise scales | drift multipliers, initial deviations |
| `effects-and-all-settings` | the effect deviations and all eight settings | none |

## Predictions

The explanation is supported only if all three hold:

1. In `effects`, the fitted car effect deviation exceeds 5 points.
2. In `effects-and-all-settings`, the fitted car drift multiplier is below 3.5. Without effects it was 5.25.
3. `effects-and-all-settings` moves ratings less than the joint settings fit's `all` variant: a stability ratio below 1.57.

## Decision

A variant is a candidate for production only if it passes all six adoption rules of the [unified study](../unified-ratings/protocol.md) and improves the 2008–2025 overall log loss against the published settings by at least 0.001, with its whole-season 95% interval below zero. Timing scores, transfers and stability are reported for every variant. A failed rule is recorded as failed. The 2026 results are reported separately and decide nothing.
