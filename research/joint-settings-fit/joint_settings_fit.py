"""Joint, continuous fit of the unified model's global settings on the 2002-2007 training predictions.

The published settings were chosen one at a time from three-value grids (research/unified-ratings/fit.py). This study
fits them together: the two cross-channel correlations, the two timing noise scales, the two drift multipliers and the
two initial standard deviations. It minimises the same training score, the pre-update predictive log score of
2002-2007 after 1994-2001 warm-up, on the production evidence. Nothing after 2007 enters a fit. Each fitted set is then
scored on the unified study's fixed 2008-2026 exam and judged by its six adoption rules. The training score combines
three channel scores with the production pair weights, so minimising it is not exact maximum likelihood.

The fitting and scoring functions are shared with research/weekend-effects. Usage is in README.md.
"""
import json
import sys
import time
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from scipy.optimize import minimize
from scipy.special import expit, logit

REPOSITORY = Path(__file__).resolve().parents[2]
DIRECTORY = Path(__file__).resolve().parent
sys.path.insert(0, str(REPOSITORY / "research/unified-ratings"))
sys.path.insert(0, str(REPOSITORY / "packages/core/python"))
from unified_model import POINTS, TIME_UNIT, UnifiedModel, correlation  # noqa: E402

EVIDENCE = "all"  # the production evidence refinements
PUBLISHED = {"driver_correlation": 0.85, "car_correlation": 0.5, "noise": [1.9436995118945026, 1.62335504595748],
             "driver_multiplier": 2.0, "car_multiplier": 2.0}
PUBLISHED_DEVIATION = {"driver": 20.0, "car": 50.0}
MAXIMUM_CORRELATION = 0.99
DIFFERENCE_STEP = 1e-3
FAILURE_SCORE = 100.0  # a numerically invalid prior (for example a near-singular correlation) scores as very poor
# Search limits, in natural units: correlations, timing noise scales, drift multipliers, initial deviations in points.
LIMITS = [(0.01, 0.97), (0.01, 0.97), (0.25, 8), (0.25, 8), (0.25, 8), (0.25, 8), (2, 100), (5, 200)]
SETTING_NAMES = ("driver correlation", "car correlation", "qualifying noise", "race noise",
                 "driver drift multiplier", "car drift multiplier", "driver initial deviation", "car initial deviation")
VARIANTS = {
    # Fitted settings by position in SETTING_NAMES; the others stay at their published values.
    "all": range(8),
    "published-drift": (0, 1, 2, 3, 6, 7),
    "observation-settings": (0, 1, 2, 3),
}
TRAINING_EVIDENCE = REPOSITORY / "tmp/joint-settings-fit/training-evidence.json"
TRAINING = {}  # the training weekends of a worker process


class InitialDeviationModel(UnifiedModel):
    """The production model, with the initial standard deviations (in points) as settings instead of constants."""

    def __init__(self, parameters, deviation):
        super().__init__(parameters)
        self.deviation = deviation

    def ensure(self, kind, identity):
        key = (kind, str(identity))
        if key in self.indices:
            return
        start = len(self.mean)
        self.indices[key] = start
        self.mean = np.pad(self.mean, (0, 3))
        self.covariance = np.pad(self.covariance, ((0, 3), (0, 3)))
        variance = (self.deviation[kind] / POINTS) ** 2
        self.covariance[start:start + 3, start:start + 3] = variance * correlation(self.parameters[f"{kind}_correlation"])


def load_data():
    return json.loads((REPOSITORY / "tmp/unified-ratings/input.json").read_text())


def training_score(weekends, model, evidence=EVIDENCE):
    """The unified study's training score (research/unified-ratings/fit.py) for a fresh model and any evidence."""
    totals = []
    for weekend in weekends:
        if weekend["year"] > 2007:
            break
        model.begin(weekend)
        observations = weekend["refinements"][evidence] if evidence else weekend["observations"]
        if weekend["year"] >= 2002:
            channels = [[], [], []]
            for row, prediction in zip(observations, model.predict(observations)):
                channel = row["channel"]
                mean, variance = prediction["mean"], prediction["variance"]
                if channel < 2:
                    scale = np.sqrt(model.parameters["noise"][channel] ** 2 + 3 * variance / np.pi ** 2)
                    residual = (row["target"] / TIME_UNIT - mean) / scale
                    value = 2 * np.logaddexp(residual / 2, -residual / 2) + np.log(scale)
                else:
                    mean /= np.sqrt(1 + np.pi * variance / 8)
                    value = np.logaddexp(0, mean) - row["target"] * mean
                channels[channel].append((value, row["weight"]))
            totals.append(np.mean([np.average([v for v, _ in values], weights=[w for _, w in values])
                                   for values in channels if values]))
        model.update(observations)
    return float(np.mean(totals))


def full_history(weekends, model):
    """The non-compact history of research/unified-ratings/model.py run_history, for a fresh model."""
    history = []
    for weekend in weekends:
        model.begin(weekend)
        record = {"raceId": weekend["raceId"], "predictions": model.predict(weekend.get("tests", [])),
                  "revisedPredictions": model.predict(weekend.get("revisedTests", [])),
                  "pre": model.snapshot(weekend["entries"], weekend.get("queryDrivers", []), field_relative=True)}
        model.update(weekend["refinements"][EVIDENCE])
        record["post"] = model.snapshot(weekend["entries"], field_relative=True)
        record["post"].pop("driverCovariance")
        record["post"].pop("covarianceIds")
        history.append(record)
    return history


def write_training_evidence():
    """Write the 1994-2007 weekends with only the fields the filter reads, so that each worker holds a small copy."""
    data = load_data()
    weekends = [{"year": weekend["year"], "date": weekend["date"], "entries": weekend["entries"],
                 "refinements": {EVIDENCE: weekend["refinements"][EVIDENCE]}}
                for weekend in data["weekends"] if weekend["year"] <= 2007]
    TRAINING_EVIDENCE.parent.mkdir(parents=True, exist_ok=True)
    TRAINING_EVIDENCE.write_text(json.dumps(weekends))
    return data["fingerprint"]


def start_worker():
    TRAINING["weekends"] = json.loads(TRAINING_EVIDENCE.read_text())


def minimise(objective, start, bounds, describe):
    """L-BFGS-B on the training score, with forward-difference gradients evaluated in parallel processes."""
    path = []
    with Pool(len(start) + 1, initializer=start_worker) as pool:
        def value_and_gradient(vector):
            points = [vector] + [vector + DIFFERENCE_STEP * np.eye(len(vector))[i] for i in range(len(vector))]
            values = pool.map(objective, points)
            path.append({"score": values[0], "vector": vector.tolist()})
            print(f"{time.strftime('%H:%M:%S')} score {values[0]:.7f} | {describe(vector)}", flush=True)
            return values[0], (np.array(values[1:]) - values[0]) / DIFFERENCE_STEP

        result = minimize(value_and_gradient, start, jac=True, method="L-BFGS-B", bounds=bounds,
                          options={"maxiter": 60, "ftol": 1e-10, "gtol": 1e-5})
    at_limit = [index for index, (value, (low, high)) in enumerate(zip(result.x, bounds))
                if low < high and min(value - low, high - value) < 1e-3]
    return result, path, at_limit


def adoption_report(data, histories):
    """Score each history on the fixed exam; apply the unified study's six adoption rules (research/unified-ratings/protocol.md)."""
    import evaluate as exam

    reference_history = exam.published_history(data)
    previous, previous_scores = exam.evaluate(exam.table(data), installed=True)
    previous_blocks = {(block["from"], block["channel"]): block for block in previous["blocks"]}
    previous_stability = exam.diagnostics(data, reference_history)["stability"]["overall"]["normalizedP90"]
    previous_transfers = exam.transfers(data, reference_history, reference_history)["loss"]
    report = {"dataFingerprint": data["fingerprint"],
              "previous ratings": {"normalizedP90": previous_stability, "transferLoss": previous_transfers}}
    scores = {}
    for name, history in histories.items():
        scored, rows = exam.evaluate(exam.table(data, history))
        scores[name] = rows
        diagnostics = exam.diagnostics(data, history)
        transfers = exam.transfers(data, history, reference_history)
        stability_ratio = diagnostics["stability"]["overall"]["normalizedP90"] / previous_stability
        rules = {
            # Overall log-loss cost at most 0.005 pooled and 0.015 in any block against the installed heads.
            "overall pooled": exam.paired_intervals(previous_scores, rows)["overall"]["logScoreDifference"] <= 0.005,
            "overall blocks": all(block["logScore"] - previous_blocks[(block["from"], "overall")]["logScore"] <= 0.015
                                  for block in scored["blocks"] if block["channel"] == "overall"),
            # Margin MAE cost at most 5% pooled and 10% in any block.
            "timing pooled": all(scored["historical"][channel]["all"]["mae"] <= 1.05 * previous["historical"][channel]["all"]["mae"]
                                 for channel in ("qual", "race")),
            "timing blocks": all(block["mae"] <= 1.10 * previous_blocks[(block["from"], block["channel"])]["mae"]
                                 for block in scored["blocks"] if block["channel"] != "overall"),
            # Frozen transfer loss at most 0.01 worse; normalised p90 movement at most 1.25 times the previous ratings'.
            "frozen transfers": transfers["loss"] - previous_transfers <= 0.01,
            "normalized stability": stability_ratio <= 1.25,
        }
        report[name] = {"historical": scored["historical"], "monitoring2026": scored["monitoring2026"], "blocks": scored["blocks"],
                        "calibration": scored["calibration"], "diagnostics": diagnostics, "transfers": transfers,
                        "stabilityRatio": stability_ratio, "adoptionRules": rules}
    reference = next(iter(histories))
    for name in list(histories)[1:]:
        report[f"{name} versus {reference}"] = exam.paired_intervals(scores[reference], scores[name])
    print(f"previous ratings: transfers {previous_transfers:.6f}, normalised p90 {previous_stability:.4f}")
    for name in histories:
        entry = report[name]
        historical = entry["historical"]
        print(f"{name}: overall {historical['overall']['all']['logScore']:.6f}, "
              f"qualifying MAE {historical['qual']['all']['mae']:.6f}, race MAE {historical['race']['all']['mae']:.6f}, "
              f"transfers {entry['transfers']['loss']:.6f}, overall p90 movement {entry['diagnostics']['stability']['overall']['p90']:.3f}, "
              f"stability ratio {entry['stabilityRatio']:.3f}, rules passed {sum(entry['adoptionRules'].values())}/6")
    for name in list(histories)[1:]:
        comparison = report[f"{name} versus {reference}"]
        print(f"{name} versus {reference}: " + ", ".join(
            f"{channel} {cell['logScoreDifference']:+.5f} [{cell['seasonInterval95'][0]:+.5f}, {cell['seasonInterval95'][1]:+.5f}]"
            for channel, cell in comparison.items()))
    return report


def decode(vector):
    parameters = {"driver_correlation": MAXIMUM_CORRELATION * expit(vector[0]),
                  "car_correlation": MAXIMUM_CORRELATION * expit(vector[1]),
                  "noise": [float(np.exp(vector[2])), float(np.exp(vector[3]))],
                  "driver_multiplier": float(np.exp(vector[4])), "car_multiplier": float(np.exp(vector[5]))}
    return parameters, {"driver": float(np.exp(vector[6])), "car": float(np.exp(vector[7]))}


def correlation_transform(value):
    return logit(value / MAXIMUM_CORRELATION)


TRANSFORMS = [correlation_transform, correlation_transform] + [np.log] * 6


def encode(parameters, deviation):
    natural = [parameters["driver_correlation"], parameters["car_correlation"], *parameters["noise"],
               parameters["driver_multiplier"], parameters["car_multiplier"], deviation["driver"], deviation["car"]]
    return np.array([transform(value) for transform, value in zip(TRANSFORMS, natural)])


def bounds_for(fitted, start, limits, transforms):
    """Search bounds in transformed units; a setting that is not fitted is held at its starting value."""
    return [(transform(low), transform(high)) if index in fitted else (start[index], start[index])
            for index, ((low, high), transform) in enumerate(zip(limits, transforms))]


def objective(vector):
    try:
        return training_score(TRAINING["weekends"], InitialDeviationModel(*decode(vector)))
    except (np.linalg.LinAlgError, ArithmeticError):
        return FAILURE_SCORE


def describe(vector):
    parameters, deviation = decode(vector)
    values = [parameters["driver_correlation"], parameters["car_correlation"], *parameters["noise"],
              parameters["driver_multiplier"], parameters["car_multiplier"], deviation["driver"], deviation["car"]]
    return ", ".join(f"{name} {value:.4g}" for name, value in zip(SETTING_NAMES, values))


def reproduce():
    """Confirm that this code reproduces every training trial recorded by the unified study."""
    weekends = [weekend for weekend in load_data()["weekends"] if weekend["year"] <= 2007]
    trials = json.loads((REPOSITORY / "research/unified-ratings/parameters.json").read_text())["trials"]
    for trial in trials:
        score = training_score(weekends, InitialDeviationModel(trial["parameters"], PUBLISHED_DEVIATION), None)
        print(f"recorded {trial['trainingScore']:.9f}  reproduced {score:.9f}  difference {score - trial['trainingScore']:+.1e}", flush=True)
        if abs(score - trial["trainingScore"]) > 1e-9:
            raise ValueError("The training score is not reproduced")


def fit(variant):
    fingerprint = write_training_evidence()
    start = encode(PUBLISHED, PUBLISHED_DEVIATION)
    result, path, at_limit = minimise(objective, start, bounds_for(VARIANTS[variant], start, LIMITS, TRANSFORMS), describe)
    parameters, deviation = decode(result.x)
    output = {"variant": variant, "fitted": [SETTING_NAMES[index] for index in VARIANTS[variant]], "dataFingerprint": fingerprint,
              "trainingThrough": 2007, "evidence": EVIDENCE, "publishedScore": path[0]["score"], "fittedScore": float(result.fun),
              "parameters": parameters, "initialDeviation": deviation,
              "settingsAtSearchLimit": [SETTING_NAMES[index] for index in at_limit],
              "converged": bool(result.success), "message": str(result.message), "iterations": int(result.nit), "path": path}
    (DIRECTORY / f"fit-{variant}.json").write_text(json.dumps(output, indent=1))
    print(f"published {path[0]['score']:.7f} -> fitted {result.fun:.7f}; {result.message}")
    print(describe(result.x), "| at a search limit:", output["settingsAtSearchLimit"] or "none")


def evaluate(variant):
    from model import run_history

    data = load_data()
    fitted = json.loads((DIRECTORY / f"fit-{variant}.json").read_text())
    if fitted["dataFingerprint"] != data["fingerprint"]:
        raise ValueError("The fit used different data; refit")
    published = full_history(data["weekends"], InitialDeviationModel(PUBLISHED, PUBLISHED_DEVIATION))
    check = run_history(data["weekends"][:60], PUBLISHED, EVIDENCE)["history"]
    if any(a["predictions"] != b["predictions"] for a, b in zip(published, check)):
        raise ValueError("The configurable model does not reproduce the published model")
    candidate = full_history(data["weekends"], InitialDeviationModel(fitted["parameters"], fitted["initialDeviation"]))
    report = adoption_report(data, {"published settings": published, "fitted settings": candidate})
    report["settings"] = {"published": {**PUBLISHED, "initialDeviation": PUBLISHED_DEVIATION},
                          "fitted": {**fitted["parameters"], "initialDeviation": fitted["initialDeviation"]}}
    (DIRECTORY / f"evaluation-{variant}.json").write_text(json.dumps(report, indent=1, allow_nan=False))


if __name__ == "__main__":
    {"reproduce": reproduce, "fit": fit, "evaluate": evaluate}[sys.argv[1]](*sys.argv[2:])
