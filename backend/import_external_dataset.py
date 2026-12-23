"""Prepare an external observed CSV dataset for single-nutrient or multi-label training.

Supports any non-NHANES public dataset (e.g. Kaggle, Mendeley, Figshare, clinical cohorts)
without hardcoding NHANES column names.

Examples:
  # 1) Single-nutrient dataset -> Datasets/deficiency_training/labeled/<nutrient>.csv
  python backend/import_external_dataset.py single `
    --csv path/to/b12_data.csv --nutrient serum_b12 --target-col deficiency `
    --rule "Adults with serum B12 <200 pg/mL" --source "https://..." `
    --features age gender bmi b12_intake mcv hemoglobin

  # 2) Multi-label dataset -> development.csv, holdout.csv, schema.json for train_multilabel.py
  python backend/import_external_dataset.py multilabel `
    --csv path/to/cohort.csv --out Datasets/external_multilabel `
    --source "Public clinical cohort" --holdout-source "Held-out split of public clinical cohort"
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import pandas as pd
from sklearn.model_selection import train_test_split

ROOT = Path(__file__).resolve().parent.parent
LABELED_DIR = ROOT / "Datasets" / "deficiency_training" / "labeled"
RULES_PATH = ROOT / "Datasets" / "deficiency_training" / "target_rules.json"


def prepare_single(args: argparse.Namespace) -> None:
    frame = pd.read_csv(args.csv)
    missing = [col for col in [*args.features, args.target_col] if col not in frame.columns]
    if missing:
        raise ValueError(f"Missing columns in {args.csv}: {missing}")
    subset = frame[[*args.features, args.target_col]].rename(columns={args.target_col: "deficiency"}).copy()
    subset["deficiency"] = pd.to_numeric(subset["deficiency"], errors="coerce")
    subset = subset.dropna(subset=["deficiency"])
    subset["deficiency"] = subset["deficiency"].astype(int)
    if not set(subset["deficiency"].unique()).issubset({0, 1}):
        raise ValueError("Target column must contain binary 0/1 deficiency labels.")

    LABELED_DIR.mkdir(parents=True, exist_ok=True)
    out_csv = LABELED_DIR / f"{args.nutrient}.csv"
    subset.to_csv(out_csv, index=False)

    rules = json.loads(RULES_PATH.read_text(encoding="utf-8")) if RULES_PATH.is_file() else {}
    rules[args.nutrient] = {
        "approved_label_rule": args.rule,
        "label_source": args.source,
        "feature_sets": {"external": list(args.features)},
        "features": list(args.features),
        "dataset": out_csv.name,
        "target_marker": args.target_col,
        "holdout_cycle": None,
        "target_unit": args.unit,
        "cutoff": args.cutoff,
        "cutoff_by_gender": None,
        "lab_input": args.nutrient,
        "lab_unit": args.unit,
        "lab_cutoff": args.cutoff,
        "n_rows": int(len(subset)),
        "positive_cases": int(subset["deficiency"].sum()),
        "negative_cases": int((subset["deficiency"] == 0).sum()),
        "bayesian_update_enabled": False,
        "notes": f"Imported from external dataset {Path(args.csv).name}.",
    }
    RULES_PATH.write_text(json.dumps(rules, indent=2), encoding="utf-8")
    print(f"Saved {out_csv} ({len(subset)} rows, positives={int(subset['deficiency'].sum())}) and updated {RULES_PATH}")


def prepare_multilabel(args: argparse.Namespace) -> None:
    frame = pd.read_csv(args.csv)
    if "participant_key" not in frame.columns:
        frame.insert(0, "participant_key", [f"ext-{i}" for i in range(len(frame))])
    predictors = [col for col in frame.columns if col.startswith(("diet_", "symptom_", "lab_", "profile_"))]
    labels = [col for col in frame.columns if col.startswith("label_")]
    if len(labels) < 10:
        raise ValueError(f"Expected at least 10 label_* columns, found {len(labels)}: {labels}")
    for prefix in ("diet_", "symptom_", "lab_"):
        if not any(col.startswith(prefix) for col in predictors):
            raise ValueError(f"Missing predictors with prefix {prefix}")

    dev, hold = train_test_split(frame, test_size=args.holdout_fraction, random_state=42)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    dev_path = out_dir / "development.csv"
    hold_path = out_dir / "holdout.csv"
    dev.to_csv(dev_path, index=False)
    hold.to_csv(hold_path, index=False)

    schema = {
        "data_origin": "observed",
        "development_source": args.source,
        "holdout_source": args.holdout_source,
        "cohort_definition": args.cohort_definition,
        "predictors": predictors,
        "labels": {
            label: {
                "rule": f"Observed binary deficiency outcome for {label.removeprefix('label_')}",
                "reference": args.source,
                "target_biomarker": label.removeprefix("label_"),
                "target_aliases": [],
            }
            for label in labels
        },
    }
    schema_path = out_dir / "schema.json"
    schema_path.write_text(json.dumps(schema, indent=2), encoding="utf-8")
    print(f"Prepared {dev_path}, {hold_path}, and {schema_path} ({len(predictors)} predictors, {len(labels)} labels).")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="mode", required=True)

    s = sub.add_parser("single", help="Import one external CSV into labeled/<nutrient>.csv")
    s.add_argument("--csv", required=True)
    s.add_argument("--nutrient", required=True)
    s.add_argument("--target-col", required=True)
    s.add_argument("--rule", required=True)
    s.add_argument("--source", required=True)
    s.add_argument("--unit", default="")
    s.add_argument("--cutoff", type=float, default=None)
    s.add_argument("--features", nargs="+", required=True)

    m = sub.add_parser("multilabel", help="Split an external multi-label CSV for train_multilabel.py")
    m.add_argument("--csv", required=True)
    m.add_argument("--out", required=True)
    m.add_argument("--source", required=True)
    m.add_argument("--holdout-source", required=True)
    m.add_argument("--cohort-definition", default="Observed external participant cohort")
    m.add_argument("--holdout-fraction", type=float, default=0.25)

    args = parser.parse_args()
    if args.mode == "single":
        prepare_single(args)
    else:
        prepare_multilabel(args)


if __name__ == "__main__":
    main()
