
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv, planImport } from "../app/recipe-import.mjs";
const menus=[{id:1,name:"ต้มยำกุ้ง",active:true},{id:2,name:"ข้าวผัด",active:true}];
const stock=[{id:"a",sku:"SHR",name:"กุ้ง",unit:"kg",active:true},{id:"b",sku:"W",name:"น้ำ",unit:"liter",active:true}];
const head="menu,ingredient,quantity,unit,servings,prep_minutes,food_cost_target,steps,notes\n";
const run=(body,existing=[])=>planImport(head+body,menus,stock,existing,{a:20000,b:1000});
const cases=[
["quoted CSV and BOM",()=>assert.deepEqual(parseCsv('\uFEFFa,b\r\n"hello, world","a""b"\r\n'),[["a","b"],["hello, world",'a"b']])],
["multiline quoted fields",()=>assert.deepEqual(parseCsv('a,b\n"x\ny",z'),[["a","b"],["x\ny","z"]])],
["invalid quotes",()=>assert.throws(()=>parseCsv('a,"b'))],
["gram, ml, batch scaling and cost",()=>{const p=run("ต้มยำกุ้ง,SHR,500,g,5,10,35,ต้ม,\nต้มยำกุ้ง,W,1000,ml,,,,,");assert.equal(p.errors.length,0);assert.equal(p.groups[0].lines[0].perServing,.1);assert.equal(p.groups[0].lines[1].perServing,.2);assert.equal(p.groups[0].costCents,2200)}],
["two recipes",()=>assert.equal(run("1,SHR,1,kg,5,,,,\n2,W,1,liter,2,,,,").groups.length,2)],
["existing recipe blocked",()=>assert.equal(run("1,SHR,1,kg,5,,,,",[{menuItemId:1}]).errors.length,1)],
["unknown ingredient",()=>assert.equal(run("1,NO,1,kg,5,,,,").errors.length,1)],
["wrong dimension",()=>assert.equal(run("1,SHR,1,ml,5,,,,").errors.length,1)],
["duplicate lines",()=>assert.equal(run("1,SHR,1,kg,5,,,,\n1,กุ้ง,1,kg,5,,,,").errors.length,1)],
["invalid tiny serving",()=>assert.equal(run("1,SHR,0.1,g,200,,,,").errors.length,1)],
["inconsistent yield",()=>assert.equal(run("1,SHR,1,kg,5,,,,\n1,W,1,liter,6,,,,").errors.length,1)],
["unknown cost not zero",()=>assert.deepEqual(planImport(head+"1,SHR,1,kg,5,,,,",menus,stock,[]).groups[0].missingCosts,["กุ้ง"])]
];
for(const [name,fn] of cases)test(name,fn);
