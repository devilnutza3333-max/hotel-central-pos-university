import { test } from "node:test";
import assert from "node:assert/strict";
import {defaultRecipeUnit,recipeUnits,toStockQuantity,fromStockQuantity,formatRecipeMeasure,importedRecipeUnit} from "../app/recipe-measures.mjs";
test("stored 0.01 kg displays as 10 grams per serving", () => {
  assert.equal(formatRecipeMeasure(10,"kg"),"10 กรัม");
  assert.equal(formatRecipeMeasure(38,"kg"),"38 กรัม");
  assert.equal(formatRecipeMeasure(6,"kg"),"6 กรัม");
  assert.equal(formatRecipeMeasure(1,"kg"),"1 กรัม");
});
test("mL and metric teaspoons/tablespoons have safe volume-only conversions", () => {
  assert.equal(toStockQuantity(1,"liter","tsp"),0.005);
  assert.equal(toStockQuantity(2,"liter","tbsp"),0.03);
  assert.equal(toStockQuantity(15,"liter","ml"),0.015);
  assert.equal(formatRecipeMeasure(25,"liter"),"25 มล.");
  assert.equal(formatRecipeMeasure(15,"liter","tbsp"),"1 ช้อนโต๊ะ");
  assert.equal(formatRecipeMeasure(5,"liter","tsp"),"1 ช้อนชา");
  assert.equal(fromStockQuantity(0.03,"liter","tbsp"),2);
});
test("never silently convert spoon volume to ingredient mass", () => {
  assert.throws(()=>toStockQuantity(1,"kg","tsp"),/หน่วยตวง/);
  assert.throws(()=>fromStockQuantity(1,"kg","tbsp"),/หน่วยตวง/);
  assert.deepEqual(recipeUnits("kg"),["g","kg"]);
  assert.deepEqual(recipeUnits("liter"),["ml","tsp","tbsp","liter"]);
});
test("recognize Thai and English cooking spoon files",()=>{
  assert.equal(importedRecipeUnit("ช้อนชา"),"tsp");
  assert.equal(importedRecipeUnit("ช้อนโต๊ะ"),"tbsp");
  assert.equal(importedRecipeUnit("tbsp"),"tbsp");
  assert.equal(importedRecipeUnit("tsp"),"tsp");
  assert.equal(importedRecipeUnit("กรัม"),null);
});
test("round trip display and stock does not damage exact grams and milliliters",()=>{
  for(const [unit,display,qty] of [["kg","g",0.038],["liter","ml",0.025],["liter","tbsp",0.03]]){
    assert.ok(Math.abs(toStockQuantity(fromStockQuantity(qty,unit,display),unit,display)-qty)<1e-9);
  }
});
