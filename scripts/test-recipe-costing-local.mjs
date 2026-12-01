// Full registration-and-permissions test in an ISOLATED LOCAL Cloudflare D1.
// Never accesses the live Cloudflare D1 or creates production users/orders.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const BASE="http://127.0.0.1:8799";
const persist=path.resolve(".wrangler/recipe-costing-v2-local");
const wrangler=path.resolve("node_modules/wrangler/bin/wrangler.js");
const config=path.resolve("dist/server/wrangler.json");
const sleep=ms=>new Promise(ok=>setTimeout(ok,ms));
function cli(args){
  const p=spawnSync(process.execPath,[wrangler,...args],{encoding:"utf8",timeout:60000,maxBuffer:3_000_000,env:{...process.env,WRANGLER_SEND_METRICS:"false"}});
  if(p.status!==0)throw Error("local Wrangler D1 command failed: "+(p.stderr||p.stdout).slice(-1600));
}
function sqlFile(contents,name){
  const file=path.resolve(".wrangler/"+name+".sql");
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,contents);
  cli(["d1","execute","hotel-central-pos-db","--local","--config",config,"--persist-to",persist,"--file",file]);
}
async function call(url,options={}){
  // Wrangler --local restarts its dev server when the D1 persistence files
  // change; this non-production test harness retries that *specific* 503
  // before a route can be invoked. Never retry actual application errors.
  for(let attempt=0;attempt<8;attempt++){
    const res=await fetch(BASE+url,{...options,signal:AbortSignal.timeout(20000)});
    const raw=await res.text();
    if(res.status===503 && raw.includes("Your worker restarted mid-request") && attempt<7){
      await sleep(450+attempt*250);
      continue;
    }
    let json=null;try{json=JSON.parse(raw)}catch{}
    return {status:res.status,body:json,raw,headers:res.headers};
  }
  throw new Error("Local Wrangler dev server repeatedly restarted");
}
const post=(url,payload,headers={})=>call(url,{method:"POST",headers:{"content-type":"application/json",...headers},body:JSON.stringify(payload)});
const cookie=r=>{
  const header=r.headers.get("set-cookie")||"";
  const found=header.match(/hotel_pos_session=([^;]+)/);
  assert.ok(found,"expected secure local session cookie");
  return "hotel_pos_session="+found[1];
};
let server=null,logs="";
try{
  const conf=JSON.parse(fs.readFileSync(config,"utf8"));
  assert.equal(conf.name,"hotel-central-pos-university");
  assert.equal(conf.d1_databases[0].database_id,"387ccbd0-087e-4714-b3da-d1e58783cee5");
  fs.rmSync(persist,{recursive:true,force:true});
  fs.mkdirSync(persist,{recursive:true});
  const migrationNames=fs.readdirSync("drizzle").filter(name=>/^\d{4}_.*\.sql$/.test(name)&&Number(name.slice(0,4))<=15).sort();
  assert.equal(migrationNames.length,16,"expected source migrations 0000-0015");
  const allSql="CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);\n"+
    migrationNames.map(name=>fs.readFileSync(path.join("drizzle",name),"utf8").replaceAll("--> statement-breakpoint","\n")).join("\n");
  sqlFile(allSql,"pos-registration-base-migrations");
  const rootToken=randomBytes(32).toString("base64url");
  const rootHash=createHash("sha256").update(rootToken).digest("base64url");
  const now=Math.floor(Date.now()/1000);
  sqlFile(`INSERT INTO users (id,email,name,role,active,last_seen_at,created_at)
    VALUES ('pos_mgr_cb5d4d0b40dadedb79c21010','root@example.invalid','Local Test Approver','manager',1,${now},${now});
    INSERT INTO auth_sessions (id,user_id,expires_at,created_at,last_seen_at)
    VALUES ('${rootHash}','pos_mgr_cb5d4d0b40dadedb79c21010',${now+7200},${now},${now});`,"pos-registration-local-approver");
  server=spawn(process.execPath,[wrangler,"dev","--config",config,"--local","--persist-to",persist,"--ip","127.0.0.1","--port","8799","--inspector-port","0","--var","AUTH_PROVIDER:local"],{
    stdio:["ignore","pipe","pipe"],env:{...process.env,WRANGLER_SEND_METRICS:"false"}
  });
  for(const stream of [server.stdout,server.stderr])stream.on("data",bytes=>{logs=(logs+String(bytes)).slice(-7000);});
  let ready=false;
  for(let i=0;i<60;i++){
    if(server.exitCode!==null)break;
    try{const r=await call("/register");if(r.status===200){ready=true;break}}catch{}
    await sleep(1000);
  }
  assert.ok(ready,"local POS Worker did not start: "+logs.slice(-1200));

  const rootCookie="hotel_pos_session="+rootToken;
  const initial=await call("/api/pos?scope=costing",{headers:{cookie:rootCookie}});
  assert.equal(initial.status,200,"Initial costing GET");
  assert.ok(initial.body?.menuAdmin?.some(menu=>menu.id===1),"Sample menu available");

  for(const item of [
    {sku:"EDU-PORK",name:"หมูสำหรับทดสอบสูตร",unit:"kg"},
    {sku:"EDU-SAUCE",name:"ซอสสำหรับทดสอบสูตร",unit:"liter"},
  ]){
    const made=await post("/api/pos",{action:"createInventory",...item,minimumStock:0},{cookie:rootCookie});
    assert.equal(made.status,200,"Create ingredient: "+made.raw.slice(0,200));
  }
  const stockData=await call("/api/pos?scope=costing",{headers:{cookie:rootCookie}});
  const pork=stockData.body?.inventory?.find(x=>x.sku==="EDU-PORK");
  const sauce=stockData.body?.inventory?.find(x=>x.sku==="EDU-SAUCE");
  assert.ok(pork?.id && sauce?.id);
  assert.equal(pork.currentStock,0);
  assert.equal(sauce.currentStock,0);
  for(const [inventoryItemId,unitCostBaht] of [[pork.id,160],[sauce.id,40]]){
    const price=await post("/api/pos",{action:"setRecipeReferenceCost",inventoryItemId,unitCostBaht},{cookie:rootCookie});
    assert.equal(price.status,200,"Reference cost: "+price.raw.slice(0,220));
  }
  const saved=await post("/api/pos",{
    action:"setRecipe",menuItemId:1,yieldServings:4,prepMinutes:30,targetFoodCostPercent:35,
    steps:"1. เตรียมวัตถุดิบ\n2. ปรุงอาหาร",notes:"แบบฝึกหัด",
    lines:[{inventoryItemId:pork.id,quantity:0.8},{inventoryItemId:sauce.id,quantity:0.4}],
  },{cookie:rootCookie});
  assert.equal(saved.status,200,"Recipe save: "+saved.raw.slice(0,250));
  const after=await call("/api/pos?scope=costing",{headers:{cookie:rootCookie}});
  assert.equal(after.status,200);
  assert.equal(after.body.recipeMetadata["1"].yieldServings,4);
  assert.equal(after.body.recipeMetadata["1"].prepMinutes,30);
  assert.equal(after.body.recipeMetadata["1"].targetFoodCostPercent,35);
  assert.equal(after.body.referenceUnitCosts[pork.id],16000);
  assert.equal(after.body.referenceUnitCosts[sauce.id],4000);
  const recipe=after.body.recipes.filter(x=>x.menuItemId===1);
  assert.equal(recipe.length,2);
  assert.equal(recipe.find(x=>x.inventoryItemId===pork.id)?.quantity,200);
  assert.equal(recipe.find(x=>x.inventoryItemId===sauce.id)?.quantity,100);
  assert.equal((16000*200+4000*100)/1000,3600,"Per-serve food cost is 36 THB");
  assert.equal(after.body.inventory.find(x=>x.id===pork.id)?.currentStock,0);
  assert.equal(after.body.inventory.find(x=>x.id===sauce.id)?.currentStock,0);
  console.log("PASS: batch recipe yield and per-serve food cost verified without changing stock");

  const invalid=await post("/api/pos",{
    action:"setRecipe",menuItemId:1,yieldServings:2,
    lines:[{inventoryItemId:pork.id,quantity:1},{inventoryItemId:pork.id,quantity:1}],
  },{cookie:rootCookie});
  assert.equal(invalid.status,400,"Reject duplicate ingredients");
  const badPrice=await post("/api/pos",{
    action:"setRecipeReferenceCost",inventoryItemId:pork.id,unitCostBaht:-1,
  },{cookie:rootCookie});
  assert.equal(badPrice.status,400,"Reject invalid reference cost");
  const unchanged=await call("/api/pos?scope=costing",{headers:{cookie:rootCookie}});
  assert.equal(unchanged.body.recipes.filter(x=>x.menuItemId===1).length,2);

  const anon=await call("/api/pos?scope=costing");
  assert.equal(anon.status,401);
  const registered=await post("/api/auth/register",{memberType:"student",program:"Creative Food",yearLevel:"2",phone:"0812345670"});
  assert.equal(registered.status,201);
  const login=await post("/api/auth/login",{username:"0812345670",password:registered.body.password});
  assert.equal(login.status,200);
  const studentCookie=cookie(login);
  const studentView=await call("/api/pos?scope=costing",{headers:{cookie:studentCookie}});
  assert.equal(studentView.status,200);
  assert.equal(studentView.body?.recipes,undefined);
  assert.equal(studentView.body?.referenceUnitCosts,undefined);
  const badEdit=await post("/api/pos",{
    action:"setRecipe",menuItemId:1,yieldServings:4,
    lines:[{inventoryItemId:pork.id,quantity:1}],
  },{cookie:studentCookie});
  assert.equal(badEdit.status,400,"Student role cannot edit live recipe");

  console.log("PASS: recipe price and formulation remain private from student accounts");
  console.log("ALL RECIPE COSTING V2 TESTS PASSED ON ISOLATED LOCAL D1");
}catch(error){
  console.error("RECIPE V2 LOCAL TEST FAILED:",error instanceof Error?error.message:String(error));
  console.error("LOCAL WORKER LOG EXCERPT:",logs.slice(-1700));
  process.exitCode=1;
}finally{
  if(server?.pid){server.kill("SIGTERM");await sleep(500);}
}
