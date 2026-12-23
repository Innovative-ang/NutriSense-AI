import { latestLabResults, markerKey, screeningFor, SYMPTOM_LINKS } from "./DeficiencyAssessment";
import { dietTotals } from "./DeficiencyEstimates";

export const nutrients = {
  calories: ["Energy", "kcal"], protein: ["Protein", "g"], fat: ["Fat", "g"], fiber: ["Fiber", "g"],
  iron: ["Iron", "mg"], vitamin_d: ["Vitamin D", "µg"], vitamin_c: ["Vitamin C", "mg"],
  vitamin_b12: ["Vitamin B12", "µg"], folate: ["Folate", "µg DFE"], zinc: ["Zinc", "mg"],
  vitamin_a: ["Vitamin A", "µg RAE"], vitamin_e: ["Vitamin E", "mg"],
  calcium: ["Calcium", "mg"], magnesium: ["Magnesium", "mg"], hemoglobin: ["Hemoglobin", "g/dL"],
};
const numberFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
export const formatAmount = (value) => numberFormat.format(value);

const labNutrients = { ferritin: "iron", iron: "iron", rbc_folate: "folate" };
const measuredPriority = (finding) => [ "Below report range", "Above report range", "Within report range", "Needs review" ].indexOf(finding.label);

export function buildNutritionAssessment({ entries, labs, assessments, model, targets }) {
  const today = dietTotals(entries);
  const latestSymptoms = new Set(assessments[0]?.symptoms || []);
  const measured = latestLabResults(labs).map((lab) => {
    const marker = markerKey(lab.marker);
    return { lab, nutrient: labNutrients[marker] || marker, ...screeningFor(lab) };
  }).sort((a, b) => measuredPriority(a) - measuredPriority(b));
  return Object.entries(nutrients).map(([key, [label, unit]]) => {
    const findings = measured.filter((result) => result.nutrient === key);
    const symptoms = [...new Set([...(SYMPTOM_LINKS[key] || []),
      ...(key === "iron" ? SYMPTOM_LINKS.ferritin : [])])].filter((name) => latestSymptoms.has(name));
    const estimate = model.cards.find((card) => card.key === key)?.estimate;
    const isMl = estimate?.status === "experimental_risk_estimate" && Number.isFinite(estimate.risk_score);
    const isDietary = estimate?.status === "dietary_adequacy_estimate" && Number.isFinite(estimate.risk_score);
    const score = (isMl || isDietary) ? estimate.risk_score : null;
    const daily = today[key];
    const average = model.twoDay[key];
    const target = targets[key];
    const intake = target && (average !== undefined || daily !== undefined) ? {
      value: average ?? daily, target, period: average !== undefined ? "Two-day average" : "Selected-day log",
      gap: Math.max(0, target - (average ?? daily)),
    } : null;
    const low = findings.some((item) => item.label === "Below report range");
    const high = findings.some((item) => item.label === "Above report range");
    const measuredInRange = findings.some((item) => item.label === "Within report range");
    const screeningFlag = isMl && estimate.screen_positive_at_validation_threshold === true;
    const dietaryFlag = isDietary && estimate.screen_positive === true;
    const corroborated = symptoms.length > 0 && (low || ((screeningFlag || dietaryFlag) && !measuredInRange && !high));
    // Measured findings take priority. Symptoms add context without changing the model probability.
    const action = low ? "low_lab" : high ? "high_lab"
      : screeningFlag && !measuredInRange ? "ml_flag"
      : dietaryFlag && !measuredInRange ? "dietary_flag"
      : intake?.gap > 0 ? "intake_gap" : symptoms.length ? "symptoms" : "none";
    return { key, label, unit, findings, symptoms, score, screeningFlag, dietaryFlag, isDietary, intake, action, corroborated, measuredInRange };
  });
}

const allergyAliases = {
  milk: ["dairy", "milk", "paneer", "curd", "yogurt", "ghee", "butter", "lactose", "casein", "whey"],
  wheat: ["wheat", "gluten", "celiac", "coeliac", "atta", "semolina", "maida"],
  peanut: ["peanut", "peanuts", "groundnut", "groundnuts", "moongfali"],
  tree_nut: ["tree nuts", "nuts", "almond", "almonds", "cashew", "cashews", "walnut", "walnuts", "pistachio", "pistachios"],
  soy: ["soy", "soya", "soybean", "tofu"], egg: ["egg", "eggs"], fish: ["fish", "salmon"],
  chicken: ["chicken", "poultry"], shellfish: ["shellfish", "prawn", "prawns", "shrimp", "crab"],
  sesame: ["sesame", "til"], chickpea: ["chickpea", "chickpeas", "chana", "besan", "gram"],
  lentils: ["lentil", "lentils", "dal", "dal allergy", "pulses", "legumes"],
  rice: ["rice"], mustard: ["mustard", "mustard seeds"], carrot: ["carrot", "carrots"],
  orange: ["orange", "oranges"], citrus: ["citrus", "lemon", "lemons"], capsicum: ["capsicum", "bell pepper"],
  pumpkin_seed: ["pumpkin seed", "pumpkin seeds"], sunflower_seed: ["sunflower seed", "sunflower seeds"],
  spinach: ["spinach", "palak"], mushroom: ["mushroom", "mushrooms"], yeast: ["yeast", "nutritional yeast"],
};
const normalize = (value) => String(value || "").toLowerCase().trim();
export function planningRestrictions(profile) {
  const diet = normalize(profile.diet);
  const choices = normalize(profile.allergies).split(/[,;&\n]|\band\b/).map((term) => term.trim().replace(/\s+allerg(?:y|ies)$/, ""))
    .filter((term) => term && !["none", "no", "n/a", "na", "no allergies", "no known allergies", "nil"].includes(term));
  const unknown = [];
  const avoid = new Set();
  for (const term of choices) {
    const match = Object.entries(allergyAliases).find(([, names]) => names.includes(term));
    if (!match) unknown.push(term);
    else {
      avoid.add(match[0]);
      if (term === "nuts") avoid.add("peanut");
      if (match[0] === "lentils") { avoid.add("chickpea"); avoid.add("soy"); }
    }
  }
  if (["vegan", "vegetarian", "eggetarian"].includes(diet)) {
    avoid.add("chicken"); avoid.add("fish"); avoid.add("shellfish");
  }
  if (diet === "vegetarian" || diet === "vegan") avoid.add("egg");
  if (diet === "vegan") avoid.add("milk");
  return { unknown, permits: (food) => !unknown.length && !food.ingredients.some((ingredient) => avoid.has(ingredient))
    && !(avoid.has("citrus") && (food.ingredients.includes("orange") || /\blemon\b/.test(food.recipe_ingredients || ""))) };
}

export function recipePermitted(recipe, profile) {
  const restriction = planningRestrictions(profile);
  if (restriction.unknown.length || !recipe.ingredients?.length) return false;
  const text = recipe.ingredients.map(item => normalize(item.name)).join(" ");
  const tags = Object.entries(allergyAliases).filter(([, aliases]) => aliases.some(alias =>
    new RegExp(`(^|[^a-z])${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(text)))
    .map(([key]) => key);
  const diet = normalize(profile.diet);
  if (["vegan", "vegetarian", "eggetarian"].includes(diet) && /\b(beef|pork|lamb|mutton|bacon|ham|turkey|duck|anchov(?:y|ies)|gelatin|gelatine|lard|oyster|shrimp|prawn|fish|chicken|meat)\b/.test(text)) return false;
  if (diet === "vegan" && /\b(honey|cheese|cream|butter|ghee|yogurt|yoghurt|milk|egg|eggs|paneer|curd|whey)\b/.test(text)) return false;
  return restriction.permits({ingredients:tags, recipe_ingredients:text});
}

const evidenceWeights = { low_lab: 1.6, ml_flag: 1.0, dietary_flag: 0.9, intake_gap: 0.6 };
const slots = [["Breakfast", .24], ["Lunch", .32], ["Snacks", .13], ["Dinner", .31]];
const scoreFood = (food, priorities, targets, portion) => priorities.reduce((sum, item) => {
  const quantity = food[item.key];
  if (!Number.isFinite(quantity) || !evidenceWeights[item.action]) return sum;
  const denominator = targets[item.key] || 1;
  return sum + evidenceWeights[item.action] * Math.min(1, quantity * portion / denominator);
}, 0);

const totalKeys = ["calories", "protein", "fat", "fiber", "iron", "vitamin_c", "vitamin_b12", "folate", "zinc", "vitamin_a", "calcium", "magnesium"];

export function buildMealPlan({ foods, profile, targets, assessment, date }) {
  const restrictions = planningRestrictions(profile);
  const eligible = foods.filter(restrictions.permits);
  const seen = new Map();
  const diet = normalize(profile.diet);
  const priorityWeight = profile.goal === "Support a nutrient goal" ? 1.25 : 1;
  const isWeightGoal = normalize(profile.goal).includes("weight");
  const start = new Date(`${date}T12:00:00Z`);
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setUTCDate(day.getUTCDate() + index);
    const meals = slots.map(([slot, energyShare]) => {
      const energyGoal = targets.calories * energyShare;
      const ranked = eligible.filter((food) => food.category === slot).map((food) => {
        const servings = Math.min(2, Math.max(0.5, Math.round(energyGoal / food.calories * 4) / 4));
        const macroGap = ["protein", "fiber"].reduce((sum, key) =>
          sum + Math.max(0, targets[key] * energyShare - food[key] * servings) / targets[key], 0);
        const ings = food.ingredients || [];
        const prefBoost = (diet === "non-vegetarian" && (ings.includes("chicken") || ings.includes("fish"))) ? 0.18
          : (diet === "eggetarian" && ings.includes("egg")) ? 0.18
          : (isWeightGoal && food.calories * servings <= energyGoal) ? 0.12 : 0;
        const score = priorityWeight * scoreFood(food, assessment, targets, servings) + prefBoost - 0.6 * macroGap
          - Math.abs(food.calories * servings - energyGoal) / energyGoal
          - (seen.get(food.source_id) || 0) * 0.55;
        return { food, servings, score };
      }).sort((a, b) => b.score - a.score || a.food.name.localeCompare(b.food.name));
      const choice = ranked[0];
      if (!choice) return { slot, alternatives: [] };
      seen.set(choice.food.source_id, (seen.get(choice.food.source_id) || 0) + 1);
      return { slot, ...choice, alternatives: ranked.slice(0, 4) };
    });
    const total = Object.fromEntries(totalKeys.map((key) =>
      [key, meals.reduce((sum, meal) => sum + (meal.food ? Number(meal.food[key] || 0) * meal.servings : 0), 0)]));
    return { date: day.toISOString().slice(0, 10), meals, total, complete: meals.every(({ food }) => food) };
  });
  return { days, unknown: restrictions.unknown };
}

const ods = "https://ods.od.nih.gov/factsheets/";
export const nutrientFoodExamples = [
  { key:"vitamin_c", name:"Orange", portion:"1 medium", amount:70, ingredients:["orange"], source:"VitaminC", mealIdea:"Have an orange as a snack or with lunch." },
  { key:"vitamin_c", name:"Raw red capsicum", portion:"½ cup", amount:95, ingredients:["capsicum"], source:"VitaminC", mealIdea:"Add sliced capsicum to a salad." },
  { key:"vitamin_d", name:"Cooked sockeye salmon", portion:"85 g", amount:14.2, ingredients:["fish"], source:"VitaminD", mealIdea:"Serve it with rice and vegetables at lunch or dinner." },
  { key:"vitamin_d", name:"Vitamin D-fortified milk", portion:"1 cup", amount:2.9, ingredients:["milk"], source:"VitaminD", mealIdea:"Have it with breakfast. Check the label for fortification." },
  { key:"vitamin_d", name:"UV-exposed white mushrooms", portion:"½ cup raw, sliced", amount:9.2, ingredients:["mushroom"], source:"VitaminD", mealIdea:"Add them to a sabzi or stir-fry. Check that the pack specifies UV exposure." },
  { key:"iron", name:"Boiled lentils", portion:"½ cup", amount:3, ingredients:["lentils"], source:"Iron", mealIdea:"Include a bowl of dal with roti or rice." },
  { key:"iron", name:"Firm tofu", portion:"½ cup", amount:3, ingredients:["soy"], source:"Iron", mealIdea:"Try tofu bhurji with roti or rice." },
  { key:"vitamin_b12", name:"Cooked egg", portion:"1 large", amount:0.5, ingredients:["egg"], source:"VitaminB12", mealIdea:"Add a cooked egg to breakfast." },
  { key:"vitamin_b12", name:"Plain fat-free yogurt", portion:"170 g", amount:1, ingredients:["milk"], source:"VitaminB12", mealIdea:"Serve plain dahi alongside lunch." },
  { key:"vitamin_b12", name:"B12-fortified nutritional yeast", portion:"See product label", ingredients:["yeast"], source:"VitaminB12", mealIdea:"Sprinkle it on a savoury dish. Confirm B12 fortification on the label." },
  { key:"folate", name:"Boiled lobia", portion:"½ cup", amount:105, ingredients:["lentils"], source:"Folate", mealIdea:"Have lobia curry with rice or roti." },
  { key:"zinc", name:"Roasted pumpkin seeds", portion:"28 g", amount:2.2, ingredients:["pumpkin_seed"], source:"Zinc", mealIdea:"Sprinkle the seeds on poha or a salad." },
  { key:"zinc", name:"Boiled lentils", portion:"½ cup", amount:1.3, ingredients:["lentils"], source:"Zinc", mealIdea:"Serve dal alongside a main meal." },
  { key:"vitamin_a", name:"Raw carrot", portion:"½ cup", amount:459, ingredients:["carrot"], source:"VitaminA", mealIdea:"Add sliced or grated carrot to a salad." },
  { key:"calcium", name:"Calcium-set firm tofu", portion:"½ cup", amount:253, ingredients:["soy"], source:"Calcium", mealIdea:"Use tofu made with calcium sulfate in a sabzi." },
  { key:"calcium", name:"Plain low-fat yogurt", portion:"227 g", amount:415, ingredients:["milk"], source:"Calcium", mealIdea:"Serve plain dahi as a side with lunch." },
  { key:"magnesium", name:"Roasted pumpkin seeds", portion:"28 g", amount:156, ingredients:["pumpkin_seed"], source:"Magnesium", mealIdea:"Use them as a snack or sprinkle them over poha." },
  { key:"magnesium", name:"Cooked spinach", portion:"½ cup", amount:78, ingredients:["spinach"], source:"Magnesium", mealIdea:"Include cooked palak as a side dish." },
  { key:"vitamin_e", name:"Dry-roasted sunflower seeds", portion:"28 g", amount:7.4, ingredients:["sunflower_seed"], source:"VitaminE", mealIdea:"Add plain roasted seeds to a salad or snack." },
];

const suggestionRank = { ...evidenceWeights, symptoms: 0.35 };

export function nutrientFoodOptions(assessment, profile) {
  const { permits, unknown } = planningRestrictions(profile);
  if (unknown.length) return { foods: [], unavailable: [] };
  const supported = new Set(nutrientFoodExamples.map(({ key }) => key));
  const focus = assessment.filter(({ key, action, measuredInRange }) =>
    supported.has(key) && Object.hasOwn(suggestionRank, action) && (action !== "symptoms" || !measuredInRange))
    .sort((a, b) => suggestionRank[b.action] - suggestionRank[a.action] || Number(b.corroborated) - Number(a.corroborated));
  const foods = [], unavailable = [];
  for (const item of focus) {
    const matches = nutrientFoodExamples.filter((food) => food.key === item.key && permits(food))
      .sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1));
    if (matches.length) {
      foods.push(...matches.slice(0, 3).map((match) => ({ ...match, label:item.label, unit:item.unit, basis:item.action,
        symptoms:item.symptoms, link:`${ods}${match.source}-HealthProfessional/` })));
    } else {
      unavailable.push(item.label);
    }
  }
  return { foods, unavailable };
}
