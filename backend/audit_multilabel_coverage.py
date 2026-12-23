"""Count co-measured biomarkers in the cached public NHANES datasets."""
from pathlib import Path

import pandas as pd


ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "Datasets" / "deficiency_training" / "raw"
TARGETS = {
    "ferritin": "LBXFER",
    "vitamin_d": "LBXVIDMS",
    "vitamin_c": "LBXVIC",
    "serum_b12": "LBXB12",
    "serum_folate": "LBDFOT",
    "zinc": "LBXSZN",
    "vitamin_a": "LBXVIA",
    "vitamin_e": "LBXVIE",
    "copper": "LBXSCU",
    "selenium": "LBXSSE",
}


def main() -> None:
    cycles = sorted({path.stem.rsplit("_", 1)[-1] for path in RAW.glob("*.csv")})
    print("Target biomarker coverage before eligibility filtering")
    print("Targets: " + ", ".join(TARGETS))
    for cycle in cycles:
        participants = []
        for marker, column in TARGETS.items():
            path = RAW / f"{marker}_{cycle}.csv"
            if not path.is_file():
                continue
            frame = pd.read_csv(path, usecols=lambda key: key in {"SEQN", column, "LBXFOL"})
            if marker == "serum_folate" and column not in frame:
                frame = frame.rename(columns={"LBXFOL": column})
            if {"SEQN", column} - set(frame):
                continue
            if frame["SEQN"].dropna().duplicated().any():
                raise ValueError(f"Duplicate SEQN in {path.name}")
            measured = frame.loc[frame[column].notna() & frame["SEQN"].notna(), "SEQN"]
            participants.append(pd.Series(True, index=measured, name=marker))
        if not participants:
            continue
        cohort = pd.concat(participants, axis=1)
        together = int(cohort.notna().all(axis=1).sum()) if len(participants) == len(TARGETS) else 0
        print(f"{cycle}: {len(participants)}/{len(TARGETS)} markers, {together} people with all ten")
        print("  Missing in this cache:", ", ".join(key for key in TARGETS if key not in cohort) or "none")
    print("Matched symptom labels are unavailable in this export.")


if __name__ == "__main__":
    main()



