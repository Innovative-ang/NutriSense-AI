"""Research trainer for ten or more nutrient outcomes with partially observed lab labels."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import warnings
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

if __package__:
    from .ml_engine import explain_probability
else:
    from ml_engine import explain_probability


def normalize_marker(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", str(name).lower().removeprefix("lab_"))


def validate_schema(schema: dict) -> tuple[list[str], list[str]]:
    features = schema["predictors"]
    definitions = schema["labels"]
    labels = list(definitions)
    if len(labels) < 10 or any(not key.startswith("label_") for key in labels):
        raise ValueError("Supply at least ten reviewed label_ columns.")
    prefixes = ("diet_", "symptom_", "lab_", "profile_")
    if len(set(features)) != len(features) or not all(key.startswith(prefixes) for key in features):
        raise ValueError("Predictors must have unique diet_, symptom_, lab_, or profile_ names.")
    if not all(any(key.startswith(prefix) for key in features) for prefix in prefixes[:3]):
        raise ValueError("Supply documented diet, symptom and independent lab predictors.")

    targets, excluded = set(), set()
    for label, definition in definitions.items():
        if not all(definition.get(key) for key in ("rule", "reference", "target_biomarker")):
            raise ValueError(f"{label} needs a rule, reference and target biomarker.")
        marker = normalize_marker(definition["target_biomarker"])
        if not marker or marker in targets:
            raise ValueError("Each outcome must use a distinct measured target biomarker.")
        targets.add(marker)
        aliases = definition.get("target_aliases", [])
        if not isinstance(aliases, list) or any(not isinstance(alias, str) or not normalize_marker(alias) for alias in aliases):
            raise ValueError(f"{label}: target_aliases must be a list of biomarker names.")
        excluded.update({marker, *(normalize_marker(alias) for alias in aliases)})
    leaks = [name for name in features if name.startswith("lab_") and normalize_marker(name) in excluded]
    if leaks:
        raise ValueError(f"Measured target biomarkers cannot also be predictors: {', '.join(leaks)}.")
    for key in ("development_source", "holdout_source", "cohort_definition"):
        if not isinstance(schema.get(key), str) or not schema[key].strip():
            raise ValueError(f"Document {key} in the cohort schema.")
    if schema["development_source"].strip() == schema["holdout_source"].strip():
        raise ValueError("Describe a distinct development source and independent holdout.")
    if schema.get("data_origin") != "observed":
        raise ValueError("Research training requires observed participant data. Use --synthetic-demo for generated records.")
    return features, labels


def read_cohort(path: Path, features: list[str], labels: list[str]) -> pd.DataFrame:
    frame = pd.read_csv(path, dtype={"participant_key": "string"})
    required = {"participant_key", *features, *labels}
    if required - set(frame):
        raise ValueError(f"{path.name} is missing {sorted(required - set(frame))}")
    keys = frame["participant_key"].str.strip()
    if keys.isna().any() or keys.eq("").any() or keys.duplicated().any():
        raise ValueError(f"{path.name} must have one row per distinct participant.")
    if keys.str.startswith("synthetic-demo:").any():
        raise ValueError(f"{path.name} contains generated demo records.")
    frame["participant_key"] = keys
    for name in features:
        frame[name] = pd.to_numeric(frame[name], errors="raise")
        if np.isinf(frame[name].to_numpy(dtype=float)).any():
            raise ValueError(f"{path.name}: infinite values in {name}")
    for name in labels:
        frame[name] = pd.to_numeric(frame[name], errors="raise")
        if not frame[name].dropna().isin([0, 1]).all():
            raise ValueError(f"{path.name}: {name} must be 0, 1, or blank when unmeasured.")
    return frame


def label_counts(frame: pd.DataFrame, label: str) -> dict[str, int]:
    values = frame[label]
    return {"positive": int(values.eq(1).sum()), "negative": int(values.eq(0).sum()),
            "unmeasured": int(values.isna().sum())}


def sufficient(counts: dict[str, int], minimum: int) -> bool:
    return min(counts["positive"], counts["negative"]) >= minimum


def build_candidates() -> dict[str, object]:
    return {
        "random_forest": make_pipeline(SimpleImputer(strategy="median"), RandomForestClassifier(
            n_estimators=150, min_samples_leaf=5, random_state=42, n_jobs=2)),
        "xgboost": make_pipeline(SimpleImputer(strategy="median"), XGBClassifier(
            n_estimators=120, max_depth=3, learning_rate=0.05, eval_metric="logloss",
            random_state=42, n_jobs=2)),
        "neural_network": make_pipeline(SimpleImputer(strategy="median"), StandardScaler(),
            MLPClassifier(hidden_layer_sizes=(48, 24), max_iter=350, early_stopping=True, random_state=42)),
    }


def train(development: pd.DataFrame, holdout: pd.DataFrame, features: list[str], labels: list[str]) -> tuple[dict, dict]:
    """Select candidates on a development split. Score each outcome on measured holdout rows."""
    fit, validation = train_test_split(development, test_size=0.25, random_state=42)
    candidates = build_candidates()
    reports, models = {}, {}
    for label in labels:
        coverage = {key: label_counts(frame, label) for key, frame in
                    (("development", development), ("fit", fit), ("validation", validation), ("holdout", holdout))}
        report = reports[label] = {"counts": coverage, "passes_gate": False}
        minimums = {"development": 30, "fit": 10, "validation": 5, "holdout": 20}
        missing_splits = [key for key, minimum in minimums.items() if not sufficient(coverage[key], minimum)]
        if missing_splits:
            report.update(status="insufficient_class_count", insufficient_splits=missing_splits)
            continue
        fit_rows = fit.dropna(subset=[label])
        validation_rows = validation.dropna(subset=[label])
        holdout_rows = holdout.dropna(subset=[label])
        missing_features = fit_rows[features].columns[fit_rows[features].isna().all()].tolist()
        if missing_features:
            report.update(status="missing_training_features", missing_training_features=missing_features)
            continue

        variants = {}
        for name, template in candidates.items():
            model = clone(template).fit(fit_rows[features], fit_rows[label].astype(int))
            scores = model.predict_proba(validation_rows[features])[:, 1]
            variants[name] = (model, scores, float(average_precision_score(validation_rows[label], scores)))
        name = max(variants, key=lambda variant: variants[variant][2])
        model, validation_scores, _ = variants[name]
        positives = np.sort(validation_scores[validation_rows[label].to_numpy() == 1])[::-1]
        threshold = float(positives[int(np.ceil(0.80 * len(positives))) - 1])
        y = holdout_rows[label].astype(int).to_numpy()
        score = model.predict_proba(holdout_rows[features])[:, 1]
        flagged = score >= threshold
        auc = float(roc_auc_score(y, score))
        pr_auc = float(average_precision_score(y, score))
        sensitivity = float(flagged[y == 1].mean())
        specificity = float((~flagged[y == 0]).mean())
        prevalence = float(y.mean())
        passed = auc >= 0.60 and pr_auc >= 1.25 * prevalence and sensitivity >= 0.70 and specificity >= 0.50
        report.update(
            input_ranges={key: [float(fit_rows[key].min()), float(fit_rows[key].max())] for key in features},
            status="research_gate_passed" if passed else "below_research_gate",
            selected_model=name, validation_pr_auc={key: variant[2] for key, variant in variants.items()},
            threshold=threshold, roc_auc=auc, pr_auc=pr_auc, pr_auc_lift=pr_auc / prevalence,
            brier=float(brier_score_loss(y, score)), sensitivity=sensitivity, specificity=specificity,
            passes_gate=passed,
        )
        models[label] = model
    passed_all = all(row["passes_gate"] for row in reports.values())
    return {"status": "research_gate_passed" if passed_all else "below_research_gate",
            "labels": reports}, models


def make_demo_cohort(rows: int, seed: int, label_names: list[str], split: str) -> pd.DataFrame:
    """Generate toy variables and outcomes without encoding any clinical thresholds."""
    rng = np.random.default_rng(seed)
    latent = rng.normal(size=rows)
    frame = pd.DataFrame({
        "participant_key": [f"synthetic-demo:{split}:{i}" for i in range(rows)],
        "diet_demo_pattern": latent + rng.normal(0, 0.4, rows),
        "symptom_demo_indicator": (latent + rng.normal(0, 0.6, rows) > 0).astype(int),
        "lab_demo_supporting_value": latent + rng.normal(0, 0.35, rows),
        "profile_demo_variable": rng.normal(size=rows),
    })
    for i, label in enumerate(label_names):
        outcome = (latent + rng.normal(0, 0.5, rows) > (i - 4) * 0.09).astype(float)
        outcome[rng.random(rows) < 0.35] = np.nan
        frame[label] = outcome
    return frame


def synthetic_demo() -> dict:
    labels = [f"label_demo_{i:02}" for i in range(1, 11)]
    development = make_demo_cohort(600, 31, labels, "development")
    holdout = make_demo_cohort(300, 89, labels, "holdout")
    features = [name for name in development if name.startswith(("diet_", "symptom_", "lab_", "profile_"))]
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", category=UserWarning, module=r"sklearn\.neural_network")
        report, models = train(development, holdout, features, labels)
    label = next(iter(models), None)
    example = explain_probability(models[label], holdout[features].iloc[[0]], development[features]) if label else None
    return {"status": "synthetic_demo_completed", "data_origin": "generated_demo",
            "research_artifact_exported": False, "clinical_evidence": False,
            "demo_gate_result": report, "fictional_shap_example": example}


def write_report(path: Path, report: dict) -> None:
    path.write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--synthetic-demo", action="store_true", help="Run fictional QA. Does not export a model.")
    parser.add_argument("--development", type=Path)
    parser.add_argument("--holdout", type=Path)
    parser.add_argument("--schema", type=Path)
    parser.add_argument("--out", required=True, type=Path, help="A new output directory outside the live registry")
    args = parser.parse_args()
    registry = (Path(__file__).resolve().parent.parent / "Datasets" / "deficiency_models").resolve()
    if args.out.resolve().is_relative_to(registry):
        parser.error("Research and demo outputs must be outside the live model registry.")
    if args.out.exists():
        parser.error("--out must be a new directory.")
    if args.synthetic_demo:
        if args.development or args.holdout or args.schema:
            parser.error("--synthetic-demo generates fictional data internally.")
        report = synthetic_demo()
        args.out.mkdir(parents=True, exist_ok=False)
        write_report(args.out / "synthetic_demo_evaluation.json", report)
        print(report["status"])
        return
    if not (args.development and args.holdout and args.schema):
        parser.error("Observed research requires --development, --holdout and --schema.")
    schema = json.loads(args.schema.read_text(encoding="utf-8"))
    features, labels = validate_schema(schema)
    development = read_cohort(args.development, features, labels)
    holdout = read_cohort(args.holdout, features, labels)
    if set(development["participant_key"]) & set(holdout["participant_key"]):
        raise ValueError("Development and holdout share participant keys.")
    report, models = train(development, holdout, features, labels)
    args.out.mkdir(parents=True, exist_ok=False)
    if report["status"] == "research_gate_passed":
        artifact = args.out / "multilabel_research.joblib"
        # SHAP reference rows must come from the fitted split. train() uses this same fixed split.
        fit, _ = train_test_split(development, test_size=0.25, random_state=42)
        backgrounds = {label: fit.dropna(subset=[label])[features].sample(
            n=min(100, report["labels"][label]["counts"]["fit"]["positive"]
                  + report["labels"][label]["counts"]["fit"]["negative"]), random_state=42)
            for label in labels}
        joblib.dump({"models": models, "features": features, "labels": labels, "backgrounds": backgrounds,
                     "thresholds": {label: report["labels"][label]["threshold"] for label in labels},
                     "data_origin": "observed", "status": "research_only"}, artifact)
        report["artifact_sha256"] = hashlib.sha256(artifact.read_bytes()).hexdigest()
    write_report(args.out / "evaluation.json", {**report, "schema": schema})
    print(report["status"])


if __name__ == "__main__":
    main()

