"""Evaluate a candidate lab update on an observed, independent cohort."""
import argparse
import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import brier_score_loss, log_loss

if __package__:
    from .ml_engine import MODEL_DIR, _manifest, _reviewed_bayes_evidence, matches_evidence_cutoff, update_probability
else:
    from ml_engine import MODEL_DIR, _manifest, _reviewed_bayes_evidence, matches_evidence_cutoff, update_probability


def evaluate(nutrient: str, candidate: dict, holdout: pd.DataFrame) -> dict:
    config = _manifest()["models"][nutrient]
    if config["status"] != "trained" or not config.get("calibrated"):
        raise ValueError("The prior must be a trained, calibrated screening model.")
    artifact = MODEL_DIR / config["artifact"]
    if candidate.get("independent_validation_reviewed"):
        raise ValueError("Start with an unreviewed candidate.")
    if candidate.get("likelihood_ratio_source") in (None, "", candidate.get("validation_source")):
        raise ValueError("Document a distinct source for the candidate likelihood ratios.")
    evaluated = {
        **candidate,
        "prior_artifact_sha256": hashlib.sha256(artifact.read_bytes()).hexdigest(),
    }
    specification = _reviewed_bayes_evidence(
        {**config, "bayesian_evidence": {**evaluated, "independent_validation_reviewed": True}},
        artifact,
    )
    if specification is None:
        raise ValueError("Check the marker, units, provenance and likelihood ratios.")
    features = config["features"]
    required = {"participant_key", "deficiency", "evidence_value", *features}
    if required - set(holdout):
        raise ValueError(f"Missing holdout columns: {sorted(required - set(holdout))}.")
    keys = holdout["participant_key"].str.strip()
    if keys.isna().any() or keys.eq("").any() or keys.duplicated().any() or keys.str.startswith("synthetic-demo:").any():
        raise ValueError("Use unique, observed participant keys.")
    rows = holdout[[*features, "deficiency", "evidence_value"]].apply(pd.to_numeric, errors="raise")
    if not rows["deficiency"].isin([0, 1]).all() or not rows["evidence_value"].ge(0).all():
        raise ValueError("Each row needs a measured binary outcome and a nonnegative lab value.")
    for name in features:
        values = rows[name]
        if np.isinf(values).any() or (not name.startswith("SUPP_") and values.isna().any()):
            raise ValueError(f"Missing or nonfinite prior feature: {name}.")
        if name in config.get("input_ranges", {}):
            low, high = config["input_ranges"][name]
            if not values.dropna().between(low, high).all():
                raise ValueError(f"Prior feature outside model coverage: {name}.")
    positive = matches_evidence_cutoff(rows["evidence_value"], specification["cutoff"],
                                       specification["positive_direction"])
    required_counts = pd.crosstab(rows["deficiency"], positive)
    if required_counts.shape != (2, 2) or required_counts.to_numpy().min() < 20:
        raise ValueError("The holdout needs at least 20 rows for each outcome and evidence combination.")
    low, high = specification.get("evidence_value_range", (0.0, np.inf))
    if not np.isfinite(rows["evidence_value"]).all() or not rows["evidence_value"].between(low, high).all():
        raise ValueError("The evidence values must be finite and within the documented range.")
    outcome = rows["deficiency"].astype(int)
    prior = joblib.load(artifact).predict_proba(rows[features])[:, 1]
    ratios = np.where(positive, specification["conditional_lr_positive"], specification["conditional_lr_negative"])
    posterior = update_probability(prior, ratios)
    metrics = {name: {"brier": float(brier_score_loss(outcome, score)), "log_loss": float(log_loss(outcome, score))}
               for name, score in (("prior", prior), ("posterior", posterior))}
    passed = all(metrics["posterior"][metric] < metrics["prior"][metric] for metric in ("brier", "log_loss"))
    return {"status": "ready_for_review" if passed else "below_validation_gate", "rows": len(rows),
            "metrics": metrics, "bayesian_evidence": {**evaluated, "independent_validation_reviewed": False}}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nutrient", required=True)
    parser.add_argument("--candidate", type=Path, required=True)
    parser.add_argument("--holdout", type=Path, required=True)
    args = parser.parse_args()
    candidate = json.loads(args.candidate.read_text(encoding="utf-8"))
    holdout = pd.read_csv(args.holdout, dtype={"participant_key": "string"})
    print(json.dumps(evaluate(args.nutrient, candidate, holdout), indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
