"""Create conservative adult research labels from documented NHANES biomarkers.

Thresholds are operational population-research definitions, not individual
diagnostic cutoffs. Source links and units are recorded with each label config.
"""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "Datasets" / "deficiency_training" / "raw"
OUT = ROOT / "Datasets" / "deficiency_training" / "labeled"
BASE_FEATURES = ["RIDAGEYR", "RIAGENDR", "BMXBMI"]
SUPPLEMENT_FEATURES = ["SUPP_USE", "SUPP_IRON", "SUPP_VITC", "SUPP_VITD", "SUPP_B12", "SUPP_FOLATE_DFE", "SUPP_ZINC"]


def feature_sets(one_day: list[str], two_day: list[str], supplements: list[str] | None = None) -> dict[str, list[str]]:
    """Expose the same meaningful intake fields at train and inference time."""
    result = {
        "one_day": BASE_FEATURES + one_day,
        "two_day_average": BASE_FEATURES + two_day,
    }
    if supplements:
        result["two_day_plus_supplements"] = result["two_day_average"] + supplements
    return result

TARGETS = {
    "ferritin": {
        "files": ["ferritin_2015-2016.csv", "ferritin_2017-2018.csv"], "column": "LBXFER", "cutoff": 15.0, "units": "ng/mL",
        "crp_max": 5.0, "holdout_cycle": "2017-2018",
        "rule": "Non-pregnant adults 20+ with ferritin <15 ng/mL and hs-CRP <=5 mg/L; rows with elevated inflammation are excluded.",
        "source": "https://www.who.int/publications/i/item/9789240000124",
        "features": feature_sets(["DR1TIRON", "DR1TVC", "DR1TPROT", "DR1TZINC", "DR1TFDFE"],
                                 ["AVG2D_IRON", "AVG2D_VITC", "AVG2D_PROTEIN", "AVG2D_ZINC", "AVG2D_FDFE"],
                                 SUPPLEMENT_FEATURES),
    },
    "vitamin_d": {
        "files": ["vitamin_d_2015-2016.csv", "vitamin_d_2017-2018.csv"], "column": "LBXVIDMS", "cutoff": 30.0, "units": "nmol/L",
        "holdout_cycle": "2017-2018",
        "rule": "Non-pregnant adults 20+ with serum 25(OH)D <30 nmol/L, the National Academies/FNB risk-of-deficiency threshold summarized by NIH ODS.",
        "source": "https://ods.od.nih.gov/factsheets/VitaminD-HealthProfessional/",
        "features": feature_sets(["DR1TVD", "DR1TTFAT", "DR1TPROT", "DR1TKCAL"],
                                 ["AVG2D_VITD", "AVG2D_TFAT", "AVG2D_PROTEIN", "AVG2D_KCAL"],
                                 ["SUPP_USE", "SUPP_VITD"]),
    },
    "vitamin_c": {
        "files": ["vitamin_c_2017-2018.csv"], "column": "LBXVIC", "cutoff": 0.2, "units": "mg/dL",
        "rule": "Non-pregnant adults 20+ with serum vitamin C <0.2 mg/dL (11.4 umol/L).",
        "source": "https://www.cdc.gov/nutrition-report/media/pdfs/2026/06/Second-Nutrition-Report-2012.pdf",
        "features": feature_sets(["DR1TVC", "DR1TFIBE", "DR1TKCAL", "DR1TPROT"],
                                 ["AVG2D_VITC", "AVG2D_FIBE", "AVG2D_KCAL", "AVG2D_PROTEIN"],
                                 ["SUPP_USE", "SUPP_VITC"]),
    },
    "serum_b12": {
        "files": ["serum_b12_2003-2004.csv"], "column": "LBXB12", "cutoff": 200.0, "units": "pg/mL",
        "rule": "Non-pregnant adults 20+ with serum B12 <200 pg/mL; method-specific laboratory interpretation still applies.",
        "source": "https://ods.od.nih.gov/factsheets/VitaminB12-HealthProfessional/",
        "features": feature_sets(["DR1TVB12", "DR1TPROT", "DR1TFDFE", "DR1TIRON"],
                                 ["AVG2D_VB12", "AVG2D_PROTEIN", "AVG2D_FDFE", "AVG2D_IRON"]),
    },
    "folate": {
        "files": ["serum_folate_2017-2018.csv"], "column": "LBDFOT", "cutoff": 3.0, "units": "ng/mL",
        "rule": "Non-pregnant adults 20+ with serum total folate below 3 ng/mL, a level below the NIH ODS adequacy threshold.",
        "source": "https://ods.od.nih.gov/factsheets/folate-healthprofessional/",
        "features": feature_sets(["DR1TFDFE", "DR1TFOLA", "DR1TVB12", "DR1TPROT"],
                                 ["AVG2D_FDFE", "AVG2D_VB12", "AVG2D_PROTEIN"],
                                 ["SUPP_USE", "SUPP_FOLATE_DFE", "SUPP_B12"]),
    },
    "zinc": {
        "files": ["zinc_2015-2016.csv"], "column": "LBXSZN", "cutoff_by_gender": {"1": 74.0, "2": 70.0}, "units": "mcg/dL",
        "rule": "Non-pregnant adults 20+ with serum zinc below 74 mcg/dL for men or 70 mcg/dL for women; collection time and clinical context remain important.",
        "source": "https://ods.od.nih.gov/factsheets/Zinc-HealthProfessional/",
        "features": feature_sets(["DR1TZINC", "DR1TPROT", "DR1TIRON", "DR1TFIBE"],
                                 ["AVG2D_ZINC", "AVG2D_PROTEIN", "AVG2D_IRON", "AVG2D_FIBE"],
                                 ["SUPP_USE", "SUPP_ZINC"]),
    },
    "vitamin_a": {
        "files": ["vitamin_a_2017-2018.csv"], "column": "LBXVIA", "cutoff": 20.0, "units": "ug/dL",
        "rule": "Non-pregnant adults 20+ with serum retinol below 20 ug/dL (approximately 0.70 umol/L), a WHO population-research cutoff for subclinical vitamin A deficiency.",
        "source": "https://apps.who.int/nutrition/landscape/help.aspx?helpid=415&menu=0",
        "features": feature_sets(["DR1TVARA", "DR1TRET", "DR1TTFAT", "DR1TPROT"],
                                 ["AVG2D_VARA", "AVG2D_RET", "AVG2D_TFAT", "AVG2D_PROTEIN"]),
    },
}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    rulebook = {}
    for nutrient, rule in TARGETS.items():
        frames = [pd.read_csv(RAW / filename) for filename in rule["files"]]
        frame = pd.concat(frames, ignore_index=True)
        target, age = rule["column"], "RIDAGEYR"
        feature_sets = {
            name: [col for col in columns if col in frame.columns]
            for name, columns in rule["features"].items()
        }
        feature_sets = {name: columns for name, columns in feature_sets.items() if len(columns) >= len(BASE_FEATURES) + 2}
        present_features = list(dict.fromkeys(column for columns in feature_sets.values() for column in columns))
        required = present_features + [target, age]
        if nutrient == "ferritin":
            required.append("LBXHSCRP")
        missing = [col for col in required if col not in frame.columns]
        if missing:
            print(f"SKIP {nutrient}: missing columns {missing}; rerun prepare_nhanes.py")
            continue
        keep = frame[age].ge(20) & frame[target].notna()
        if "RIDEXPRG" in frame.columns:
            keep &= frame["RIDEXPRG"].ne(1)
        if nutrient == "ferritin":
            keep &= frame["LBXHSCRP"].le(rule["crp_max"])
        selected = frame.loc[keep, present_features + [target, "NHANES_CYCLE"]].copy()
        if "cutoff_by_gender" in rule:
            cutoffs = selected["RIAGENDR"].map({float(key): value for key, value in rule["cutoff_by_gender"].items()})
            selected = selected.loc[cutoffs.notna()].copy()
            selected["deficiency"] = selected[target].lt(cutoffs.loc[selected.index]).astype(int)
        else:
            selected["deficiency"] = selected[target].lt(rule["cutoff"]).astype(int)
        selected = selected[present_features + ["NHANES_CYCLE", "deficiency"]]
        destination = OUT / f"{nutrient}.csv"
        selected.to_csv(destination, index=False)
        cases = int(selected["deficiency"].sum())
        controls = int(len(selected) - cases)
        rulebook[nutrient] = {"approved_label_rule": rule["rule"], "label_source": rule["source"],
            "feature_sets": feature_sets,
            "features": feature_sets["one_day"], "dataset": ";".join(rule["files"]), "target_marker": target,
            "holdout_cycle": rule.get("holdout_cycle"),
            "target_unit": rule["units"], "cutoff": rule.get("cutoff"), "cutoff_by_gender": rule.get("cutoff_by_gender"),
            "lab_input": nutrient, "lab_unit": rule["units"], "lab_cutoff": rule.get("cutoff"),
            "n_rows": int(len(selected)), "positive_cases": cases, "negative_cases": controls,
            "bayesian_update_enabled": False,
            "notes": "Biomarker-defined labels are the supervised target, so this same lab result is not independently re-used as Bayesian evidence. NHANES supplement totals are 30-day mean daily amounts; confirmed non-users are set to zero, while unknown/refused and unreported amounts remain missing."}
        cycle_summary = selected["NHANES_CYCLE"].value_counts().to_dict()
        print(f"{nutrient}: {len(selected):,} eligible, positive={cases:,}, negative={controls:,}; cycles={cycle_summary}; saved {destination.name}")
    (ROOT / "Datasets" / "deficiency_training" / "target_rules.json").write_text(json.dumps(rulebook, indent=2), encoding="utf-8")
    print("Wrote reviewed operational label rules. Review them with a qualified nutrition/clinical mentor before presentation as clinical cutoffs.")


if __name__ == "__main__":
    main()
