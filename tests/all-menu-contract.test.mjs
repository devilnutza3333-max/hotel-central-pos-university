import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const load=p=>fs.readFileSync(new URL(p,import.meta.url),"utf8");
const ui=load("../app/pos-app.tsx");
const api=load("../app/api/pos/route.ts");
const e2e=load("../scripts/test-all-menu-scopes-local.mjs");
const delivery=load("../scripts/test-delivery-local.mjs");
const views=[
 "dashboard","duty","host","operations","readiness","tables","service",
 "table_qr","kitchen","bar","delivery","menu","costing","inventory",
 "stock_count","finance","audit","team",
];
test("all 18 views present in client router, navigation and local audit fixture",()=>{
 for(const view of views){
  assert.ok(ui.includes('view === "'+view+'"') || ui.includes('id: "'+view+'" as View'),"Missing client view "+view);
  assert.ok(e2e.includes('["'+view+'",'),"Missing regression test "+view);
 }
 assert.equal(views.length,18);
});
test("UI POS customer, kitchen, service, finance and inventory actions are present",()=>{
 for(const name of ["openOrder","addItem","sendKitchen","setDepartmentStatus","settleOrder","openShift","closeShift",
   "createInventory","receiveStock","adjustStock","setRecipe","setServiceRequest","createGuestVisit","createDailyStockCount",
   "runReadinessCheck","setRole","createUser","setDeliveryStatus","regenerateTableToken"]){
   assert.ok(api.includes('if (action === "'+name+'")'),"Missing action "+name);
 }
});
test("client does not render privileged user management to trainee managers",()=>{
 assert.match(ui,/view === "team" && canViewUsers/);
 assert.match(ui,/view === "costing" && management/);
 assert.match(ui,/view === "finance" && canPay/);
 assert.match(ui,/view === "inventory" && management/);
 assert.match(api,/scope === "team" && !canViewUsers/);
 assert.match(api,/needsUsers = canViewUsers/);
});
test("integration validates safe scope access and privacy for student",()=>{
 assert.match(e2e,/assert.equal\(evidence.length,18\)/);
 assert.match(e2e,/Student must not receive/);
 assert.match(e2e,/Student must not see manager.s user list/);
 assert.match(e2e,/productionWrites:false/);
});
test("delivery E2E targets current local D1 only, never remote production",()=>{
 assert.match(delivery,/--local/);
 assert.match(delivery,/387ccbd0-087e-4714-b3da-d1e58783cee5/);
 assert.doesNotMatch(delivery,/--remote/);
});
