"use client";
import { useEffect, useState } from "react";
import { Activity, CalendarDays, CheckCircle2, TrendingDown, TrendingUp } from "lucide-react";

const weekdayHeaders = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const nutrientUnits = {
  protein: "g", fiber: "g", iron: "mg", vitamin_d: "µg", vitamin_c: "mg",
  vitamin_b12: "µg", folate: "µg", zinc: "mg", vitamin_a: "µg", vitamin_e: "mg",
  calcium: "mg", magnesium: "mg",
};
const nutrientNames = {
  vitamin_d: "Vitamin D", vitamin_c: "Vitamin C", iron: "Iron", ferritin: "Ferritin",
  vitamin_b12: "Vitamin B12", folate: "Folate", zinc: "Zinc", vitamin_a: "Vitamin A",
  vitamin_e: "Vitamin E", calcium: "Calcium", magnesium: "Magnesium",
};

export default function ProgressTracker({ date, onDateChange }) {
  const [plan, setPlan] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [intake, setIntake] = useState([]);
  const [nutrient, setNutrient] = useState("iron");

  useEffect(() => {
    const controller = new AbortController();
    const last = new Date(`${date}T12:00:00Z`);
    const dates = Array.from({ length: 7 }, (_, i) => new Date(last.getTime() - (6 - i) * 86400000).toISOString().slice(0, 10));
    Promise.all(dates.map(async (day) => {
      const response = await fetch(`/api/diary?date=${day}`, { credentials: "include", signal: controller.signal });
      if (!response.ok) throw new Error();
      return { day, entries: await response.json() };
    })).then(setIntake).catch(() => { if (!controller.signal.aborted) setError("Nutrient history could not be loaded."); });
    return () => controller.abort();
  }, [date]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all(["/api/plans/latest", "/api/progress"].map(async (path) => {
      const response = await fetch(path, { credentials: "include", signal: controller.signal });
      if (!response.ok) throw new Error();
      return response.json();
    })).then(([saved, history]) => { setPlan(saved); setProgress(history); setError(""); })
      .catch(() => { if (!controller.signal.aborted) setError("Progress could not be loaded."); });
    return () => controller.abort();
  }, [revision]);

  async function checkin(followed) {
    try {
      const response = await fetch(`/api/plans/${plan.id}/checkin`, {
        method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day: date, followed }),
      });
      if (!response.ok) throw new Error();
      setRevision((value) => value + 1);
    } catch { setError("Could not save the check-in."); }
  }

  const selected = plan?.days?.some((day) => day.date === date);
  const today = new Date();
  const localTodayStr = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const localMonthMax = localTodayStr.slice(0, 7);
  const month = new Date(`${date.slice(0, 7)}-01T12:00:00Z`);
  const firstWeekday = month.getUTCDay();
  const monthLength = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
  const calendarDays = Array.from({ length: monthLength }, (_, i) => `${date.slice(0, 7)}-${String(i + 1).padStart(2, "0")}`);

  const chartRows = intake.map(({ day, entries }) => {
    const recorded = entries.filter((entry) =>
      Array.isArray(entry.recorded_nutrients) ? entry.recorded_nutrients.includes(nutrient) : Number(entry[nutrient]) > 0
    );
    return {
      day,
      total: recorded.length ? recorded.reduce((sum, entry) => sum + Number(entry[nutrient] || 0), 0) : null,
      partial: recorded.length > 0 && recorded.length < entries.length,
    };
  });
  const chartMax = Math.max(1, ...chartRows.map((row) => row.total ?? 0));
  const nutrients = [...new Set((progress?.scores || []).map((item) => item.nutrient))];
  const checkinMap = new Map((progress?.checkins || []).map((item) => [item.date, item.followed]));
  const unit = nutrientUnits[nutrient] || "";

  return (
    <section className="panel progress-pro-panel">
      <div className="progress-pro-header">
        <div className="card-heading" style={{ marginBottom: 0 }}>
          <div className="heading-icon"><Activity size={18} /></div>
          <div>
            <h2 style={{ margin: 0, fontSize: 17 }}>Longitudinal progress &amp; nutrient trends</h2>
            <p>7-day micronutrient intake chart, diary calendar, and 4 / 8 / 12-week adherence milestones</p>
          </div>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 600 }}>
          Nutrient trend
          <select value={nutrient} onChange={(event) => setNutrient(event.target.value)}>
            <option value="protein">Protein (g)</option>
            <option value="fiber">Fiber (g)</option>
            <option value="iron">Iron (mg)</option>
            <option value="vitamin_d">Vitamin D (µg)</option>
            <option value="vitamin_c">Vitamin C (mg)</option>
            <option value="vitamin_b12">Vitamin B12 (µg)</option>
            <option value="folate">Folate (µg DFE)</option>
            <option value="zinc">Zinc (mg)</option>
            <option value="vitamin_a">Vitamin A (µg RAE)</option>
            <option value="vitamin_e">Vitamin E (mg)</option>
            <option value="calcium">Calcium (mg)</option>
            <option value="magnesium">Magnesium (mg)</option>
          </select>
        </label>
      </div>

      {error && <p className="inline-error" role="alert">{error}</p>}

      <div className="progress-split-grid">
        <div className="progress-chart-box">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <b style={{ fontSize: 13 }}>7-day {nutrientNames[nutrient] || nutrient} trend</b>
            <span className="pill">Unit: {unit || "—"}</span>
          </div>
          <div className="progress-bar-grid" role="list" aria-label="Recorded intake over seven days">
            {chartRows.map(({ day, total, partial }) => {
              const heightPct = total === null ? 6 : Math.max(8, Math.round((total / chartMax) * 100));
              return (
                <div className="progress-bar-col" role="listitem" key={day} title={`${day}: ${total === null ? "Not logged" : `${total.toFixed(1)} ${unit}`}`}>
                  <span className="progress-bar-val">{total === null ? "—" : total.toFixed(1)}{partial ? "*" : ""}</span>
                  <div className="progress-bar-well" aria-hidden="true">
                    <span className={`progress-bar-fill${total === null ? " is-empty" : ""}`} style={{ height: `${heightPct}%` }} />
                  </div>
                  <small style={{ fontSize: 10, fontWeight: 700 }}>{day.slice(5)}</small>
                </div>
              );
            })}
          </div>
          <p className="muted" style={{ margin: "10px 0 0" }}>
            Click any date in the calendar to inspect that day&apos;s meals. Dashes mark days with no logged values for this nutrient.
          </p>
        </div>

        <div className="progress-calendar-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <CalendarDays size={16} />
              <b style={{ fontSize: 13 }}>Food diary calendar</b>
            </div>
            <label style={{ fontSize: 11, fontWeight: 600 }}>
              <input
                type="month"
                value={date.slice(0, 7)}
                max={localMonthMax}
                onChange={(event) => event.target.value && onDateChange(`${event.target.value}-01`)}
                style={{ border: "1px solid var(--nutrition-line,#dbe5eb)", borderRadius: 8, padding: "4px 8px" }}
              />
            </label>
          </div>
          <div className="calendar-weekdays" aria-hidden="true">
            {weekdayHeaders.map((w) => <span key={w}>{w}</span>)}
          </div>
          <div className="calendar-days-grid" aria-label="Food diary calendar">
            {Array.from({ length: firstWeekday }, (_, idx) => <span key={`pad-${idx}`} />)}
            {calendarDays.map((day) => {
              const followed = checkinMap.get(day);
              return (
                <button
                  type="button"
                  key={day}
                  className={`calendar-day-btn${followed === true ? " is-followed" : ""}`}
                  aria-pressed={day === date}
                  disabled={day > localTodayStr}
                  onClick={() => onDateChange(day)}
                >
                  {Number(day.slice(8))}
                </button>
              );
            })}
          </div>
          <div style={{ marginTop: 10, fontSize: 12 }}>
            {!plan ? (
              <span className="muted">Save a 7-day meal plan in Meal Plans to enable daily adherence check-ins.</span>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span>Active plan: <b>{plan.days[0]?.date}</b> to <b>{plan.days[6]?.date}</b></span>
                {selected && date <= localTodayStr && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    Followed {date}?
                    <button type="button" className="quick-log-chip" onClick={() => checkin(true)}>
                      {plan.checkins?.[date] === true ? "✓ Yes" : "Yes"}
                    </button>
                    <button type="button" className="quick-log-chip" onClick={() => checkin(false)}>
                      {plan.checkins?.[date] === false ? "✕ No" : "No"}
                    </button>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>4, 8 &amp; 12-week deficiency risk milestones</h3>
          <small className="muted">
            {progress?.start_date
              ? `Baseline started on ${progress.start_date} · Scores matched within ±7 days of each checkpoint.`
              : "Save a meal plan and risk snapshots to track longitudinal risk changes."}
          </small>
        </div>
        <div className="checkpoint-grid">
          {[4, 8, 12].map((weeks) => {
            const start = progress?.start_date ? new Date(progress.start_date + "T12:00:00Z") : null;
            const checkpoint = start && new Date(start.getTime() + weeks * 7 * 86400000);
            const checks = start
              ? (progress?.checkins || []).filter((item) => new Date(item.date + "T12:00:00Z") >= start && new Date(item.date + "T12:00:00Z") <= checkpoint)
              : [];
            const followedCount = checks.filter((item) => item.followed).length;
            const adherencePct = checks.length ? Math.round((followedCount / checks.length) * 100) : 0;
            const reached = checkpoint && checkpoint <= today;
            return (
              <article className={`checkpoint-card week-${weeks}`} key={weeks}>
                <div className="checkpoint-head">
                  <h3>Week {weeks}</h3>
                  <span className={`pill${reached ? "" : " pill-neutral"}`}>
                    {reached ? <><CheckCircle2 size={12} /> Reached</> : "Milestone"}
                  </span>
                </div>
                <div style={{ fontSize: 11 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                    <span>Plan adherence</span>
                    <b>{checks.length ? `${followedCount}/${checks.length} days (${adherencePct}%)` : "No check-ins yet"}</b>
                  </div>
                  <div className="progress-track"><span style={{ width: `${adherencePct}%` }} /></div>
                </div>
                <div className="checkpoint-list">
                  {nutrients.map((nutr) => {
                    const rows = progress.scores.filter((item) => item.nutrient === nutr);
                    const closest = (target) => target && rows
                      .filter((item) => Math.abs(new Date(item.date) - target) <= 7 * 86400000)
                      .sort((a, b) => Math.abs(new Date(a.date) - target) - Math.abs(new Date(b.date) - target))[0];
                    const first = closest(start);
                    const last = reached ? closest(checkpoint) : null;
                    if (!first || !last) {
                      const latestSnapshot = rows.at(-1);
                      return (
                        <div className="checkpoint-row" key={nutr}>
                          <span>{nutrientNames[nutr] || nutr}</span>
                          <small className="muted">
                            {first
                              ? `Baseline ${(first.score * 100).toFixed(0)}%`
                              : latestSnapshot
                                ? `Latest ${(latestSnapshot.score * 100).toFixed(1)}%`
                                : "Awaiting checkpoint"}
                          </small>
                        </div>
                      );
                    }
                    const delta = (last.score - first.score) * 100;
                    return (
                      <div className="checkpoint-row" key={nutr}>
                        <span>{nutrientNames[nutr] || nutr}</span>
                        <b style={{ display: "inline-flex", alignItems: "center", gap: 4, color: delta <= 0 ? "#0f766e" : "#be123c" }}>
                          {delta <= 0 ? <TrendingDown size={13} /> : <TrendingUp size={13} />}
                          {(first.score * 100).toFixed(0)}% → {(last.score * 100).toFixed(0)}%
                        </b>
                      </div>
                    );
                  })}
                  {!nutrients.length && <p className="muted" style={{ margin: 0 }}>Save a risk snapshot in Health Assessments to populate baseline scores.</p>}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
