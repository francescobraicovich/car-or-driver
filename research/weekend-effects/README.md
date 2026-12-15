# Weekend effects

**Decision: retain production. The explanation tested here is not supported.** Adding one-weekend car and driver effects lowered the free car drift only from 5.25 to 4.73. Car effects fitted on 2002–2007 also made later predictions slightly worse. No variant met the declared adoption rule.

## Question

When all of the unified model's settings were fitted together, the car drift multiplier rose from 2 to 5.25 and ratings moved more ([joint settings fit](../joint-settings-fit/README.md)). Suppose a car's pace varies from circuit to circuit by an amount that lasts one weekend. The model could then absorb it only by moving the car's persistent rating and moving it back later. This study adds that one-weekend variation explicitly. Predictions and the decision rule were declared beforehand in the [protocol](protocol.md).

## Model

For each channel, a car's strength at a weekend is its persistent strength plus a car effect that lasts that weekend only. A driver's is its persistent strength plus a driver effect. The effects:

- are Gaussian with a fitted standard deviation per kind, using the kind's cross-channel correlation;
- are independent across entities and weekends;
- enter the weekend's Laplace update as additional states and are discarded after it.

A car effect cancels between teammates exactly. Pre-weekend predictions include the effects' variance. Everything else is the production model. [weekend_effects.py](weekend_effects.py) checks three things:

- negligible effects reproduce the published training score (difference 4 × 10⁻¹²);
- the design has the expected coefficients, including exact cancellation on teammate comparisons;
- no effect survives its weekend.

## Results

Data fingerprint `41cae1c5e713…`. Fits use 2002–2007, after 1994–2001 warm-up. Scores are 2008–2025; lower is better.

| | Published | `effects` | `effects-and-drift` | `effects-and-observation-settings` | `effects-and-all-settings` |
| --- | ---: | ---: | ---: | ---: | ---: |
| Driver / car effect deviation, points | none | 0.5† / 20.4 | 0.5† / 5.8 | 0.5† / 46.3 | 31.0 / 42.8 |
| Car drift multiplier | 2 | 2 | 4.06 | 2 | 4.73 |
| Training score, 2002–2007 | 1.85625 | 1.85586 | 1.84789 | 1.84737 | **1.83018** |
| Overall log loss | 0.53012 | 0.53032 | 0.53086 | 0.53080 | **0.52900** |
| Qualifying margin MAE | 0.647% | 0.648% | 0.639% | 0.649% | **0.637%** |
| Race margin MAE | 0.594% | 0.595% | 0.587% | 0.596% | **0.581%** |
| Frozen transfer loss (previous ratings 0.678) | 0.679 | 0.679 | 0.678 | 0.679 | 0.681 |
| Overall p90 movement, points | 3.57 | 3.57 | 4.79 | 3.80 | 5.50 |
| Stability ratio (limit 1.25) | 1.239 | 1.238 | 1.556 | 1.251 | 1.492 |
| Overall calibration slope, range across blocks | 1.18–1.37 | 1.27–1.45 | 1.31–1.56 | 1.32–1.45 | 1.45–1.59 |
| Adoption rules passed | 6 / 6 | 6 / 6 | 5 / 6 | 5 / 6 | 5 / 6 |

† At the lower search limit: the fit did not use driver effects.

Other fitted settings:

- `effects-and-drift`: driver drift multiplier 3.36.
- `effects-and-observation-settings`: correlations 0.931 and 0.925; noise scales 1.64 and 1.35.
- `effects-and-all-settings`: correlations 0.97 and 0.97, both at their limit; noise scales 1.40 and 1.07; driver drift multiplier 3.89; initial deviations 53.8 and 138.5 points.

Paired differences against the published settings, with whole-season 95% intervals:

| Variant | Qualifying log score | Race log score | Overall log loss |
| --- | --- | --- | --- |
| `effects` | +0.0016 [+0.0012, +0.0021] | +0.0015 [+0.0008, +0.0024] | +0.0002 [−0.0000, +0.0005] |
| `effects-and-drift` | −0.0182 [−0.0228, −0.0139] | −0.0181 [−0.0244, −0.0113] | +0.0008 [−0.0012, +0.0024] |
| `effects-and-observation-settings` | +0.0018 [−0.0002, +0.0035] | +0.0018 [−0.0020, +0.0054] | +0.0007 [−0.0006, +0.0019] |
| `effects-and-all-settings` | −0.0265 [−0.0357, −0.0189] | −0.0293 [−0.0422, −0.0182] | −0.0011 [−0.0034, +0.0010] |

One comparison was not declared in the protocol. It separates the effects from the refitted observation settings: `effects-and-observation-settings` against the joint settings fit's `observation-settings`, which has the same freedom without effects. Its differences are +0.0071 [+0.0055, +0.0086] in qualifying, +0.0078 [+0.0049, +0.0114] in race pace and +0.0012 [−0.0001, +0.0025] overall. Adding the effects made both timing channels worse out of sample. Overall was also worse, though its interval just includes zero.

## Declared predictions

| Prediction | Result | Outcome |
| --- | --- | --- |
| 1. In `effects`, car effect deviation above 5 points | 20.4 points | held |
| 2. In `effects-and-all-settings`, car drift multiplier below 3.5 | 4.73 (5.25 without effects) | failed |
| 3. `effects-and-all-settings` stability ratio below 1.57 | 1.492 | held |

The protocol requires all three, so the explanation is not supported.

The decision rule required all six adoption rules and an overall gain of at least 0.001 with the whole interval below zero. No variant meets it:

- **`effects-and-all-settings`** is the only one with a gain that large (−0.0011). Its interval includes zero, and it fails the stability rule.
- **`effects`** passes all six rules but improves nothing.

## Interpretation

- **The free car drift is mostly not absorbing one-weekend variation.** With effects available, it fell only from 5.25 to 4.73. The training score still rewards fast persistent change, as the joint settings fit found.
- **Car effects fitted on 2002–2007 do not carry forward.**
  - In the training window they improve the score. Out of sample they make timing slightly worse, both against the published settings and against the same settings without effects.
  - The overall calibration slope also moves further above 1. Pre-weekend probabilities become too cautious, so the fitted effect variance is too large for 2008–2025.
  - One hypothesis, not tested here: the training years include the 2001–2006 competition between Bridgestone and Michelin tyres. During it a car's pace may have depended on the circuit more than it has with a single tyre supplier.
- **Driver effects are used only when everything is free.**
  - In the three restricted variants they stayed at the lower limit.
  - With all settings free they reached 31 points while the timing noise scales fell (from 1.94 and 1.62 to 1.40 and 1.07). The fit moved part of the independent pair noise into shocks shared by all of a driver's comparisons in a weekend, which is the dependence that the pair weights approximate.
  - Compared, without pairing, with the joint settings fit's `all` variant, that fit transfers better (0.681 against 0.692) and moves less (1.49 against 1.57). It still fails the stability rule.

## Limitations

- One effect deviation per kind covers all three channels, with the persistent correlation. The training score, dominated by timing, decides its size.
- The fits use only 2002–2007, which may not represent later eras (see above).
- The pair weights are unchanged, so the effects are added to an approximate composite likelihood rather than replacing it.
- The transfer exam covers 51 moves, and its differences are within about ±0.024.

## Reproduction

After exporting the evidence as described in the [joint settings fit](../joint-settings-fit/README.md#reproduction), from the repository root:

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python3 research/weekend-effects/weekend_effects.py check
python3 research/weekend-effects/weekend_effects.py fit effects
python3 research/weekend-effects/weekend_effects.py evaluate effects
```

Replace `effects` with `effects-and-drift`, `effects-and-observation-settings` or `effects-and-all-settings` for the other variants. The comparison with `observation-settings` needs that variant's fit from the joint settings fit. Outputs: `fit-<variant>.json` and `evaluation-<variant>.json`.
