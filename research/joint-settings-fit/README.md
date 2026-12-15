# Joint settings fit

**Decision: retain the published settings.** Fitting all eight global settings together improved timing predictions out of sample, but ratings moved faster and transferred worse between teams. That variant failed two of the unified study's six adoption rules. A narrower fit, chosen after seeing that result, passes all six with a small gain. Production is unchanged.

## Question

The [unified study](../unified-ratings/README.md) chose its settings one at a time, each from three values, starting every pass from the control ([fit.py](../unified-ratings/fit.py)). Three of the four grid-chosen values ended at the edge of their grid, with the training score still improving there:

| Setting | Values tried | Training score | Chosen |
| --- | --- | --- | --- |
| Driver correlation | 0 / 0.5 / 0.85 | 2.0479 / 2.0365 / 2.0340 | 0.85, the edge |
| Car correlation | 0 / 0.5 / 0.85 | 2.0454 / 2.0340 / 2.0350 | 0.5 |
| Driver drift multiplier | 0.5 / 1 / 2 | 2.0471 / 2.0365 / 2.0235 | 2, the edge |
| Car drift multiplier | 0.5 / 1 / 2 | 2.0661 / 2.0235 / 1.9869 | 2, the edge |

The timing noise scales were estimated at the control's drift, then reused with doubled drift. The final combination was not among the scored trials. The two initial standard deviations (20 and 50 points) were never fitted.

## Method

[joint_settings_fit.py](joint_settings_fit.py) minimises the unified study's training score over all eight settings at once:

- the two cross-channel correlations;
- the two timing noise scales;
- the two drift multipliers;
- the two initial standard deviations.

The score is the pre-update predictive log score of 2002–2007, after 1994–2001 warm-up, on the production evidence. It combines the three channels with the production pair weights, so minimising it is not exact maximum likelihood. The optimiser is L-BFGS-B with parallel forward-difference gradients, with correlations limited to 0.01–0.97 and other settings to wide limits. Nothing after 2007 enters a fit.

The code reproduces all ten training trials recorded by the unified study to machine precision. With the published settings it reproduces the published exam exactly: overall log loss 0.530117, transfer loss 0.679261 and stability ratio 1.239. Each fitted set is scored on the same 2008–2025 exam, with calibration fitted only on earlier seasons. It is judged by the six adoption rules of the [unified protocol](../unified-ratings/protocol.md):

- overall log-loss cost against the installed heads;
- timing error cost, pooled and in each block;
- frozen-transfer loss;
- normalised rating movement.

Only the `all` variant was planned before scoring. `published-drift` and `observation-settings` were chosen after its result, to locate the source of its failures, so their results are post hoc.

## Results

Data fingerprint `41cae1c5e713…`. Log losses are 2008–2025; lower is better. Timing errors are fractions of lap time.

| | Published | `all` | `published-drift` | `observation-settings` |
| --- | ---: | ---: | ---: | ---: |
| Settings fitted | none | all eight | all but drift | correlations, noise |
| Training score, 2002–2007 | 1.85625 | **1.83672** | 1.84627 | 1.85349 |
| Overall log loss | 0.53012 | 0.53156 | 0.53000 | **0.52958** |
| Qualifying margin MAE | 0.647% | **0.638%** | 0.640% | 0.643% |
| Race margin MAE | 0.594% | **0.583%** | 0.586% | 0.590% |
| Frozen transfer loss (previous ratings 0.678) | 0.679 | 0.692 | 0.699 | 0.681 |
| Overall p90 movement, points | 3.57 | 5.49 | 5.02 | 3.67 |
| Stability ratio (limit 1.25) | 1.239 | 1.573 | 1.435 | **1.222** |
| Overall calibration slope, range across blocks | 1.18–1.37 | 1.19–1.34 | 1.11–1.27 | 1.11–1.25 |
| Adoption rules passed | 6 / 6 | 4 / 6 | 4 / 6 | 6 / 6 |

Fitted values, in the order of the table above:

- `all`: driver correlation 0.97 (at its limit), car correlation 0.916, noise scales 1.73 and 1.48, drift multipliers 3.04 (driver) and 5.25 (car), initial deviations 46.9 and 147.5 points.
- `published-drift`: correlations 0.97 (at its limit) and 0.771, noise scales 1.79 and 1.54, initial deviations 59.7 and 127.7 points.
- `observation-settings`: correlations 0.928 and 0.729, noise scales 1.81 and 1.54.

Paired differences against the published settings, with whole-season 95% intervals:

| Variant | Qualifying log score | Race log score | Overall log loss |
| --- | --- | --- | --- |
| `all` | −0.0260 [−0.0348, −0.0182] | −0.0280 [−0.0410, −0.0175] | +0.0014 [−0.0015, +0.0039] |
| `published-drift` | −0.0168 [−0.0238, −0.0113] | −0.0183 [−0.0310, −0.0099] | −0.0001 [−0.0012, +0.0008] |
| `observation-settings` | −0.0053 [−0.0068, −0.0039] | −0.0061 [−0.0088, −0.0042] | −0.0005 [−0.0014, +0.0004] |

## Interpretation

- **The gain is not overfitting.** The timing improvements of every variant hold on 2008–2025 with intervals clear of zero.
- **The training score favours reactivity.** Its channels are averaged with equal weight, and timing log scores vary far more than finishing-order ones. Free drift and initial uncertainty make ratings react faster, which predicts the next weekend's margins better. It also makes ratings move more and transfer worse: every channel of the frozen-transfer exam worsens in both variants that free them. The transfer exam covers 51 moves and is noisy (about ±0.024), but the direction is consistent. The stability failures are clear.
- **Prediction does not decide the split.** Drift and initial uncertainty decide how a team's advantage is divided between driver and car, and whole-field prediction barely constrains that division. The unified study's separate transfer and stability rules are what hold these settings back. The grid edges marked where prediction pulls, not settings that were left under-tuned.
- **The observation settings are adoptable but small.** Refitting only the correlations and noise scales passes all six rules and brings the overall calibration slope closer to 1. It improves timing clearly and overall log loss by 0.0005, below the 0.001 bar used elsewhere in this repository, with an interval that includes zero. It was chosen after seeing the other results.
- **Two hypotheses for further study.** The free car drift of 5.25 may be absorbing pace that varies from circuit to circuit for one weekend only; [weekend effects](../weekend-effects/README.md) tests this. The driver correlation reaching its limit suggests that a driver's three ratings behave almost as one.

## Reproduction

From the repository root, with the research Python environment. The first three commands export the evidence; this study's programs read `tmp/unified-ratings/input.json`.

```sh
node research/graph-evidence/export.mjs
python3 research/graph-evidence/model.py tmp/graph-evidence/input.json research/graph-evidence/baseline.json tmp/graph-evidence/baseline-history.json
node research/unified-ratings/export.mjs
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python3 research/joint-settings-fit/joint_settings_fit.py reproduce
python3 research/joint-settings-fit/joint_settings_fit.py fit all
python3 research/joint-settings-fit/joint_settings_fit.py evaluate all
```

Replace `all` with `published-drift` or `observation-settings` for the other variants. Each fit takes about a minute on ten cores, and each evaluation about forty seconds. Outputs: `fit-<variant>.json` (fitted settings and optimiser path) and `evaluation-<variant>.json` (exam, rules and paired intervals).
