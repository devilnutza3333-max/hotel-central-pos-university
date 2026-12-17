// Recipe-facing measurement helpers. Inventory/database remain in kg, liter, unit, or pack.
// Standard metric cooking spoons: teaspoon=5 mL, tablespoon=15 mL.
// NEVER convert a volume spoon to grams without an ingredient-specific density.
export function defaultRecipeUnit(stockUnit) {
  if (stockUnit === "kg") return "g";
  if (stockUnit === "liter") return "ml";
  return stockUnit === "pack" ? "pack" : "unit";
}
export function recipeUnits(stockUnit) {
  if (stockUnit === "kg") return ["g", "kg"];
  if (stockUnit === "liter") return ["ml", "tsp", "tbsp", "liter"];
  return stockUnit === "pack" ? ["pack"] : ["unit"];
}
export function labelRecipeUnit(unit) {
  return ({g:"กรัม",kg:"กก.",ml:"มล.",tsp:"ช้อนชา",tbsp:"ช้อนโต๊ะ",liter:"ลิตร",unit:"ชิ้น",pack:"แพ็ก"})[unit] ?? unit;
}
export function toStockQuantity(value, stockUnit, displayUnit) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || !recipeUnits(stockUnit).includes(displayUnit))
    throw new Error("หน่วยตวงไม่สัมพันธ์กับหน่วยสต๊อก");
  return stockUnit === "kg" && displayUnit === "g" ? n / 1000
    : stockUnit === "liter" && displayUnit === "ml" ? n / 1000
    : stockUnit === "liter" && displayUnit === "tsp" ? n * 0.005
    : stockUnit === "liter" && displayUnit === "tbsp" ? n * 0.015
    : n;
}
export function fromStockQuantity(baseQuantity, stockUnit, displayUnit) {
  const n = Number(baseQuantity);
  if (!Number.isFinite(n) || !recipeUnits(stockUnit).includes(displayUnit))
    throw new Error("หน่วยตวงไม่สัมพันธ์กับหน่วยสต๊อก");
  return stockUnit === "kg" && displayUnit === "g" ? n * 1000
    : stockUnit === "liter" && displayUnit === "ml" ? n * 1000
    : stockUnit === "liter" && displayUnit === "tsp" ? n * 200
    : stockUnit === "liter" && displayUnit === "tbsp" ? n * (1000 / 15)
    : n;
}
export function formatRecipeMeasure(milliStockQuantity, stockUnit, unit = defaultRecipeUnit(stockUnit)) {
  const count = fromStockQuantity(Number(milliStockQuantity) / 1000, stockUnit, unit);
  return new Intl.NumberFormat("th-TH", {maximumFractionDigits:3}).format(count) + " " + labelRecipeUnit(unit);
}
export function importedRecipeUnit(unitString) {
  const unit = String(unitString ?? "").trim().toLocaleLowerCase("th").replace(/\./g,"");
  if (["ช้อนชา","ชช","tsp","teaspoon","teaspoons"].includes(unit)) return "tsp";
  if (["ช้อนโต๊ะ","ชต","tbsp","tablespoon","tablespoons"].includes(unit)) return "tbsp";
  return null;
}
