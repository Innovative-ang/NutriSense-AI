"""Evaluate an independent Vitamin D Bayesian update on public NHANES data."""
from pathlib import Path
import argparse
import json
import hashlib

import joblib
import numpy as np
import pandas as pd
from scipy.optimize import brentq
from scipy.special import expit, logit
from sklearn.model_selection import StratifiedKFold
from sklearn.metrics import brier_score_loss, log_loss

MODEL_DIR = Path(__file__).resolve().parents[1] / "Datasets" / "deficiency_models"
CONFIG = json.loads((MODEL_DIR / "manifest.json").read_text())["models"]["vitamin_d"]
ARTIFACT = MODEL_DIR / CONFIG["artifact"]
COLUMNS = CONFIG["features"]
COMPONENTS = {
    "DEMO": ["RIDAGEYR", "RIAGENDR", "RIDEXPRG"],
    "BMX": ["BMXBMI"],
    "DR1TOT": ["DR1DRSTZ", "DR1TVD", "DR1TTFAT", "DR1TPROT", "DR1TKCAL"],
    "DR2TOT": ["DR2DRSTZ", "DR2TVD", "DR2TTFAT", "DR2TPROT", "DR2TKCAL"],
    "VID": ["LBXVIDMS"],
    "COT": ["LBXCOT"],
    "DSQTOT": ["DSD010", "DSQTVD"],
}


def read_cycle(folder, suffix, model):
    frames = []
    for name, columns in COMPONENTS.items():
        frame = pd.read_sas(folder / f"{name}_{suffix}.xpt", format="xport", encoding="ascii")
        frames.append(frame.set_index("SEQN")[columns])
    data = pd.concat(frames, axis=1, join="inner")
    data = data.loc[(data.RIDAGEYR >= 20) & ~data.RIDEXPRG.eq(1)
                    & data.DR1DRSTZ.eq(1) & data.DR2DRSTZ.eq(1)].copy()
    for dest, source in {"AVG2D_VITD": "VD", "AVG2D_TFAT": "TFAT",
                         "AVG2D_PROTEIN": "PROT", "AVG2D_KCAL": "KCAL"}.items():
        data[dest] = (data[f"DR1T{source}"] + data[f"DR2T{source}"]) / 2
    data["SUPP_USE"] = data.DSD010.map({1: 1.0, 2: 0.0})
    data["SUPP_VITD"] = data.DSQTVD.where(data.DSD010.eq(1), np.nan).mask(data.DSD010.eq(2), 0.0)
    for name, (low, high) in CONFIG["input_ranges"].items():
        valid = data[name].between(low, high)
        if name.startswith("SUPP_"):
            valid |= data[name].isna()
        data = data.loc[valid]
    data = data.dropna(subset=["LBXVIDMS", "LBXCOT"])
    data["outcome"] = data.LBXVIDMS.lt(CONFIG["lab_cutoff"]).astype(int)
    data["marker"] = data.LBXCOT
    data["prior"] = model.predict_proba(data[COLUMNS])[:, 1]
    without_supplements = data[COLUMNS].assign(SUPP_USE=np.nan, SUPP_VITD=np.nan)
    data["imputed_prior"] = model.predict_proba(without_supplements)[:, 1]
    return data


def fit_ratios(rows, cutoff):
    outcomes = rows.outcome.to_numpy()
    positive = rows.marker.ge(cutoff).to_numpy()
    prior_logits = logit(rows.prior.clip(1e-8, 1 - 1e-8).to_numpy())
    log_ratios = {}
    for group in [False, True]:
        y = outcomes[positive == group]
        logits = prior_logits[positive == group]
        if min(y.sum(), len(y) - y.sum()) < 20:
            return None
        shift = brentq(lambda shift: (expit(logits + shift) - y).sum(), -15, 15)
        log_ratios[group] = shift
    if not log_ratios[False] < 0 < log_ratios[True]:
        return None
    return np.exp([log_ratios[False], log_ratios[True]])


def adjust(prior, positive, ratios):
    ratio = np.where(positive, ratios[1], ratios[0])
    return prior * ratio / (1 - prior + prior * ratio)


def compare(outcome, prior, posterior):
    return {kind: {"brier": brier_score_loss(outcome, values), "log_loss": log_loss(outcome, values)}
            for kind, values in [("prior", prior), ("posterior", posterior)]}


def improved_in_development(development, cutoff):
    folds = list(StratifiedKFold(4, shuffle=True, random_state=42).split(development, development.outcome))
    post = np.full(len(development), np.nan)
    for train, test in folds:
        test_rows = development.iloc[test]
        ratios = fit_ratios(development.iloc[train], cutoff)
        if ratios is None:
            return False
        post[test] = adjust(test_rows.prior, test_rows.marker.ge(cutoff), ratios)
    metrics = compare(development.outcome, development.prior, post)
    return all(metrics["posterior"][key] < metrics["prior"][key] for key in ("brier", "log_loss"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    model = joblib.load(ARTIFACT)
    development = read_cycle(args.data, "H", model)
    validation = read_cycle(args.data, "L", model)
    # Pre-specified exposure split from published NHANES research (PMID 36202982).
    # This is a model evidence split, not a vitamin D lab reference range.
    cutoff = 3.0
    if not improved_in_development(development, cutoff):
        raise ValueError("Cotinine did not improve both metrics on development folds.")
    ratios = fit_ratios(development, cutoff)
    validation_results = {}
    counts = pd.crosstab(validation.outcome, validation.marker.ge(cutoff))
    for feature in ("prior", "imputed_prior"):
        validation_results[feature] = compare(
            validation.outcome, validation[feature], adjust(validation[feature], validation.marker.ge(cutoff), ratios))
    passed = counts.shape == (2, 2) and counts.to_numpy().min() >= 20 and all(
        values["posterior"][key] < values["prior"][key]
        for values in validation_results.values() for key in ("brier", "log_loss"))
    report = {
        "passed": bool(passed), "development_n": len(development), "holdout_n": len(validation),
        "holdout_outcome_by_evidence": counts.to_numpy().tolist(), "holdout_metrics": validation_results,
        "evidence": {
            "marker": "serum_cotinine", "marker_aliases": ["Serum cotinine", "Cotinine (serum)", "Cotinine, serum"],
            "display_name": "Serum cotinine",
            "unit": "ng/mL", "cutoff": cutoff, "positive_direction": "at_or_above",
            "evidence_value_range": [0.0, float(development.marker.max())],
            "conditional_lr_negative": ratios[0], "conditional_lr_positive": ratios[1],
            "prior_artifact_sha256": hashlib.sha256(ARTIFACT.read_bytes()).hexdigest(),
            "likelihood_ratio_source": "CDC NHANES 2013–2014 (VID_H, COT_H, DEMO_H, BMX_H, DR1TOT_H, DR2TOT_H, DSQTOT_H)",
            "validation_source": "CDC NHANES 2021–2023 (VID_L, COT_L, DEMO_L, BMX_L, DR1TOT_L, DR2TOT_L, DSQTOT_L)",
            "validation_cohort": "Nonpregnant adults ages 20–80 with in-range prior inputs, two reliable recalls and matched serum measurements",
            "validation_data_origin": "observed",
        },
        "input_sha256": {f"{name}_{suffix}.xpt": hashlib.sha256((args.data / f"{name}_{suffix}.xpt").read_bytes()).hexdigest()
                         for name in COMPONENTS for suffix in ("H", "L")},
    }
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False), encoding="utf-8")
    print(json.dumps({key: value for key, value in report.items() if key != "input_sha256"}, indent=2))


if __name__ == "__main__":
    main()
