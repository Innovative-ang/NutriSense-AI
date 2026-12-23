"use client";

import { useMemo, useState } from "react";

export const SYMPTOM_LINKS = {
  vitamin_d: ["Bone pain", "Muscle weakness", "Muscle cramps"],
  vitamin_c: ["Bleeding gums", "Slow wound healing", "Mouth ulcers"],
  ferritin: ["Fatigue or low energy", "Pale skin", "Hair fall", "Brittle nails"],
  vitamin_b12: ["Fatigue or low energy", "Tingling or numbness", "Brain fog", "Mouth ulcers"],
  folate: ["Fatigue or low energy", "Mouth ulcers", "Brain fog"],
  zinc: ["Hair fall", "Slow wound healing", "Dry skin"],
  vitamin_a: ["Night vision changes", "Dry skin"],
  calcium: ["Muscle cramps", "Tingling or numbness"],
  magnesium: ["Muscle cramps", "Tingling or numbness"],
  hemoglobin: ["Fatigue or low energy", "Pale skin", "Brain fog"],
};

const LAB_MARKERS = {
  vitamin_d: { label: "Vitamin D", units: ["ng/ml", "nmol/l"], showWhenMissing: false },
  vitamin_c: { label: "Vitamin C", units: ["mg/dl", "mg/l", "umol/l"], showWhenMissing: false },
  iron: { label: "Serum iron", units: ["ug/dl", "ug/l", "umol/l"], showWhenMissing: false },
  ferritin: { label: "Ferritin", units: ["ng/ml", "ug/l"], showWhenMissing: false },
  calcium: { label: "Serum calcium", units: ["mg/dl", "mmol/l"], showWhenMissing: false },
  magnesium: { label: "Serum magnesium", units: ["mg/dl", "mmol/l"], showWhenMissing: false },
  vitamin_e: { label: "Vitamin E (alpha-tocopherol)", units: ["mg/l", "mg/dl", "ug/dl", "ug/ml", "umol/l"], showWhenMissing: false },
  copper: { label: "Copper", units: ["ug/dl", "ug/l", "umol/l", "mg/l"], showWhenMissing: false },
  selenium: { label: "Selenium", units: ["ug/l", "ug/dl", "umol/l", "ng/ml"], showWhenMissing: false },
  vitamin_b12: { label: "Vitamin B12", units: ["pg/ml", "ng/l", "pmol/l"] },
  zinc: { label: "Zinc", units: ["ug/dl", "ug/l", "umol/l", "mg/l"] },
  folate: { label: "Serum folate", units: ["ng/ml", "ug/l", "nmol/l"] },
  rbc_folate: { label: "RBC folate", units: ["ng/ml", "ug/l", "nmol/l"], showWhenMissing: false },
  vitamin_a: { label: "Vitamin A (retinol)", units: ["ug/dl", "ug/l", "umol/l", "mg/l", "ng/ml"] },
};

export function markerKey(marker) {
  const value = String(marker || "").trim().toLowerCase().replace(/[_-]+/g, " ");
  if (/^(?:serum )?(?:(?:25\s*(?:\(oh\)|oh|hydroxy)\s*)?vitamin\s*d(?:3)?(?:\s*\(?25\s*oh\)?)?|25\s*\(oh\)\s*d)(?:\s*\(total\))?$/.test(value)) return "vitamin_d";
  if (/^(?:serum |plasma )?(?:vitamin\s*c|ascorbic acid)$/.test(value)) return "vitamin_c";
  if (/^(?:serum )?ferritin(?:, serum| \(serum\))?$/.test(value)) return "ferritin";
  const trace = value.match(/^(?:(?:serum|plasma) )?(copper|selenium)(?:\s*(?:,\s*(?:serum|plasma)|\((?:serum|plasma)\)))?$/);
  if (trace) return trace[1];
  if (/^(?:(?:serum|total)\s+)*(?:vitamin\s+)?(?:b\s*12|cobalamin)(?:\s*\(serum\))?$/.test(value)) return "vitamin_b12";
  if (/^(?:(?:rbc|red(?: blood)? cell|erythrocyte)\s+folate|folate[, ]+\(?(?:rbc|red(?: blood)? cell|erythrocyte)\)?)$/.test(value)) return "rbc_folate";
  if (/^(?:(?:serum|total)\s+)*(?:folate|folic acid)(?:\s*(?:,\s*serum|\(serum\)))?$/.test(value)) return "folate";
  if (/^(?:(?:serum|plasma)\s+)?zinc(?:\s*(?:,\s*(?:serum|plasma)|\((?:serum|plasma)\)))?$/.test(value)) return "zinc";
  if (/^(?:serum\s+)?(?:vitamin\s+a(?:\s*\(retinol\))?|retinol)(?:\s*(?:,\s*serum|\(serum\)))?$/.test(value)) return "vitamin_a";
  if (/^(?:serum )?iron$/.test(value)) return "iron";
  if (/^(?:serum )?calcium$/.test(value)) return "calcium";
  if (/^(?:(?:serum|plasma) )?magnesium$/.test(value)) return "magnesium";
  if (/^(?:(?:serum|plasma) )?(?:vitamin\s+e(?:\s*\(\s*(?:alpha|α)\s+tocopherol\s*\))?|(?:alpha|α)\s+tocopherol)$/.test(value)) return "vitamin_e";
  if (/ha?emoglobin|^hb$/.test(value)) return "hemoglobin";
  return "";
}

function numericValue(value) {
  const number = Number(String(value ?? "").trim().replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

function normalUnit(unit) {
  return String(unit || "").toLowerCase().replace(/[μµ]/g, "u").replace(/\s+/g, "").replace(/^mcg\//, "ug/");
}

export function screeningFor(lab) {
  const value = numericValue(lab.value);
  const unit = normalUnit(lab.unit);
  const supportedUnits = LAB_MARKERS[markerKey(lab.marker)]?.units;
  const review = {
    tone: "recorded",
    label: "Needs review",
    detail: "Use Edit value to confirm the result, unit and reference range from the report.",
  };
  if (!unit || !String(lab.value ?? "").trim() || value === null || value < 0) return review;
  if (supportedUnits && !supportedUnits.includes(unit)) return review;

  const range = String(lab.reference_range || "").trim();
  const interval = range.match(/^(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)(?:\s*([^\d]+))?$/);
  const limit = range.match(/^(<=|>=|<|>|≤|≥)\s*(\d+(?:[.,]\d+)?)(?:\s*([^\d]+))?$/);
  const reportUnit = interval?.[3] || limit?.[3];
  if ((!interval && !limit) || (reportUnit && normalUnit(reportUnit) !== unit)) return review;

  let lowerLimit;
  let below = false;
  let above = false;
  if (interval) {
    const [low, high] = interval.slice(1, 3).map((bound) => Number(bound.replace(",", ".")));
    if (!Number.isFinite(low) || !Number.isFinite(high) || low >= high) return review;
    lowerLimit = low;
    below = value < low;
    above = value > high;
  } else {
    const [, operator, rawBound] = limit;
    const bound = Number(rawBound.replace(",", "."));
    if (!Number.isFinite(bound)) return review;
    if (operator === ">" || operator === ">=" || operator === "≥") {
      lowerLimit = bound;
      below = operator === ">" ? value <= bound : value < bound;
    } else {
      above = operator === "<" ? value >= bound : value > bound;
    }
  }

  return {
    gap: below ? Math.max(0, lowerLimit - value) : undefined,
    tone: below || above ? "attention" : "reassuring",
    label: below ? "Below report range" : above ? "Above report range" : "Within report range",
    detail: `Report reference range: ${range}${reportUnit ? "" : ` ${lab.unit}`}`,
  };
}


function displayValue(lab) {
  return `${lab.value}${lab.unit ? ` ${lab.unit}` : ""}`;
}

export function latestLabResults(labs) {
  const latest = labs.reduce((previous, lab) =>
    !previous || String(lab.result_date || "") > String(previous.result_date || "") ? lab : previous, null);
  if (!latest) return [];
  return labs.filter((lab) => latest.report_group
    ? lab.report_group === latest.report_group
    : !lab.report_group && lab.result_date === latest.result_date);
}

export function LabFindingsSummary({ labs }) {
  const report = latestLabResults(labs);
  const findings = report.flatMap((lab) => {
    const marker = LAB_MARKERS[markerKey(lab.marker)];
    return marker ? [{ lab, marker, ...screeningFor(lab) }] : [];
  });
  const ordered = ["attention", "recorded", "reassuring"].flatMap((tone) =>
    findings.filter((finding) => finding.tone === tone));
  return <section className="dashboard-lab-summary" aria-label="Latest nutrition lab findings">
    <h3>Latest nutrition lab findings</h3>
    {ordered.length ? <ul>
      {ordered.slice(0, 2).map(({ lab, marker, label, tone }) => <li key={lab.id}>
        <div>
          <b>{marker.label}</b><small>{lab.value}{lab.unit && ` ${lab.unit}`}</small>
        </div>
        <span className={`dashboard-lab-status dashboard-lab-${tone}`}>{label}</span>
      </li>)}
    </ul> : <p>{report.length
      ? "No nutrient markers in the latest report."
      : "Upload a blood report in Health Assessments to see its nutrition findings."}</p>}
  </section>;
}

const coveredMarkers = ["vitamin_d", "vitamin_c", "ferritin", "vitamin_b12", "folate",
  "zinc", "vitamin_a", "vitamin_e", "calcium", "magnesium", "copper", "selenium"];

export function NutrientCoverage({ labs, cards }) {
  const latest = new Map();
  for (const lab of labs) {
    const key = markerKey(lab.marker);
    const previous = latest.get(key);
    const date = String(lab.result_date || "");
    const previousDate = String(previous?.result_date || "");
    if (!previous || date > previousDate || (date === previousDate && Number(lab.id) > Number(previous.id))) {
      latest.set(key, lab);
    }
  }
  return <section className="deficiency-assessment" aria-labelledby="nutrient-coverage-title">
    <div className="deficiency-header"><div>
      <h2 id="nutrient-coverage-title">Nutrient overview</h2>
      <p>Latest blood results and available screening estimates.</p>
    </div></div>
    <div className="nutrient-coverage-grid">{coveredMarkers.map((key) => {
        const lab =
          key === "ferritin"
            ? latest.get("ferritin") || latest.get("iron")
            : key === "folate"
              ? latest.get("folate") || latest.get("rbc_folate")
              : latest.get(key);
        const card = cards.find((item) => item.key === (key === "ferritin" ? "iron" : key));
        const estimate = card?.estimate;
        const score = estimate?.risk_score;
        const isMl = estimate?.status === "experimental_risk_estimate";
        const isDietary = estimate?.status === "dietary_adequacy_estimate";
        const scored = (isMl || isDietary) && Number.isFinite(score) && score >= 0 && score <= 1;
        const finding = lab && screeningFor(lab);
        const nutrient =
          key === "ferritin"
            ? lab && markerKey(lab.marker) === "iron"
              ? "Iron (serum)"
              : "Iron (ferritin)"
            : key === "folate" && lab && markerKey(lab.marker) === "rbc_folate"
              ? "RBC folate"
              : LAB_MARKERS[key].label;
        const tone = lab ? finding.tone : scored ? (isDietary && estimate.screen_positive ? "attention" : "estimate") : "empty";
        const isLabOnly = key === "copper" || key === "selenium";
        return <article className={`nutrient-coverage-card is-${tone}`} key={key}>
          <div className="nutrient-coverage-top"><h3>{nutrient}</h3>
            <span>{lab ? finding.label : isMl && scored ? "ML screening" : isDietary && scored ? "Dietary screening" : isLabOnly ? "Lab-only marker" : "Awaiting data"}</span></div>
          {lab ? <><strong>{displayValue(lab)}</strong>
            <p>Measured {lab.result_date || "date unavailable"}</p>
            {lab.reference_range && <small>Report range: {lab.reference_range}</small>}
            {finding.label === "Needs review" && <small>Check the value, unit and report range in Lab Findings.</small>}
          </> : scored ? <><strong>{score > 0 && score < .001 ? "<0.1" : (score * 100).toFixed(1)}%</strong>
            <p>{isDietary
              ? (estimate.intake_avg != null ? `${estimate.days_recorded}-day avg: ${estimate.intake_avg} / ${estimate.rda_target} ${estimate.unit}` : "Symptom & lab context")
              : (estimate.bayesian_update?.status === "applied" ? "Lab-adjusted ML estimate" : "ML screening risk")}</p>
          </> : <><strong>{isLabOnly ? "Lab test required" : "Insufficient information"}</strong><p>{card ? card.help : "Upload or add a blood test result to track this trace mineral."}</p>
            <a href={card ? "#screening-estimates" : "#add-health-information"}>{card ? "Review screening inputs" : "Add lab result"}</a></>}
        </article>;
      })}</div>
  </section>;
}

export default function DeficiencyAssessment({ labs = [], assessments = [], onUpdateLab, onDeleteLab }) {
  const [editingLab, setEditingLab] = useState(null);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const latestCheckin = assessments[0];
  const savedSymptoms = latestCheckin?.symptoms || [];
  const savedLabs = useMemo(() => labs.slice().sort((a, b) => Number(b.id) - Number(a.id)), [labs]);

  const availableMarkers = new Set(savedLabs.map((lab) => markerKey(lab.marker)));
  const missingMarkers = Object.entries(LAB_MARKERS).filter(
    ([key, marker]) => marker.showWhenMissing !== false && !availableMarkers.has(key)
  );
  const relatedSymptoms = (lab) => {
    const links = SYMPTOM_LINKS[markerKey(lab.marker)] || [];
    return savedSymptoms.filter((symptom) => links.includes(symptom));
  };

  const startEdit = (lab) => {
    setSaveError("");
    setEditingLab({ ...lab, result_date: lab.result_date || "" });
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (!editingLab?.marker?.trim() || !String(editingLab.value ?? "").trim()) {
      setSaveError("Marker and value are required.");
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      await onUpdateLab?.(editingLab.id, {
        marker: editingLab.marker.trim(),
        value: String(editingLab.value).trim(),
        unit: String(editingLab.unit || "").trim(),
        result_date: editingLab.result_date || new Date().toISOString().slice(0, 10),
        reference_range: editingLab.reference_range || "",
        report_group: editingLab.report_group || null,
        report_name: editingLab.report_name || null,
      });
      setEditingLab(null);
    } catch (error) {
      setSaveError(error.message || "The lab result could not be updated.");
    } finally {
      setSaving(false);
    }
  };

  const report = savedLabs[0];
  const reportLabel = report?.report_group ? report.report_name || "Uploaded report" : "Manually entered results";
  const editFields = [
    ["marker", "Test", 60], ["value", "Value", 60], ["unit", "Unit", 30],
    ["reference_range", "Report reference range", 255], ["result_date", "Test date"],
  ];

  return (
    <section className="deficiency-assessment" aria-labelledby="deficiency-assessment-title">
      <div className="deficiency-header">
        <div>
          <h2 id="deficiency-assessment-title">Lab Findings</h2>
          {report && <p>{reportLabel}{report.result_date ? ` · ${report.result_date}` : ""}</p>}
        </div>
        <div className="deficiency-evidence">
          <span>{savedLabs.length} saved value{savedLabs.length === 1 ? "" : "s"}</span>
        </div>
      </div>

      {savedLabs.length ? <div className="deficiency-result-grid">
        {savedLabs.map((lab) => {
          const risk = screeningFor(lab);
          const symptoms = relatedSymptoms(lab);
 
          return <article className={`deficiency-result-card risk-${risk.tone}`} key={lab.id}>
            <div className="deficiency-card-top"><b>{LAB_MARKERS[markerKey(lab.marker)]?.label || lab.marker}</b><span>{risk.label}</span></div>
            <strong>{displayValue(lab)}</strong>
            <small>Recorded {lab.result_date || "date unavailable"}</small>
            <p>{risk.detail}</p>
            {symptoms.length > 0 && <div className="deficiency-symptom-context">
              <b>Related symptoms</b><span>{symptoms.join(", ")}</span>
            </div>}
            {editingLab?.id === lab.id ? (
              <form className="deficiency-edit-form inline-lab-edit" onSubmit={saveEdit}>
                {editFields.map(([key, label, maxLength]) => (
                  <label key={key}><span>{label}</span>
                    <input type={key === "result_date" ? "date" : "text"}
                      inputMode={key === "value" ? "decimal" : undefined}
                      value={editingLab[key] || ""} maxLength={maxLength} disabled={saving}
                      required={key === "marker" || key === "value" || key === "result_date"}
                      onChange={(event) => setEditingLab((current) => ({ ...current, [key]: event.target.value }))} />
                  </label>
                ))}
                <div className="deficiency-edit-actions">
                  <button type="button" disabled={saving} onClick={() => setEditingLab(null)}>Cancel</button>
                  <button type="submit" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
                </div>
                {saveError && <p className="inline-error" role="alert">{saveError}</p>}
              </form>
            ) : (
              <div className="lab-card-actions">
                <button type="button" className="deficiency-edit-button" disabled={saving} onClick={() => startEdit(lab)}>Edit value</button>
                {onDeleteLab && !lab.report_group && (
                  <button
                    type="button"
                    className="deficiency-delete-button"
                    disabled={saving}
                    onClick={() => onDeleteLab(lab.id)}
                  >
                    Delete
                  </button>
                )}
              </div>
            )}
          </article>;
        })}
      </div> : <div className="deficiency-empty"><b>No blood-test values saved yet</b><p>Save the detected values from an uploaded report, or add a value manually above. This section will then create cards only for those saved values.</p></div>}

      {savedLabs.length > 0 && missingMarkers.length > 0 && (
        <p className="deficiency-footnote">
          <b>Missing from these results:</b> {missingMarkers.map(([, { label }]) => label).join(", ")}.
        </p>
      )}

      <p className="deficiency-footnote">This is a screening summary, not a diagnosis. Laboratory ranges differ by method and person; discuss a below-range result, concerning symptoms, or supplements with a qualified clinician.</p>
    </section>
  );
}
