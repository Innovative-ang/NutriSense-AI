# Nutritional deficiency model workflow

This project trains separate, dataset-scoped NHANES classifiers for ferritin-defined iron deficiency, vitamin D, vitamin C, serum B12, folate, zinc, and vitamin A. Each model is independently evaluated and is served only when it passes the project's held-out performance gate. A model that fails the gate is retained only for audit and is not returned by the prediction API.

## What is included

- `backend/prepare_nhanes.py` downloads selected public NHANES XPT components and joins them by participant ID within each survey cycle. It exports continuous lab targets, one- and two-day food recalls, and (for 2015–2016 and 2017–2018) 30-day mean daily supplement totals from NHANES DSQTOT. Confirmed supplement non-users are represented as zero intake; unknown/refused responses and missing nutrient amounts remain missing. It never labels deficiency by guessing a cutoff.
- `backend/build_labeled_datasets.py` applies documented non-pregnant adult research definitions to seven lab datasets. It excludes elevated-CRP ferritin rows and does not put the target lab into model features.
- `Datasets/deficiency_training/target_rules.json` records each biomarker, units, cutoff, source, and feature list.
- `backend/train_deficiency_models.py` compares Logistic Regression, Random Forest, Extra Trees, Gradient Boosting, Neural Network, and XGBoost across one-day, two-day, and available two-day-plus-supplement feature sets. Each nutrient is trained separately and selected on validation PR-AUC (Brier score as a tie-breaker). Temporal holdouts are used where compatible cycles exist; other eligible targets use stratified random holdouts. The serving gate requires held-out ROC-AUC of at least 0.60 and PR-AUC at least 1.25 times the test prevalence, plus at least 0.50 specificity at the chosen threshold. The screening threshold is selected on validation to target 80% sensitivity.
- `backend/ml_engine.py` loads only registry-approved trained artifacts. It returns calibrated probabilities when available, data provenance, metrics, and top factors.
- `GET /api/ml/deficiency-models` lists trained models and pending targets. `POST /api/ml/deficiency-predict` accepts pre-test features and optional blood-test evidence. Both require sign-in.

## Current held-out results

The model family and feature set are selected on validation data; the metrics below come from a held-out test partition. Vitamin D uses 2015–2016 for development and the whole 2017–2018 cycle for testing. The remaining targets use a stratified random split within one cycle and therefore need external validation before any clinical use.

| Target | Selected model / features | Evaluation | Test ROC-AUC | Test PR-AUC | Test Brier | Test sensitivity | Test specificity |
|---|---|---|---:|---:|---:|---:|---:|
| Ferritin-defined iron deficiency | Logistic Regression / two-day diet | Hold out 2017–2018 | 0.593 | 0.064 | 0.071 | 0.732 | 0.471 |
| Vitamin D (<30 nmol/L) | Logistic Regression / two-day diet + supplement totals | Hold out 2017–2018 | 0.757 | 0.214 | 0.072 | 0.743 | 0.641 |
| Vitamin C (<0.2 mg/dL) | Logistic Regression / two-day diet + supplement totals | Random holdout | 0.813 | 0.271 | 0.058 | 0.824 | 0.668 |
| Serum B12 (<200 pg/mL) | Extra Trees / one-day diet | Random holdout | 0.616 | 0.047 | 0.020 | 1.000 | 0.100 |
| Zinc (sex-specific cutoffs) | Extra Trees / two-day diet | Random holdout | 0.502 | 0.294 | 0.208 | 0.803 | 0.158 |

Vitamin D and Vitamin C pass the serving gate for the original registry. The separately evaluated Iron/CBC model is served by its own endpoint. Ferritin, serum B12, and zinc remain in the audit files but are deliberately excluded from inference because their held-out discrimination or screening specificity is inadequate. Folate and Vitamin A have too few labelled positive cases in the available files to train responsibly. A returned score is an educational risk estimate, never a diagnosis.

The Vitamin D and C evaluation JSON files also include a shipped artifact audit with a SHA-256 fingerprint, metrics from the original holdout, and coverage with the serving input checks. The table above records the original model-selection run. For newly trained models, the exact fitted model evaluated at its validation threshold is exported.

Serving checks use ranges observed in the fitted model's development data. An out-of-range input withholds only the affected nutrient score and returns the fields to check. The cutoffs on input ranges describe model coverage. Confirmed zero and missing intake are stored separately for new diary entries.

## Run the source preparation

From the project root:

```powershell
& .\.venv\Scripts\python.exe -m pip install -r .\backend\requirements.txt
& .\.venv\Scripts\python.exe .\backend\prepare_nhanes.py
```

The files are downloaded from official CDC NHANES pages into `Datasets/nhanes/`; prepared tables go to `Datasets/deficiency_training/raw/`. Supplement data are 30-day averages, while food recalls are one or two days, so the windows are not interchangeable. NHANES documents all respondents in the total supplement file and reports both user status and mean nutrient intake; see [2017–2018 DSQTOT](https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DSQTOT_J.htm) and [2015–2016 DSQTOT](https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2015/DataFiles/DSQTOT_I.htm). NHANES cycles are joined only within their own cycle. WHO guidance supplies reference rules, not participant records. No published-study participant data or matched symptom labels are included yet. Diet and symptom inputs are not evidence of a blood concentration.

## Train a target after label review

For a target, create `Datasets/deficiency_training/labeled/<nutrient>.csv` with one row per participant, a binary `deficiency` label, and only pre-test predictor columns. The `features` list in `target_rules.json` must exactly name those columns. Fill in `approved_label_rule`, `label_source`, and a dataset description only after the marker, unit, population, age/sex rules, and relevant inflammation adjustments have been reviewed. Do not include the biomarker used to define the label as a predictor.

Then run:

```powershell
& .\.venv\Scripts\python.exe .\backend\train_deficiency_models.py
```

Results are written to `Datasets/deficiency_models/`: model comparison CSV, final test JSON, joblib artifact, and `manifest.json`. The final test split is held away from model selection. Vitamin D’s configured temporal holdout remains entirely separate. Evaluate PR-AUC against prevalence, ROC-AUC, Brier score, sensitivity, specificity, and class prevalence together. Do not choose a model from accuracy alone, especially when deficiency is uncommon.

## API example

Use the exact feature names listed by the trained model's registry entry. Example request shape:

```json
{
  "features": {"RIDAGEYR": 29, "RIAGENDR": 2, "BMXBMI": 23.1, "DR1TIRON": 12.0, "DR1TVC": 80.0, "DR1TPROT": 60.0, "DR1TZINC": 8.0},
  "blood_tests": {"ferritin": {"value": 18.0, "unit": "ng/mL"}}
}
```

The Vitamin D, Vitamin C, and Iron/CBC predictions return research confidence metadata and SHAP contributions where the reference sample is available. Health Assessments exposes these under **Why this score?**. Contributions describe changes in the model score relative to its reference sample. Symptoms remain context on Lab Findings.

Measured target biomarkers can be returned as lab context. A Bayesian update requires a reviewed `bayesian_evidence` configuration with an independent marker, units, direction and cutoff, conditional likelihood ratios, and external validation source and cohort. A missing or invalid configuration leaves the model score unchanged. Vitamin D supports a Bayesian update from explicitly labelled serum cotinine in ng/mL in the latest saved report. The estimate can move up or down. The model threshold and SHAP explanation still describe the initial screening estimate. Vitamin C and Iron/CBC have no active Bayesian evidence configuration.

## Weeks 3–4 multi-label research workflow

Use fictional data only to exercise the software path. A model evaluated against generated outcomes can learn the assumptions of its generator. That result does not establish performance on measured deficiencies.

From the project root, run the QA demo into a directory that does not already exist:

```powershell
& .\.venv\Scripts\python.exe -B .\backend\train_multilabel.py --synthetic-demo --out .\Datasets\multilabel_demo_qa
```

The demo creates fictional cohorts in memory, exercises all three model families and generates a labelled evaluation with an example SHAP explanation. It cannot export a model. Scores from this report are QA results.

For observed participant-level data, run:

```powershell
& .\.venv\Scripts\python.exe -B .\backend\train_multilabel.py --development development.csv --holdout external.csv --schema schema.json --out .\Datasets\multilabel_research_run
```

- Each CSV needs a globally consistent pseudonymous `participant_key`, one row per participant, and the same predictor and label columns. Development and holdout must have distinct participants and documented sources.
- Set `data_origin` to `observed` and provide `development_source`, `holdout_source` and `cohort_definition`. Only use data with permission for this project. A metadata declaration is not a substitute for verifying provenance.
- List unique `diet_`, `symptom_`, `lab_` and optionally `profile_` predictors. Define at least ten `label_` outcomes with a `rule`, `reference`, and `target_biomarker`. List any alternate names for target measurements in `target_aliases` so they are excluded from all predictor columns.
- Encode measured outcomes as 0 or 1. Leave an outcome blank if it was not measured. Every participant can contribute to the outcomes they actually have. The evaluation reports per-label positive, negative and unmeasured counts. It does not count blanks as negative.
- The trainer selects Random Forest, XGBoost or Neural Network separately for each label on a development split. It evaluates the chosen score and threshold on measured participants in the independent holdout. Every label must meet class-count, PR-AUC, ROC-AUC, sensitivity and specificity gates before a research artifact is written.
- A passing artifact contains separate models and fitted reference rows for each label. After independent review, configure the local artifact directory with `NUTRISENSE_MULTILABEL_DIR` and pin the reviewed artifact SHA-256 with `NUTRISENSE_MULTILABEL_SHA256` on the FastAPI server. The authenticated `POST /api/ml/multilabel-predict` route accepts a `features` object with the exact documented diet, symptom, lab, and profile feature names and units. The route returns 503 if the bundle is unavailable. `GET /api/ml/deficiency-models` reports availability. Multi-label scores are uncalibrated research screening scores and include held-out metrics and SHAP factors where available.

The cached NHANES audit still finds no matched symptom labels. Supporting partially observed outcomes removes the requirement for all ten measurements on every participant. It does not supply missing symptom labels or clinical-study data.

For Bayesian updates, the reviewed configuration must identify the observed validation cohort and the SHA-256 of the exact prior artifact (`validation_data_origin: observed` and `prior_artifact_sha256`). It must also document the independent marker, units, cutoff, conditional likelihood ratios and validation source. The update can raise or lower the estimated risk depending on evidence. It does not report an individual confidence interval. The API reads evidence from the signed-in account's latest saved report. Measurements included directly in a prediction request can be displayed as context. They do not drive a Bayesian update. `GET /api/ml/deficiency-models` reports active screening models, coverage statuses and which models have an enabled Bayesian configuration.

### Evaluate a candidate Bayesian update

Run `python backend/validate_bayes_evidence.py --nutrient vitamin_d --candidate candidate.json --holdout observed_holdout.csv`. The CSV needs a pseudonymous participant key, the prior model's exact feature columns, the measured binary `deficiency` outcome, and `evidence_value` in the candidate's documented unit. Verify that the cohort is independent of both prior development and likelihood-ratio estimation. The candidate documents the marker, units, cutoff, direction, conditional likelihood ratios, the source for those ratios, and the independent observed validation source and cohort. The script compares Brier score and log loss before and after the update. It prints an audit record and leaves the serving registry untouched. A reviewed update is displayed as a lab-adjusted estimate. The existing screening flag and SHAP factors describe the initial score.

### Vitamin D serum cotinine audit

Cotinine is an exposure marker used here as supporting model evidence. The split at 3 ng/mL comes from [published NHANES research](https://pubmed.ncbi.nlm.nih.gov/36202982/) and does not define a Vitamin D reference range. The odds multipliers were fitted on 4,234 NHANES 2013–2014 participants and independently evaluated on 3,872 NHANES 2021–2023 participants. Brier score improved from 0.04012 to 0.03981 and log loss from 0.15281 to 0.15060. Both metrics also improved with supplement inputs imputed. The cohort-level metrics describe this historical US holdout. Consult `Datasets/deficiency_models/vitamin_d_bayesian_audit.json` for the artifact pin, audit metrics, and input hashes.

Reproduce with `python backend/fit_vitamin_d_bayes.py --data path/to/nhanes_xpt --output audit.json`. Download the DEMO, BMX, DR1TOT, DR2TOT, VID, COT, and DSQTOT XPT files for [2013–2014](https://wwwn.cdc.gov/nchs/nhanes/search/DataPage.aspx?Cycle=2013-2014) (suffix H) and [2021–2023](https://wwwn.cdc.gov/nchs/nhanes/search/DataPage.aspx?Cycle=2021-2023) (suffix L).

### Source coverage

The [WHO Micronutrients Database](https://platform.who.int/nutrition/micronutrients-database) provides population-level context. The [CDC laboratory catalog](https://wwwn.cdc.gov/Nchs/Nhanes/Search/DataPage.aspx?Component=Laboratory) is the source for the cached NHANES participant files. A [published folate and vitamin D study](https://pmc.ncbi.nlm.nih.gov/articles/PMC3321254/) documents use of biomarker and dietary measures in NHANES. It does not supply a separate ten-outcome cohort. Run `python backend/audit_multilabel_coverage.py` to reproduce the cache coverage audit. The currently cached cycles contain 2, 5, and 6 of the ten audited biomarkers, and the exports contain no matched symptom records.

## Current limits

- Ferritin, serum B12, and zinc are trained and retained in the audit reports, but their held-out results do not meet the serving gate. They are excluded from the prediction API.
- Folate and Vitamin A have reviewed research rules, but their available labelled files contain too few positive cases for a responsible classifier. Vitamin E, copper, and selenium are intentionally outside the current model scope.
- NHANES provides different labs in different survey cycles; some desired biomarkers are absent from a given cycle. `Serum B12` and `Vitamin B12` refer to the same broad biomarker family, not two independent deficiencies.
- NHANES survey weights and complex sampling design are not yet incorporated in the ML training/evaluation, so these results are not nationally representative prevalence estimates. The US population also differs from the app's likely Indian users.
- WHO/CDC reference thresholds are not the same thing as participant-level training labels. Clinical cutoffs require their population, units, age/sex context, and inflammation considerations.
- This project has no matched symptom labels from NHANES, so symptom-based ML risk is not currently trained.
- These models are educational decision-support prototypes, not medical diagnosis or treatment advice. A clinical blood result should come from a laboratory and be interpreted by a qualified professional.

## Kaggle account

The code and source data are ready to run locally. This computer currently has neither Kaggle CLI/API credentials nor a verified Kaggle browser session, so no Kaggle job was submitted. Do not put an API token in the project. To enable a Kaggle run, configure Kaggle's official API credentials in the user profile or use a browser session that can be safely verified; submit only public NHANES data and code, never personal health records.


