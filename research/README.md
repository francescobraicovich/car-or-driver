# Research evidence

The [unified model](../docs/unified-model.md) is the production baseline. Its original selection study is retained below; older filter, form and scenario experiments describe the previous model.

- [Current form](current-form/protocol.md): forecast-head design and retrospective selection.
- [Evaluation](evaluation/README.md): model evaluation results and historical evidence.
- [Benchmarks](benchmarks/README.md): comparisons with published research and their recorded results.
- [Joint-evidence graph](graph-evidence/README.md): teammate graph research baseline combining order and time margins, with separately validated extensions.
- [Unified ratings](unified-ratings/README.md): one driver/car model with qualifying, race-pace and overall outputs; selected production baseline, original validation and integration record.
- [Unified recent form and forecasts](unified-form/README.md): comparison of no form, external residual form and joint slow/fast states; retains no form and adds a validated conditional grid head.
- [Newcomer priors](newcomer-priors/README.md): relative driver/car entry priors; three bounded comparisons rejected on newcomer accuracy or stability, retaining production.
- [Joint settings fit](joint-settings-fit/README.md): the unified model's eight global settings fitted together on 2002–2007; better timing, but faster-moving and less portable ratings fail two adoption rules, retaining production. Refitting only the correlations and noise scales passes all six rules with a small gain.
- [Weekend effects](weekend-effects/README.md): one-weekend driver and car effects in the unified model; the free car drift barely falls and effects fitted on 2002–2007 do not carry forward, retaining production.
- [Display reference field](display-reference-field/README.md): the 1,000 reference as the median of the 20 highest-rated drivers and 10 highest-rated cars of the displayed ratings; no variance scale while the ratings started in 1994.
- [Era adjustment](era-adjustment/README.md): since the ratings reach back to 1950, a driver's points are scaled by the spread of the leading drivers of the time; checked against the size of the age curve, the gaps between teammates in the same car and a held-out test of noisier early races.
- [Scenario effects](scenario-effects/README.md): validation of circuit and wet-weather adjustments.
- [Stable ratings](stable-ratings/protocol.md), [temporal graph](temporal-graph/protocol.md), and [simplification](simplification/protocol.md): rating comparisons and their protocols.

The current production model is in `packages/core/`; research programs that regenerate site findings and evaluation results are indexed in [packages/research](../packages/research/README.md). Retired experiments are available in Git history.
