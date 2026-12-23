import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const source = (await readFile(new URL("../frontend/app/nutritionPlanning.js", import.meta.url), "utf8"))
  .replace(/^import .*;\s*$/gm, "");
const { recipePermitted } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const recipe = (...names) => ({ingredients:names.map(name => ({name}))});
assert.equal(recipePermitted(recipe("milk", "rice"), {diet:"Vegan", allergies:""}), false);
assert.equal(recipePermitted(recipe("beef", "rice"), {diet:"Vegetarian", allergies:""}), false);
assert.equal(recipePermitted(recipe("milk", "rice"), {diet:"No preference", allergies:"dairy"}), false);
assert.equal(recipePermitted(recipe("rice"), {diet:"Vegan", allergies:"unknown allergy"}), false);
assert.equal(recipePermitted(recipe("rice", "carrot"), {diet:"Vegan", allergies:""}), true);
console.log("Recipe restriction checks passed");
