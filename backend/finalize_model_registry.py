"""Rebuild the inference registry from independently evaluated model outputs.

The trainer writes each model's evaluation file as it finishes. Keeping this
small finalizer separate means a completed model result is not lost if a later,
more expensive candidate model stops during training.
"""
from __future__ import annotations

import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT / "Datasets" / "deficiency_models"
RULES_PATH = ROOT / "Datasets" / "deficiency_training" / "target_rules.json"


def main() -> None:
    rules = json.loads(RULES_PATH.read_text(encoding="utf-8"))
    manifest: dict[str, object] = {"version": 2, "models": {}, "planned_targets": list(rules)}
    models: dict[str, object] = manifest["models"]  # type: ignore[assignment]

    for nutrient, config in rules.items():
        evaluation_path = MODEL_DIR / f"{nutrient}_evaluation.json"
        artifact = f"{nutrient}.joblib"
        if not evaluation_path.is_file():
            status = "insufficient_class_count" if int(config.get("positive_cases", 0)) < 20 else "training_not_completed"
            models[nutrient] = {"status": status, "artifact": artifact}
            continue

        evaluation = json.loads(evaluation_path.read_text(encoding="utf-8"))
        selected_features = evaluation["features"]
        shipped_audit = evaluation.get("shipped_artifact_audit") or {}
        models[nutrient] = {
            "status": evaluation["deployment_status"],
            "artifact": artifact,
            "features": selected_features,
            "background": f"{nutrient}_background.csv",
            "dataset": evaluation["dataset"],
            "target_definition": evaluation["target_definition"],
            "label_source": evaluation["label_source"],
            "feature_set": evaluation["selected_feature_set"],
            "metrics": shipped_audit.get("metrics", evaluation["test_metrics_calibrated"]),
            "input_ranges": evaluation.get("input_ranges", {}),
            "lab_input": config.get("lab_input"),
            "lab_unit": config.get("lab_unit"),
            "lab_cutoff": config.get("lab_cutoff"),
            "classification_threshold": evaluation["screening_threshold_selected_on_validation"],
            "threshold_policy": evaluation["threshold_policy"],
            "evaluation_strategy": evaluation["evaluation_strategy"],
            "test_cycle": evaluation["test_cycle"],
            "calibrated": evaluation["calibrated"],
        }
        if shipped_audit:
            models[nutrient]["shipped_artifact_audit"] = {
                key: value for key, value in shipped_audit.items() if key != "metrics"
            }

    destination = MODEL_DIR / "manifest.json"
    destination.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    deployed = [name for name, item in models.items() if item["status"] == "trained"]
    print(f"Saved registry: {destination}; deployed={', '.join(deployed) or 'none'}")


if __name__ == "__main__":
    main()
