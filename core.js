(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BratikCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const aliases = new Map([
    ["гр", "г"], ["грамм", "г"], ["грамма", "г"], ["граммов", "г"],
    ["килограмм", "кг"], ["килограмма", "кг"], ["килограммов", "кг"],
    ["миллилитр", "мл"], ["миллилитра", "мл"], ["миллилитров", "мл"],
    ["литр", "л"], ["литра", "л"], ["литров", "л"],
    ["штука", "шт"], ["штуки", "шт"], ["штук", "шт"]
  ]);

  function round(value) { return Math.round((Number(value) + Number.EPSILON) * 100) / 100; }
  function name(value) {
    return String(value || "").toLocaleLowerCase("ru-RU").replace(/ё/g, "е")
      .replace(/[^a-zа-я0-9]+/gi, " ").trim();
  }
  function unit(value) { const u = String(value || "г").toLocaleLowerCase("ru-RU").trim(); return aliases.get(u) || u; }
  function amount(quantity, sourceUnit) {
    let q = Number(quantity); let u = unit(sourceUnit);
    if (!Number.isFinite(q) || q < 0) q = 0;
    if (u === "кг") { q *= 1000; u = "г"; }
    if (u === "л") { q *= 1000; u = "мл"; }
    return { q: round(q), u };
  }
  function inventoryAmount(product, quantity, sourceUnit) {
    const a = amount(quantity, sourceUnit);
    // Approximate pantry conversion for generic vegetable oil only (FAO/INFOODS).
    return a.u === "мл" && name(product) === "масло растительное"
      ? { q: round(a.q * 0.92), u: "г" }
      : a;
  }
  function ingredient(raw) {
    const x = Array.isArray(raw)
      ? { n: raw[0], q: raw[1], u: raw[2] }
      : { n: raw.name || raw.n, q: raw.quantity ?? raw.q, u: raw.unit || raw.u };
    const a = inventoryAmount(x.n, x.q, x.u);
    return { n: String(x.n || "").trim(), q: a.q, u: a.u };
  }
  function recipeIngredients(recipe) { return (recipe.ingredients || []).map(ingredient).filter(x => x.n && x.q > 0); }
  function same(a, b) { return name(a.n) === name(b.n) && inventoryAmount(a.n, a.q, a.u).u === inventoryAmount(b.n, b.q, b.u).u; }
  function available(stock, target) {
    const t = ingredient(target);
    return round((stock || []).reduce((sum, item) => {
      const a = inventoryAmount(item.n, item.q, item.u);
      return name(item.n) === name(t.n) && a.u === t.u ? sum + a.q : sum;
    }, 0));
  }
  function requirements(recipe, portions) {
    const result = [];
    for (const x of recipeIngredients(recipe)) {
      const q = round(x.q * Math.max(0, Number(portions) || 0));
      if (q > 0) add(result, { ...x, q }, "sum");
    }
    return result;
  }
  function missing(recipe, portions, stock) {
    return requirements(recipe, portions).map(x => ({ ...x, q: round(Math.max(0, x.q - available(stock, x))) })).filter(x => x.q > 0);
  }
  function coverage(recipe, portions, stock) {
    const need = requirements(recipe, portions);
    if (!need.length) return 0;
    return round(need.reduce((sum, x) => sum + Math.min(1, available(stock, x) / x.q), 0) / need.length * 100);
  }
  function score(recipe, portions, stock, recentNames) {
    const need = requirements(recipe, portions);
    const miss = missing(recipe, portions, stock);
    const missingTotal = miss.reduce((s, x) => s + x.q, 0);
    const needTotal = need.reduce((s, x) => s + x.q, 0) || 1;
    const recentPenalty = (recentNames || []).some(x => name(x) === name(recipe.name)) ? 35 : 0;
    return round(coverage(recipe, portions, stock) - Math.min(30, missingTotal / needTotal * 30) - recentPenalty);
  }
  function add(list, raw, mode) {
    const a = inventoryAmount(raw.n, raw.q, raw.u); const item = { ...raw, n: String(raw.n || "").trim(), q: a.q, u: a.u };
    const found = list.find(x => same(x, item));
    if (found) {
      const previous = inventoryAmount(found.n, found.q, found.u).q;
      found.q = mode === "max" ? Math.max(previous, item.q) : round(previous + item.q);
      found.u = item.u;
    }
    else list.push(item);
    return list;
  }
  function consume(stock, recipe, portions) {
    const shortages = missing(recipe, portions, stock);
    if (shortages.length) return { ok: false, stock, missing: shortages };
    const next = stock.map(x => ({ ...x }));
    for (const need of requirements(recipe, portions)) {
      let left = need.q;
      for (const item of next) {
        const a = inventoryAmount(item.n, item.q, item.u);
        if (name(item.n) !== name(need.n) || a.u !== need.u || left <= 0) continue;
        const used = Math.min(a.q, left);
        item.q = round(a.q - used); item.u = a.u; left = round(left - used);
      }
    }
    return { ok: true, stock: next.filter(x => Number(x.q) > 0), missing: [] };
  }
  function shopping(recipes, stock) {
    const total = [];
    for (const entry of recipes) for (const x of requirements(entry.recipe, entry.portions)) add(total, x, "sum");
    return total.map(x => ({ ...x, q: round(Math.max(0, x.q - available(stock, x))) })).filter(x => x.q > 0);
  }
  function validateRecipes(recipes) {
    const meals = new Set(["Завтрак", "Обед", "Полдник", "Ужин"]); const names = new Set(); const errors = [];
    if (!Array.isArray(recipes)) return ["База рецептов не является массивом"];
    recipes.forEach((r, i) => {
      if (!r || !String(r.name || "").trim()) errors.push(`#${i + 1}: нет названия`);
      else if (names.has(name(r.name))) errors.push(`#${i + 1}: повтор названия «${r.name}»`); else names.add(name(r.name));
      if (!String(r.group || "").trim()) errors.push(`#${i + 1}: нет группы`);
      if (!meals.has(r.meal)) errors.push(`#${i + 1}: неизвестный приём пищи`);
      if (!Array.isArray(r.ingredients) || !r.ingredients.length) errors.push(`#${i + 1}: нет ингредиентов`);
      else r.ingredients.forEach((x, j) => { const y = ingredient(x); if (!y.n || !(y.q > 0) || !["г", "мл", "шт"].includes(y.u)) errors.push(`#${i + 1}.${j + 1}: неверный ингредиент`); });
      if (!Array.isArray(r.steps) || !r.steps.length) errors.push(`#${i + 1}: нет шагов`);
      if (!(Number(r.time) > 0)) errors.push(`#${i + 1}: неверное время`);
    });
    return errors;
  }
  return { round, name, unit, amount, inventoryAmount, ingredient, recipeIngredients, available, requirements, missing, coverage, score, add, consume, shopping, validateRecipes };
});
