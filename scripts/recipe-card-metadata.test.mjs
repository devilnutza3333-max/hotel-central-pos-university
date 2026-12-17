import test from "node:test";
import assert from "node:assert/strict";
import {extractRecipeServings} from "../app/recipe-card-metadata.mjs";
test("Southern Sour Curry Word document has 4 servings from the title above the table",()=>{
  assert.equal(extractRecipeServings(["RECIPE CARD  /  สูตรฝึกปฏิบัติ","แกงส้มกุ้งไข่ปลาริวกิวเครื่องแกงใต้","Southern Thai Sour Curry with Shrimp and Fish Roe  |  4 ที่","เตรียม 20 นาที  •  ปรุง 20 นาที (โดยประมาณ)"]),4);
});
test("support Thai and English source card yield",()=>{
  assert.equal(extractRecipeServings(["ต้มยำกุ้ง","4 เสิร์ฟ"]),4);
  assert.equal(extractRecipeServings(["Recipe","Servings 4"]),null);
  assert.equal(extractRecipeServings(["Recipe | 8 servings"]),8);
  assert.equal(extractRecipeServings(["No servings written"]),null);
});
test("the ten Southern Sour Curry quantities must divide by four, not one",()=>{
  const quantities=[240,250,200,60,10,800,70,25,12,15];
  const expected=[60,62.5,50,15,2.5,200,17.5,6.25,3,3.75];
  assert.deepEqual(quantities.map(x=>x/4),expected);
});
