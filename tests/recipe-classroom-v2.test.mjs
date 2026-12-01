import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
const api=read("../app/api/pos/route.ts");
const ui=read("../app/pos-app.tsx");
const panel=read("../app/recipe-costing-panel.tsx");
const e2e=read("../scripts/test-pos-registration-local.mjs");
const css=read("../app/globals.css");

test("recipe editor allows creating missing inventory directly from the recipe page",()=>{
  assert.match(panel,/function createIngredient\(/);
  assert.match(panel,/action: "createInventory"/);
  assert.match(panel,/เพิ่มวัตถุดิบที่ยังไม่มีในระบบ/);
  assert.match(panel,/กรุณาเพิ่มวัตถุดิบในหัวข้อ 3/);
});
test("cost references never create receipts, stock movements, payments or test data",()=>{
  const body=api.slice(api.indexOf('if (action === "setRecipeReferenceCost")'),api.indexOf('if (action === "setRecipe")'));
  assert.match(body,/appSettings/);
  assert.match(body,/recipe_ref_cost:/);
  assert.doesNotMatch(body,/db\.(insert|update)\((stockMovements|stockReceipts|stockReceiptItems|orders|orderPayments|inventoryItems)\)/);
  assert.match(api,/recipeMetadata, referenceUnitCosts/);
  assert.match(api,/if \(needsMenuAdmin && scope === "costing"\)/);
});
test("batch recipes persist steps and yield, while order stock deduction uses existing per-serving quantities",()=>{
  assert.match(api,/hasBatchMetadata/);
  assert.match(api,/rawQuantity \/ yieldServings/);
  assert.match(api,/recipe_meta:/);
  assert.match(api,/db\.batch\(\[deleteOld, insertNew, metaSave\]\)/);
  assert.match(panel,/ผลิตได้ \(เสิร์ฟ\/ชุด\)/);
  assert.match(panel,/ขั้นตอนการทำ/);
  assert.match(panel,/เป้าหมาย Food Cost/);
  assert.match(e2e,/pork\.id\)\?\.quantity,200/);
  assert.match(e2e,/per-serving food cost/i);
});
test("incomplete costs never display fake zero profits; cellphone typography remains legible",()=>{
  assert.match(panel,/priced \? baht\(grossProfit\) : "—"/);
  assert.match(panel,/ราคาขายแนะนำ/);
  assert.match(panel,/จริง/);
  assert.match(css, /Recipe Costing V2/);
  assert.match(css, /font-size:14px/);
  assert.match(css, /@media\(max-width:650px\)/);
});
test("existing POS costing screen receives metadata and reference costs",()=>{
  assert.match(ui,/recipeMetadata: payload\.recipeMetadata \?\?/);
  assert.match(ui,/referenceUnitCosts: payload\.referenceUnitCosts \?\?/);
  assert.match(ui,/<RecipeCostingPanel menus=.*referenceUnitCosts=\{data\.referenceUnitCosts\} recipeMetadata=\{data\.recipeMetadata\}/);
});
