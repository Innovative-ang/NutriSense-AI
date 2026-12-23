"""Experimental, dataset-scoped deficiency model inference helpers.

Models are trained from participant-level biomarker labels. Diet/symptom inputs
alone are not interpreted as a measured deficiency or as a clinical diagnosis.
"""
from __future__ import annotations

from functools import lru_cache
import hashlib
import json
import math
import os
import re
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT / "Datasets" / "deficiency_models"
MANIFEST_PATH = MODEL_DIR / "manifest.json"


def explain_probability(model: Any, row: pd.DataFrame, background: pd.DataFrame) -> dict[str, Any]:
    """Explain a fitted binary model against its development reference rows."""
    try:
        import shap

        columns = list(row.columns)
        reference = background[columns].sample(n=min(20, len(background)), random_state=42)
        explainer = shap.Explainer(
            lambda matrix: model.predict_proba(pd.DataFrame(matrix, columns=columns))[:, 1],
            reference, algorithm="permutation", seed=42,
        )
        output = explainer(row, max_evals=max(2 * len(columns) + 1, 30), silent=True)
        values = np.asarray(output.values).reshape(-1)
        order = np.argsort(np.abs(values))[::-1][:5]
        factors = []
        for i in order:
            if not (np.isfinite(values[i]) and abs(values[i]) >= 0.00001):
                continue
            raw_val = row.iloc[0, i]
            is_imputed = bool(pd.isna(raw_val))
            factors.append({
                "feature": columns[i],
                "contribution": round(float(values[i]), 5),
                "input_value": None if is_imputed else round(float(raw_val), 3),
                "imputed": is_imputed,
            })
        return {"top_factors": factors, "explanation_method": "SHAP association (not causal)"}
    except Exception:
        return {"top_factors": [], "explanation_method": "unavailable"}


def _explain_score(model: Any, row: pd.DataFrame, background_path: Path) -> dict[str, Any]:
    try:
        background = pd.read_csv(background_path, usecols=list(row.columns))
    except (OSError, ValueError):
        return {"top_factors": [], "explanation_method": "unavailable"}
    return explain_probability(model, row, background)


def _confidence(held_out: Any) -> dict[str, Any]:
    return {
        "level": "research_only",
        "basis": "Evaluated on held-out participants. Individual prediction confidence is unavailable.",
        "held_out_metrics": held_out,
    }


def _iron_configuration() -> tuple[dict, dict, Path]:
    folder = MODEL_DIR / "iron_cbc"
    manifest = json.loads((folder / "iron_research_manifest.json").read_text(encoding="utf-8"))
    entry = manifest["models"]["profile_diet_cbc"]
    results = entry["held_out_results"]
    if (
        entry["artifact"] != "iron_profile_diet_cbc.joblib"
        or not (folder / entry["artifact"]).is_file()
        or {item["test_cycle"] for item in results} != {"2017-2018", "2021-2023"}
        or not all(item["passes_research_gate"] for item in results)
    ):
        raise RuntimeError("Iron research model is unavailable.")
    return manifest, entry, folder


def predict_iron_from_cbc(features: dict[str, float]) -> dict[str, Any]:
    """Score the gated Iron/Ferritin research model with its exact training columns."""
    _, entry, folder = _iron_configuration()
    results = entry["held_out_results"]
    columns = entry["features"]
    model = joblib.load(folder / entry["artifact"])
    row = pd.DataFrame([[features[column] for column in columns]], columns=columns)
    score = float(model.predict_proba(row)[0, 1])
    threshold = float(entry["threshold"])
    return {
        "status": "experimental_risk_estimate",
        "nutrient": "ferritin",
        "display_name": "Low ferritin",
        "risk_score": score,
        "pre_test_probability": score,
        "probability_basis": "calibrated model estimate",
        "confidence": _confidence(results),
        "bayesian_update": {"status": "no_validated_independent_evidence"},
        **_explain_score(model, row, folder / "iron_background.csv"),
        "screening_threshold": threshold,
        "screen_positive_at_validation_threshold": score >= threshold,
    }


def _manifest() -> dict[str, Any]:
    if not MANIFEST_PATH.exists():
        return {"models": {}}
    return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))


def list_models() -> dict[str, Any]:
    """Return only models whose artifacts are present, plus planned targets."""
    manifest = _manifest()
    active = []
    for key, item in manifest.get("models", {}).items():
        artifact = MODEL_DIR / item.get("artifact", "")
        if item.get("status") == "trained" and artifact.is_file():
            active.append({"nutrient": key, "status": "trained", "metrics": item.get("metrics", {}),
                           "features": item.get("features", []), "target_definition": item.get("target_definition"),
                           "classification_threshold": item.get("classification_threshold"),
                           "dataset": item.get("dataset")})
    try:
        iron_manifest, iron, _ = _iron_configuration()
        separate = [{"nutrient": "ferritin", "status": "trained", "endpoint": "/api/ml/iron-cbc-predict",
                     "features": iron["features"], "target_definition": iron_manifest["target"],
                     "eligible_cohort": iron_manifest["cohort"], "metrics": iron["held_out_results"],
                     "classification_threshold": iron["threshold"]}]
    except (OSError, ValueError, KeyError, RuntimeError):
        separate = []
    bayesian = []
    for model in active:
        config = manifest["models"][model["nutrient"]]
        if _reviewed_bayes_evidence(config, MODEL_DIR / config["artifact"]):
            bayesian.append(model["nutrient"])
    return {"status": "experimental", "trained_models": active, "separate_models": separate,
            "planned_targets": manifest.get("planned_targets", []),
            "model_statuses": {key: item.get("status") for key, item in manifest.get("models", {}).items()},
            "capabilities": {
                "multilabel": multilabel_status(),
                "bayesian_update": {"active_for": bayesian},
                "explainability": ["SHAP"],
                "individual_confidence_available": False,
            },
            "note": "Scores are research screening estimates. See lab findings for measured results."}


def _normalize_marker(name: Any) -> str:
    return re.sub(r"[^a-z0-9]", "", str(name or "").strip().casefold().removeprefix("lab_"))


def _reviewed_bayes_evidence(config: dict[str, Any], artifact: Path) -> dict[str, Any] | None:
    """Check provenance and independent evidence tied to this exact prior artifact."""
    specification = config.get("bayesian_evidence") or {}
    marker = specification.get("marker")
    aliases = specification.get("marker_aliases", [])
    if not isinstance(aliases, list) or any(not isinstance(alias, str) for alias in aliases):
        return None
    markers = {_normalize_marker(name) for name in [marker, *aliases]}
    excluded = {_normalize_marker(name) for name in
                [config.get("lab_input"), *config["features"], *config.get("lab_input_aliases", [])]}
    try:
        cutoff = float(specification["cutoff"])
        lr_positive = float(specification["conditional_lr_positive"])
        lr_negative = float(specification["conditional_lr_negative"])
    except (KeyError, TypeError, ValueError):
        return None
    fingerprint = specification.get("prior_artifact_sha256")
    if not (
        marker and "" not in markers and not markers & excluded and specification.get("unit")
        and specification.get("validation_source") and specification.get("validation_cohort")
        and specification.get("validation_data_origin") == "observed"
        and specification.get("independent_validation_reviewed") is True
        and specification.get("positive_direction") in {"below", "above", "at_or_above"}
        and all(math.isfinite(value) for value in (cutoff, lr_positive, lr_negative))
        and lr_positive > 1.0 and 0.0 < lr_negative < 1.0
        and isinstance(fingerprint, str) and re.fullmatch(r"[a-f0-9]{64}", fingerprint)
    ):
        return None
    try:
        if hashlib.sha256(artifact.read_bytes()).hexdigest() != fingerprint:
            return None
    except OSError:
        return None
    return {**specification, "cutoff": cutoff, "conditional_lr_positive": lr_positive,
            "conditional_lr_negative": lr_negative}


def matches_evidence_cutoff(value, cutoff: float, direction: str):
    if direction == "below":
        return value < cutoff
    if direction == "at_or_above":
        return value >= cutoff
    return value > cutoff


def update_probability(prior: float, likelihood_ratio: float) -> float:
    return prior * likelihood_ratio / (1 - prior + prior * likelihood_ratio)


def _validated_bayes_update(
    prior: float, config: dict[str, Any], labs: dict[str, Any], artifact: Path
) -> tuple[float, dict[str, Any]]:
    """Apply one reviewed conditional likelihood ratio in either direction."""
    specification = _reviewed_bayes_evidence(config, artifact)
    if specification is None:
        return prior, {"status": "no_validated_independent_evidence"}
    marker = specification["marker"]
    unit = specification["unit"]
    cutoff = specification["cutoff"]
    evidence = labs.get(marker)
    if evidence is None:
        return prior, {"status": "evidence_missing", "marker": marker}
    try:
        measured = float(evidence["value"])
    except (KeyError, ValueError, TypeError):
        return prior, {"status": "invalid_evidence", "marker": marker}
    low, high = specification.get("evidence_value_range", (0.0, math.inf))
    reported_unit = re.sub(r"\s+", "", str(evidence.get("unit") or "").casefold())
    expected_unit = re.sub(r"\s+", "", str(unit).casefold())
    if not math.isfinite(measured) or not low <= measured <= high or reported_unit != expected_unit:
        return prior, {"status": "invalid_evidence", "marker": marker}
    positive = matches_evidence_cutoff(measured, cutoff, specification["positive_direction"])
    ratio = specification["conditional_lr_positive" if positive else "conditional_lr_negative"]
    posterior = update_probability(prior, ratio)
    return posterior, {
        "status": "applied", "marker": marker, "validation_source": specification["validation_source"],
        "validation_cohort": specification["validation_cohort"],
        "display_name": specification.get("display_name", marker),
        "value": measured, "unit": unit,
        "prior": round(prior, 4), "posterior": round(posterior, 4),
    }
def _select_reported_lab(rows: list[dict[str, Any]], marker: str | None, aliases: list[str]) -> dict[str, Any] | None:
    names = {_normalize_marker(name) for name in [marker, *aliases]} - {""}
    matches = [row for row in rows if _normalize_marker(row.get("marker")) in names]
    return matches[0] if len(matches) == 1 else None


def predict(payload: dict[str, Any], *, saved_report: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    manifest = _manifest()
    results = []
    requested_labs = payload.get("blood_tests", {}) or {}
    features = payload.get("features", {}) or {}
    for nutrient, config in manifest.get("models", {}).items():
        artifact_path = MODEL_DIR / config.get("artifact", "")
        if config.get("status") != "trained" or not artifact_path.is_file():
            continue
        columns = config["features"]
        optional_supplement_features = [column for column in columns if column.startswith("SUPP_")]
        missing = [column for column in columns
                   if column not in optional_supplement_features and (column not in features or features[column] is None)]
        if missing:
            results.append({"nutrient": nutrient, "status": "needs_inputs", "missing_features": missing})
            continue
        missing_supplements = [column for column in optional_supplement_features
                               if column not in features or features[column] is None]
        row_values = {column: (np.nan if column in missing_supplements else float(features[column]))
                      for column in columns}
        ranges = config.get("input_ranges", {})
        invalid = []
        for column, value in row_values.items():
            if column in missing_supplements:
                continue
            limits = ranges.get(column)
            outside = limits is not None and not limits[0] <= value <= limits[1]
            invalid_category = column in {"RIAGENDR", "SUPP_USE"} and value not in (
                {"RIAGENDR": (1, 2), "SUPP_USE": (0, 1)}[column]
            )
            if not math.isfinite(value) or outside or invalid_category:
                invalid.append({"feature": column, "range": limits})
        if invalid:
            results.append({"nutrient": nutrient, "status": "invalid_inputs", "invalid_features": invalid})
            continue
        model = joblib.load(artifact_path)
        row = pd.DataFrame([row_values], columns=columns)
        prior = float(model.predict_proba(row)[0, 1])
        lab_name = config.get("lab_input")
        lab = _select_reported_lab(saved_report or [], lab_name, config.get("lab_input_aliases", []))
        lab_source = "saved_report"
        if lab is None:
            lab = requested_labs.get(lab_name)
            lab_source = "request_context"
        candidate = config.get("bayesian_evidence") or {}
        marker = candidate.get("marker")
        aliases = candidate.get("marker_aliases", [])
        evidence = {}
        if marker and isinstance(aliases, list):
            evidence_row = _select_reported_lab(saved_report or [], marker, aliases)
            if evidence_row:
                evidence[marker] = evidence_row
        posterior, bayesian_update = _validated_bayes_update(prior, config, evidence, artifact_path)
        lab_info = {"marker": lab_name, "status": "reported_lab_context", "source": lab_source,
                    "value": lab.get("value"), "unit": lab.get("unit")} if lab else None
        explanation = _explain_score(model, row, MODEL_DIR / config.get("background", ""))
        display_names = {"ferritin": "Ferritin-defined iron deficiency", "vitamin_d": "Vitamin D deficiency",
                         "serum_b12": "Serum vitamin B12 deficiency", "vitamin_c": "Vitamin C deficiency",
                         "folate": "Folate deficiency", "zinc": "Zinc deficiency", "vitamin_a": "Vitamin A deficiency"}
        results.append({"nutrient": nutrient, "display_name": display_names.get(nutrient, nutrient.replace("_", " ").title()),
                        "status": "experimental_risk_estimate",
                        "risk_score": round(posterior, 4), "pre_test_probability": round(prior, 4),
                        "screening_threshold": config.get("classification_threshold"),
                        "screen_positive_at_validation_threshold": (prior >= float(config["classification_threshold"])) if config.get("classification_threshold") is not None else None,
                        "probability_basis": "calibrated validation estimate" if config.get("calibrated") else "uncalibrated model score",
                        "blood_test_update": lab_info, "bayesian_update": bayesian_update,
                        "confidence": _confidence(config.get("metrics", {})), **explanation,
                        "supplement_features_missing": missing_supplements,
                        "metrics": config.get("metrics", {}), "dataset": config.get("dataset"),
                        "target_definition": config.get("target_definition")})
    return {"status": "experimental", "results": results,
            "note": "A risk score is not a blood result or diagnosis. Symptoms are not scored unless a trained dataset includes matching symptom labels."}


@lru_cache(maxsize=1)
def _load_multilabel(directory: str, pinned_hash: str) -> tuple[dict, dict]:
    """Read a locally reviewed, developer-pinned bundle. Requests cannot select artifacts."""
    if not re.fullmatch(r"[a-f0-9]{64}", pinned_hash):
        raise ValueError("Set the reviewed artifact SHA-256.")
    folder = Path(directory)
    evaluation = json.loads((folder / "evaluation.json").read_text(encoding="utf-8"))
    artifact = (folder / "multilabel_research.joblib").read_bytes()
    if hashlib.sha256(artifact).hexdigest() != pinned_hash or evaluation.get("artifact_sha256") != pinned_hash:
        raise ValueError("The reviewed artifact hash does not match.")
    schema = evaluation["schema"]
    reports = evaluation["labels"]
    if (evaluation["status"] != "research_gate_passed" or schema["data_origin"] != "observed"
            or len(reports) < 10 or set(reports) != set(schema["labels"])
            or any(report["passes_gate"] is not True for report in reports.values())):
        raise ValueError("The artifact must pass the observed holdout checks for at least ten outcomes.")
    from io import BytesIO

    bundle = joblib.load(BytesIO(artifact))
    features = bundle["features"]
    if (bundle["data_origin"] != "observed" or bundle["status"] != "research_only"
            or features != schema["predictors"] or set(bundle["labels"]) != set(reports)
            or any(set(bundle[key]) != set(reports) for key in ("models", "thresholds", "backgrounds"))):
        raise ValueError("The bundle does not match the evaluation.")
    for label, report in reports.items():
        ranges = report["input_ranges"]
        threshold = float(report["threshold"])
        if (set(ranges) != set(features) or not 0 <= threshold <= 1
                or float(bundle["thresholds"][label]) != threshold
                or any(not math.isfinite(low) or not math.isfinite(high) or low > high
                       for low, high in ranges.values())):
            raise ValueError("Invalid evaluated feature ranges or thresholds.")
    return bundle, evaluation


def _configured_multilabel() -> tuple[dict, dict]:
    directory = os.getenv("NUTRISENSE_MULTILABEL_DIR", "")
    pinned_hash = os.getenv("NUTRISENSE_MULTILABEL_SHA256", "")
    if not directory or not pinned_hash:
        raise RuntimeError("Multilabel screening is unavailable until an observed cohort passes validation.")
    try:
        return _load_multilabel(directory, pinned_hash)
    except Exception as exc:
        raise RuntimeError("The configured multilabel bundle could not be loaded or verified.") from exc


def multilabel_status() -> dict[str, Any]:
    try:
        bundle, evaluation = _configured_multilabel()
    except RuntimeError as exc:
        return {"status": "not_deployed", "reason": str(exc)}
    schema = evaluation["schema"]
    return {
        "status": "research_screening_available",
        "endpoint": "/api/ml/multilabel-predict",
        "features": bundle["features"],
        "labels": bundle["labels"],
        "cohort_definition": schema["cohort_definition"],
        "feature_definitions": schema.get("feature_definitions", {}),
    }


def predict_multilabel(features: dict[str, float | None]) -> dict[str, Any]:
    bundle, evaluation = _configured_multilabel()
    columns = bundle["features"]
    unknown = sorted(set(features) - set(columns))
    missing = [key for key in columns if features.get(key) is None]
    if unknown or missing:
        raise ValueError(f"Check predictor names and supply all values. Unknown: {unknown}. Missing: {missing}.")
    if any(not math.isfinite(features[key]) for key in columns):
        raise ValueError("Feature values must be finite numbers.")
    row = pd.DataFrame([[features[key] for key in columns]], columns=columns)
    results = []
    for label in bundle["labels"]:
        report = evaluation["labels"][label]
        invalid = [key for key, (low, high) in report["input_ranges"].items()
                   if not low <= features[key] <= high]
        if invalid:
            results.append({"nutrient": label.removeprefix("label_"), "status": "invalid_inputs",
                            "invalid_features": invalid})
            continue
        model = bundle["models"][label]
        score = float(model.predict_proba(row)[0, 1])
        threshold = bundle["thresholds"][label]
        definition = evaluation["schema"]["labels"][label]
        results.append({
            "nutrient": label.removeprefix("label_"),
            "status": "experimental_risk_estimate",
            "risk_score": round(score, 4),
            "probability_basis": "uncalibrated model score",
            "screening_threshold": threshold,
            "screen_positive_at_validation_threshold": score >= threshold,
            "target_definition": definition["rule"],
            "target_reference": definition["reference"],
            "confidence": _confidence(report),
            **explain_probability(model, row, bundle["backgrounds"][label]),
        })
    return {"status": "research_screening", "results": results}


ADEQUACY_TARGETS: dict[str, dict[str, Any]] = {
    "vitamin_d": {"label": "Vitamin D", "unit": "µg", "symptoms": ["Bone pain", "Muscle weakness", "Muscle cramps"]},
    "vitamin_c": {"label": "Vitamin C", "unit": "mg", "symptoms": ["Bleeding gums", "Slow wound healing", "Mouth ulcers"]},
    "iron": {"label": "Iron", "unit": "mg", "symptoms": ["Fatigue or low energy", "Pale skin", "Hair fall", "Brittle nails"]},
    "vitamin_b12": {"label": "Vitamin B12", "unit": "µg", "symptoms": ["Fatigue or low energy", "Tingling or numbness", "Brain fog", "Mouth ulcers"]},
    "folate": {"label": "Folate", "unit": "µg DFE", "symptoms": ["Fatigue or low energy", "Mouth ulcers", "Brain fog"]},
    "zinc": {"label": "Zinc", "unit": "mg", "symptoms": ["Hair fall", "Slow wound healing", "Dry skin"]},
    "vitamin_a": {"label": "Vitamin A", "unit": "µg RAE", "symptoms": ["Night vision changes", "Dry skin"]},
    "vitamin_e": {"label": "Vitamin E", "unit": "mg", "symptoms": ["Muscle weakness", "Tingling or numbness"]},
    "calcium": {"label": "Calcium", "unit": "mg", "symptoms": ["Muscle cramps", "Tingling or numbness", "Bone pain"]},
    "magnesium": {"label": "Magnesium", "unit": "mg", "symptoms": ["Muscle cramps", "Tingling or numbness", "Fatigue or low energy"]},
}


def rda_target_for(nutrient: str, age: int | None, gender: str | None) -> float | None:
    """Return conservative adult daily reference targets (NIH ODS / ICMR-NIN aligned)."""
    g = str(gender or "").strip().lower()
    is_male = g == "male"
    is_female = g == "female"
    a = int(age) if isinstance(age, (int, float)) and age > 0 else 28
    if nutrient == "vitamin_d":
        return 20.0 if a > 70 else 15.0
    if nutrient == "vitamin_c":
        return 90.0 if is_male else 75.0
    if nutrient == "iron":
        return 18.0 if (is_female and a <= 50) else 8.0
    if nutrient == "vitamin_b12":
        return 2.4
    if nutrient == "folate":
        return 400.0
    if nutrient == "zinc":
        return 11.0 if is_male else 8.0
    if nutrient == "vitamin_a":
        return 900.0 if is_male else 700.0
    if nutrient == "vitamin_e":
        return 15.0
    if nutrient == "calcium":
        return 1200.0 if (a > 70 or (is_female and a > 50)) else 1000.0
    if nutrient == "magnesium":
        if is_male:
            return 420.0 if a >= 31 else 400.0
        return 320.0 if a >= 31 else 310.0
    return None


def _classify_lab_finding(lab: dict[str, Any] | None) -> str:
    """Classify a saved lab against its printed report range when both bounds/units parse cleanly."""
    if not lab:
        return "missing"
    try:
        value = float(str(lab.get("value") or "").strip().replace(",", "."))
    except ValueError:
        return "needs_review"
    if not math.isfinite(value) or value < 0:
        return "needs_review"
    ref = str(lab.get("reference_range") or "").strip()
    interval = re.match(r"^(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)", ref)
    if interval:
        low = float(interval.group(1).replace(",", "."))
        high = float(interval.group(2).replace(",", "."))
        if low < high:
            if value < low:
                return "below_range"
            if value > high:
                return "above_range"
            return "within_range"
    limit = re.match(r"^(<=|>=|<|>|≤|≥)\s*(\d+(?:[.,]\d+)?)", ref)
    if limit:
        op, bound = limit.group(1), float(limit.group(2).replace(",", "."))
        if op in {">", ">=", "≥"}:
            return "below_range" if (value <= bound if op == ">" else value < bound) else "within_range"
        return "above_range" if (value >= bound if op == "<" else value > bound) else "within_range"
    return "recorded"


def assess_dietary_deficiency_risk(
    *,
    profile: dict[str, Any] | None,
    diary_rows: list[dict[str, Any]],
    symptoms: list[str],
    labs: list[dict[str, Any]],
    days_window: int = 7,
) -> dict[str, Any]:
    """Compute transparent dietary adequacy + symptom screening across 10 micronutrients.

    This supplements the gated ML biomarker classifiers without fabricating ML probabilities.
    """
    age = (profile or {}).get("age")
    gender = (profile or {}).get("gender")
    diet = str((profile or {}).get("diet") or "").strip().lower()
    symptom_set = set(symptoms or [])
    labs_by_key: dict[str, dict[str, Any]] = {}
    aliases = {
        "vitamin d": "vitamin_d", "25 oh vitamin d": "vitamin_d",
        "vitamin c": "vitamin_c", "ascorbic acid": "vitamin_c",
        "ferritin": "iron", "serum iron": "iron", "iron": "iron",
        "vitamin b12": "vitamin_b12", "serum b12": "vitamin_b12", "cobalamin": "vitamin_b12",
        "folate": "folate", "rbc folate": "folate", "serum folate": "folate",
        "zinc": "zinc", "vitamin a": "vitamin_a", "retinol": "vitamin_a",
        "vitamin e": "vitamin_e", "calcium": "calcium", "magnesium": "magnesium",
    }
    for row in labs:
        normalized = re.sub(r"[^a-z0-9]+", " ", str(row.get("marker") or "").lower()).strip()
        key = aliases.get(normalized)
        if key and key not in labs_by_key:
            labs_by_key[key] = row

    # Group diary entries by entry_date so multi-meal days sum before averaging across recorded days.
    by_day: dict[str, list[dict[str, Any]]] = {}
    for row in diary_rows:
        day = str(row.get("entry_date") or "")
        if day:
            by_day.setdefault(day, []).append(row)

    results = []
    for key, meta in ADEQUACY_TARGETS.items():
        target = rda_target_for(key, age, gender)
        day_totals = []
        partial_days = 0
        for day_entries in by_day.values():
            recorded_vals = []
            missing_any = False
            for entry in day_entries:
                rec = entry.get("recorded_nutrients")
                val = entry.get(key)
                is_recorded = (key in rec) if isinstance(rec, list) else (val is not None and float(val) > 0)
                if not is_recorded or val is None:
                    missing_any = True
                    continue
                recorded_vals.append(float(val))
            if recorded_vals:
                day_totals.append(sum(recorded_vals))
                if missing_any:
                    partial_days += 1

        days_recorded = len(day_totals)
        avg_intake = round(sum(day_totals) / days_recorded, 2) if days_recorded else None
        matched_symptoms = [s for s in meta["symptoms"] if s in symptom_set]
        lab = labs_by_key.get(key)
        lab_status = _classify_lab_finding(lab)
        factors: list[dict[str, Any]] = []

        if avg_intake is None and not matched_symptoms and not lab:
            results.append({
                "nutrient": key,
                "display_name": meta["label"],
                "status": "needs_inputs",
                "evidence_basis": "dietary_intake_and_symptoms",
                "risk_score": None,
                "risk_level": "unknown",
                "unit": meta["unit"],
                "rda_target": target,
                "intake_avg": None,
                "days_recorded": 0,
                "partial_days": 0,
                "matched_symptoms": [],
                "lab_context": None,
                "top_factors": [],
            })
            continue

        score = 0.05
        if avg_intake is not None and target and target > 0:
            ratio = avg_intake / target
            gap = max(0.0, 1.0 - ratio)
            if gap > 0:
                delta = 0.65 * gap
                score += delta
            else:
                delta = -0.03
                score = max(0.02, score + delta)
            pct = round(ratio * 100)
            partial_note = f" ({partial_days} partial day{'s' if partial_days != 1 else ''})" if partial_days else ""
            factors.append({
                "feature": f"7d_avg_{key}",
                "label": f"{days_recorded}-day average intake ({avg_intake} {meta['unit']}){partial_note} is {pct}% of {target:g} {meta['unit']} target",
                "contribution": round(delta, 4),
            })
        if matched_symptoms:
            sym_boost = min(0.25, 0.12 * len(matched_symptoms))
            score += sym_boost
            factors.append({
                "feature": "symptoms",
                "label": f"Matched symptoms: {', '.join(matched_symptoms)}",
                "contribution": round(sym_boost, 4),
            })
        if key == "vitamin_b12" and diet in {"vegan", "vegetarian"} and (avg_intake is None or (target and avg_intake < target)):
            score += 0.10
            factors.append({
                "feature": "diet_pattern",
                "label": f"{diet.title()} diet typically provides limited vitamin B12 without fortified foods",
                "contribution": 0.10,
            })

        lab_context = {
            "marker": lab.get("marker"), "value": lab.get("value"),
            "unit": lab.get("unit"), "reference_range": lab.get("reference_range"),
            "result_date": lab.get("result_date"), "status": lab_status,
        } if lab else None
        if lab_context:
            if lab_status == "below_range":
                lab_delta = max(0.0, 0.80 - score)
                score = max(score, 0.80)
                factors.insert(0, {
                    "feature": "measured_lab",
                    "label": f"Saved lab below report range: {lab_context['marker']} {lab_context['value']} {lab_context['unit'] or ''}".strip(),
                    "contribution": round(lab_delta, 4),
                })
            elif lab_status == "within_range":
                capped = min(score, 0.28)
                lab_delta = capped - score
                score = capped
                factors.insert(0, {
                    "feature": "measured_lab",
                    "label": f"Saved lab within report range: {lab_context['marker']} {lab_context['value']} {lab_context['unit'] or ''}".strip(),
                    "contribution": round(lab_delta, 4),
                })
            else:
                factors.insert(0, {
                    "feature": "measured_lab",
                    "label": f"Saved lab result: {lab_context['marker']} {lab_context['value']} {lab_context['unit'] or ''}".strip(),
                    "contribution": 0.0,
                })

        score = round(min(0.95, max(0.02, score)), 4)
        risk_level = "high" if score >= 0.60 else "moderate" if score >= 0.30 else "low"

        results.append({
            "nutrient": key,
            "display_name": meta["label"],
            "status": "dietary_adequacy_estimate",
            "evidence_basis": "measured_lab_context" if lab_context else "dietary_intake_and_symptoms",
            "risk_score": score,
            "risk_level": risk_level,
            "screen_positive": risk_level in {"moderate", "high"},
            "unit": meta["unit"],
            "rda_target": target,
            "intake_avg": avg_intake,
            "intake_ratio": round(avg_intake / target, 3) if (avg_intake is not None and target) else None,
            "days_recorded": days_recorded,
            "partial_days": partial_days,
            "days_window": days_window,
            "matched_symptoms": matched_symptoms,
            "lab_context": lab_context,
            "top_factors": factors[:5],
        })
    return {
        "status": "dietary_adequacy_screening",
        "results": results,
        "note": "Dietary adequacy and symptom screening estimates intake gaps against adult reference targets; they are not calibrated blood-biomarker probabilities or clinical diagnoses.",
    }
