"use client";

import { useId, useRef, useState } from "react";
import { Activity, ArrowRight, CalendarDays, CircleAlert, Droplets, FileHeart, Flame, FlaskConical, Leaf, Moon, Plus, RefreshCw, Sparkles, Sunrise, Target, Utensils, Wheat, X } from "lucide-react";
import { formatAmount, nutrientFoodOptions, recipePermitted } from "./nutritionPlanning";

const statusLabels = {
  low_lab: "Low lab value", high_lab: "High lab value", ml_flag: "ML screening flag",
  dietary_flag: "Dietary screening gap", intake_gap: "Below target", symptoms: "Possible link",
};
const statusOrder = ["low_lab", "high_lab", "ml_flag", "dietary_flag", "intake_gap", "symptoms", "none"];
const sources = {
  lab: ["Blood test", FlaskConical, "berry"], intake: ["Food diary", Utensils, "leaf"],
  ml: ["ML screening", Sparkles, "violet"], risk: ["Dietary screening", Sparkles, "violet"], symptom: ["Symptoms", Activity, "sun"],
};
const meals = {
  Breakfast: ["sun", Sunrise], Lunch: ["leaf", Utensils], Snacks: ["berry", Leaf], Dinner: ["violet", Moon],
};
const dayMetrics = [
  ["calories", "Energy", "kcal", "sun", Flame], ["protein", "Protein", "g", "leaf", Activity],
  ["fat", "Fat", "g", "violet", Droplets], ["fiber", "Fiber", "g", "berry", Wheat],
];

function ChartBar({ value, target, label, unit }) {
  if (!(target > 0)) return null;
  const percent = Math.min(100, Math.max(0, 100 * value / target));
  return <div className="nutrition-chart-bar" role="meter" aria-label={`${label} toward target`}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}
    aria-valuetext={`${formatAmount(value)} of ${formatAmount(target)} ${unit}`}>
    <span style={{ "--chart-width": `${percent}%` }} />
  </div>;
}

function DetailPopup({ title, label, icon: Icon, tone, children }) {
  const dialog = useRef(null);
  const titleId = useId();
  const close = () => dialog.current?.close();
  return <>
    <button type="button" className="nutrition-detail-button" aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>{label}<ArrowRight size={14} aria-hidden="true" /></button>
    <dialog ref={dialog} className={`nutrition-detail-dialog nutrition-${tone}`} aria-labelledby={titleId}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="nutrition-dialog-inner">
        <header className="nutrition-dialog-heading">
          <span className="nutrition-glyph"><Icon size={21} aria-hidden="true" /></span>
          <h2 id={titleId}>{title}</h2>
          <form method="dialog"><button type="submit" autoFocus className="icon-button" aria-label="Close details"><X size={20} /></button></form>
        </header>
        {typeof children === "function" ? children(close) : children}
      </div>
    </dialog>
  </>;
}

function SignalRow({ type, children }) {
  const [label, Icon, tone] = sources[type];
  return <div className={`nutrition-signal nutrition-${tone}`}>
    <Icon size={17} aria-hidden="true" /><div><h4>{label}</h4>{children}</div>
  </div>;
}

function EvidenceDetails({ item }) {
  return <div className="nutrition-dialog-signals">
    {item.findings.length > 0 && <SignalRow type="lab">
      {item.findings.map((entry) => <div key={entry.lab.id}>
        <p><b>{entry.lab.marker} {entry.lab.value} {entry.lab.unit}</b> · {entry.label}</p>
        {entry.gap > 0 && <p>{formatAmount(entry.gap)} {entry.lab.unit} below the report limit</p>}
        {entry.lab.reference_range && <p>Report range {entry.lab.reference_range}</p>}
        {entry.lab.result_date && <p>Test date {entry.lab.result_date}</p>}
      </div>)}
    </SignalRow>}
    {item.intake && <SignalRow type="intake">
      <p>{item.intake.period} · {formatAmount(item.intake.value)} / {formatAmount(item.intake.target)} {item.unit}</p>
      <ChartBar value={item.intake.value} target={item.intake.target} label={item.label} unit={item.unit}/>
      {item.intake.gap > 0 && <p>Gap {formatAmount(item.intake.gap)} {item.unit}</p>}
    </SignalRow>}
    {item.score !== null && <SignalRow type="ml">
      <p>{scoreLabel(item.score)} · {item.screeningFlag ? "ML Screening flag" : item.dietaryFlag ? "Dietary intake gap" : item.isDietary ? "Dietary screening" : "No screening flag"}</p>
    </SignalRow>}
    {item.symptoms.length > 0 && <SignalRow type="symptom">
      <p>{item.symptoms.join(", ")}</p>
      {item.corroborated ? <p>Review these symptoms with the finding.</p>
        : <p>These symptoms can have several causes. This match alone cannot identify a deficiency.</p>}
    </SignalRow>}
  </div>;
}

const scoreLabel = (score) => score < .001 ? "<0.1%" : `${formatAmount(score * 100)}%`;
const nutrientVisuals = {
  calories: ["sun", Flame], protein: ["leaf", Activity], fat: ["violet", Droplets], fiber: ["leaf", Wheat],
  iron: ["berry", Droplets], hemoglobin: ["berry", Activity], vitamin_d: ["sun", Sunrise],
  vitamin_c: ["leaf", Sparkles], vitamin_b12: ["violet", Activity], folate: ["leaf", Leaf],
  zinc: ["violet", Target], calcium: ["leaf", Target], magnesium: ["violet", Activity],
  vitamin_a: ["sun", Leaf], vitamin_e: ["sun", Leaf],
};

function EvidenceCard({ item }) {
  const lab = item.findings[0]?.lab;
  const [tone, Icon] = nutrientVisuals[item.key] || (lab ? ["berry", FlaskConical] : ["violet", Target]);
  const signalTypes = [
    lab && "lab", item.intake && "intake", item.score !== null && (item.isDietary ? "risk" : "ml"), item.symptoms.length > 0 && "symptom",
  ].filter(Boolean);
  return <article className={`nutrition-evidence-card nutrition-${tone}`} data-status={item.action}>
    <div className="nutrition-card-top">
      <div className="nutrition-evidence-title">
        <span className="nutrition-glyph"><Icon size={17} aria-hidden="true" /></span>
        <h3>{item.label}</h3>
      </div>
      {statusLabels[item.action] && <span className="nutrition-status">{statusLabels[item.action]}</span>}
    </div>
    {lab ? <p className="nutrition-main-value"><strong>{lab.value}</strong> <span>{lab.unit}</span></p>
      : item.intake ? <p className="nutrition-main-value"><strong>{formatAmount(item.intake.value)}</strong> <span>/ {formatAmount(item.intake.target)} {item.unit}</span></p>
      : item.score !== null ? <p className="nutrition-main-value"><strong>{scoreLabel(item.score)}</strong> <span>screening score</span></p>
      : <p className="nutrition-main-value"><span>{item.symptoms.length === 1 ? item.symptoms[0] : `${item.symptoms.length} symptoms logged`}</span></p>}
    {item.action === "symptoms" && <small className="nutrition-evidence-note">Symptom match · needs review</small>}
    {!lab && item.intake && <ChartBar {...item.intake} label={item.label} unit={item.unit}/>}
    <div className="nutrition-evidence-footer">
      <ul className="nutrition-source-list" aria-label="Evidence available">
        {signalTypes.map((type) => { const [label, Glyph] = sources[type]; return <li key={type}><Glyph size={12} aria-hidden="true" />{label}</li>; })}
      </ul>
      <DetailPopup title={`${item.label} assessment`} label="View evidence" icon={Icon} tone={tone}>
        <EvidenceDetails item={item} />
      </DetailPopup>
    </div>
  </article>;
}

export function NutritionEvidence({ assessment, compact = false }) {
  const rows = assessment.filter((item) => item.findings.length || item.score !== null || item.intake?.gap > 0 || item.symptoms.length)
    .sort((a, b) => statusOrder.indexOf(a.action) - statusOrder.indexOf(b.action) || Number(b.corroborated) - Number(a.corroborated));
  const visible = compact ? rows.slice(0, 3) : rows;
  return <section className="panel nutrition-evidence-panel">
    <header className="nutrition-section-heading">
      <span className="nutrition-glyph nutrition-violet"><FileHeart size={21} aria-hidden="true" /></span>
      <div><h2>{compact ? "What guides your suggestions" : "Assessment summary"}</h2>
        <p>{compact ? "Your top nutrition priorities" : "Food intake, blood tests, ML screening and symptoms"}</p></div>
    </header>
    {visible.length ? <div className="nutrition-evidence-grid">{visible.map((item) => <EvidenceCard key={item.key} item={item} />)}</div>
      : <p className="nutrition-empty">Log meals or save a blood test to see your nutrition priorities.</p>}
  </section>;
}

function MealDetails({ slot, food, servings, close, openFood, canLog, profile }) {
  const [recipes, setRecipes] = useState(null);
  const [recipeError, setRecipeError] = useState("");
  async function findRecipes() {
    setRecipeError("");
    try {
      const response = await fetch(`/api/recipes?q=${encodeURIComponent(food.name)}`, { credentials: "include" });
      if (!response.ok) throw new Error();
      const data = await response.json();
      setRecipes(data.recipes.filter(recipe => recipePermitted(recipe, profile)));
    } catch { setRecipeError("Recipe search is unavailable. Please try again."); }
  }
  const metrics = [
    ["calories", "Energy", "kcal"], ["protein", "Protein", "g"], ["fat", "Fat", "g"],
    ["carbs", "Carbs", "g"], ["fiber", "Fiber", "g"], ["iron", "Iron", "mg"],
    ...(["vitamin_c", "vitamin_b12", "folate", "zinc", "vitamin_a", "calcium", "magnesium"]
      .filter((key) => food[key] != null)
      .map((key) => ({
        vitamin_c: ["vitamin_c", "Vitamin C", "mg"],
        vitamin_b12: ["vitamin_b12", "Vitamin B12", "µg"],
        folate: ["folate", "Folate", "µg DFE"],
        zinc: ["zinc", "Zinc", "mg"],
        vitamin_a: ["vitamin_a", "Vitamin A", "µg RAE"],
        calcium: ["calcium", "Calcium", "mg"],
        magnesium: ["magnesium", "Magnesium", "mg"],
      }[key]))),
  ];
  return <>
    <p className="nutrition-dialog-portion"><b>{formatAmount(servings)} serving{servings === 1 ? "" : "s"}</b> · {food.portion} per serving</p>
    <dl className="nutrition-meal-facts">
      {metrics.map(([key, label, unit]) => <div key={key}><dt>{label}</dt><dd>{formatAmount(food[key] * servings)} <small>{unit}</small></dd></div>)}
    </dl>
    <h3>Recipe ingredients</h3>
    <ul className="nutrition-ingredients">{food.recipe_ingredients.split(",").map((ingredient) => <li key={ingredient}>{ingredient.trim()}</li>)}</ul>
    <button type="button" className="button secondary-button" onClick={findRecipes}>Find preparation instructions</button>
    {recipeError && <p role="alert">{recipeError}</p>}
    {recipes && !recipes.length && <p>No matching recipe found in TheMealDB.</p>}
    {recipes?.map((recipe) => <div key={recipe.id}><h3>{recipe.name} · TheMealDB</h3>
      <p>Check every ingredient against your diet and allergies. This external recipe may differ from the planned meal.</p>
      <ul>{recipe.ingredients.map((ingredient, index) => <li key={index}>{ingredient.measure} {ingredient.name}</li>)}</ul>
      <p style={{whiteSpace:"pre-line"}}>{recipe.instructions || "Instructions unavailable."}</p></div>)}
    {canLog && <button type="button" className="button primary-button nutrition-log" onClick={() => {
      close();
      openFood({ ...food, suggested_servings: servings }, slot);
    }}><Plus size={16} aria-hidden="true" /> Add to Food Diary</button>}
  </>;
}

function mealReasonBadge(food, servings, assessment) {
  if (!food || !assessment?.length) return null;
  const priorities = assessment.filter((item) => ["low_lab", "ml_flag", "dietary_flag", "intake_gap"].includes(item.action)
    && !["calories", "fat"].includes(item.key));
  for (const gap of priorities) {
    const val = Number(food[gap.key] || 0) * (servings || 1);
    const target = gap.intake?.target || 100;
    if (val > 0 && val / target >= 0.12) {
      return `Rich in ${gap.label}: ${formatAmount(val)} ${gap.unit}`;
    }
  }
  return null;
}

function MealTile({ slot, food, servings, alternatives = [], altIndex = 0, onSwap, assessment, openFood, canLog, Photo, profile }) {
  const [tone, Icon] = meals[slot];
  const whyBadge = mealReasonBadge(food, servings, assessment);
  return <article className={`nutrition-meal-tile nutrition-${tone}`}>
    <div className="nutrition-meal-art">
      <Icon className="nutrition-meal-art-glyph" size={78} aria-hidden="true" />
      {food && Photo && <div className="nutrition-meal-photo" aria-hidden="true"><Photo food={food} /></div>}
      <span className="nutrition-meal-slot"><Icon size={16} aria-hidden="true" /> {slot}</span>
    </div>
    <div className="nutrition-meal-content">
      {food ? <>
        <h3>{food.name}</h3>
        <p>{formatAmount(servings)} serving{servings === 1 ? "" : "s"} · {formatAmount(food.calories * servings)} kcal</p>
        <div className="nutrition-meal-tags">
          <span>{formatAmount(food.protein * servings)} g protein</span>
          <span>{formatAmount(food.fiber * servings)} g fiber</span>
          <span>{formatAmount((food.iron || 0) * servings)} mg iron</span>
        </div>
        {whyBadge && <small className="nutrition-why-pill"><Sparkles size={11} aria-hidden="true" /> {whyBadge}</small>}
        <div className="nutrition-tile-actions">
          <DetailPopup title={food.name} label="Details & recipe" icon={Icon} tone={tone}>
            {(close) => <MealDetails {...{ slot, food, servings, close, openFood, canLog, profile }} />}
          </DetailPopup>
          {alternatives.length > 1 && onSwap && (
            <button type="button" className="nutrition-swap-btn" onClick={() => onSwap(slot, alternatives.length)} title={`Option ${(altIndex % alternatives.length) + 1} of ${alternatives.length}`}>
              <RefreshCw size={12} aria-hidden="true" /> Swap ({(altIndex % alternatives.length) + 1}/{alternatives.length})
            </button>
          )}
        </div>
      </> : <><h3>No matching meal</h3><p>No catalogue recipe matches your saved restrictions for this slot.</p></>}
    </div>
  </article>;
}

const dateLabel = new Intl.DateTimeFormat("en-IN", { weekday:"long", day:"numeric", month:"short", timeZone:"UTC" });
const dayName = new Intl.DateTimeFormat("en-IN", { weekday:"short", timeZone:"UTC" });
const tabDate = new Intl.DateTimeFormat("en-IN", { day:"numeric", month:"short", timeZone:"UTC" });
const atNoon = (date) => new Date(`${date}T12:00:00Z`);

const EXTRA_MICRO_LABELS = {
  iron: ["Iron", "mg", "berry", Droplets],
  vitamin_c: ["Vitamin C", "mg", "sun", Sparkles],
  calcium: ["Calcium", "mg", "leaf", Target],
  folate: ["Folate", "µg", "leaf", Leaf],
  vitamin_b12: ["Vitamin B12", "µg", "violet", Activity],
  zinc: ["Zinc", "mg", "violet", Target],
};

function DayOptions({ day, assessment, openFood, canLog, targets, Photo, profile, swapMap, onSwap }) {
  const activeMeals = day.meals.map((meal) => {
    const alts = meal.alternatives || [];
    const idx = swapMap?.[meal.slot] || 0;
    const picked = alts.length ? alts[idx % alts.length] : meal;
    return { ...meal, ...picked, altIndex: idx, alternatives: alts };
  });
  const liveTotals = Object.fromEntries(
    ["calories", "protein", "fat", "fiber", "iron", "vitamin_c", "vitamin_b12", "folate", "zinc", "calcium"]
      .map((k) => [k, activeMeals.reduce((sum, m) => sum + (m.food ? Number(m.food[k] || 0) * (m.servings || 1) : 0), 0)])
  );
  const topFocusMicro = assessment?.find((item) => ["low_lab", "ml_flag", "dietary_flag"].includes(item.action) && EXTRA_MICRO_LABELS[item.key] && item.key !== "iron")?.key;
  const displayMetrics = [
    ...dayMetrics,
    ["iron", ...EXTRA_MICRO_LABELS.iron],
    ...(topFocusMicro ? [[topFocusMicro, ...EXTRA_MICRO_LABELS[topFocusMicro]]] : []),
  ];

  return <div className="nutrition-day-content" key={day.date}>
    <div className="panel nutrition-totals-panel">
      <header>
        <h3>{day.complete ? "Estimated day totals" : "Totals for available meals"}</h3>
        <small>Updates live when you swap meal options</small>
      </header>
      <div className="nutrition-metrics-grid is-extended">
        {displayMetrics.map(([key, label, unit, tone, Icon]) => {
          const targetVal = targets[key] || 0;
          return <article key={key} className={`nutrition-metric nutrition-${tone}`}>
            <div><Icon size={16} aria-hidden="true" /><h4>{label}</h4></div>
            <p><strong>{formatAmount(liveTotals[key] || 0)}</strong><span> / {formatAmount(targetVal)} {unit}</span></p>
            <ChartBar value={liveTotals[key] || 0} target={targetVal} label={label} unit={unit}/>
          </article>;
        })}
      </div>
    </div>
    <div className="nutrition-meal-grid">{activeMeals.map((meal) =>
      <MealTile key={meal.slot} {...meal} {...{ assessment, openFood, canLog, Photo, profile, onSwap }} />)}</div>
  </div>;
}

function PlanningHero({ weekly, profile, priorityCount, onPlan, Photo }) {
  const Icon = weekly ? CalendarDays : Sparkles;
  return <header className={`nutrition-hero${weekly ? " is-weekly" : ""}`}>
    <div className="nutrition-hero-content">
      <span className="nutrition-hero-icon"><Icon size={22} aria-hidden="true" /></span>
      <h1>{weekly ? "Your 7-day meal plan" : "AI Diet Recommendations"}</h1>
      <p>{weekly ? "Explore meal options, portions and daily nutrient totals."
        : "Personalized daily dishes and micronutrient boosters ranked from your ML & dietary risk scores."}</p>
      <div className="nutrition-hero-actions">
        <span><Leaf size={14} aria-hidden="true" /> {profile.diet || "No preference"}</span>
        <span><Target size={14} aria-hidden="true" /> {profile.goal || "Balanced nutrition"}</span>
        {!weekly && priorityCount > 0 && <span><Sparkles size={14} aria-hidden="true" /> {priorityCount} nutrient priorities</span>}
        {onPlan && <button type="button" onClick={onPlan}>View 7-day plan <ArrowRight size={16} aria-hidden="true" /></button>}
      </div>
    </div>
    {Photo && <div className="nutrition-hero-art" aria-hidden="true">
      <Photo food="Chickpea salad bowl" loading="eager" />
    </div>}
  </header>;
}

export function PersonalizedPlanning({ assessment, profile, plan, loading, error, retry, openFood, targets, weekly, onPlan, Photo }) {
  const [dayIndex, setDayIndex] = useState(0);
  const [swapMap, setSwapMap] = useState({});
  const [saveState, setSaveState] = useState("");
  const [savedPlan, setSavedPlan] = useState(null);
  const [viewSaved, setViewSaved] = useState(false);

  const handleSwap = (slot, count) => {
    setSwapMap((prev) => ({ ...prev, [slot]: ((prev[slot] || 0) + 1) % count }));
  };

  async function savePlan() {
    setSaveState("Saving…");
    try {
      const compactDays = plan.days.map((d) => ({
        ...d,
        meals: d.meals.map(({ alternatives, ...rest }) => rest),
      }));
      const response = await fetch("/api/plans", {method:"POST", credentials:"include", headers:{"Content-Type":"application/json"}, body:JSON.stringify({days:compactDays})});
      if (!response.ok) throw new Error();
      setSavedPlan(await response.json());
      setSaveState("Plan saved. Track adherence in your dashboard.");
    } catch { setSaveState("Could not save plan. Try again."); }
  }
  async function loadPlan() {
    try {
      const response = await fetch("/api/plans/latest", {credentials:"include"});
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!result) { setSaveState("No saved plan yet."); return; }
      setSavedPlan(result); setViewSaved(true); setDayIndex(0);
    } catch { setSaveState("Could not load your saved plan."); }
  }
  const activePlan = weekly && viewSaved && savedPlan ? {...savedPlan, unknown: []} : plan;
  const current = activePlan?.days[weekly ? dayIndex : 0];
  const priorityCount = assessment.filter((item) => ["low_lab", "high_lab", "ml_flag", "dietary_flag", "intake_gap"].includes(item.action)).length;
  return <div className="nutrition-planning-page">
    <PlanningHero {...{ weekly, profile, priorityCount, onPlan, Photo }} />
    {weekly && plan && !plan.unknown.length && <p><button type="button" className="button primary-button" onClick={savePlan}>Save this 7-day plan</button> <span role="status">{saveState}</span></p>}
    {weekly && <p><button type="button" className="button secondary-button" onClick={viewSaved ? () => setViewSaved(false) : loadPlan}>{viewSaved ? "View current suggestions" : "View latest saved plan"}</button>{viewSaved && " Saved choices reflect your profile when the plan was created; recheck restrictions."}</p>}
    {!weekly && <NutritionEvidence assessment={assessment} compact />}
    {!weekly && <NutrientFoodSuggestions assessment={assessment} profile={profile} openFood={openFood}/>}
    <section className="nutrition-menu-section">
      {loading && <p role="status" className="panel nutrition-empty">Loading your meal options…</p>}
      {error && <p role="alert" className="panel nutrition-empty">The food catalogue could not load. <button className="link-button" onClick={retry}>Try again</button></p>}
      {!!activePlan?.unknown.length && <p className="panel nutrition-empty" role="status"><CircleAlert size={17} aria-hidden="true" /> Review these allergy entries in Profile before generating meals: <b>{activePlan.unknown.join(", ")}</b>.</p>}
      {current && !activePlan.unknown.length && <>
        {weekly && <nav className="nutrition-day-picker" aria-label="Plan day">{activePlan.days.map((day, index) => {
          const date = atNoon(day.date);
          return <button type="button" key={day.date} aria-pressed={dayIndex === index} onClick={() => { setDayIndex(index); setSwapMap({}); }}>
            <span>{dayName.format(date)}</span><strong>{tabDate.format(date)}</strong>
          </button>;
        })}</nav>}
        <header className="nutrition-section-heading">
          <span className="nutrition-glyph nutrition-leaf"><Utensils size={21} aria-hidden="true" /></span>
          <div><h2>{weekly ? dateLabel.format(atNoon(current.date)) : "Targeted today’s meal picks"}</h2>
            {!weekly && <p>{dateLabel.format(atNoon(current.date))} · Ranked for your active nutrient gaps &amp; dietary restrictions</p>}</div>
        </header>
        <DayOptions day={current} {...{ assessment, targets, openFood, Photo, profile, swapMap, onSwap: handleSwap }} canLog={!viewSaved && (!weekly || dayIndex === 0)}/>
        <p className="nutrition-plan-note">Portion estimates use your saved goals. Check ingredients and any cross-contact before choosing a dish.</p>
        {!!profile.conditions?.trim() && <p className="nutrition-plan-note">If you follow a clinician-prescribed diet, check these meal choices against it.</p>}
      </>}
    </section>
    {weekly && <NutrientFoodSuggestions assessment={assessment} profile={profile} openFood={openFood}/>}
  </div>;
}


const foodBasisLabels = {
  low_lab: "Low lab value",
  ml_flag: "ML screening flag",
  dietary_flag: "Dietary screening gap",
  intake_gap: "Food intake below target",
  symptoms: "Possible symptom link",
};

function NutrientFoodSuggestions({ assessment, profile, openFood }) {
  const primary = nutrientFoodOptions(assessment, profile);
  const preventiveFallback = !primary.foods.length && !primary.unavailable.length
    ? nutrientFoodOptions(
        assessment.filter((item) => ["iron", "vitamin_d", "vitamin_c", "vitamin_b12", "folate", "zinc", "calcium"].includes(item.key))
          .map((item) => ({ ...item, action: "intake_gap" })),
        profile
      )
    : null;
  const { foods, unavailable } = preventiveFallback || primary;
  const isPreventive = !!preventiveFallback;
  if (!foods.length && !unavailable.length) return null;
  const hasSymptomSuggestions = !isPreventive && foods.some(({ basis }) => basis === "symptoms");
  return <section className="panel nutrition-evidence-panel">
    <header className="nutrition-section-heading"><span className="nutrition-glyph nutrition-sun"><Leaf size={21} aria-hidden="true" /></span>
      <div><h2>{isPreventive ? "Preventive micronutrient boosters" : "Suggested foods for your nutrition priorities"}</h2>
        <p>{isPreventive
          ? "Diet-safe foods rich in common micronutrients while you log meals or blood tests."
          : "Targeted single foods you can add alongside your meals. Click Log serving to track intake immediately."}</p></div>
    </header>
    {hasSymptomSuggestions && <p className="nutrition-plan-note">Symptoms can have several causes. These food ideas support your intake while you review the possible links.</p>}
    {!!foods.length && <div className="nutrition-evidence-grid">
      {(isPreventive ? foods.slice(0, 6) : foods).map((food) => <article key={`${food.key}:${food.name}`} className={`nutrition-evidence-card ${food.basis === "symptoms" ? "nutrition-violet" : "nutrition-leaf"}`}>
        <span className="nutrition-status">{food.label} · {isPreventive ? "Everyday booster" : foodBasisLabels[food.basis]}</span>
        <h3>{food.name}</h3>
        {food.amount == null ? <p className="nutrition-main-value">{food.portion} for {food.label} per serving</p>
          : <p className="nutrition-main-value"><strong>{formatAmount(food.amount)}</strong> <span>{food.unit} estimated · {food.portion}</span></p>}
        <p className="nutrition-food-idea">{food.mealIdea}</p>
        {food.basis === "symptoms" && <p className="nutrition-plan-note">Related symptoms: {food.symptoms.join(", ")}</p>}
        <div className="nutrition-booster-footer">
          <a className="nutrition-detail-button" href={food.link} target="_blank" rel="noreferrer">Nutrient source <ArrowRight size={14} aria-hidden="true" /></a>
          {openFood && (
            <button
              type="button"
              className="nutrition-swap-btn"
              onClick={() => openFood({
                name: food.name,
                portion: food.portion,
                category: "Snacks",
                calories: 65,
                protein: 4,
                carbs: 6,
                fat: 2,
                fiber: 2,
                iron: food.key === "iron" ? (food.amount || 3) : 0.6,
                vitamin_d: food.key === "vitamin_d" ? (food.amount || 0) : 0,
                vitamin_c: food.key === "vitamin_c" ? food.amount : null,
                vitamin_b12: food.key === "vitamin_b12" ? (food.amount || 0) : 0,
                folate: food.key === "folate" ? food.amount : null,
                zinc: food.key === "zinc" ? food.amount : null,
                vitamin_a: food.key === "vitamin_a" ? food.amount : null,
                vitamin_e: food.key === "vitamin_e" ? food.amount : null,
                calcium: food.key === "calcium" ? food.amount : null,
                magnesium: food.key === "magnesium" ? food.amount : null,
              }, "Snacks")}
            >
              <Plus size={12} aria-hidden="true" /> Log
            </button>
          )}
        </div>
      </article>)}
    </div>}
    {!!unavailable.length && <p className="nutrition-plan-note">Food matches unavailable for {unavailable.join(", ")} with your saved diet and restrictions.</p>}
    {foods.some(({ basis }) => basis === "low_lab") && <p className="nutrition-plan-note">Review out-of-range lab results with a clinician.</p>}
  </section>;
}
