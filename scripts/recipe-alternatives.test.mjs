import test from "node:test";
import assert from "node:assert/strict";
import {splitIngredientAlternatives,resolveIngredientAlternative} from "../app/recipe-alternatives.mjs";
test("Tom Yum stock-or-water must be explicitly selected",()=>{
  const source="น้ำสต๊อกกุ้งหรือน้ำเปล่า";
  assert.deepEqual(splitIngredientAlternatives(source),["น้ำสต๊อกกุ้ง","น้ำเปล่า"]);
  assert.equal(resolveIngredientAlternative(source,undefined),null);
  assert.equal(resolveIngredientAlternative(source,"น้ำสต๊อกกุ้ง"),"น้ำสต๊อกกุ้ง");
  assert.equal(resolveIngredientAlternative(source,"น้ำเปล่า"),"น้ำเปล่า");
  assert.equal(resolveIngredientAlternative(source,"ไข่ปลาริวกิว"),null);
});
test("nonambiguous recipe ingredients stay unchanged",()=>{
  for(const name of ["กุ้งสด","ตะไคร้","ข่า","ใบมะกรูด","เห็ดฟาง","พริกขี้หนูสวน","น้ำพริกเผา","นมข้นจืด","น้ำปลา","น้ำมะนาว","ผักชีฝรั่ง"]){
    assert.deepEqual(splitIngredientAlternatives(name),[]);
    assert.equal(resolveIngredientAlternative(name,undefined),name);
  }
});
test("reject missing or extra candidate alternatives",()=>{
  assert.deepEqual(splitIngredientAlternatives("A หรือ B หรือ C"),[]);
  assert.deepEqual(splitIngredientAlternatives("อย่างใดอย่างหนึ่ง"),[]);
  assert.deepEqual(splitIngredientAlternatives("A or B"),["A","B"]);
});
