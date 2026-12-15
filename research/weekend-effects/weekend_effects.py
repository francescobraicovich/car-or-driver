"""One-weekend driver and car effects in the unified model.

A car's strength at a weekend is its persistent strength plus a deviation that lasts that weekend only; the same
holds for drivers. The deviations enter the weekend's Laplace update as additional states, independent of everything
else, and are discarded after it. The protocol is protocol.md; usage and results are in README.md.
"""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "joint-settings-fit"))
import joint_settings_fit as settings  # noqa: E402

DIRECTORY = Path(__file__).resolve().parent
EFFECT_NAMES = ("driver effect deviation", "car effect deviation")
EFFECT_START = {"driver": 10.0, "car": 10.0}
LIMITS = settings.LIMITS + [(0.5, 100), (0.5, 100)]
TRANSFORMS = settings.TRANSFORMS + [np.log, np.log]
VARIANTS = {
    # Fitted settings by position in settings.SETTING_NAMES + EFFECT_NAMES; the others stay at their starting values.
    "effects": (8, 9),
    "effects-and-drift": (4, 5, 8, 9),
    "effects-and-observation-settings": (0, 1, 2, 3, 8, 9),
    "effects-and-all-settings": tuple(range(10)),
}


class WeekendEffectModel(settings.InitialDeviationModel):
    """The production model with a one-weekend effect for every driver and car of the weekend, in each channel."""

    EFFECT = {"driver": "driver weekend effect", "car": "car weekend effect"}

    def __init__(self, parameters, deviation, effect_deviation):
        super().__init__(parameters, deviation)
        self.effect_deviation = effect_deviation
        self.persistent_states = 0

    def remove_weekend_effects(self):
        for key in [key for key in self.indices if key[0] in self.EFFECT.values()]:
            del self.indices[key]
        self.mean = self.mean[:self.persistent_states]
        self.covariance = self.covariance[:self.persistent_states, :self.persistent_states]

    def begin(self, weekend):
        self.remove_weekend_effects()
        super().begin(weekend)
        self.persistent_states = len(self.mean)
        for kind in ("driver", "car"):
            block = (self.effect_deviation[kind] / settings.POINTS) ** 2 * settings.correlation(self.parameters[f"{kind}_correlation"])
            identities = list(dict.fromkeys(str(row[kind]) for row in weekend["entries"]))
            start = len(self.mean)
            self.mean = np.pad(self.mean, (0, 3 * len(identities)))
            self.covariance = np.pad(self.covariance, ((0, 3 * len(identities)), (0, 3 * len(identities))))
            for offset, identity in enumerate(identities):
                position = start + 3 * offset
                self.indices[(self.EFFECT[kind], identity)] = position
                self.covariance[position:position + 3, position:position + 3] = block

    def design(self, rows):
        matrix = super().design(rows)
        for i, row in enumerate(rows):
            for kind, identity, sign in (("driver", row["a"], 1), ("driver", row["b"], -1),
                                         ("car", row["ca"], 1), ("car", row["cb"], -1)):
                matrix[i, self.indices[(self.EFFECT[kind], str(identity))] + row["channel"]] += sign
        return matrix

    def update(self, rows, offset=None):
        super().update(rows, offset)
        self.remove_weekend_effects()


def decode(vector):
    parameters, deviation = settings.decode(vector[:8])
    return parameters, deviation, {"driver": float(np.exp(vector[8])), "car": float(np.exp(vector[9]))}


def objective(vector):
    try:
        return settings.training_score(settings.TRAINING["weekends"], WeekendEffectModel(*decode(vector)))
    except (np.linalg.LinAlgError, ArithmeticError):
        return settings.FAILURE_SCORE


def describe(vector):
    effects = decode(vector)[2]
    return f"{settings.describe(vector[:8])}, driver effect deviation {effects['driver']:.4g}, car effect deviation {effects['car']:.4g}"


def check():
    """Negligible effects reproduce the published model, and car effects cancel between teammates."""
    weekends = [weekend for weekend in settings.load_data()["weekends"] if weekend["year"] <= 2007]
    published = settings.training_score(weekends, settings.InitialDeviationModel(settings.PUBLISHED, settings.PUBLISHED_DEVIATION))
    negligible = settings.training_score(
        weekends, WeekendEffectModel(settings.PUBLISHED, settings.PUBLISHED_DEVIATION, {"driver": 1e-3, "car": 1e-3}))
    print(f"published {published:.10f}, negligible effects {negligible:.10f}, difference {negligible - published:+.1e}")
    if abs(negligible - published) > 1e-6:
        raise ValueError("Negligible weekend effects do not reproduce the published model")
    model = WeekendEffectModel(settings.PUBLISHED, settings.PUBLISHED_DEVIATION, EFFECT_START)
    weekend = weekends[-1]
    model.begin(weekend)
    rows = weekend["refinements"][settings.EVIDENCE]
    matrix = model.design(rows)
    for row, coefficients in zip(rows, matrix):
        channel = row["channel"]
        car = [coefficients[model.indices[(model.EFFECT["car"], str(row[side]))] + channel] for side in ("ca", "cb")]
        driver = [coefficients[model.indices[(model.EFFECT["driver"], str(row[side]))] + channel] for side in ("a", "b")]
        if driver != [1, -1] or car != ([0, 0] if row["ca"] == row["cb"] else [1, -1]):
            raise ValueError(f"Unexpected weekend-effect coefficients: {row}")
    states = len(model.mean)
    model.update(rows)
    if len(model.mean) != model.persistent_states or len(model.mean) >= states:
        raise ValueError("Weekend effects were carried beyond their weekend")
    teammates = sum(row["ca"] == row["cb"] for row in rows)
    print(f"design checked on {len(rows)} comparisons ({teammates} between teammates); effects removed after the update")


def fit(variant):
    fingerprint = settings.write_training_evidence()
    start = np.concatenate([settings.encode(settings.PUBLISHED, settings.PUBLISHED_DEVIATION),
                            np.log([EFFECT_START["driver"], EFFECT_START["car"]])])
    result, path, at_limit = settings.minimise(objective, start, settings.bounds_for(VARIANTS[variant], start, LIMITS, TRANSFORMS), describe)
    parameters, deviation, effects = decode(result.x)
    names = settings.SETTING_NAMES + EFFECT_NAMES
    output = {"variant": variant, "fitted": [names[index] for index in VARIANTS[variant]], "dataFingerprint": fingerprint,
              "trainingThrough": 2007, "evidence": settings.EVIDENCE, "startScore": path[0]["score"], "fittedScore": float(result.fun),
              "parameters": parameters, "initialDeviation": deviation, "effectDeviation": effects,
              "settingsAtSearchLimit": [names[index] for index in at_limit],
              "converged": bool(result.success), "message": str(result.message), "iterations": int(result.nit), "path": path}
    (DIRECTORY / f"fit-{variant}.json").write_text(json.dumps(output, indent=1))
    print(f"start {path[0]['score']:.7f} -> fitted {result.fun:.7f}; {result.message}")
    print(describe(result.x), "| at a search limit:", output["settingsAtSearchLimit"] or "none")


def evaluate(variant):
    data = settings.load_data()
    fitted = json.loads((DIRECTORY / f"fit-{variant}.json").read_text())
    if fitted["dataFingerprint"] != data["fingerprint"]:
        raise ValueError("The fit used different data; refit")
    published = settings.full_history(data["weekends"], settings.InitialDeviationModel(settings.PUBLISHED, settings.PUBLISHED_DEVIATION))
    candidate = settings.full_history(
        data["weekends"], WeekendEffectModel(fitted["parameters"], fitted["initialDeviation"], fitted["effectDeviation"]))
    report = settings.adoption_report(data, {"published settings": published, "weekend effects": candidate})
    report["settings"] = {"published": {**settings.PUBLISHED, "initialDeviation": settings.PUBLISHED_DEVIATION},
                          "fitted": {**fitted["parameters"], "initialDeviation": fitted["initialDeviation"],
                                     "effectDeviation": fitted["effectDeviation"]}}
    if variant == "effects-and-observation-settings":
        # Not declared in protocol.md: separates the gain of the effects from that of the refitted observation settings.
        import evaluate as exam

        without = json.loads((DIRECTORY.parent / "joint-settings-fit/fit-observation-settings.json").read_text())
        reference = settings.full_history(data["weekends"], settings.InitialDeviationModel(without["parameters"], without["initialDeviation"]))
        comparison = exam.paired_intervals(exam.evaluate(exam.table(data, reference))[1], exam.evaluate(exam.table(data, candidate))[1])
        report["weekend effects versus observation settings without effects"] = comparison
        print("weekend effects versus observation settings without effects: " + ", ".join(
            f"{channel} {cell['logScoreDifference']:+.5f} [{cell['seasonInterval95'][0]:+.5f}, {cell['seasonInterval95'][1]:+.5f}]"
            for channel, cell in comparison.items()))
    (DIRECTORY / f"evaluation-{variant}.json").write_text(json.dumps(report, indent=1, allow_nan=False))


if __name__ == "__main__":
    {"check": check, "fit": fit, "evaluate": evaluate}[sys.argv[1]](*sys.argv[2:])
