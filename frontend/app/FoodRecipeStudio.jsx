"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check, CheckCircle2, ChefHat, Clock3, Flame, Pause, Play, Plus,
  RotateCcw, Search, ShieldCheck, Sparkles, Utensils, X,
} from "lucide-react";
import { formatAmount, nutrientFoodExamples, planningRestrictions, recipePermitted } from "./nutritionPlanning";

function classifyDietType(item) {
  const explicit = String(item.diet || "").toLowerCase();
  if (explicit === "non-vegetarian" || explicit === "non-veg") return "Non-veg";
  if (explicit === "eggetarian") return "Eggetarian";
  if (explicit === "vegetarian") return "Vegetarian";
  if (explicit === "vegan") return "Vegan";
  const tags = new Set([...(item.ingredients || [])].map((t) => String(t).toLowerCase()));
  const text = [item.name, item.recipe_ingredients, ...(item.ingredientsList || [])].join(" ").toLowerCase();
  if (tags.has("chicken") || tags.has("fish") || tags.has("shellfish") || /\b(chicken|fish|salmon|mutton|meat|prawn|beef|pork|turkey)\b/.test(text)) {
    return "Non-veg";
  }
  if (tags.has("egg") || /\b(egg|eggs|anda|omelette)\b/.test(text)) return "Eggetarian";
  if (tags.has("milk") || /\b(milk|paneer|curd|yogurt|dahi|ghee|cheese|butter)\b/.test(text)) return "Vegetarian";
  return "Vegan";
}

function isFoodPermittedForProfile(item, profile, restrictions) {
  if (restrictions.unknown?.length) return false;
  if (Array.isArray(item.ingredients) && item.ingredients.length && !item.ingredientsList?.length) {
    return restrictions.permits(item);
  }
  const diet = String(profile?.diet || "").toLowerCase();
  const dietType = classifyDietType(item);
  if ((diet === "vegan" || diet === "vegetarian" || diet === "eggetarian") && dietType === "Non-veg") return false;
  if ((diet === "vegan" || diet === "vegetarian") && dietType === "Eggetarian") return false;
  if (diet === "vegan" && dietType === "Vegetarian") return false;
  const textIngs = (item.ingredientsList || String(item.recipe_ingredients || "").split(",")).map((s) => ({ name: String(s || item.name) }));
  return recipePermitted({ ingredients: textIngs.length ? textIngs : [{ name: item.name }] }, profile);
}

const NUTRIENT_META = {
  iron: { label: "Iron", unit: "mg", aliases: ["iron", "ferritin", "anemia", "anaemia", "hemoglobin", "haemoglobin", "low iron"] },
  vitamin_d: { label: "Vitamin D", unit: "µg", aliases: ["vitamin d", "vit d", "d3", "sunshine", "25ohd"] },
  vitamin_c: { label: "Vitamin C", unit: "mg", aliases: ["vitamin c", "vit c", "ascorbic", "immunity"] },
  vitamin_b12: { label: "Vitamin B12", unit: "µg", aliases: ["vitamin b12", "vit b12", "b12", "b-12", "cobalamin"] },
  folate: { label: "Folate", unit: "µg DFE", aliases: ["folate", "folic", "folic acid", "vitamin b9", "b9"] },
  zinc: { label: "Zinc", unit: "mg", aliases: ["zinc"] },
  vitamin_a: { label: "Vitamin A", unit: "µg RAE", aliases: ["vitamin a", "vit a", "retinol", "vision"] },
  vitamin_e: { label: "Vitamin E", unit: "mg", aliases: ["vitamin e", "vit e", "tocopherol"] },
  calcium: { label: "Calcium", unit: "mg", aliases: ["calcium", "bones", "bone health"] },
  magnesium: { label: "Magnesium", unit: "mg", aliases: ["magnesium"] },
  protein: { label: "Protein", unit: "g", aliases: ["protein", "muscle", "strength", "recovery"] },
  fiber: { label: "Fiber", unit: "g", aliases: ["fiber", "fibre", "digestion", "constipation"] },
  carbs: { label: "Carbs", unit: "g", aliases: ["carbs", "carbohydrates", "energy", "tired", "fatigue"] },
};

const QUICK_NUTRIENT_CHIPS = [
  "Iron", "Vitamin D", "Vitamin C", "Vitamin B12", "Folate", "Zinc", "Calcium", "Magnesium", "Vitamin A", "Protein", "Fiber",
];

function detectNutrientQuery(rawText) {
  const clean = String(rawText || "").toLowerCase().trim().replace(/\s+/g, " ");
  if (!clean) return null;
  for (const [key, meta] of Object.entries(NUTRIENT_META)) {
    if (clean === key || clean === meta.label.toLowerCase()) return key;
    if (meta.aliases.some((alias) => clean === alias || clean.includes(alias))) return key;
  }
  return null;
}

function buildStepsForFood(food) {
  if (Array.isArray(food.steps) && food.steps.length) return food.steps;
  const list = Array.isArray(food.ingredientsList)
    ? food.ingredientsList
    : String(food.recipe_ingredients || "").split(",").map((s) => s.trim()).filter(Boolean);
  const name = food.name || food.food_name || "this dish";
  if (!list.length) {
    return [
      `Prepare fresh ingredients for ${name} and measure ${food.portion || "1 serving"}.`,
      `Cook gently using minimal oil and balanced spices until tender and aromatic.`,
      `Plate warm and serve fresh with a squeeze of lemon or side herbs to support nutrient absorption.`,
    ];
  }
  const primary = list.slice(0, 2).join(" & ");
  const aromatics = list.slice(2).join(", ") || "mild herbs and spices";
  return [
    `Wash, soak or chop the base ingredients (${primary}) so cooking is even and quick.`,
    `Warm a teaspoon of oil in a pan and temper ${aromatics} for 30–60 seconds until fragrant.`,
    `Combine ${primary} with spices and simmer/cook on medium heat until cooked through.`,
    `Portion ${food.portion || "1 serving"} cleanly into a bowl/plate and serve fresh.`,
  ];
}

function buildIngredientsList(food) {
  if (Array.isArray(food.ingredientsList) && food.ingredientsList.length) return food.ingredientsList;
  const raw = String(food.recipe_ingredients || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (raw.length) return raw.map((item) => item.charAt(0).toUpperCase() + item.slice(1));
  return [`${food.portion || "1 serving"} ${food.name}`, "1 tsp cooking oil or ghee (per diet)", "Seasonal herbs and spices to taste"];
}

function topNutrientTag(food) {
  const candidates = [
    ["iron", "Iron", "mg", 2.0],
    ["vitamin_c", "Vit C", "mg", 12],
    ["vitamin_b12", "Vit B12", "µg", 0.4],
    ["vitamin_d", "Vit D", "µg", 1.0],
    ["calcium", "Calcium", "mg", 110],
    ["folate", "Folate", "µg", 60],
    ["zinc", "Zinc", "mg", 1.6],
    ["vitamin_a", "Vit A", "µg", 90],
    ["magnesium", "Mg", "mg", 65],
    ["protein", "Protein", "g", 12],
  ];
  const picks = candidates
    .filter(([k, , , min]) => Number(food[k] || 0) >= min)
    .slice(0, 3)
    .map(([, label]) => label);
  return picks.length ? picks.join(" · ") : (food.focus || `${food.category || "Balanced"} meal`);
}

function InteractiveRecipeModal({ recipe, defaultMeal, profile, api, onClose, onLog }) {
  const [scale, setScale] = useState(1);
  const [meal, setMeal] = useState(recipe.category || defaultMeal || "Lunch");
  const [checkedIng, setCheckedIng] = useState([]);
  const [doneSteps, setDoneSteps] = useState([]);
  const [logging, setLogging] = useState(false);
  const [logged, setLogged] = useState(false);
  const [onlineRecipes, setOnlineRecipes] = useState(null);
  const [loadingOnline, setLoadingOnline] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);

  const ingredients = useMemo(() => buildIngredientsList(recipe), [recipe]);
  const steps = useMemo(() => buildStepsForFood(recipe), [recipe]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!timerRunning || secondsLeft <= 0) {
      if (secondsLeft === 0 && timerRunning) setTimerRunning(false);
      return;
    }
    const id = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [timerRunning, secondsLeft]);

  const toggleIndex = (arr, setter, idx) =>
    setter((cur) => (cur.includes(idx) ? cur.filter((x) => x !== idx) : [...cur, idx]));

  const scaledValue = (val, decimals = 1) => {
    if (val == null || !Number.isFinite(Number(val))) return null;
    const n = Number(val) * scale;
    return decimals === 0 ? Math.round(n) : Number(n.toFixed(decimals));
  };

  async function loadOnlineInstructions() {
    if (loadingOnline || onlineRecipes !== null) return;
    setLoadingOnline(true);
    try {
      const q = (recipe.name || "").split(/\bwith\b|\band\b/i)[0].trim();
      const res = await api(`/api/recipes?q=${encodeURIComponent(q)}`);
      const safe = (res?.recipes || []).filter((r) => recipePermitted(r, profile));
      setOnlineRecipes(safe);
    } catch {
      setOnlineRecipes([]);
    } finally {
      setLoadingOnline(false);
    }
  }

  async function handleLog() {
    setLogging(true);
    try {
      const payload = {
        ...recipe,
        food_name: recipe.name,
        name: recipe.name,
        portion: scale === 1 ? (recipe.portion || "1 serving") : `${scale}× (${recipe.portion || "1 serving"})`,
        calories: scaledValue(recipe.calories, 0) || 0,
        protein: scaledValue(recipe.protein, 1) || 0,
        carbs: scaledValue(recipe.carbs, 1) || 0,
        fat: scaledValue(recipe.fat, 1) || 0,
        fiber: scaledValue(recipe.fiber, 1) || 0,
        iron: scaledValue(recipe.iron, 2) || 0,
        vitamin_d: scaledValue(recipe.vitamin_d, 2) ?? 0,
        vitamin_c: scaledValue(recipe.vitamin_c, 2),
        vitamin_b12: scaledValue(recipe.vitamin_b12, 2) || 0,
        folate: scaledValue(recipe.folate, 1),
        zinc: scaledValue(recipe.zinc, 2),
        vitamin_a: scaledValue(recipe.vitamin_a, 1),
        vitamin_e: scaledValue(recipe.vitamin_e, 2),
        calcium: scaledValue(recipe.calcium, 1),
        magnesium: scaledValue(recipe.magnesium, 1),
      };
      await onLog(payload, meal);
      setLogged(true);
    } finally {
      setLogging(false);
    }
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");
  const stepPct = steps.length ? Math.round((doneSteps.length / steps.length) * 100) : 0;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="panel interactive-recipe-modal" role="dialog" aria-modal="true" aria-labelledby="interactive-recipe-title">
        <div className="modal-head">
          <div>
            <span className="eyebrow"><ChefHat size={13} /> INTERACTIVE RECIPE GUIDE</span>
            <h2 id="interactive-recipe-title">{recipe.name}</h2>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              {recipe.portion || "1 serving"} base · {topNutrientTag(recipe)}
            </p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close recipe"><X size={20} /></button>
        </div>

        <div className="recipe-scaler-bar">
          <div>
            <small>Servings multiplier</small>
            <div className="recipe-scale-pills">
              {[0.5, 1, 1.5, 2, 3].map((mult) => (
                <button
                  type="button"
                  key={mult}
                  className={scale === mult ? "is-active" : ""}
                  onClick={() => setScale(mult)}
                >
                  {mult}×
                </button>
              ))}
            </div>
          </div>
          <div className="prep-timer-box">
            <small><Clock3 size={13} /> Kitchen timer</small>
            <div className="prep-timer-controls">
              <b>{mm}:{ss}</b>
              {[2, 5, 10].map((min) => (
                <button type="button" key={min} onClick={() => { setSecondsLeft(min * 60); setTimerRunning(true); }}>{min}m</button>
              ))}
              <button type="button" onClick={() => secondsLeft > 0 && setTimerRunning((r) => !r)} aria-label={timerRunning ? "Pause timer" : "Start timer"}>
                {timerRunning ? <Pause size={12} /> : <Play size={12} />}
              </button>
              <button type="button" onClick={() => { setTimerRunning(false); setSecondsLeft(0); }} aria-label="Reset timer">
                <RotateCcw size={12} />
              </button>
            </div>
          </div>
        </div>

        <div className="recipe-macro-ribbon">
          <span><b>{scaledValue(recipe.calories, 0) ?? "—"}</b> kcal</span>
          <span><b>{scaledValue(recipe.protein, 1) ?? "—"} g</b> Protein</span>
          <span><b>{scaledValue(recipe.carbs, 1) ?? "—"} g</b> Carbs</span>
          <span><b>{scaledValue(recipe.fiber, 1) ?? "—"} g</b> Fiber</span>
          <span><b>{scaledValue(recipe.iron, 1) ?? "—"} mg</b> Iron</span>
          {recipe.vitamin_c != null && <span><b>{scaledValue(recipe.vitamin_c, 0)} mg</b> Vit C</span>}
          {recipe.calcium != null && <span><b>{scaledValue(recipe.calcium, 0)} mg</b> Calcium</span>}
          {recipe.vitamin_b12 > 0 && <span><b>{scaledValue(recipe.vitamin_b12, 1)} µg</b> B12</span>}
        </div>

        <div className="recipe-interactive-cols">
          <div className="recipe-checklist-box">
            <div className="recipe-col-head">
              <h4>Ingredients checklist</h4>
              <small>{checkedIng.length}/{ingredients.length} ready</small>
            </div>
            <ul>
              {ingredients.map((item, idx) => {
                const isDone = checkedIng.includes(idx);
                return (
                  <li key={idx}>
                    <button type="button" className={`step-check-item${isDone ? " is-done" : ""}`} onClick={() => toggleIndex(checkedIng, setCheckedIng, idx)}>
                      <span className="step-checkbox">{isDone ? <Check size={12} /> : null}</span>
                      <span>{item}{scale !== 1 ? ` (×${scale})` : ""}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="recipe-steps-box">
            <div className="recipe-col-head">
              <h4>Step-by-step cooking</h4>
              <small>{doneSteps.length}/{steps.length} done ({stepPct}%)</small>
            </div>
            <div className="progress-track" style={{ marginBottom: 10 }}><span style={{ width: `${stepPct}%` }} /></div>
            <ol>
              {steps.map((text, idx) => {
                const isDone = doneSteps.includes(idx);
                return (
                  <li key={idx}>
                    <button type="button" className={`step-check-item${isDone ? " is-done" : ""}`} onClick={() => toggleIndex(doneSteps, setDoneSteps, idx)}>
                      <span className="step-num">{isDone ? <Check size={12} /> : idx + 1}</span>
                      <span>{text}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>

        <div className="recipe-online-section">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <small className="muted">Want an alternate global variation from TheMealDB open recipe API?</small>
            <button type="button" className="deficiency-edit-button" onClick={loadOnlineInstructions} disabled={loadingOnline}>
              {loadingOnline ? "Loading TheMealDB…" : onlineRecipes !== null ? "Open API checked" : "Load Open API instructions"}
            </button>
          </div>
          {Array.isArray(onlineRecipes) && (
            onlineRecipes.length ? (
              <div className="recipe-online-card">
                <b>{onlineRecipes[0].name} (TheMealDB · Diet-checked)</b>
                <p>{onlineRecipes[0].instructions}</p>
              </div>
            ) : (
              <p className="muted" style={{ margin: "6px 0 0" }}>No extra diet-compatible variation returned for this Indian dish; follow the steps above.</p>
            )
          )}
        </div>

        <div className="recipe-modal-actions">
          <label className="recipe-meal-select">
            Log to
            <select value={meal} onChange={(e) => setMeal(e.target.value)}>
              <option>Breakfast</option>
              <option>Lunch</option>
              <option>Snacks</option>
              <option>Dinner</option>
            </select>
          </label>
          {logged && <span className="recipe-added"><CheckCircle2 size={15} /> Logged {scale}× to {meal}</span>}
          <button type="button" className="button primary-button" disabled={logging} onClick={handleLog}>
            <Plus size={16} />{logging ? "Adding…" : `Add ${scale === 1 ? "" : `${scale}× `}to diary`}
          </button>
        </div>
      </section>
    </div>
  );
}

export default function FoodRecipeStudio({ profile, assessment = [], planFoods, legacyLibrary = [], addEntry, api, FoodPhoto, onEditPreference }) {
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [mealFilter, setMealFilter] = useState("All");
  const [dietFilter, setDietFilter] = useState("All");
  const [showRestricted, setShowRestricted] = useState(false);
  const [showAllSafe, setShowAllSafe] = useState(false);
  const [activeRecipe, setActiveRecipe] = useState(null);
  const [addedName, setAddedName] = useState("");
  const [apiSearchFood, setApiSearchFood] = useState(null);
  const [apiSearchRejected, setApiSearchRejected] = useState("");
  const [searching, setSearching] = useState(false);

  const restrictions = useMemo(() => planningRestrictions(profile), [profile]);
  const profileDiet = String(profile?.diet || "").toLowerCase();

  const allowedDietTabs = useMemo(() => {
    if (profileDiet === "vegan") return ["All", "Vegan"];
    if (profileDiet === "vegetarian") return ["All", "Vegetarian", "Vegan"];
    if (profileDiet === "eggetarian") return ["All", "Eggetarian", "Vegetarian", "Vegan"];
    return ["All", "Non-veg", "Eggetarian", "Vegetarian", "Vegan"];
  }, [profileDiet]);

  useEffect(() => {
    if (!allowedDietTabs.includes(dietFilter)) setDietFilter("All");
  }, [allowedDietTabs, dietFilter]);

  // Combine curated Indian planning foods + recipe library + ODS micronutrient boosters filtered by diet preference
  const catalog = useMemo(() => {
    const map = new Map();
    for (const item of planFoods || []) {
      const permitted = isFoodPermittedForProfile(item, profile, restrictions);
      const dietType = classifyDietType(item);
      map.set(item.name.toLowerCase(), {
        ...item,
        dietType,
        allowed: permitted,
        ingredientsList: buildIngredientsList(item),
        steps: buildStepsForFood(item),
        focus: topNutrientTag(item),
      });
    }
    for (const r of legacyLibrary) {
      const key = r.name.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        map.set(key, {
          ...existing,
          ingredientsList: r.ingredients,
          steps: r.steps,
          tags: r.tags,
          keywords: r.keywords,
          focus: r.focus || existing.focus,
        });
      } else {
        const enriched = { ...r, category: r.meal, ingredientsList: r.ingredients };
        const dietType = classifyDietType(enriched);
        const allowed = isFoodPermittedForProfile(enriched, profile, restrictions);
        map.set(key, {
          ...enriched,
          dietType,
          allowed,
          focus: r.focus,
        });
      }
    }
    // Include single-food micronutrient boosters (e.g., UV mushrooms for vegan Vit D, nutritional yeast for B12)
    for (const ex of nutrientFoodExamples) {
      const key = ex.name.toLowerCase();
      if (map.has(key)) continue;
      const meta = NUTRIENT_META[ex.key];
      const booster = {
        name: ex.name,
        portion: ex.portion,
        category: "Snacks",
        ingredients: ex.ingredients,
        recipe_ingredients: ex.name.toLowerCase(),
        [ex.key]: ex.amount ?? null,
        calories: 65,
        protein: 4,
        carbs: 6,
        fat: 2,
        fiber: 2,
        iron: ex.key === "iron" ? ex.amount : 0.8,
        focus: `${meta?.label || ex.key}${ex.amount != null ? ` (${ex.amount} ${meta?.unit || ""})` : ""}`,
        steps: [
          ex.mealIdea,
          `Check labels carefully if selecting fortified products (${ex.portion}).`,
          `Pair with whole grains or vitamin C–rich produce for balanced absorption.`,
        ],
        ingredientsList: [`${ex.portion} ${ex.name}`],
        isBooster: true,
      };
      map.set(key, {
        ...booster,
        dietType: classifyDietType(booster),
        allowed: restrictions.permits(ex),
      });
    }
    return Array.from(map.values());
  }, [planFoods, legacyLibrary, restrictions, profile]);

  const permittedFoods = useMemo(() => catalog.filter((item) => item.allowed), [catalog]);
  const restrictedFoods = useMemo(() => catalog.filter((item) => !item.allowed), [catalog]);

  // Top recommended picks mapped to user's detected nutrient needs + dietary preference + goal
  const gapPriorities = useMemo(() => {
    return assessment
      .filter((item) => ["low_lab", "ml_flag", "intake_gap", "symptoms"].includes(item.action))
      .slice(0, 4);
  }, [assessment]);

  const recommendedFoods = useMemo(() => {
    if (!permittedFoods.length) return [];
    const weights = { low_lab: 3, ml_flag: 2.2, intake_gap: 1.5, symptoms: 0.8 };
    const isWeightGoal = String(profile?.goal || "").toLowerCase().includes("weight");
    return permittedFoods
      .filter((f) => !f.isBooster)
      .map((food) => {
        let score = 0;
        const reasons = [];
        for (const gap of gapPriorities) {
          const val = Number(food[gap.key] || 0);
          const target = gap.intake?.target || 100;
          if (val > 0 && target > 0) {
            const share = Math.min(1, val / target);
            score += share * (weights[gap.action] || 1);
            if (share >= 0.12) reasons.push(`${gap.label}: ${formatAmount(val)} ${gap.unit}`);
          }
        }
        // Favor the user's preferred diet tier when they are non-vegetarian or eggetarian
        if (profileDiet === "non-vegetarian" && food.dietType === "Non-veg") score += 0.45;
        if (profileDiet === "eggetarian" && food.dietType === "Eggetarian") score += 0.4;
        if (isWeightGoal && Number(food.calories || 0) <= 360) score += 0.25;
        return { ...food, recScore: score, recReasons: reasons.slice(0, 2) };
      })
      .sort((a, b) => b.recScore - a.recScore)
      .slice(0, 4);
  }, [permittedFoods, gapPriorities, profileDiet, profile?.goal]);

  const activeNutrientKey = useMemo(() => detectNutrientQuery(submitted), [submitted]);
  const activeNutrientMeta = activeNutrientKey ? NUTRIENT_META[activeNutrientKey] : null;

  const filteredFoods = useMemo(() => {
    let base = permittedFoods.filter((f) => {
      const mealOk = mealFilter === "All" || String(f.category || "").toLowerCase() === mealFilter.toLowerCase();
      const dietOk = dietFilter === "All" || f.dietType === dietFilter;
      return mealOk && dietOk;
    });

    if (activeNutrientKey) {
      return [...base]
        .filter((f) => Number(f[activeNutrientKey] || 0) > 0)
        .sort((a, b) => Number(b[activeNutrientKey] || 0) - Number(a[activeNutrientKey] || 0));
    }

    const q = submitted.toLowerCase().trim();
    if (!q) return base.filter((f) => !f.isBooster);
    const words = q.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
    const matched = base.filter((f) => {
      const hay = [
        f.name, f.category, f.dietType, f.focus, f.recipe_ingredients,
        ...(f.tags || []), ...(f.keywords || []), ...(f.ingredientsList || []),
      ].join(" ").toLowerCase();
      return hay.includes(q) || words.some((w) => hay.includes(w));
    });
    if (apiSearchFood && !matched.length) return [apiSearchFood];
    return matched;
  }, [permittedFoods, mealFilter, dietFilter, activeNutrientKey, submitted, apiSearchFood]);

  async function handleSearch(e) {
    e.preventDefault();
    const text = query.trim();
    setSubmitted(text);
    setApiSearchFood(null);
    setApiSearchRejected("");
    if (!text || detectNutrientQuery(text)) return;
    const localPermitted = permittedFoods.some((f) => f.name.toLowerCase().includes(text.toLowerCase()));
    if (localPermitted) return;
    const localRestricted = restrictedFoods.find((f) => f.name.toLowerCase().includes(text.toLowerCase()));
    if (localRestricted) {
      setApiSearchRejected(`"${localRestricted.name}" (${localRestricted.dietType}) is excluded by your ${profile.diet || "diet"} / allergy preferences.`);
      return;
    }
    setSearching(true);
    try {
      const foods = await api(`/api/foods?q=${encodeURIComponent(text)}`);
      const safeHit = (foods || []).find((hit) =>
        isFoodPermittedForProfile({ name: hit.name || hit.food_name || text, ingredientsList: [hit.name || hit.food_name || text] }, profile, restrictions)
      );
      if (safeHit) {
        const candidate = {
          ...safeHit,
          name: safeHit.name || safeHit.food_name || text,
          allowed: true,
          category: safeHit.category || "Lunch",
          ingredientsList: [`${safeHit.portion || "1 serving"} of ${safeHit.name || text}`, "Whole grain or seasonal vegetables", "Herbs & lemon to taste"],
          focus: safeHit.source === "usda" ? "USDA Database Match" : "Food Database Match",
        };
        candidate.dietType = classifyDietType(candidate);
        setApiSearchFood(candidate);
      } else if (foods?.length) {
        setApiSearchRejected(`Database matches for "${text}" were excluded by your ${profile.diet || "diet"} or allergy preferences.`);
      }
    } catch { /* ignore fallback */ }
    finally { setSearching(false); }
  }

  function pickChip(chipText) {
    setQuery(chipText);
    setSubmitted(chipText);
    setApiSearchFood(null);
    setApiSearchRejected("");
  }

  async function quickLog(food, mealSlot) {
    await addEntry({ ...food, food_name: food.name, name: food.name }, mealSlot || food.category || "Lunch");
    setAddedName(food.name);
  }

  const visibleFoods = showAllSafe ? filteredFoods : filteredFoods.slice(0, 9);

  return (
    <>
      <PageTitleCopy
        eyebrow="PERSONALIZED RECIPES & SAFE FOODS"
        title="Food Recipe & Smart Food Finder"
        subtitle="Explore deficiency-recommended dishes, every food safe for your diet, interactive cooking steps, and nutrient search."
      />

      <section className="panel recipe-search-panel">
        <div className="recipe-search-copy">
          <span className="heading-icon"><Search size={18} /></span>
          <div>
            <h2>Search by food name OR nutrient (e.g. “Iron”, “Vitamin D”, “B12”, “Calcium”)</h2>
            <p>Type any nutrient to see the richest foods you can safely eat, or search a dish for interactive cooking instructions.</p>
          </div>
        </div>
        <form className="recipe-search-form" onSubmit={handleSearch}>
          <div className="recipe-query">
            <Search size={18} />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value.trim()) { setSubmitted(""); setApiSearchFood(null); }
              }}
              placeholder="Try: Iron, Vitamin C, Vitamin D, B12, Calcium, Paneer, Chilla…"
              aria-label="Search by nutrient name or food dish"
            />
            {submitted && (
              <button type="button" className="icon-button" onClick={() => { setQuery(""); setSubmitted(""); setApiSearchFood(null); }} aria-label="Clear search">
                <X size={16} />
              </button>
            )}
            <button className="button primary-button" disabled={searching}>
              <Sparkles size={16} />{searching ? "Searching…" : "Find foods & recipes"}
            </button>
          </div>
        </form>
        <div className="recipe-chips" aria-label="Search by nutrient">
          {QUICK_NUTRIENT_CHIPS.map((chip) => (
            <button
              type="button"
              key={chip}
              className={submitted.toLowerCase() === chip.toLowerCase() ? "is-selected" : ""}
              onClick={() => pickChip(chip)}
            >
              {chip}
            </button>
          ))}
        </div>
      </section>

      <div className="recipe-safe-banner">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <ShieldCheck size={18} />
          <div>
            <b>{permittedFoods.length} foods matched to your food preference</b>
            <small style={{ display: "block" }}>
              Diet: <strong>{profile.diet || "No restriction"}</strong> · Allergies: <strong>{profile.allergies || "None"}</strong> · Goal: <strong>{profile.goal || "Balanced"}</strong>
              {restrictedFoods.length > 0 && ` (${restrictedFoods.length} restricted excluded)`}
            </small>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {onEditPreference && (
            <button type="button" className="deficiency-edit-button" onClick={onEditPreference}>
              Change food preference
            </button>
          )}
          {restrictedFoods.length > 0 && (
            <button type="button" className="deficiency-edit-button" onClick={() => setShowRestricted((v) => !v)}>
              {showRestricted ? "Hide excluded" : `View ${restrictedFoods.length} excluded`}
            </button>
          )}
        </div>
      </div>

      {showRestricted && restrictedFoods.length > 0 && (
        <section className="panel" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 14 }}>Excluded from your diet / allergy preferences</h3>
          <div className="dashboard-micro-pills">
            {restrictedFoods.map((item) => (
              <span className="dashboard-micro-pill" key={item.name} style={{ background: "rgba(244,63,94,0.09)", color: "#be123c" }}>
                ✕ {item.name} ({item.category})
              </span>
            ))}
          </div>
        </section>
      )}

      {!submitted && recommendedFoods.length > 0 && (
        <section style={{ marginBottom: 18 }}>
          <div className="recipe-results-heading">
            <div>
              <span className="eyebrow"><Flame size={12} /> RECOMMENDED FOR YOUR PROFILE &amp; GAPS</span>
              <h2>Top recommended foods for you</h2>
              <p>
                {gapPriorities.length
                  ? `Prioritized for your flagged/low targets: ${gapPriorities.map((g) => g.label).join(", ")}`
                  : "Balanced nutrient-dense Indian meals matched to your dietary profile"}
              </p>
            </div>
          </div>
          <div className="recipe-recommended-grid">
            {recommendedFoods.map((food) => (
              <article className="panel recipe-studio-card is-recommended" key={`rec-${food.name}`}>
                <div className="recipe-card-top">
                  <div className="recipe-emoji"><FoodPhoto food={food.name} alt={food.name} /></div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                      <span className="pill">{food.category || "Recommended"}</span>
                      <span className={`pill pill-diet-${(food.dietType || "Vegan").toLowerCase().replace(/[^a-z]/g, "")}`}>{food.dietType}</span>
                    </div>
                    <h3>{food.name}</h3>
                    <small className="muted">{food.portion} · {Math.round(food.calories || 0)} kcal</small>
                  </div>
                </div>
                {food.recReasons?.length > 0 ? (
                  <p className="recipe-rec-why"><Sparkles size={13} /> Supports {food.recReasons.join(" · ")}</p>
                ) : (
                  <p className="recipe-rec-why"><Sparkles size={13} /> {food.focus}</p>
                )}
                <div className="recipe-card-actions">
                  <button type="button" className="button secondary-button" onClick={() => setActiveRecipe(food)}>
                    <ChefHat size={15} /> Interactive recipe
                  </button>
                  <button type="button" className="button primary-button" onClick={() => quickLog(food)}>
                    <Plus size={15} /> {addedName === food.name ? "Added!" : "Add"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <div className="recipe-results-heading">
        <div>
          <span className="eyebrow">
            {activeNutrientMeta
              ? `RICH IN ${activeNutrientMeta.label.toUpperCase()} · SAFE FOR YOU`
              : submitted
                ? `SEARCH RESULTS FOR “${submitted.toUpperCase()}”`
                : "ALL SAFE DISHES FOR YOUR PROFILE"}
          </span>
          <h2>
            {activeNutrientMeta
              ? `Best foods you can eat for ${activeNutrientMeta.label}`
              : "Browse foods you can eat"}
          </h2>
          <p>Click “Interactive recipe” on any dish for scalable portions, prep timer, and step-by-step instructions.</p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-end" }}>
          <div className="recipe-slot-tabs" role="tablist" aria-label="Filter safe foods by meal slot">
            {["All", "Breakfast", "Lunch", "Snacks", "Dinner"].map((slot) => (
              <button
                type="button"
                key={slot}
                role="tab"
                aria-selected={mealFilter === slot}
                className={mealFilter === slot ? "is-active" : ""}
                onClick={() => { setMealFilter(slot); setShowAllSafe(false); }}
              >
                {slot}
              </button>
            ))}
          </div>
          {allowedDietTabs.length > 2 && (
            <div className="recipe-slot-tabs" role="tablist" aria-label="Filter by food preference">
              {allowedDietTabs.map((d) => (
                <button
                  type="button"
                  key={d}
                  role="tab"
                  aria-selected={dietFilter === d}
                  className={dietFilter === d ? "is-active is-diet" : ""}
                  onClick={() => { setDietFilter(d); setShowAllSafe(false); }}
                >
                  {d === "All" ? "All preferred" : d}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {apiSearchRejected && (
        <div className="error-banner" style={{ marginBottom: 14 }}>
          {apiSearchRejected}
        </div>
      )}

      {filteredFoods.length ? (
        <>
          <div className="recipe-studio-grid">
            {visibleFoods.map((food) => {
              const highlightVal = activeNutrientMeta && food[activeNutrientKey] != null
                ? `${formatAmount(food[activeNutrientKey])} ${activeNutrientMeta.unit} ${activeNutrientMeta.label}`
                : food.focus;
              return (
                <article className="panel recipe-studio-card" key={food.name}>
                  <div className="recipe-card-top">
                    <div className="recipe-emoji"><FoodPhoto food={food.name} alt={food.name} /></div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                        <span className="pill">{food.category || "Meal"}</span>
                        <span className={`pill pill-diet-${(food.dietType || "Vegan").toLowerCase().replace(/[^a-z]/g, "")}`}>{food.dietType}</span>
                      </div>
                      <h3>{food.name}</h3>
                      <small className="muted">
                        {food.portion} · {Math.round(food.calories || 0)} kcal · {Number(food.protein || 0).toFixed(0)}g protein
                      </small>
                    </div>
                  </div>
                  <p className="recipe-highlight-tag"><Utensils size={13} /> {highlightVal}</p>
                  <div className="recipe-card-actions">
                    <button type="button" className="button secondary-button" onClick={() => setActiveRecipe(food)}>
                      <ChefHat size={15} /> Interactive recipe
                    </button>
                    <button type="button" className="button primary-button" onClick={() => quickLog(food)}>
                      <Plus size={15} /> {addedName === food.name ? "Added!" : "Log meal"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          {filteredFoods.length > 9 && (
            <div className="recipe-show-more-row">
              <button type="button" className="button secondary-button" onClick={() => setShowAllSafe((v) => !v)}>
                {showAllSafe ? "Show fewer dishes" : `Show all ${filteredFoods.length} safe foods`}
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="panel recipe-empty">
          <Search size={20} />
          <b>No matching safe foods found</b>
          <p>
            Try searching another nutrient (like Iron, Vitamin C, Calcium, Folate, Zinc) or clear the meal-slot filter.
          </p>
        </div>
      )}

      <div className="medical-note">
        <ShieldCheck size={17} /> Nutrition values per serving are estimates. Check package labels and ingredients if you have severe allergies.
      </div>

      {activeRecipe && (
        <InteractiveRecipeModal
          recipe={activeRecipe}
          defaultMeal={activeRecipe.category || "Lunch"}
          profile={profile}
          api={api}
          onClose={() => setActiveRecipe(null)}
          onLog={addEntry}
        />
      )}
    </>
  );
}

function PageTitleCopy({ eyebrow, title, subtitle }) {
  return (
    <div className="page-title-row">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
    </div>
  );
}
