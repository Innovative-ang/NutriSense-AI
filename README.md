<div align="center">

<img src="frontend/public/nutrisense-logo.png" alt="NutriSense AI Logo" width="160" />

# NutriSense AI

### AI-Powered Nutrition Intelligence System for Health Assessment and Personalized Diet Recommendations

<p>
  <a href="https://nutri-sense-ai-seven.vercel.app" target="_blank">
    <img src="https://img.shields.io/badge/%F0%9F%9A%80%20LAUNCH%20LIVE%20APP-nutri--sense--ai--seven.vercel.app-059669?style=for-the-badge&logo=vercel&logoColor=white" alt="Launch NutriSense AI Live" />
  </a>
  &nbsp;
  <a href="https://nutrisense-ai-bwqb.onrender.com/api/health" target="_blank">
    <img src="https://img.shields.io/badge/%F0%9F%A9%BA%20LIVE%20API%20HEALTH-FastAPI%20%E2%80%A2%20Render-0F766E?style=for-the-badge&logo=fastapi&logoColor=white" alt="Live API Health Check" />
  </a>
</p>

<p>
  <img src="https://img.shields.io/badge/Next.js-App%20Router-111111?style=flat-square&logo=nextdotjs" alt="Next.js" />
  <img src="https://img.shields.io/badge/FastAPI-Backend-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/PostgreSQL-Neon%20Cloud-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/ML-Scikit--learn%20%7C%20XGBoost%20%7C%20SHAP-FF6F00?style=flat-square" alt="ML Stack" />
  <img src="https://img.shields.io/badge/OCR-RapidOCR%20%2B%20PyPDFium2-6D28D9?style=flat-square" alt="Offline OCR" />
</p>

**[Live Demo](https://nutri-sense-ai-seven.vercel.app)** &nbsp;•&nbsp; **[API Status](https://nutrisense-ai-bwqb.onrender.com/api/health)** &nbsp;•&nbsp; **[Architecture](#live-cloud-architecture)** &nbsp;•&nbsp; **[Features](#key-features)** &nbsp;•&nbsp; **[Run Locally](#run-locally-docker-compose)**

</div>

---

> [!TIP]
> **Try It Live:** Open **[nutri-sense-ai-seven.vercel.app](https://nutri-sense-ai-seven.vercel.app)** to create an account, log meals (Indian foods / USDA / barcode scan), upload a blood test PDF/photo, and explore personalized deficiency insights.  
> *Note: The backend runs on Render's free tier, so the very first request after 15 minutes of inactivity may take ~40–50 seconds to wake up.*

---

NutriSense AI is a full-stack nutritional intelligence and micronutrient deficiency screening platform built with **Next.js**, **FastAPI**, **PostgreSQL**, **Scikit-learn / XGBoost / SHAP**, and **offline OCR**. It combines personal health profiles, daily food diary tracking (Indian dishes + USDA FoodData Central + Open Food Facts barcode search), symptom check-ins, lab report extraction, gated NHANES biomarker ML models, and diet-aware 7-day meal planning in one workspace.

> [!IMPORTANT]
> **Medical Disclaimer:** NutriSense AI provides educational wellness estimates and dietary screening support only. It is **not** a medical diagnostic tool and does not replace clinical evaluation by a qualified healthcare professional.

---

## Quick Access Links

| Resource | Link | Status |
|---|---|---|
| **Web Application (Vercel)** | **[https://nutri-sense-ai-seven.vercel.app](https://nutri-sense-ai-seven.vercel.app)** | Live Production |
| **Backend Health Endpoint (Render)** | **[https://nutrisense-ai-bwqb.onrender.com/api/health](https://nutrisense-ai-bwqb.onrender.com/api/health)** | `200 OK` |
| **ML Methodology & Audits** | [`README_ML_ENGINE.md`](./README_ML_ENGINE.md) | Included |
| **Hosting & Deployment Checklist** | [`DEPLOYMENT.md`](./DEPLOYMENT.md) | Included |

---

## Live Cloud Architecture

| Layer | Service | Purpose |
|---|---|---|
| **Frontend** | **Vercel** (`frontend/`) | Next.js App Router UI + same-origin `/api/*` proxy (`BACKEND_URL`) |
| **Backend + ML + OCR** | **Render (Docker)** (`backend/Dockerfile`) | FastAPI REST API, SQLAlchemy ORM, ML inference, SHAP explainability, offline lab OCR |
| **Database** | **Neon PostgreSQL** (Singapore) | Managed PostgreSQL storing accounts, avatars, food logs, symptoms, lab reports, and plans |
| **Transactional Email** | **Brevo API** | Welcome emails & 6-digit Forgot Password OTP delivery over HTTPS |

---

## Key Features

### 1. Account Security & Profile Management
- Cookie-based authenticated sessions (`HttpOnly`, `SameSite=Lax`, `Secure` in HTTPS) with per-IP rate limiting.
- **Brevo Transactional Email:** Automated welcome emails on registration and 6-digit OTP verification for Forgot Password resets.
- **Database-Persisted Profile Avatars:** Uploaded profile images are saved directly in PostgreSQL (`avatar_data`) so they persist across browsers and cleared browser history.
- **Auto-Cleanup & Account Deletion:** Self-service account deletion in Settings plus automatic cleanup of inactive unaccessed accounts after `INACTIVE_ACCOUNT_DAYS` (default: `60` days).

### 2. Multi-Source Food Diary & Barcode Scanner
- **Indian Food Catalog** (`backend/indian_food_catalog.py`): Built-in macro & micronutrient values for common Indian dishes.
- **USDA FoodData Central API:** Live food nutrient lookup.
- **Open Food Facts Barcode Lookup & Camera Scanner** (`BarcodeScannerModal.jsx`): Scan packaged food barcodes directly from webcam/mobile camera or enter EAN/UPC manually.

### 3. Lab Report Upload & Offline OCR Pipeline (`backend/lab_ocr.py`)
- Supports **`.pdf`** (digital text + scanned PDF pages via `pypdf` & `pypdfium2`), **`.docx`** (`python-docx`), and **lab photos** (`.jpg`, `.png`, `.webp`) using **`rapidocr-onnxruntime`**.
- Automatically extracts structured biomarkers (e.g., Hemoglobin, Ferritin, Vitamin D, Vitamin B12, Folate, Calcium, Magnesium, Zinc, Iron, MCV, MCH, RDW, and Serum Cotinine) and normalizes units.

### 4. Dual-Layer Deficiency Screening, SHAP & Bayesian Evidence (`backend/ml_engine.py`)
Screens across **10 micronutrients** using a transparent, safety-gated architecture:
- **Layer 1 — Gated NHANES Machine Learning Models (3 active endpoints):**
  Only models passing held-out ROC-AUC (`>= 0.60`), PR-AUC lift (`>= 1.25x` prevalence), and specificity (`>= 0.50`) gates are served:
  - **Vitamin D (`< 30 nmol/L`)**: ROC-AUC `0.757`, PR-AUC `0.212`, Sensitivity `0.726`, Specificity `0.650` (2017–2018 temporal holdout, `n = 4,936`), plus reviewed **Bayesian odds update** when serum cotinine (`ng/mL`) is present in saved labs.
  - **Vitamin C (`< 0.2 mg/dL`)**: ROC-AUC `0.814`, PR-AUC `0.273`, Sensitivity `0.843`, Specificity `0.671` (stratified holdout, `n = 734`).
  - **Iron Deficiency (`ferritin < 15 ng/mL`, Profile + Diet + CBC)**: ROC-AUC `0.872` (2017–2018) / `0.885` (2021–2023).
- **Layer 2 — Dietary, Symptom & Lab Adequacy Screening:**
  The remaining screened nutrients (Vitamin B12, Folate, Zinc, Vitamin A, Vitamin E, Calcium, Magnesium) are evaluated using intake vs. RDA rules, logged symptoms, and blood test cutoffs—never fabricated ML scores.
- **SHAP Explanations (`Why this score?`):** Shows per-feature positive/negative contributions relative to the model's reference sample.
- Fresh accounts without logged meals, symptoms, or labs cleanly start as `0 Low · 10 Pending`.

### 5. Diet-Safe Recommendations, Recipes & Progress Tracking
- **7-Day Personalized Meal Planner** (`PersonalizedPlanning.jsx`) filtered by dietary preferences (e.g., Vegetarian, Vegan, Eggetarian, Non-vegetarian) and allergies.
- **Recipe Studio** (`FoodRecipeStudio.jsx`) & **Deficiency Assessment** (`DeficiencyAssessment.jsx`).
- **Longitudinal Progress Tracker** (`ProgressTracker.jsx`) tracking daily nutrient intake, meal plan adherence, and deficiency score trends over time.

---

## Project Structure

```text
├── backend/
│   ├── main.py                     # FastAPI app, PostgreSQL models, auth, diary, labs, planning APIs
│   ├── ml_engine.py                # Registry-gated NHANES model loader, SHAP & Bayesian updates
│   ├── lab_ocr.py                  # Offline PDF / DOCX / image lab report OCR extractor
│   ├── indian_food_catalog.py      # Curated Indian food micronutrient catalog & meal builder
│   ├── prepare_nhanes.py           # NHANES XPT ingestion & cycle join pipeline
│   ├── build_labeled_datasets.py   # Non-pregnant adult deficiency labeling pipeline
│   ├── train_deficiency_models.py  # Per-nutrient model training & held-out evaluation
│   ├── train_multilabel.py         # Research multi-label RF / XGBoost / NN trainer
│   ├── Dockerfile                  # Production FastAPI + ML + OCR image
│   └── .env.example                # Environment variable template
├── frontend/
│   ├── app/                        # Next.js App Router pages, components & styling
│   ├── public/                     # Static icons, logo & recipe imagery
│   ├── next.config.mjs             # Rewrites /api/* to BACKEND_URL
│   └── Dockerfile                  # Next.js container build
├── Datasets/
│   └── deficiency_models/          # Approved model artifacts (.joblib), manifests & audits
├── tests/                          # Backend unittest suite & frontend filter tests
├── docker-compose.yml              # Local full-stack Docker Compose setup
├── DEPLOYMENT.md                   # Production checklist (Docker Compose + Vercel/Render/Neon)
└── README_ML_ENGINE.md             # Detailed ML methodology, gates & NHANES audit notes
```

---

## Run Locally (Docker Compose)

1. Copy the backend environment template and fill in your local keys:
   ```bash
   cp backend/.env.example backend/.env
   ```
2. Start PostgreSQL, FastAPI backend, and Next.js frontend:
   ```bash
   POSTGRES_PASSWORD="change_me_locally" docker compose up -d --build
   ```
3. Open **http://localhost:3000** (API health check at **http://localhost:8000/api/health**).

## Run Tests

```powershell
# Backend tests (auth email, deficiency risk, lab OCR, progress tracker)
python -m unittest discover -s tests -p "test_*.py" -v

# Frontend recipe dietary filter tests
node tests/test_recipe_filter.mjs
```

---

## Further Documentation
- **ML Methodology, Held-Out Metrics & Bayesian Audits:** [`README_ML_ENGINE.md`](./README_ML_ENGINE.md)
- **Live Hosting & Domain Checklist:** [`DEPLOYMENT.md`](./DEPLOYMENT.md)
