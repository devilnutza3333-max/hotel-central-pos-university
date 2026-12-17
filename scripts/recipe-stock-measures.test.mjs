import test from "node:test";
import assert from "node:assert/strict";
import {gramsInFileUnit,massToInventoryUnits} from "../app/recipe-stock-measures.mjs";
test("Southern Sour Curry: 250 g roe with measured 125 g per inventory unit equals 2 units per 4-serving batch",()=>{
  assert.equal(massToInventoryUnits(250,"g",125),2);
  assert.equal(massToInventoryUnits(250,"g",125)/4,0.5);
});
test("no accidental mass-to-unit conversion without measured weight",()=>{
  assert.throws(()=>massToInventoryUnits(250,"g",undefined),/ระบุน้ำหนักจริง/);
  assert.throws(()=>massToInventoryUnits(250,"g",0),/ระบุน้ำหนักจริง/);
  assert.throws(()=>massToInventoryUnits(250,"g",-1),/ระบุน้ำหนักจริง/);
});
test("support kg to counted stock only if measured",()=>{
  assert.equal(gramsInFileUnit("0.25","kg"),250);
  assert.equal(massToInventoryUnits("0.25","kg",125),2);
  assert.throws(()=>massToInventoryUnits(250,"ml",125),/เฉพาะ/);
});
