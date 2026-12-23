"""Download and assemble selected official NHANES participant-level files.

Run from the project root: python backend/prepare_nhanes.py
This produces nutrient-specific CSVs under Datasets/deficiency_training/raw.
It intentionally exports source biomarkers without inventing a risk label;
label thresholds must be reviewed in sources/target_rules.json before training.
"""
from __future__ import annotations

from pathlib import Path
import urllib.request

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "Datasets" / "nhanes"
OUT = ROOT / "Datasets" / "deficiency_training" / "raw"

CYCLES = {
    "2017-2018": {
        "suffix": "_J",
        "files": ["DEMO", "BMX", "DR1TOT", "DR2TOT", "FERTIN", "VID", "FOLATE", "FOLFMS", "VIC", "VITAEC", "FETIB", "TFR", "HSCRP", "DSQTOT"],
        "targets": {"ferritin": "LBXFER", "vitamin_d": "LBXVIDMS", "serum_folate": "LBDFOT",
                    "rbc_folate": "LBDRFO", "vitamin_c": "LBXVIC", "serum_iron": "LBXIRN",
                    "vitamin_a": "LBXVIA", "vitamin_e": "LBXVIE"},
    },
    "2015-2016": {
        "suffix": "_I", "files": ["DEMO", "BMX", "DR1TOT", "DR2TOT", "FERTIN", "VID", "HSCRP", "CUSEZN", "DSQTOT"],
        "targets": {"ferritin": "LBXFER", "vitamin_d": "LBXVIDMS", "zinc": "LBXSZN", "copper": "LBXSCU", "selenium": "LBXSSE"},
    },
    "2003-2004": {
        "suffix": "_C", "files": ["DEMO", "BMX", "DR1TOT", "DR2TOT", "L06NB"],
        "targets": {"serum_b12": "LBXB12", "serum_folate": "LBXFOL"},
    },
}

BASE_FEATURES = ["SEQN", "RIDAGEYR", "RIAGENDR", "RIDEXPRG", "BMXBMI", "LBXHSCRP"]
# Keep only diet values that a product can reasonably collect from a food diary.
# These are predictors, never laboratory targets.
DIETARY_FEATURES = [
    "DR1TKCAL", "DR2TKCAL", "DR1TPROT", "DR2TPROT", "DR1TFIBE", "DR2TFIBE",
    "DR1TTFAT", "DR2TTFAT", "DR1TIRON", "DR2TIRON", "DR1TZINC", "DR2TZINC",
    "DR1TVC", "DR2TVC", "DR1TVD", "DR2TVD", "DR1TVB12", "DR2TVB12",
    "DR1TFDFE", "DR2TFDFE", "DR1TVARA", "DR2TVARA", "DR1TRET", "DR2TRET",
]
FEATURES = BASE_FEATURES + DIETARY_FEATURES
INTAKE_AVERAGES = {
    "AVG2D_KCAL": ("DR1TKCAL", "DR2TKCAL"),
    "AVG2D_PROTEIN": ("DR1TPROT", "DR2TPROT"),
    "AVG2D_FIBE": ("DR1TFIBE", "DR2TFIBE"),
    "AVG2D_TFAT": ("DR1TTFAT", "DR2TTFAT"),
    "AVG2D_IRON": ("DR1TIRON", "DR2TIRON"),
    "AVG2D_ZINC": ("DR1TZINC", "DR2TZINC"),
    "AVG2D_VITC": ("DR1TVC", "DR2TVC"),
    "AVG2D_VITD": ("DR1TVD", "DR2TVD"),
    "AVG2D_VB12": ("DR1TVB12", "DR2TVB12"),
    "AVG2D_FDFE": ("DR1TFDFE", "DR2TFDFE"),
    "AVG2D_VARA": ("DR1TVARA", "DR2TVARA"),
    "AVG2D_RET": ("DR1TRET", "DR2TRET"),
}
SUPPLEMENT_MAP = {"SUPP_B12": "DSQTVB12", "SUPP_VITC": "DSQTVC", "SUPP_VITD": "DSQTVD",
                  "SUPP_IRON": "DSQTIRON", "SUPP_ZINC": "DSQTZINC", "SUPP_FOLATE_DFE": "DSQTFDFE"}


def read_component(cycle: str, stem: str, suffix: str) -> pd.DataFrame:
    filename = f"{stem}{suffix}.xpt"
    folder = RAW / cycle
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / filename
    if not path.exists() or path.stat().st_size < 1000:
        year = cycle.split("-")[0]
        url = f"https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/{year}/DataFiles/{filename}"
        request = urllib.request.Request(url, headers={"User-Agent": "NutriSenseResearch/1.0"})
        with urllib.request.urlopen(request, timeout=90) as response, path.open("wb") as output:
            output.write(response.read())
    return pd.read_sas(path, format="xport", encoding="utf-8").rename(columns=str.upper)


def assemble_cycle(cycle: str, config: dict) -> pd.DataFrame:
    frames = [read_component(cycle, stem, config["suffix"]) for stem in config["files"]]
    merged = frames[0]
    for frame in frames[1:]:
        if "SEQN" not in frame:
            raise ValueError(f"{cycle} component has no SEQN participant identifier")
        columns = ["SEQN"] + [col for col in frame.columns if col != "SEQN" and col not in merged.columns]
        merged = merged.merge(frame[columns], on="SEQN", how="left", validate="one_to_one")
    for output, inputs in INTAKE_AVERAGES.items():
        if all(name in merged for name in inputs):
            merged[output] = merged[list(inputs)].mean(axis=1)
    if "DSD010" in merged:
        # NHANES codes: 1=yes, 2=no, 7=refused, 9=don't know.
        merged["SUPP_USE"] = merged["DSD010"].map({1.0: 1.0, 2.0: 0.0})
        for output, source in SUPPLEMENT_MAP.items():
            if source in merged:
                values = merged[source].copy()
                values = values.where(merged["DSD010"].ne(2), 0.0)
                merged[output] = values
    merged["NHANES_CYCLE"] = cycle
    return merged


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    index = []
    for cycle, config in CYCLES.items():
        frame = assemble_cycle(cycle, config)
        for nutrient, target in config["targets"].items():
            if target not in frame.columns:
                print(f"SKIP {nutrient}: {target} missing from {cycle} files")
                continue
            cols = [column for column in FEATURES + list(INTAKE_AVERAGES) + ["SUPP_USE", *SUPPLEMENT_MAP.keys(), target, "NHANES_CYCLE"] if column in frame.columns]
            destination = OUT / f"{nutrient}_{cycle}.csv"
            frame[cols].to_csv(destination, index=False)
            index.append({"nutrient": nutrient, "cycle": cycle, "target": target,
                          "rows": int(len(frame)), "file": str(destination.relative_to(ROOT))})
            print(f"Saved {destination.name}: {len(frame):,} participants; target={target}")
    (OUT / "source_index.json").write_text(pd.Series(index).to_json(orient="values", indent=2), encoding="utf-8")
    print(f"Source index: {OUT / 'source_index.json'}")
    print("Review units, eligibility, missingness, and clinically justified cutoffs before making binary labels.")


if __name__ == "__main__":
    main()

