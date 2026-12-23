"""Compare and train separate deficiency classifiers from reviewed labels.

Input: Datasets/deficiency_training/labeled/<nutrient>.csv with a binary
`deficiency` column and only pre-test features. See README_ML_ENGINE.md.
The script keeps a final holdout, selects on validation PR-AUC, reports
ROC-AUC/PR-AUC/Brier/MAE-like classification metrics, and writes joblib files.
"""
from __future__ import annotations

import json
from pathlib import Path
import warnings

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import RandomForestClassifier, HistGradientBoostingClassifier, ExtraTreesClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (average_precision_score, brier_score_loss, confusion_matrix,
                             f1_score, roc_auc_score)
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parent.parent
INPUT_DIR = ROOT / "Datasets" / "deficiency_training" / "labeled"
MODEL_DIR = ROOT / "Datasets" / "deficiency_models"
RULES_PATH = ROOT / "Datasets" / "deficiency_training" / "target_rules.json"
DEPLOYMENT_MIN_ROC_AUC = 0.60
DEPLOYMENT_MIN_PR_LIFT = 1.25
DEPLOYMENT_MIN_SPECIFICITY = 0.50


def metrics(y_true: np.ndarray, probability: np.ndarray, threshold: float = 0.5) -> dict:
    prediction = (probability >= threshold).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, prediction, labels=[0, 1]).ravel()
    return {"roc_auc": float(roc_auc_score(y_true, probability)),
            "pr_auc": float(average_precision_score(y_true, probability)),
            "brier_score": float(brier_score_loss(y_true, probability)),
            "decision_threshold": float(threshold),
            "f1_at_threshold": float(f1_score(y_true, prediction, zero_division=0)),
            "sensitivity_at_threshold": float(tp / max(1, tp + fn)),
            "specificity_at_threshold": float(tn / max(1, tn + fp)),
            "prevalence": float(np.mean(y_true)), "n": int(len(y_true))}


def best_screening_threshold(y_true: np.ndarray, probability: np.ndarray, target_sensitivity: float = 0.80) -> float:
    """Maximize specificity at the requested validation sensitivity; never use test labels."""
    candidates = np.unique(np.r_[0.0, probability, 1.0])
    feasible = []
    for threshold in candidates:
        predicted = (probability >= threshold).astype(int)
        tn, fp, fn, tp = confusion_matrix(y_true, predicted, labels=[0, 1]).ravel()
        sensitivity = tp / max(1, tp + fn)
        specificity = tn / max(1, tn + fp)
        if sensitivity >= target_sensitivity:
            feasible.append((specificity, float(threshold)))
    if feasible:
        return max(feasible)[1]
    return 0.0


def main() -> None:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    rules = json.loads(RULES_PATH.read_text(encoding="utf-8")) if RULES_PATH.exists() else {}
    planned = list(rules)
    manifest = {"version": 2, "models": {}, "planned_targets": planned}
    for nutrient in planned:
        path = INPUT_DIR / f"{nutrient}.csv"
        config = rules.get(nutrient, {})
        if not path.exists() or not config.get("approved_label_rule") or not config.get("label_source"):
            manifest["models"][nutrient] = {"status": "awaiting_reviewed_dataset", "artifact": f"{nutrient}.joblib"}
            print(f"SKIP {nutrient}: needs a reviewed target rule, source citation, and labeled CSV")
            continue
        frame = pd.read_csv(path)
        feature_sets = config.get("feature_sets", {"default": config.get("features", [])})
        feature_sets = {name: cols for name, cols in feature_sets.items() if cols}
        if not feature_sets or "deficiency" not in frame or any(name not in frame for cols in feature_sets.values() for name in cols):
            print(f"SKIP {nutrient}: CSV needs deficiency plus configured feature sets")
            manifest["models"][nutrient] = {"status": "invalid_input_schema", "artifact": f"{nutrient}.joblib"}
            continue
        all_features = list(dict.fromkeys(name for cols in feature_sets.values() for name in cols))
        has_cycle = "NHANES_CYCLE" in frame.columns
        keep_columns = all_features + (["NHANES_CYCLE"] if has_cycle else []) + ["deficiency"]
        frame = frame[keep_columns].replace([np.inf, -np.inf], np.nan).dropna(subset=["deficiency"])
        frame["deficiency"] = frame["deficiency"].astype(int)
        if set(frame["deficiency"].unique()) != {0, 1} or min(frame["deficiency"].value_counts()) < 20:
            print(f"SKIP {nutrient}: need both labels and at least 20 cases in each class")
            manifest["models"][nutrient] = {"status": "insufficient_class_count", "artifact": f"{nutrient}.joblib"}
            continue
        y = frame["deficiency"].to_numpy()
        holdout_cycle = config.get("holdout_cycle")
        if holdout_cycle and has_cycle:
            test_idx = np.flatnonzero(frame["NHANES_CYCLE"].to_numpy() == holdout_cycle)
            development_idx = np.flatnonzero(frame["NHANES_CYCLE"].to_numpy() != holdout_cycle)
            if not len(test_idx) or not len(development_idx):
                print(f"SKIP {nutrient}: configured cycle holdout {holdout_cycle} is missing or leaves no training rows")
                manifest["models"][nutrient] = {"status": "invalid_cycle_holdout", "artifact": f"{nutrient}.joblib"}
                continue
            train_idx, val_idx = train_test_split(development_idx, test_size=0.20, random_state=42,
                                                  stratify=y[development_idx])
            evaluation_strategy = "temporal_cycle_holdout"
        else:
            train_idx, hold_idx = train_test_split(np.arange(len(frame)), test_size=0.30, random_state=42, stratify=y)
            val_idx, test_idx = train_test_split(hold_idx, test_size=0.50, random_state=43, stratify=y[hold_idx])
            evaluation_strategy = "stratified_random_holdout"
        models = {
            "Logistic Regression": make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), LogisticRegression(max_iter=2000, class_weight="balanced")),
            "Random Forest": make_pipeline(SimpleImputer(strategy="median"), RandomForestClassifier(n_estimators=500, min_samples_leaf=5, class_weight="balanced_subsample", random_state=42, n_jobs=-1)),
            "Extra Trees": make_pipeline(SimpleImputer(strategy="median"), ExtraTreesClassifier(n_estimators=500, min_samples_leaf=5, class_weight="balanced", random_state=42, n_jobs=-1)),
            "Gradient Boosting": make_pipeline(SimpleImputer(strategy="median"), HistGradientBoostingClassifier(max_iter=250, l2_regularization=1.0, random_state=42)),
            "Neural Network": make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), MLPClassifier(hidden_layer_sizes=(64, 32), early_stopping=True, max_iter=500, random_state=42)),
        }
        try:
            from xgboost import XGBClassifier
            models["XGBoost"] = make_pipeline(SimpleImputer(strategy="median"), XGBClassifier(n_estimators=400, max_depth=4, learning_rate=0.04, subsample=0.85, colsample_bytree=0.85, eval_metric="logloss", random_state=42, n_jobs=-1))
        except ImportError:
            pass
        reports = []
        fitted = {}
        for feature_set_name, features in feature_sets.items():
            X = frame[features]
            X_train, X_val = X.iloc[train_idx], X.iloc[val_idx]
            y_train, y_val = y[train_idx], y[val_idx]
            for name, estimator_template in models.items():
                estimator = __import__("sklearn.base", fromlist=["clone"]).clone(estimator_template)
                try:
                    with warnings.catch_warnings():
                        warnings.simplefilter("ignore")
                        estimator.fit(X_train, y_train)
                        validation_probability = estimator.predict_proba(X_val)[:, 1]
                    reports.append({"model": name, "feature_set": feature_set_name, **metrics(y_val, validation_probability)})
                    fitted[(name, feature_set_name)] = estimator
                except Exception as error:
                    print(f"WARN {nutrient} / {name} / {feature_set_name}: {error}")
        if not reports:
            manifest["models"][nutrient] = {"status": "training_failed", "artifact": f"{nutrient}.joblib"}
            continue
        comparison = pd.DataFrame(reports).sort_values(["pr_auc", "brier_score"], ascending=[False, True])
        selected_name = str(comparison.iloc[0]["model"])
        selected_feature_set = str(comparison.iloc[0]["feature_set"])
        features = feature_sets[selected_feature_set]
        best = fitted[(selected_name, selected_feature_set)]
        X = frame[features]
        X_train, X_val, X_test = X.iloc[train_idx], X.iloc[val_idx], X.iloc[test_idx]
        y_train, y_val, y_test = y[train_idx], y[val_idx], y[test_idx]
        test_probability = best.predict_proba(X_test)[:, 1]
        test_metrics = metrics(y_test, test_probability)
        # Calibration, threshold selection, and evaluation are deliberately isolated.
        # The same fitted model is evaluated and exported with its validation threshold.
        calibrated = CalibratedClassifierCV(best, method="sigmoid", cv=5)
        calibrated.fit(X_train, y_train)
        calibrated_validation = calibrated.predict_proba(X_val)[:, 1]
        threshold = best_screening_threshold(y_val, calibrated_validation, target_sensitivity=0.80)
        calibrated_test = calibrated.predict_proba(X_test)[:, 1]
        artifact = f"{nutrient}.joblib"
        # Do not serve weak models merely because they can return a probability.
        deployment_status = "trained"
        result_auc = float(roc_auc_score(y_test, calibrated_test))
        result_pr_auc = float(average_precision_score(y_test, calibrated_test))
        pr_lift = result_pr_auc / max(float(np.mean(y_test)), 1e-9)
        test_screening_metrics = metrics(y_test, calibrated_test, threshold)
        if (result_auc < DEPLOYMENT_MIN_ROC_AUC or pr_lift < DEPLOYMENT_MIN_PR_LIFT or
                test_screening_metrics["specificity_at_threshold"] < DEPLOYMENT_MIN_SPECIFICITY):
            deployment_status = "low_skill_not_deployable"
        # NHANES SAS transport can represent zero intake as a tiny positive number.
        input_ranges = {column: [float(X_train[column].min()), float(X_train[column].max())]
                        for column in features if X_train[column].notna().any()}
        for bounds in input_ranges.values():
            if 0 < bounds[0] < 1e-12:
                bounds[0] = 0.0
        if deployment_status == "trained":
            joblib.dump(calibrated, MODEL_DIR / artifact)
        background_path = f"{nutrient}_background.csv"
        X_train.sample(n=min(100, len(X_train)), random_state=42).to_csv(MODEL_DIR / background_path, index=False)
        comparison.to_csv(MODEL_DIR / f"{nutrient}_model_comparison.csv", index=False)
        result = {"selected_model": selected_name, "selected_feature_set": selected_feature_set, "validation_comparison": reports,
                  "test_metrics_raw": test_metrics, "test_metrics_calibrated": test_screening_metrics,
                  "screening_threshold_selected_on_validation": threshold,
                  "threshold_policy": "highest threshold with >=80% sensitivity on validation; test metrics are independent evaluation",
                  "features": features, "dataset": config.get("dataset", path.name),
                  "target_definition": config["approved_label_rule"], "label_source": config["label_source"],
                  "train_rows": int(len(X_train)), "validation_rows": int(len(X_val)), "test_rows": int(len(X_test)),
                  "evaluation_strategy": evaluation_strategy, "test_cycle": holdout_cycle if evaluation_strategy == "temporal_cycle_holdout" else None,
                  "calibrated": True, "deployment_status": deployment_status, "input_ranges": input_ranges,
                  "deployment_gate": {"min_roc_auc": DEPLOYMENT_MIN_ROC_AUC, "min_pr_auc_lift": DEPLOYMENT_MIN_PR_LIFT,
                                      "min_specificity_at_screening_threshold": DEPLOYMENT_MIN_SPECIFICITY,
                                      "observed_pr_auc_lift": pr_lift,
                                      "observed_specificity_at_screening_threshold": test_screening_metrics["specificity_at_threshold"]}}
        (MODEL_DIR / f"{nutrient}_evaluation.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
        manifest["models"][nutrient] = {"status": deployment_status, "artifact": artifact, "features": features,
            "background": background_path,
            "dataset": result["dataset"], "target_definition": result["target_definition"],
            "label_source": result["label_source"], "feature_set": selected_feature_set, "metrics": result["test_metrics_calibrated"],
            "lab_input": config.get("lab_input"), "lab_unit": config.get("lab_unit"), "lab_cutoff": config.get("lab_cutoff"),
            "classification_threshold": threshold,
            "threshold_policy": result["threshold_policy"], "evaluation_strategy": evaluation_strategy,
            "test_cycle": result["test_cycle"], "calibrated": True, "input_ranges": input_ranges}
        print(f"{nutrient}: selected {selected_name}; feature_set={selected_feature_set}; status={deployment_status}; calibrated test ROC-AUC={result['test_metrics_calibrated']['roc_auc']:.3f}; PR-AUC={result['test_metrics_calibrated']['pr_auc']:.3f}; Brier={result['test_metrics_calibrated']['brier_score']:.3f}")
    (MODEL_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Saved registry: {MODEL_DIR / 'manifest.json'}")


if __name__ == "__main__":
    main()
