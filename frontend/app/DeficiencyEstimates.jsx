"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

const diaryFields = [
  ["calories", "Energy (kcal)", true], ["protein", "Protein (g)"], ["fat", "Fat (g)"],
  ["fiber", "Fiber (g)"], ["vitamin_d", "Vitamin D (µg)"], ["vitamin_c", "Vitamin C (mg)"], ["iron", "Iron (mg)"],
];
const extraTrackedNutrients = [
  "vitamin_b12", "carbs", "folate", "zinc", "vitamin_a", "vitamin_e", "calcium", "magnesium",
];
const nullableNutrients = new Set(["vitamin_c", "folate", "zinc", "vitamin_a", "vitamin_e", "calcium", "magnesium"]);
const dietaryCardMeta = [
  { key: "vitamin_b12", label: "Vitamin B12", color: "citrus", icon: "◎" },
  { key: "folate", label: "Folate", color: "citrus", icon: "❀" },
  { key: "zinc", label: "Zinc", color: "sun", icon: "◈" },
  { key: "vitamin_a", label: "Vitamin A", color: "sun", icon: "◐" },
  { key: "vitamin_e", label: "Vitamin E", color: "citrus", icon: "✦" },
  { key: "calcium", label: "Calcium", color: "berry", icon: "◇" },
  { key: "magnesium", label: "Magnesium", color: "berry", icon: "⬡" },
];
const cbcFields = [
  ["hemoglobin_g_dl", "Hemoglobin (g/dL)", ["hemoglobin", "haemoglobin", "hb"], "g/dl", true],
  ["mcv_fl", "MCV (fL)", ["mcv", "mean corpuscular volume"], "fl", true],
  ["mch_pg", "MCH (pg)", ["mch", "mean corpuscular hemoglobin"], "pg", true],
  ["rdw_pct", "RDW-CV (%)", ["rdw", "rdw cv", "red cell distribution width"], "%", true],
  ["crp_mg_l", "hs-CRP (mg/L)", ["hs crp", "high sensitivity crp", "high sensitivity c reactive protein"], "mg/l", false],
];
const vitaminModels = [
  { key: "vitamin_d", label: "Vitamin D", color: "sun", icon: "☀", fields: ["calories", "protein", "fat", "vitamin_d"] },
  { key: "vitamin_c", label: "Vitamin C", color: "citrus", icon: "◉", fields: ["calories", "protein", "fiber", "vitamin_c"] },
];

// Reference values are approximate medians from the shipped model background samples.
const screeningDefaults = { calories: 1930.5, protein: 70.66, fat: 66.925,
  fiber: 16.7, vitamin_d: 2.75, vitamin_c: 57 };

function valueOrMissing(raw, positive = false) {
  const text = String(raw ?? "").trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(text)) return undefined;
  const value = Number(text);
  return Number.isFinite(value) && (positive ? value > 0 : value >= 0) ? value : undefined;
}

export function dietTotals(rows) {
  if (!rows.length) return {};
  return Object.fromEntries([...diaryFields, ...extraTrackedNutrients.map((key) => [key])].flatMap(([key]) => {
    const recordedValues = rows.flatMap((row) => {
      const value = valueOrMissing(row[key]);
      if (value === undefined) return [];
      const isRecorded = Array.isArray(row.recorded_nutrients)
        ? row.recorded_nutrients.includes(key)
        : (nullableNutrients.has(key) ? row[key] != null : value > 0);
      return isRecorded ? [value] : [];
    });
    if (!recordedValues.length) return [];
    return [[key, Number(recordedValues.reduce((sum, value) => sum + value, 0).toFixed(3))]];
  }));
}

function reportCbc(labs, report) {
  if (!report?.result_date) return {};
  const reportGroup = report.report_group || null;
  return Object.fromEntries(cbcFields.flatMap(([key, label, aliases, unit, positive]) => {
    const matches = labs.filter((row) => (row.report_group || null) === reportGroup &&
      row.result_date === report.result_date &&
      aliases.includes(String(row.marker).toLowerCase().trim().replace(/[-–—]/g, " ").replace(/\s+/g, " ")));
    if (matches.length !== 1 || String(matches[0].unit || "").toLowerCase().replace(/\s+/g, "") !== unit) return [];
    const value = valueOrMissing(matches[0].value, positive);
    return value === undefined ? [] : [[key, value]];
  }));
}

function usePrediction(request, path, body, retry, scope) {
  const payload = body ? JSON.stringify(body) : "";
  const [response, setResponse] = useState(null);
  useEffect(() => {
    if (!payload) return;
    const controller = new AbortController();
    let retryTimer;
    const fetchPrediction = (attempt) => {
      request(path, { method: "POST", body: payload, signal: controller.signal })
        .then((result) => {
          if (!controller.signal.aborted) setResponse({ payload, retry, scope, result });
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          if (attempt < 1) {
            retryTimer = setTimeout(() => fetchPrediction(attempt + 1), 900);
          } else {
            setResponse({ payload, retry, scope, error: true });
          }
        });
    };
    const timer = setTimeout(() => fetchPrediction(0), 500);
    return () => {
      clearTimeout(timer);
      clearTimeout(retryTimer);
      controller.abort();
    };
  }, [request, path, payload, retry, scope]);
  if (!payload) return {};
  return response?.payload === payload && response.retry === retry && response.scope === scope ? response : { loading: true };
}

const inputLabels = {
  AVG2D_KCAL: "Energy (kcal)", AVG2D_PROTEIN: "Protein (g)", AVG2D_TFAT: "Fat (g)",
  AVG2D_FIBE: "Fiber (g)", AVG2D_VITD: "Vitamin D from food (µg)", AVG2D_VITC: "Vitamin C from food (mg)",
  SUPP_VITD: "Vitamin D from supplements (µg)", SUPP_VITC: "Vitamin C from supplements (mg)",
  SUPP_USE: "Supplement use", RIDAGEYR: "Age", RIAGENDR: "Profile category", BMXBMI: "BMI",
};

const factorLabels = {
  RIDAGEYR: "Age", RIAGENDR: "Gender category", BMXBMI: "BMI",
  AVG2D_KCAL: "Energy intake", AVG2D_PROTEIN: "Protein intake", AVG2D_TFAT: "Fat intake",
  AVG2D_FIBE: "Fiber intake", AVG2D_VITD: "Vitamin D intake", AVG2D_VITC: "Vitamin C intake",
  SUPP_USE: "Supplement use", SUPP_VITD: "Vitamin D supplements",
  SUPP_VITC: "Vitamin C supplements",
  age: "Age", bmi: "BMI", energy_kcal: "Energy intake", protein_g: "Protein intake",
  iron_mg: "Iron intake", vitamin_c_mg: "Vitamin C intake",
  hemoglobin_g_dl: "Hemoglobin", mcv_fl: "MCV", mch_pg: "MCH", rdw_pct: "RDW-CV", crp_mg_l: "hs-CRP",
};

const factorUnits = {
  RIDAGEYR: " yrs", age: " yrs",
  BMXBMI: " kg/m²", bmi: " kg/m²",
  AVG2D_KCAL: " kcal", energy_kcal: " kcal",
  AVG2D_PROTEIN: " g", protein_g: " g",
  AVG2D_TFAT: " g", AVG2D_FIBE: " g",
  AVG2D_VITD: " µg", SUPP_VITD: " µg",
  AVG2D_VITC: " mg", SUPP_VITC: " mg",
  iron_mg: " mg", vitamin_c_mg: " mg",
  hemoglobin_g_dl: " g/dL", mcv_fl: " fL", mch_pg: " pg", rdw_pct: "%", crp_mg_l: " mg/L",
};

function formatFactorMeta(factor, inputContext) {
  const { feature, input_value: val, imputed } = factor;
  if (imputed || (feature.startsWith("SUPP_") && val == null)) return "Not logged · imputed";
  if (val == null || !Number.isFinite(Number(val))) return null;
  const num = Number(val);
  let formatted;
  if (feature === "RIAGENDR") formatted = num === 1 ? "Male" : num === 2 ? "Female" : String(num);
  else if (feature === "SUPP_USE") formatted = num === 1 ? "Yes" : num === 0 ? "No" : String(num);
  else formatted = `${Number.isInteger(num) ? num : num.toFixed(1)}${factorUnits[feature] || ""}`;
  const src = inputContext?.sourceByFeature?.[feature];
  return src ? `${formatted} · ${src}` : formatted;
}

function cardScoreMeta(card) {
  const estimate = card?.estimate;
  const isMl = estimate?.status === "experimental_risk_estimate";
  const isDietary = estimate?.status === "dietary_adequacy_estimate";
  const score = (isMl || isDietary) && Number.isFinite(estimate.risk_score)
    ? Math.min(100, Math.max(0, estimate.risk_score * 100))
    : null;
  const thresholdPct = isDietary
    ? 30
    : (Number.isFinite(estimate?.screening_threshold) ? estimate.screening_threshold * 100 : null);
  const isFlagged = score === null
    ? false
    : (isMl ? !!estimate?.screen_positive_at_validation_threshold : !!estimate?.screen_positive);
  const tone = score === null
    ? "empty"
    : isDietary
      ? (estimate.risk_level === "high" ? "high" : estimate.risk_level === "moderate" ? "warn" : "ok")
      : (isFlagged ? "high" : "ok");
  const riskTier = score === null
    ? (card?.status || "Awaiting data")
    : isDietary
      ? (estimate.risk_level === "high" ? "High risk" : estimate.risk_level === "moderate" ? "Moderate risk" : "Low risk")
      : (isFlagged ? "Elevated risk" : "Low risk");
  const badgeText = score === null
    ? (card?.status || "Needs inputs")
    : isDietary
      ? (estimate.risk_level === "high" ? "High gap" : estimate.risk_level === "moderate" ? "Moderate gap" : "On track")
      : (isFlagged ? "Flagged" : "Low risk");
  const shortScore = score === null ? "—" : (score > 0 && score < 0.1 ? "<0.1%" : `${score.toFixed(1)}%`);
  return { isMl, isDietary, score, thresholdPct, isFlagged, tone, riskTier, badgeText, shortScore };
}

function RiskRingGauge({ score, tone = "ok", size = 56, strokeWidth = 5.5 }) {
  const uid = useId().replace(/:/g, "");
  const gradId = `ring-grad-${uid}`;
  const shadowId = `ring-shadow-${uid}`;
  const radius = (size - strokeWidth - 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = score === null ? 0 : Math.max(2, Math.min(100, score));
  const offset = score === null ? circumference : circumference * (1 - pct / 100);
  const shortText = score === null
    ? "—"
    : score > 0 && score < 0.1
      ? "<0.1"
      : `${Number.isInteger(Number(score.toFixed(1))) ? score.toFixed(0) : score.toFixed(1)}%`;
  const fontSize = size >= 64 ? 13 : 10.5;
  const palettes = {
    ok: ["#34d399", "#059669"],
    warn: ["#fcd34d", "#d97706"],
    high: ["#fb7185", "#e11d48"],
    empty: ["#cbd5e1", "#94a3b8"],
  };
  const [cStart, cEnd] = palettes[tone] || palettes.ok;
  return (
    <div className={`risk-ring-gauge is-${tone}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={cStart} />
            <stop offset="100%" stopColor={cEnd} />
          </linearGradient>
          <filter id={shadowId} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="1.5" stdDeviation="1.4" floodColor={cEnd} floodOpacity="0.4" />
          </filter>
        </defs>
        <circle
          className="risk-ring-track"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
        />
        {score !== null && (
          <circle
            className="risk-ring-fill"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={`url(#${gradId})`}
            filter={`url(#${shadowId})`}
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </svg>
      <span className="risk-ring-value" style={{ fontSize }}>{shortText}</span>
    </div>
  );
}

function ExplanationBody({ estimate, inputContext }) {
  const factors = (estimate.top_factors || []).filter((factor) => Number.isFinite(factor.contribution));
  const scale = Math.max(0.001, ...factors.map((factor) => Math.abs(factor.contribution)));
  const updated = estimate.bayesian_update?.status === "applied";
  const { isDietary, score, thresholdPct, isFlagged, riskTier } = cardScoreMeta({ estimate });
  const scorePct = score ?? 0;
  const statusLabel = isDietary
    ? (estimate.risk_level === "high" ? "High intake gap" : estimate.risk_level === "moderate" ? "Moderate gap" : "On track")
    : (isFlagged ? "Flagged (≥ threshold)" : "Low risk (No flag)");
  const bloodLab = estimate.blood_test_update;
  const targetClean = estimate.target_definition ? String(estimate.target_definition).replace(/\.+$/, "") : "";
  const defaultsCount = inputContext?.defaultFields?.length || 0;
  return <>
    <div className="auto-ml-summary-strip">
      <div>
        <span>{isDietary ? "Risk index" : "Estimated risk"}</span>
        <strong>{scorePct < 0.1 ? "<0.1%" : `${scorePct.toFixed(1)}%`}</strong>
        <small>{riskTier}</small>
      </div>
      {thresholdPct !== null && (
        <div>
          <span>Flag threshold</span>
          <strong>≥ {thresholdPct.toFixed(1)}%</strong>
          <small>{isDietary ? "Target gap cutoff" : "Model cutoff"}</small>
        </div>
      )}
      <div>
        <span>Status</span>
        <strong className={isFlagged ? "is-alert-text" : "is-ok-text"}>{isFlagged ? "Flagged" : isDietary ? "On track" : "No flag"}</strong>
        <small>{isFlagged ? "Above cutoff" : "Below cutoff"}</small>
      </div>
    </div>
    <p>{isDietary
      ? "Compares your 7-day recorded intake against adult daily targets and checks logged symptoms & saved labs. Starts from a 5.0% baseline and is not a diagnosis."
      : `Estimates the calibrated likelihood of low biomarker levels${targetClean ? ` (${targetClean})` : ""}. Below-threshold does not rule out deficiency.`}</p>
    {bloodLab && (
      <p className="auto-ml-context-note">
        <strong>Measured lab on report:</strong> {bloodLab.marker} {bloodLab.value}{bloodLab.unit ? ` ${bloodLab.unit}` : ""} (saved as lab context; confirm range in Lab Findings).
      </p>
    )}
    {updated && (
      <p className="auto-ml-context-note">
        <strong>Lab adjustment:</strong> {estimate.bayesian_update.display_name} ({estimate.bayesian_update.value} {estimate.bayesian_update.unit}) updated the risk from {(estimate.bayesian_update.prior * 100).toFixed(1)}% to {(estimate.bayesian_update.posterior * 100).toFixed(1)}%. The screening flag uses the pre-test threshold ({thresholdPct?.toFixed(1)}%).
      </p>
    )}
    {!isDietary && inputContext?.usedDefaults && (
      <p className="auto-ml-context-note is-warn">
        <strong>Default inputs used:</strong> {inputContext.defaultFields.join(", ")} {defaultsCount === 1 ? "was" : "were"} not logged in the 2-day diary window, so {defaultsCount === 1 ? "a population median was" : "population medians were"} used. Log meals or edit Screening inputs to personalize.
      </p>
    )}
    {isDietary && estimate.intake_avg != null && (
      <p className="auto-ml-context-note">
        <strong>7-day average:</strong> {estimate.intake_avg} {estimate.unit} / {estimate.rda_target} {estimate.unit} target ({estimate.days_recorded} day{estimate.days_recorded === 1 ? "" : "s"} recorded).
      </p>
    )}
    {factors.length ? <>
      <ul aria-label={isDietary ? "Contributing dietary and symptom factors" : "SHAP model contributions"}>
        {factors.map((factor) => {
          const { feature, label, contribution } = factor;
          const isNeutral = Math.abs(contribution) < 0.0005;
          const barClass = isNeutral ? "neutral" : contribution > 0 ? "raises" : "lowers";
          const metaLabel = !isDietary ? formatFactorMeta(factor, inputContext) : null;
          return <li key={feature + (label || "")}>
            <span>
              {label || factorLabels[feature] || feature}
              {metaLabel && <small className="auto-ml-factor-value"> ({metaLabel})</small>}
            </span>
            <strong className={`auto-ml-factor-pp is-${barClass}`}>
              {isNeutral ? "0.0 pp" : `${contribution > 0 ? "+" : "−"}${(Math.abs(contribution) * 100).toFixed(1)} pp`}
            </strong>
            <div className={`auto-ml-factor-track ${barClass}`} aria-hidden="true">
              <span style={{ width: `${isNeutral ? 14 : Math.max(4, (100 * Math.abs(contribution)) / scale)}%` }} />
            </div>
          </li>;
        })}
      </ul>
      <p className="auto-ml-legend">
        <span><i className="dot raises" /> Raises score (+pp)</span>
        <span><i className="dot lowers" /> Lowers score (−pp)</span>
        <span><i className="dot neutral" /> Neutral context</span>
      </p>
    </> : <p>Factor explanations are unavailable for this score.</p>}
    {!!factors.length && !isDietary && (
      <p className="auto-ml-footnote">
        Evaluated on held-out research participants (individual confidence intervals aren’t available). Use this as a screening guide alongside a blood test if needed.
      </p>
    )}
  </>;
}

function ScoreExplanation({ estimate, title, inputContext }) {
  const dialog = useRef(null);
  const titleId = useId();
  return <>
    <button className="link-button auto-ml-explain-button" type="button" aria-haspopup="dialog"
      onClick={() => dialog.current.showModal()}>Why this score?</button>
    <dialog ref={dialog} className="auto-ml-score-dialog" aria-labelledby={titleId}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="auto-ml-explanation">
        <div className="auto-ml-dialog-heading">
          <h3 id={titleId}>{title} · Why this score?</h3>
          <form method="dialog"><button type="submit" className="icon-button" aria-label="Close score explanation">×</button></form>
        </div>
        <ExplanationBody estimate={estimate} inputContext={inputContext} />
      </div>
    </dialog>
  </>;
}

function EstimateCard({ title, icon, color, estimate, status, help, compact, inputContext }) {
  const isMl = estimate?.status === "experimental_risk_estimate";
  const isDietary = estimate?.status === "dietary_adequacy_estimate";
  const score = (isMl || isDietary) && Number.isFinite(estimate.risk_score)
    ? Math.min(100, Math.max(0, estimate.risk_score * 100)) : null;
  const above = isMl ? estimate?.screen_positive_at_validation_threshold : estimate?.screen_positive;
  const updated = estimate?.bayesian_update?.status === "applied";
  const badgeText = score === null
    ? status
    : isDietary
      ? (estimate.risk_level === "high" ? "High intake gap" : estimate.risk_level === "moderate" ? "Moderate gap" : "On track")
      : (above == null ? "Score available" : above ? "Screening flag" : "No screening flag");
  const scoreSubtitle = updated
    ? " Lab-adjusted estimate"
    : isDietary
      ? (!compact
          ? (estimate.intake_avg != null ? ` ${estimate.days_recorded}d avg ${estimate.intake_avg}/${estimate.rda_target} ${estimate.unit}` : " Dietary & symptom screening")
          : "")
      : (!compact ? " Auto ML screening score" : "");
  return (
    <article className={`auto-ml-card auto-ml-${color}${compact ? " auto-ml-compact" : ""}`}>
      <div className="auto-ml-card-head">
        <span className="auto-ml-icon" aria-hidden="true">{icon}</span>
        <h3>{title}</h3>
        <span className={`auto-ml-badge${score !== null && above ? " is-flagged" : ""}`}>
          {badgeText}
        </span>
      </div>
      {score === null ? help && <p className="auto-ml-card-help">{help}</p> : <>
        <div className="auto-ml-score-actions">
          <p className="auto-ml-score"><strong>{score < 0.1 ? "<0.1%" : `${score.toFixed(1)}%`}</strong>{scoreSubtitle}</p>
          {compact && <ScoreExplanation estimate={estimate} title={title} inputContext={inputContext} />}
        </div>
        {compact && (
          <div className={`auto-ml-compact-bar${above || score >= 60 ? " is-high" : score >= 30 ? " is-warn" : ""}`} aria-hidden="true">
            <span style={{ width: `${Math.max(4, score)}%` }} />
          </div>
        )}
        {!compact && <>
          <div className="auto-ml-track" role="meter" aria-label={`${title} risk score`}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(score.toFixed(1))}>
            <span style={{ width: `${score}%` }} />
          </div>
          <ScoreExplanation estimate={estimate} title={title} inputContext={inputContext} />
        </>}
      </>}
    </article>
  );
}

export function useDeficiencyEstimates({ profile, labs, request, date, account, diaryRevision, intakeTargets }) {
  const scope = JSON.stringify([account, date]);
  const [form, setForm] = useState(null);
  const { overrides = {}, confirmedIron } = form?.scope === scope ? form : {};
  const [retry, setRetry] = useState(0);
  const [diary, setDiary] = useState(null);
  const diaryKey = JSON.stringify([scope, diaryRevision, retry]);
  const intake = diary?.key === diaryKey ? diary : null;
  const firstDay = date;
  const previous = new Date(`${date}T12:00:00Z`);
  previous.setUTCDate(previous.getUTCDate() - 1);
  const secondDay = previous.toISOString().slice(0, 10);

  useEffect(() => {
    if (!account) return;
    const controller = new AbortController();
    Promise.all([firstDay, secondDay].map((day) => request(`/api/diary?date=${day}`, { signal: controller.signal })))
      .then((days) => {
        if (!controller.signal.aborted) setDiary({ key: diaryKey, days: days.map(dietTotals) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setDiary({ key: diaryKey, error: true });
      });
    return () => controller.abort();
  }, [account, request, firstDay, secondDay, diaryKey]);

  function updateForm(update) {
    setForm((current) => ({ ...(current?.scope === scope ? current : { scope }), ...update }));
  }

  const age = valueOrMissing(profile?.age, true);
  const height = valueOrMissing(profile?.height, true);
  const weight = valueOrMissing(profile?.weight, true);
  const bmi = height && weight ? Number((weight / (height / 100) ** 2).toFixed(2)) : undefined;
  const gender = { male: 1, female: 2 }[String(profile?.gender || "").toLowerCase()];
  const validAge = Number.isInteger(age) && age >= 20;
  const vitaminEligible = validAge && !!gender && !!bmi;
  const ironEligible = validAge && age <= 49 && gender === 2 && !!bmi;
  const latestReport = labs.reduce((latest, lab) =>
    !latest || String(lab.result_date || "") > String(latest.result_date || "") ? lab : latest, null);
  const defaults = reportCbc(labs, latestReport);
  const getValue = (scope, key, positive, fallback) =>
    valueOrMissing(overrides[`${scope}:${key}`] ?? fallback, positive);

  const [first, second] = intake?.days || [];
  const singleDay = {};
  const twoDay = Object.fromEntries(diaryFields.map(([key, , positive]) => {
    const available = [first?.[key], second?.[key]].filter((value) => value !== undefined);
    if (available.length === 1) singleDay[key] = available[0];
    const average = available.length === 2
      ? Number(((available[0] + available[1]) / 2).toFixed(3)) : undefined;
    return [key, getValue("vitamins", key, positive, average)];
  }));
  const screeningInputs = {};
  const inputSources = {};
  for (const [key, , positive] of diaryFields.filter(([key]) => key !== "iron")) {
    const override = overrides[`vitamins:${key}`];
    const recorded = [first?.[key], second?.[key]].filter((value) => value !== undefined);
    let fallback;
    if (recorded.length === 2) {
      fallback = Number(((recorded[0] + recorded[1]) / 2).toFixed(3));
      inputSources[key] = "Two days from diary";
    } else if (recorded.length === 1) {
      fallback = recorded[0];
      inputSources[key] = "One day from diary";
    } else if (intake?.days) {
      fallback = screeningDefaults[key];
      inputSources[key] = "Default estimate";
    }
    if (override !== undefined && String(override).trim() !== "") inputSources[key] = "Edited";
    screeningInputs[key] = valueOrMissing(override ?? fallback, positive);
  }
  const ironDayKeys = ["calories", "protein", "iron", "vitamin_c"];
  const oneDay = Object.fromEntries(ironDayKeys.map((key) =>
    [key, getValue("iron", key, key === "calories", first?.[key])]));
  const cbc = Object.fromEntries(cbcFields.map(([key, label, aliases, unit, positive]) =>
    [key, getValue("lab", key, positive, defaults[key])]));
  const readyVitamins = vitaminModels.map((model) => ({
    ...model, missing: model.fields.filter((key) => screeningInputs[key] === undefined),
  }));
  const supplementUse = overrides["vitamins:SUPP_USE"] ?? "";
  const supplementAmount = (key) => supplementUse === "0" ? 0
    : supplementUse === "1" ? getValue("vitamins", key, false) : undefined;
  const vitaminFeatures = { RIDAGEYR: Math.min(age, 80), RIAGENDR: gender, BMXBMI: bmi,
    AVG2D_KCAL: screeningInputs.calories, AVG2D_PROTEIN: screeningInputs.protein, AVG2D_TFAT: screeningInputs.fat,
    AVG2D_FIBE: screeningInputs.fiber, AVG2D_VITD: screeningInputs.vitamin_d, AVG2D_VITC: screeningInputs.vitamin_c,
    SUPP_USE: valueOrMissing(supplementUse), SUPP_VITD: supplementAmount("SUPP_VITD"),
    SUPP_VITC: supplementAmount("SUPP_VITC") };
  const hasManualVitaminOverride = Object.entries(overrides).some(
    ([key, value]) => key.startsWith("vitamins:") && String(value ?? "").trim() !== ""
  );
  const anyVitaminPersonal = readyVitamins.some(
    (model) => !model.missing.length
      && (model.fields.some((key) => inputSources[key] && inputSources[key] !== "Default estimate") || hasManualVitaminOverride)
  );
  const anyVitaminReady = anyVitaminPersonal;
  const vitaminBody = account && vitaminEligible && anyVitaminPersonal
    ? { features: vitaminFeatures } : null;
  const ironMissing = [...Object.values(oneDay), ...Object.values(cbc)].some((value) => value === undefined);
  const highCrp = cbc.crp_mg_l > 5;
  const ironFeatures = { age, bmi, cohort_confirmed: true, energy_kcal: oneDay.calories,
    protein_g: oneDay.protein, iron_mg: oneDay.iron, vitamin_c_mg: oneDay.vitamin_c, ...cbc };
  const ironKey = JSON.stringify([diaryRevision, latestReport?.report_group, ironFeatures]);
  const ironConfirmed = confirmedIron === ironKey;
  const ironBody = account && ironEligible && ironConfirmed && !highCrp && !ironMissing ? ironFeatures : null;

  const latestReportInputs = labs.filter((lab) => lab.result_date === latestReport?.result_date
    && (lab.report_group || null) === (latestReport?.report_group || null));
  const reportScope = JSON.stringify([scope, latestReportInputs.map(({ id, marker, value, unit }) => [id, marker, value, unit])]);
  const vitamins = usePrediction(request, "/api/ml/deficiency-predict", vitaminBody, retry, reportScope);
  const iron = usePrediction(request, "/api/ml/iron-cbc-predict", ironBody, retry, scope);
  const [dietaryState, setDietaryState] = useState(null);
  const [snapshotSaving, setSnapshotSaving] = useState(false);
  const [snapshotSaved, setSnapshotSaved] = useState(false);

  const dietarySig = account
    ? JSON.stringify([
        account,
        date,
        diaryRevision,
        labs.map((l) => [l.id, l.marker, l.value, l.reference_range]),
        profile?.age,
        profile?.gender,
        profile?.diet,
        retry,
      ])
    : "";

  useEffect(() => {
    if (!dietarySig) return;
    const controller = new AbortController();
    let retryTimer;
    const fetchDietary = (attempt) => {
      request(`/api/nutrients/deficiency-risk?end_date=${encodeURIComponent(date)}`, { signal: controller.signal })
        .then((result) => {
          if (!controller.signal.aborted) setDietaryState({ key: dietarySig, result, error: false });
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          if (attempt < 1) {
            retryTimer = setTimeout(() => fetchDietary(attempt + 1), 900);
          } else {
            setDietaryState({ key: dietarySig, result: null, error: true });
          }
        });
    };
    fetchDietary(0);
    return () => {
      clearTimeout(retryTimer);
      controller.abort();
    };
  }, [dietarySig, request, date]);

  const dietaryRisk = dietaryState?.key === dietarySig ? dietaryState.result : null;
  const dietaryLoading = !!dietarySig && dietaryState?.key !== dietarySig;
  const dietaryError = dietaryState?.key === dietarySig && !!dietaryState.error;

  async function saveDietarySnapshots() {
    if (!account || snapshotSaving) return;
    setSnapshotSaving(true);
    setSnapshotSaved(false);
    try {
      const result = await request(`/api/nutrients/deficiency-risk?end_date=${encodeURIComponent(date)}`, { method: "POST" });
      if (dietarySig) setDietaryState({ key: dietarySig, result, error: false });
      setSnapshotSaved(true);
    } finally {
      setSnapshotSaving(false);
    }
  }

  const loadingDiary = !!account && !intake;
  const featureMap = { calories: "AVG2D_KCAL", protein: "AVG2D_PROTEIN", fat: "AVG2D_TFAT", fiber: "AVG2D_FIBE", vitamin_d: "AVG2D_VITD", vitamin_c: "AVG2D_VITC" };
  const mlCards = readyVitamins.map((model) => {
    const missing = model.missing.map((key) => diaryFields.find((field) => field[0] === key)[1]).join(", ");
    const result = vitamins.result?.results?.find((item) => item.nutrient === model.key);
    const dietaryFallback = dietaryRisk?.results?.find((entry) => entry.nutrient === model.key);
    const hasPersonalInput = model.fields.some((key) => inputSources[key] && inputSources[key] !== "Default estimate");
    const defaultFields = model.fields
      .filter((key) => inputSources[key] === "Default estimate")
      .map((key) => diaryFields.find((field) => field[0] === key)?.[1] || key);
    const mlInvalidAuto = result?.status === "invalid_inputs" && !hasManualVitaminOverride;
    const mlEstimateReady = !model.missing.length && result?.status === "experimental_risk_estimate"
      && (hasPersonalInput || hasManualVitaminOverride);
    const useDietaryFallback = (!mlEstimateReady && (!result || mlInvalidAuto || !vitaminEligible || model.missing.length > 0 || !hasPersonalInput))
      && dietaryFallback?.status === "dietary_adequacy_estimate";
    const needsPersonalMeals = !mlEstimateReady && !useDietaryFallback && !hasPersonalInput && !hasManualVitaminOverride;
    const invalid = !useDietaryFallback && !needsPersonalMeals && result?.status === "invalid_inputs" ? result.invalid_features : [];
    const invalidLabels = invalid.map(({ feature }) => inputLabels[feature] || feature).join(", ");
    const sourceByFeature = Object.fromEntries(model.fields.map((key) => [featureMap[key], inputSources[key]]));
    return {
      ...model,
      kind: "ml",
      title: model.label,
      estimate: mlEstimateReady ? result : useDietaryFallback ? dietaryFallback : (model.missing.length || needsPersonalMeals ? null : result),
      inputContext: { usedDefaults: defaultFields.length > 0, defaultFields, sourceByFeature },
      status: invalid.length ? "Check value or unit" : useDietaryFallback ? "Dietary screening"
        : !vitaminEligible ? "Profile needed" : loadingDiary && (missing || needsPersonalMeals) ? "Loading intake…"
        : needsPersonalMeals ? "Log meals"
        : missing ? "Inputs needed"
        : vitamins.loading || dietaryLoading ? "Estimating…" : "Unavailable",
      help: invalid.length ? `Outside the model's input range: ${invalidLabels}. Check the value and unit.` : !vitaminEligible ? "This model needs an eligible adult profile with age, gender, height and weight."
        : loadingDiary && (missing || needsPersonalMeals) ? "Loading your Food Diary."
        : needsPersonalMeals ? "Log at least one meal in Food Diary (or enter intake values under Review or edit model inputs) to calculate this score."
        : missing ? `Complete the two-day intake fields: ${missing}.`
        : vitamins.loading ? "Calculating from your profile and food intake." : "The model did not return a score.",
    };
  });
  const ironDietaryFallback = dietaryRisk?.results?.find((entry) => entry.nutrient === "iron");
  const ironMlReady = iron.result?.status === "experimental_risk_estimate";
  const useIronFallback = !ironMlReady && ironDietaryFallback?.status === "dietary_adequacy_estimate";
  mlCards.push({
    key: "iron", kind: "ml", title: "Iron / ferritin", icon: "◆", color: "berry",
    estimate: ironMlReady ? iron.result : useIronFallback ? ironDietaryFallback : iron.result,
    status: !ironEligible ? (useIronFallback ? "Dietary screening" : dietaryLoading ? "Loading…" : !age || !gender || !bmi ? "Profile needed" : dietaryError ? "Unavailable" : "Outside model scope")
      : highCrp ? "Outside model scope" : loadingDiary && ironMissing ? "Loading intake…"
      : ironMissing ? (useIronFallback ? "Dietary screening" : dietaryLoading ? "Loading…" : dietaryError ? "Unavailable" : "Inputs needed")
      : !ironConfirmed ? (useIronFallback ? "Dietary screening" : "Confirm CBC inputs")
      : iron.loading ? "Estimating…" : "Unavailable",
    help: !ironEligible ? (!age || !gender || !bmi
      ? "Add your age, gender, height and weight to check whether this screening is available. See Food Diary for iron intake and Lab Findings for saved blood results."
      : "CBC ML screening applies to non-pregnant women aged 20–49. Log meals or symptoms for dietary iron screening.")
      : highCrp ? "This model requires hs-CRP of 5 mg/L or less."
      : loadingDiary && ironMissing ? "Loading your Food Diary."
      : ironMissing ? "Complete one day of intake and CBC + hs-CRP values for the CBC ML score, or log meals for dietary iron screening."
      : !ironConfirmed ? "Review and confirm your CBC and hs-CRP values below for the low-ferritin ML estimate."
      : iron.loading ? "Calculating the low-ferritin estimate." : "The model did not return a score.",
  });

  const remainingCards = dietaryCardMeta.map((meta) => {
    const item = dietaryRisk?.results?.find((entry) => entry.nutrient === meta.key);
    const hasEstimate = item?.status === "dietary_adequacy_estimate";
    return {
      ...meta,
      kind: "dietary",
      title: meta.label,
      estimate: hasEstimate ? item : null,
      status: hasEstimate ? "Dietary screening" : dietaryLoading ? "Loading…" : dietaryError ? "Unavailable" : "Log meals",
      help: `Log meals with ${meta.label} or record related symptoms in Health Assessments to estimate dietary gap risk.`,
    };
  });
  const cards = [...mlCards, ...remainingCards];

  return {
    cards, mlCards, remainingCards, firstDay, secondDay, age, bmi, ironEligible, ironDayKeys, overrides, twoDay, singleDay, screeningInputs, inputSources, oneDay, cbc,
    intakeTargets, loadingDiary, supplementUse,
    anyVitaminReady, ironConfirmed, canConfirmIron: !ironMissing && !highCrp,
    snapshotSaving, snapshotSaved, saveDietarySnapshots,
    error: vitamins.error || iron.error || intake?.error || dietaryError,
    retry: () => setRetry((value) => value + 1),
    setOverride: (name, next) => updateForm({
      overrides: { ...overrides, [name]: next },
      ...(name.startsWith("vitamins:") ? {} : { confirmedIron: null }),
    }),
    confirmIron: (checked) => updateForm({ confirmedIron: checked ? ironKey : null }),
    reset: () => setForm(null),
  };
}

const intakeMetrics = [
  { key: "calories", title: "Energy", unit: "kcal" },
  { key: "protein", title: "Protein", unit: "g" },
  { key: "fat", title: "Fat", unit: "g" },
  { key: "fiber", title: "Fiber", unit: "g" },
];

const formatIntake = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

export function IntakeSummary({ model }) {
  const titleId = useId();
  const recorded = intakeMetrics.filter(({ key }) => model.twoDay[key] !== undefined || model.singleDay[key] !== undefined);
  if (!recorded.length) return null;
  return <section className="auto-intake" aria-labelledby={titleId}>
    <div className="auto-intake-heading">
      <h3 id={titleId}>Intake vs daily targets</h3>
      <p>Two-day average</p>
    </div>
    <div className="auto-intake-grid">
      {recorded.map(({ key, title, unit }) => {
        const average = model.twoDay[key];
        const preview = model.singleDay[key];
        const goal = model.intakeTargets[key];
        const difference = average === undefined ? null : Math.round((average - goal) * 10) / 10;
        const status = difference === null
          ? "One day logged"
          : difference < 0 ? "Below target"
          : difference === 0 ? "At target"
          : key === "protein" || key === "fiber" ? "Meets target" : "Above target";
        return <article className={`auto-intake-card auto-intake-${key}`} key={key}>
          <h4>{title}</h4>
          <p className="auto-intake-values"><strong>{formatIntake.format(average ?? preview)}</strong>
            <span>/ {formatIntake.format(goal)} {unit}</span></p>
          {average !== undefined && <progress max={goal} value={Math.min(average, goal)} aria-label={`${title} intake toward target`}/>}
          <small className={difference < 0 ? "is-below-target" : undefined}>{status}</small>
        </article>;
      })}
    </div>
  </section>;
}

export function DeficiencyAnalyticsModal({ model, initialKey, onClose }) {
  const [filter, setFilter] = useState("all");
  const [selectedKey, setSelectedKey] = useState(
    initialKey || model.cards.find((c) => cardScoreMeta(c).score !== null)?.key || model.cards[0]?.key
  );
  const titleId = useId();

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const flaggedCount = model.cards.filter((card) => cardScoreMeta(card).tone === "high").length;
  const warnCount = model.cards.filter((card) => cardScoreMeta(card).tone === "warn").length;
  const lowCount = model.cards.filter((card) => cardScoreMeta(card).tone === "ok").length;
  const readyCount = lowCount + warnCount + flaggedCount;

  const priorityRank = (card) => {
    const meta = cardScoreMeta(card);
    if (meta.score === null) return 3;
    if (meta.tone === "high") return 0;
    if (meta.tone === "warn") return 1;
    return 2;
  };

  const filteredCards = model.cards
    .filter((card) => {
      const meta = cardScoreMeta(card);
      if (filter === "flagged") return meta.tone === "high";
      if (filter === "ml") return card.kind === "ml";
      if (filter === "dietary") return card.kind === "dietary";
      return true;
    })
    .sort((a, b) => {
      const diff = priorityRank(a) - priorityRank(b);
      if (diff !== 0) return diff;
      return (cardScoreMeta(b).score ?? -1) - (cardScoreMeta(a).score ?? -1);
    });

  const scoredInView = filteredCards.filter((card) => cardScoreMeta(card).score !== null);
  const pendingInView = filteredCards.filter((card) => cardScoreMeta(card).score === null);

  const activeCard =
    filteredCards.find((card) => card.key === selectedKey)
    || model.cards.find((card) => card.key === selectedKey)
    || filteredCards[0]
    || model.cards[0];
  const activeMeta = cardScoreMeta(activeCard);

  const portalTarget = typeof document !== "undefined"
    ? (document.querySelector(".app-shell") || document.body)
    : null;
  if (!portalTarget) return null;

  return createPortal(
    <div
      className="modal-backdrop nutrient-backdrop deficiency-analytics-backdrop"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section className="panel nutrient-overview-modal deficiency-studio-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="deficiency-studio-head">
          <div className="deficiency-studio-title">
            <span className="eyebrow">INTERACTIVE DEFICIENCY ANALYTICS</span>
            <h2 id={titleId}>All {model.cards.length} screened nutrients</h2>
            <p>{readyCount} scored · {lowCount} low risk · {warnCount} moderate · {flaggedCount} flagged</p>
          </div>
          <div className="deficiency-studio-kpis">
            <div className="kpi-pill is-ok"><b>{lowCount}</b><span>Low risk</span></div>
            <div className="kpi-pill is-warn"><b>{warnCount}</b><span>Moderate</span></div>
            <div className="kpi-pill is-high"><b>{flaggedCount}</b><span>Flagged</span></div>
            <button type="button" className="icon-button" aria-label="Close deficiency explorer" onClick={onClose}>×</button>
          </div>
        </div>

        <div className="deficiency-modal-filters" role="tablist" aria-label="Filter screened nutrients">
          {[
            ["all", `All (${model.cards.length})`],
            ["flagged", `Flagged (${flaggedCount})`],
            ["ml", `ML Biomarker (${model.mlCards.length})`],
            ["dietary", `Dietary & Symptom (${model.remainingCards.length})`],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              className={`deficiency-filter-pill${filter === id ? " is-active" : ""}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {filteredCards.length ? (
          <>
            {scoredInView.length > 0 && (
              <div className="deficiency-chart-card" aria-label="Risk comparison chart">
                <div className="deficiency-chart-head">
                  <strong>Scored nutrients comparison</strong>
                  <small>Click any bar or card below to inspect SHAP / dietary factors</small>
                </div>
                <div className="deficiency-hbar-list">
                  {scoredInView.map((card) => {
                    const meta = cardScoreMeta(card);
                    const isSelected = activeCard?.key === card.key;
                    const barW = Math.max(4, Math.min(100, meta.score));
                    return (
                      <button
                        type="button"
                        key={card.key}
                        className={`deficiency-hbar-row is-${meta.tone}${isSelected ? " is-selected" : ""}`}
                        onClick={() => setSelectedKey(card.key)}
                      >
                        <span className="deficiency-hbar-label">{card.title.replace(" / ferritin", "")}</span>
                        <div className="deficiency-hbar-track">
                          <span className="deficiency-hbar-fill" style={{ width: `${barW}%` }} />
                          {meta.thresholdPct !== null && (
                            <i
                              className="deficiency-hbar-threshold"
                              style={{ left: `${Math.min(97, meta.thresholdPct)}%` }}
                              title={`Flag threshold: ${meta.thresholdPct.toFixed(1)}%`}
                            />
                          )}
                        </div>
                        <strong className="deficiency-hbar-val">{meta.shortScore}</strong>
                        <span className={`deficiency-ring-badge is-${meta.tone}`}>{meta.badgeText}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="deficiency-studio-split">
              <div className="deficiency-studio-left">
                {scoredInView.length > 0 && (
                  <div className="deficiency-studio-rings">
                    {scoredInView.map((card) => {
                      const meta = cardScoreMeta(card);
                      const isSelected = activeCard?.key === card.key;
                      return (
                        <button
                          type="button"
                          key={card.key}
                          className={`deficiency-ring-tile is-${meta.tone}${isSelected ? " is-selected" : ""}`}
                          onClick={() => setSelectedKey(card.key)}
                        >
                          <RiskRingGauge score={meta.score} tone={meta.tone} size={52} strokeWidth={5} />
                          <div className="deficiency-ring-copy">
                            <b>{card.title}</b>
                            <span className={`deficiency-ring-badge is-${meta.tone}`}>{meta.badgeText}</span>
                            <small>{card.kind === "ml" && card.estimate?.status !== "dietary_adequacy_estimate" ? "ML model" : "Dietary check"}</small>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {pendingInView.length > 0 && (
                  <div className="deficiency-pending-box">
                    <div className="deficiency-pending-head">
                      <b>Awaiting diary / lab data ({pendingInView.length})</b>
                      <small>Click any nutrient to see what to log</small>
                    </div>
                    <div className="deficiency-pending-chips">
                      {pendingInView.map((card) => {
                        const isSelected = activeCard?.key === card.key;
                        return (
                          <button
                            type="button"
                            key={card.key}
                            className={`deficiency-pending-chip${isSelected ? " is-selected" : ""}`}
                            onClick={() => setSelectedKey(card.key)}
                          >
                            <span>{card.icon}</span>
                            <span>{card.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="deficiency-studio-inspector" aria-live="polite">
                {activeCard && (
                  <>
                    <div className="deficiency-inspector-head">
                      <RiskRingGauge score={activeMeta.score} tone={activeMeta.tone} size={66} strokeWidth={6} />
                      <div>
                        <span className="eyebrow">{activeCard.kind === "ml" && activeCard.estimate?.status !== "dietary_adequacy_estimate" ? "ML BIOMARKER SCREENING" : "DIETARY & SYMPTOM SCREENING"}</span>
                        <h3>{activeCard.icon} {activeCard.title}</h3>
                        <span className={`deficiency-ring-badge is-${activeMeta.tone}`}>{activeMeta.riskTier}</span>
                      </div>
                    </div>
                    {activeMeta.score !== null ? (
                      <div className="auto-ml-explanation deficiency-inspector-body">
                        <ExplanationBody estimate={activeCard.estimate} inputContext={activeCard.inputContext} />
                      </div>
                    ) : (
                      <div className="deficiency-inspector-empty">
                        <b>No score calculated yet</b>
                        <p>{activeCard.help}</p>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </>
        ) : (
          <p className="deficiency-empty-filter">No nutrients match this filter right now.</p>
        )}
      </section>
    </div>,
    portalTarget
  );
}

export function DeficiencyRiskSummary({ model }) {
  const [modalKey, setModalKey] = useState(null);
  const sortedDietary = model.remainingCards.slice().sort((a, b) => {
    const aMeta = cardScoreMeta(a);
    const bMeta = cardScoreMeta(b);
    if (aMeta.isFlagged !== bMeta.isFlagged) return aMeta.isFlagged ? -1 : 1;
    return (bMeta.score ?? -1) - (aMeta.score ?? -1);
  });
  const previewCards = [...model.mlCards, ...sortedDietary].slice(0, 4);
  const flaggedCount = model.cards.filter((card) => cardScoreMeta(card).tone === "high").length;
  const warnCount = model.cards.filter((card) => cardScoreMeta(card).tone === "warn").length;
  const lowCount = model.cards.filter((card) => cardScoreMeta(card).tone === "ok").length;
  const pendingCount = model.cards.filter((card) => cardScoreMeta(card).tone === "empty").length;

  return <>
    <div className="dashboard-risk-compact" aria-live="polite">
      {model.error && (
        <div className="dashboard-risk-error" role="alert">
          <span>Screening backend unreachable — scores couldn&apos;t refresh.</span>
          <button type="button" className="deficiency-edit-button" onClick={model.retry}>Retry</button>
        </div>
      )}
      <div className="dashboard-risk-overview">
        <div className="dashboard-risk-counts">
          <span className="risk-dot-pill is-ok"><i /> {lowCount} Low</span>
          {warnCount > 0 && <span className="risk-dot-pill is-warn"><i /> {warnCount} Moderate</span>}
          {flaggedCount > 0 && <span className="risk-dot-pill is-high"><i /> {flaggedCount} Flagged</span>}
          {pendingCount > 0 && <span className="risk-dot-pill is-empty"><i /> {pendingCount} Pending</span>}
        </div>
        <div className="dashboard-risk-dist" aria-hidden="true">
          {lowCount > 0 && <span className="seg-ok" style={{ flex: lowCount }} />}
          {warnCount > 0 && <span className="seg-warn" style={{ flex: warnCount }} />}
          {flaggedCount > 0 && <span className="seg-high" style={{ flex: flaggedCount }} />}
          {pendingCount > 0 && <span className="seg-empty" style={{ flex: pendingCount }} />}
        </div>
      </div>

      <div className="dashboard-risk-ring-grid">
        {previewCards.map((card) => {
          const meta = cardScoreMeta(card);
          return (
            <button
              type="button"
              key={card.key}
              className={`dashboard-risk-ring-card is-${meta.tone}`}
              onClick={() => setModalKey(card.key)}
            >
              <RiskRingGauge score={meta.score} tone={meta.tone} size={58} strokeWidth={6} />
              <div className="dashboard-risk-ring-info">
                <b>{card.title.replace(" / ferritin", "")}</b>
                <span className={`deficiency-ring-badge is-${meta.tone}`}>{meta.badgeText}</span>
              </div>
            </button>
          );
        })}
      </div>

      <button type="button" className="dashboard-risk-open-btn" onClick={() => setModalKey(previewCards[0]?.key || "vitamin_d")}>
        <span>Open interactive graphical view (All {model.cards.length} nutrients)</span>
        <span aria-hidden="true">↗</span>
      </button>
    </div>

    {modalKey && (
      <DeficiencyAnalyticsModal
        model={model}
        initialKey={modalKey}
        onClose={() => setModalKey(null)}
      />
    )}
  </>;
}

export default function DeficiencyEstimates({ profile, model, reviewInputs, onInputsOpened }) {
  const titleId = useId();
  const inputsPanel = useRef(null);
  const [studioKey, setStudioKey] = useState(null);

  useEffect(() => {
    if (!reviewInputs || !inputsPanel.current) return;
    const details = inputsPanel.current;
    details.open = true;
    details.scrollIntoView({ block: "start" });
    details.querySelector("summary")?.focus({ preventScroll: true });
    onInputsOpened?.(false);
  }, [reviewInputs, onInputsOpened]);
  const {
    mlCards, remainingCards, firstDay, secondDay, age, bmi, ironEligible, ironDayKeys, overrides, screeningInputs, inputSources,
    oneDay, cbc, ironConfirmed, canConfirmIron, supplementUse,
    snapshotSaving, snapshotSaved, saveDietarySnapshots,
  } = model;

  function input(scope, key, label, value, positive) {
    const name = `${scope}:${key}`;
    return <label className="field" key={name}><span>{label}</span>
      <input type="number" step="any" min={positive ? "0.001" : "0"}
        value={overrides[name] ?? value ?? ""} placeholder="Missing"
        onChange={(event) => model.setOverride(name, event.target.value)} />
      {scope === "vitamins" && inputSources[key] && <small>{inputSources[key]}</small>}
    </label>;
  }

  return (
    <section className="panel automatic-ml" aria-labelledby={titleId}>
      <header className="auto-ml-header">
        <div><h2 id={titleId}>Deficiency screening &amp; nutrient intake</h2>
          <p>Vitamin D &amp; C ML estimates update automatically from your profile and diary. Iron CBC screening activates when CBC values are confirmed.</p></div>
        <button type="button" className="deficiency-edit-button" onClick={() => setStudioKey(mlCards[0]?.key || "vitamin_d")}>
          Graphical risk view ↗
        </button>
      </header>
      {studioKey && (
        <DeficiencyAnalyticsModal
          model={model}
          initialKey={studioKey}
          onClose={() => setStudioKey(null)}
        />
      )}
      <div className="auto-ml-grid" aria-live="polite">
        {mlCards.map(({ key, ...card }) => <EstimateCard key={key} {...card} />)}
      </div>
      <div className="auto-ml-header" style={{ marginTop: 18 }}>
        <div><h3>Dietary adequacy &amp; symptom screening (remaining micronutrients)</h3>
          <p>Compares 7-day recorded intake against adult daily targets alongside logged symptoms. Distinct from ML blood-biomarker screening.</p></div>
        <button type="button" className="deficiency-edit-button" disabled={snapshotSaving} onClick={saveDietarySnapshots}>
          {snapshotSaving ? "Saving…" : snapshotSaved ? "Snapshot saved" : "Save risk snapshot"}
        </button>
      </div>
      <div className="auto-ml-grid is-dietary" aria-live="polite">
        {remainingCards.map(({ key, ...card }) => <EstimateCard key={key} {...card} />)}
      </div>
      {Object.values(inputSources).some((source) => source === "Default estimate" || source === "One day from diary") &&
        <p className="auto-ml-assumption">Some screening inputs use one logged day or a default estimate. Review and edit them below; these values can affect the score.</p>}
      <IntakeSummary model={model} />
      {model.error && (
        <p className="auto-ml-error" role="alert">Some data could not be loaded. <button type="button"
          className="deficiency-edit-button" onClick={model.retry}>Retry</button></p>
      )}
      <details ref={inputsPanel} className="auto-ml-inputs">
        <summary>Review or edit model inputs</summary>
        <p>Food Diary values for {secondDay} and {firstDay} fill automatically. One logged day is used when the other is missing. For unrecorded nutrients, approximate reference values from the model's background sample are shown as defaults, and Vitamin D &amp; C scores update automatically when you edit them.</p>
        <p>Profile: {age ?? "Age missing"} · {profile?.gender || "Gender missing"} · BMI {bmi ?? "missing"}</p>
        <h3>Food intake · two-day daily averages</h3>
        <div className="lab-field-grid">
          {diaryFields.filter(([key]) => key !== "iron").map(([key, label, positive]) => input("vitamins", key, label, screeningInputs[key], positive))}
        </div>
        <details className="auto-ml-eligibility">
          <summary>Supplement use · optional</summary>
          <p>Use the daily average over the past 30 days. Enter supplement amounts separately from food. Missing values are estimated using training data.</p>
          <label className="field"><span>Any supplements in the past 30 days?</span>
            <select value={supplementUse} onChange={(event) => model.setOverride("vitamins:SUPP_USE", event.target.value)}>
              <option value="">Unknown</option>
              <option value="0">No</option>
              <option value="1">Yes</option>
            </select>
          </label>
          {supplementUse === "1" && <div className="lab-field-grid">
            {input("vitamins", "SUPP_VITD", "Vitamin D from supplements (µg/day)")}
            {input("vitamins", "SUPP_VITC", "Vitamin C from supplements (mg/day)")}
          </div>}
        </details>
        <details className="auto-ml-eligibility">
          <summary>Check screening eligibility</summary>
          <p>Vitamin D and C screening was evaluated in adults aged 20 or older who were not pregnant. Use it only if these criteria apply.</p>
          {ironEligible && <p>Iron screening was evaluated in non-pregnant women aged 20–49 with hs-CRP of 5 mg/L or less. It also requires the listed CBC values and hs-CRP from one testing visit.</p>}
        </details>
        {ironEligible && <>
          <h3>Iron · one day of intake ({firstDay})</h3>
          <div className="lab-field-grid">
            {diaryFields.filter(([key]) => ironDayKeys.includes(key)).map(([key, label, positive]) => input("iron", key, label, oneDay[key], positive))}
          </div>
          <h3>Iron · CBC and hs-CRP</h3>
          <p>Compatible values from the latest uploaded report are filled in. Confirm the readings are from one testing visit.</p>
          <div className="lab-field-grid">
            {cbcFields.map(([key, label, aliases, unit, positive]) => input("lab", key, label, cbc[key], positive))}
          </div>
          <label className="auto-ml-confirm"><input type="checkbox" checked={ironConfirmed}
            disabled={!canConfirmIron} onChange={(event) => model.confirmIron(event.target.checked)} />
            I confirm I am not pregnant and have reviewed my profile, one-day intake and lab values from the same visit.</label>
        </>}
        {Object.keys(overrides).length > 0 && <button className="deficiency-edit-button" type="button"
          onClick={model.reset}>Reset to saved inputs</button>}
      </details>
      <p className="deficiency-footnote">A missing screening flag can still occur with a low blood level. See Lab Findings for measured results, including Vitamin B12, folate, zinc and Vitamin A when available.</p>
    </section>
  );
}
