// Full registration-and-permissions test in an ISOLATED LOCAL Cloudflare D1.
// Never accesses the live Cloudflare D1 or creates production users/orders.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const BASE="http://127.0.0.1:8803";
const persist=path.resolve(".wrangler/all-menu-audit-local");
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
  server=spawn(process.execPath,[wrangler,"dev","--config",config,"--local","--persist-to",persist,"--ip","127.0.0.1","--port","8803","--inspector-port","0","--var","AUTH_PROVIDER:local"],{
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

  // This test runs against an isolated LOCAL D1 only. Production is READ-ONLY.
  const rootCookie="hotel_pos_session="+rootToken;
  const cases=[
    ["dashboard",["tables","orders","menu","logs","users"]],
    ["duty",["dutyShifts","dutyAssignments","users"]],
    ["host",["guestVisits","tables"]],
    ["tables",["tables","orders","items","menu"]],
    ["service",["serviceRequests","tables"]],
    ["finance",["shifts","payments","cashMovements","orders"]],
    ["table_qr",["tables"]],
    ["kitchen",["printQueueJobs","printerSettings","orders","menu"]],
    ["bar",["printQueueJobs","printerSettings","orders","menu"]],
    ["delivery",["deliveryOrders","deliveryItems"]],
    ["menu",["menuAdmin","recipes","inventory"]],
    ["costing",["menuAdmin","recipes","recipeMetadata","referenceUnitCosts"]],
    ["inventory",["inventory","movements","receipts"]],
    ["stock_count",["stockCountSessions","stockCountLines","inventory"]],
    ["operations",["openingClosingRuns","printerSettings","inventory"]],
    ["readiness",["readinessRuns","logs"]],
    ["audit",["logs"]],
    ["team",["users"]],
  ];
  const evidence=[];
  async function scope(name,cookieHeader=rootCookie){
    return call("/api/pos?scope="+name,{headers:{cookie:cookieHeader}});
  }
  async function act(action,fields={},cookieHeader=rootCookie,expected=200){
    const r=await post("/api/pos",{action,clientRequestId:randomBytes(16).toString("hex"),...fields},{cookie:cookieHeader});
    assert.equal(r.status,expected,action+" => "+r.status+" "+r.raw.slice(0,230));
    if(expected===200)assert.equal(r.body?.ok,true,action+" should succeed");
    return r;
  }
  for(const [name,keys] of cases){
    const result=await scope(name);
    assert.equal(result.status,200,"Menu "+name+" returns 200: "+result.raw.slice(0,160));
    assert.equal(result.body?.profile?.id,"pos_mgr_cb5d4d0b40dadedb79c21010","Owner profile preserved for "+name);
    for(const key of keys)assert.ok(Object.hasOwn(result.body||{},key),name+" missing "+key);
    evidence.push({menu:name,status:"PASS",checks:keys.length,items:keys.join(",")});
    console.log("MENU "+name+" PASS: "+keys.join(", "));
  }
  assert.equal(evidence.length,18);
  const student=await post("/api/auth/register",{memberType:"student",program:"Creative Food",yearLevel:"2",phone:"0812345670"});
  assert.equal(student.status,201,"Student registration only on test D1");
  const login=await post("/api/auth/login",{username:"0812345670",password:student.body.password});
  assert.equal(login.status,200);
  const studentCookie=cookie(login);
  const studentAccount=(await scope("team")).body.users.find(u=>u.email==="0812345670@local.pos");
  assert.ok(studentAccount?.id,"Find registered student ID from server roster");
  const studentUserId=studentAccount.id;
  const denyTeam=await scope("team",studentCookie);
  assert.equal(denyTeam.status,403,"Student must not see manager's user list");
  for(const name of ["dashboard","duty","host","tables","finance","kitchen","bar","delivery","menu","costing","inventory","stock_count","operations","readiness","audit"]){
    const result=await scope(name,studentCookie);
    assert.equal(result.status,200,"Student scope requests should remain safe: "+name);
    for(const k of ["users","logs","menuAdmin","recipes","referenceUnitCosts","recipeMetadata","inventory","receipts","payments"]){
      assert.equal(result.body?.[k],undefined,"Student must not receive "+k+" by forcing scope="+name);
    }
  }
  console.log("PASS: All 18 admin scopes return required datasets, student cannot bypass account and costing restrictions");

  // Exercise primary UI-connected business actions on local test data only.
  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  await act("openDutyShift",{label:"Audit Shift",serviceDate:day});
  await act("assignDutyStation",{userId:studentUserId,station:"host"});
  await act("checkInDuty",{},studentCookie);
  console.log("WORKFLOW duty PASS: assign -> student check in");

  const visit=await act("createGuestVisit",{visitType:"walk_in",customerName:"Local Test Guest",guestCount:2});
  assert.ok(visit.body?.guestVisitId,"Guest visit ID returned");
  const guests=await scope("host");
  assert.ok(guests.body?.guestVisits?.some(v=>v.id===visit.body.guestVisitId),"Host can see guest visit");
  const guestTable=guests.body.tables.find(t=>t.status==="available" && t.seats>=2);
  assert.ok(guestTable?.id);
  await act("seatGuestVisit",{guestVisitId:visit.body.guestVisitId,tableId:guestTable.id});
  assert.equal((await scope("host")).body.guestVisits.find(g=>g.id===visit.body.guestVisitId)?.status,"seated");
  console.log("WORKFLOW host PASS: register guest -> seat at table -> status changes");

  const menu=await act("createMenu",{name:"Local QA Dish",category:"อาหารจานเดียว",description:"Only audit D1",price:180});
  assert.ok(Number.isInteger(menu.body?.menuItemId));
  await act("setMenuStatus",{menuItemId:menu.body.menuItemId,field:"available",value:false});
  await act("setMenuStatus",{menuItemId:menu.body.menuItemId,field:"available",value:true});
  console.log("WORKFLOW menu PASS: create item, disable, re-enable");

  await act("createInventory",{sku:"QA-001",name:"Local Test Ingredient",unit:"kg",minimumStock:0});
  const inv=await scope("inventory");
  const ingredient=inv.body.inventory.find(v=>v.sku==="QA-001");
  assert.ok(ingredient?.id);
  await act("receiveStock",{inventoryItemId:ingredient.id,quantity:2,unitCost:120,documentNumber:"QA-LOCAL-001",supplier:"Test Vendor"});
  await act("adjustStock",{inventoryItemId:ingredient.id,quantityDelta:-0.25,note:"Lab-only stock correction"});
  const currentStock=(await scope("inventory")).body.inventory.find(v=>v.id===ingredient.id);
  assert.equal(currentStock.currentStock,1750,"Received 2kg, adjusted -0.25 kg");
  console.log("WORKFLOW inventory PASS: create, receive, adjust");

  await act("setRecipeReferenceCost",{inventoryItemId:ingredient.id,unitCostBaht:120});
  await act("setRecipe",{menuItemId:menu.body.menuItemId,yieldServings:4,prepMinutes:20,steps:"Test recipe",notes:"Audit only",targetFoodCostPercent:35,lines:[{inventoryItemId:ingredient.id,quantity:0.8}]});
  const recipeView=(await scope("costing")).body;
  assert.equal(recipeView.recipes.find(v=>v.menuItemId===menu.body.menuItemId)?.quantity,200);
  assert.equal(recipeView.recipeMetadata[String(menu.body.menuItemId)]?.yieldServings,4);
  console.log("WORKFLOW costing PASS: ingredient quote + batch recipe + unit conversion");

  const qrScope=(await scope("table_qr")).body;
  const table=qrScope.tables.find(v=>v.publicToken && v.status==="available");
  assert.ok(table?.id,"A public table QR token must exist");
  const qrView=await call("/api/table-order?token="+table.publicToken);
  assert.equal(qrView.status,200,"Customer QR order page API works");
  await act("regenerateTableToken",{tableId:table.id});
  const updatedTable=(await scope("table_qr")).body.tables.find(v=>v.id===table.id);
  assert.notEqual(updatedTable.publicToken,table.publicToken,"New table QR rotates token");
  const oldQr=await call("/api/table-order?token="+table.publicToken);
  assert.equal(oldQr.status,404,"Stale QR tokens invalidated");
  console.log("WORKFLOW table_qr PASS: customer API + token rotation");

  const seatedTable=(await scope("tables")).body.tables.find(v=>v.status==="available");
  assert.ok(seatedTable);
  const order=await act("openOrder",{tableId:seatedTable.id});
  assert.ok(order.body.orderId);
  await act("addItem",{orderId:order.body.orderId,menuItemId:menu.body.menuItemId});
  await act("sendKitchen",{orderId:order.body.orderId});
  const cook=(await scope("kitchen")).body;
  assert.ok(cook.orders.some(v=>v.id===order.body.orderId),"Kitchen can see sent order");
  console.log("WORKFLOW tables/kitchen PASS: open -> item -> send to kitchen -> visible");

  const customerToken=(await scope("table_qr")).body.tables.find(v=>v.id===seatedTable.id)?.publicToken;
  const callWaiter=await post("/api/table-order",{token:customerToken,action:"serviceRequest",type:"waiter"});
  assert.equal(callWaiter.status,200,"Customer table service request");
  const svc=(await scope("service")).body.serviceRequests.find(v=>v.tableId===seatedTable.id&&v.status==="open");
  assert.ok(svc?.id,"Service request appears in service screen");
  await act("setServiceRequest",{requestId:svc.id,status:"acknowledged"});
  await act("setServiceRequest",{requestId:svc.id,status:"resolved"});
  console.log("WORKFLOW service PASS: customer request -> accepted -> resolved");

  await act("openShift",{openingCash:300});
  await act("cashMovement",{type:"cash_in",amount:100,note:"LOCAL test shift"});
  const finance=await scope("finance");
  assert.equal(finance.status,200);
  assert.equal(finance.body.shifts.find(v=>v.status==="open")?.openingCash,30000);
  // Complete kitchen workflow and payment/receipt on disposable D1 only.
  const queued=(await scope("kitchen")).body.printQueueJobs.filter(job=>job.orderId===order.body.orderId);
  assert.ok(queued.length>0,"Sending to kitchen creates queue entries");
  const departments=[...new Set(queued.map(job=>job.department))];
  for(const status of ["preparing","ready","served"]){
    await act("setDepartmentStatus",{orderId:order.body.orderId,departments,status});
  }
  assert.equal((await scope("tables")).body.orders.find(v=>v.id===order.body.orderId)?.status,"served");
  await act("recordPrint",{documentType:"kitchen",orderId:order.body.orderId,departments});
  await act("settleOrder",{
    orderId:order.body.orderId,confirmed:true,payments:[{method:"cash",amount:180}],amountTendered:200,
  });
  const paid=(await scope("finance")).body.orders.find(v=>v.id===order.body.orderId);
  assert.equal(paid?.status,"paid");
  assert.ok(paid?.receiptNumber,"Receipt number created");
  const stockAfterPay=(await scope("inventory")).body.inventory.find(v=>v.id===ingredient.id);
  assert.equal(stockAfterPay.currentStock,1550,"Stock deducted 0.2kg for one sold portion");
  await act("recordPrint",{documentType:"receipt",orderId:order.body.orderId});
  console.log("WORKFLOW kitchen/finance PASS: status progression -> cash payment -> receipt -> stock deduction");

  // Customer seated at the host desk orders a drink: exercise the BAR
  // department independently and complete the guest visit before closing.
  const drink=await act("createMenu",{name:"QA Orange Juice",category:"เครื่องดื่ม",price:60});
  const guestOrder=(await scope("tables")).body.orders.find(v=>v.tableId===guestTable.id && ["open","sent","preparing","ready","served"].includes(v.status));
  assert.ok(guestOrder?.id,"Host-seated table has an active order");
  await act("addItem",{orderId:guestOrder.id,menuItemId:drink.body.menuItemId});
  await act("sendKitchen",{orderId:guestOrder.id});
  const barJobs=(await scope("bar")).body.printQueueJobs.filter(v=>v.orderId===guestOrder.id);
  assert.ok(barJobs.length>0,"Bar has new beverage ticket");
  assert.equal(barJobs[0].department,"บาร์เครื่องดื่ม");
  for(const status of ["preparing","ready","served"]){
    await act("setDepartmentStatus",{orderId:guestOrder.id,departments:["บาร์เครื่องดื่ม"],status});
  }
  await act("settleOrder",{orderId:guestOrder.id,confirmed:true,payments:[{method:"cash",amount:60}],amountTendered:60});
  assert.equal((await scope("host")).body.guestVisits.find(v=>v.id===visit.body.guestVisitId)?.status,"completed","Seated guest check ends after payment");
  console.log("WORKFLOW bar PASS: receive beverage -> preparing -> ready -> served -> guest checkout");

  const close=await act("closeShift",{closingCash:640,note:"LOCAL QA shift close"});
  assert.equal(close.body.ok,true);
  console.log("WORKFLOW finance PASS: open shift, cash movement, two payments, close shift");

  const count=await act("createDailyStockCount",{serviceDate:day});
  assert.ok(count.body?.sessionId,"Stock count creates a session");
  const counted=await scope("stock_count");
  assert.ok(counted.body.stockCountSessions.some(v=>v.id===count.body.sessionId));
  const countLines=counted.body.stockCountLines.filter(l=>l.sessionId===count.body.sessionId);
  assert.ok(countLines.length>0);
  await act("saveStockCountLines",{sessionId:count.body.sessionId,lines:countLines.map(l=>({
    inventoryItemId:l.inventoryItemId,
    countedQuantity:(l.snapshotStock/1000),reason:"",  // No variance on disposable D1.
  }))});
  await act("submitDailyStockCount",{sessionId:count.body.sessionId,note:"QA local count"});
  await act("approveDailyStockCount",{sessionId:count.body.sessionId});
  assert.equal((await scope("stock_count")).body.stockCountSessions.find(x=>x.id===count.body.sessionId)?.status,"approved");
  console.log("WORKFLOW stock_count PASS: start -> save -> submit -> approve");

  const readinessResult=await act("runReadinessCheck",{});
  assert.equal(readinessResult.body?.ok,true);
  const checks=(await scope("readiness")).body.readinessRuns;
  assert.ok(checks.length>0,"Readiness report persists");
  console.log("WORKFLOW readiness PASS: run check -> read report");

  const audit=await scope("audit");
  assert.ok(audit.body.logs.length>0,"Audit panel must include action history");
  const operations=await scope("operations");
  assert.equal(operations.status,200);
  await act("setPrinterSettings",{paperWidth:58,categoryDepartments:{"อาหารจานเดียว":departments[0]}});
  assert.equal((await scope("operations")).body.printerSettings.paperWidth,58,"Printer settings persisted");
  const openingChecks=["staff","kitchen","bar","stock","cash","printer"].map(key=>({key,label:key,detail:"QA only",completed:true}));
  await act("completeOpeningChecklist",{serviceDate:day,checks:openingChecks});
  assert.ok((await scope("operations")).body.openingClosingRuns.length>0,"Opening checklist saved");
  const closingChecks=["sales","pending","stock","backup","cash","printer"].map(key=>({key,label:key,detail:"QA only",completed:true}));
  await act("completeClosingChecklist",{serviceDate:day,checks:closingChecks,note:"QA close without pending orders"});
  assert.equal((await scope("operations")).body.openingClosingRuns.filter(x=>x.status==="completed").length,2,"Opening and closing records both saved");
  console.log("WORKFLOW audit/operations PASS: audit log, printer settings, opening AND closing checklist");

  const changed=await act("setRole",{userId:studentUserId,role:"manager"});
  assert.equal(changed.body?.ok,true);
  assert.equal((await scope("team")).body.users.find(u=>u.id===studentUserId)?.role,"manager");
  const traineeDenied=await scope("team",studentCookie);
  assert.equal(traineeDenied.status,403);
  await act("setRole",{userId:studentUserId,role:"student"});
  console.log("WORKFLOW team PASS: owner grants/revokes manager while trainee denied account roster");

  const publicDelivery=await call("/api/delivery");
  assert.equal(publicDelivery.status,200);
  assert.ok(Array.isArray(publicDelivery.body?.menu));
  const ordered=await post("/api/delivery",{customerName:"QA Local Delivery",phone:"0890000000",building:"Building QA",deliveryPoint:"Lab QA",campusConfirmed:true,items:[{menuItemId:menu.body.menuItemId,quantity:1}]});
  assert.equal(ordered.status,200,"Customer delivery order: "+ordered.raw.slice(0,200));
  assert.ok(ordered.body?.trackingToken);
  const adminDelivery=await scope("delivery");
  const deliveryRow=adminDelivery.body.deliveryOrders.find(v=>v.orderNumber===ordered.body.orderNumber);
  assert.ok(deliveryRow?.id,"POS delivery receives customer order");
  for(const status of ["confirmed","preparing","ready_for_pickup","out_for_delivery","near_arrival","delivered"]){
    await act("setDeliveryStatus",{orderId:deliveryRow.id,status});
  }
  const tracking=await call("/api/delivery?track="+ordered.body.trackingToken);
  assert.equal(tracking.status,200);
  assert.equal(tracking.body?.tracking?.status,"delivered");
  console.log("WORKFLOW delivery PASS: customer order -> kitchen -> rider -> delivered");

  console.log("AUDIT_SUMMARY "+JSON.stringify({menus:18,menuScopesPassed:evidence.length,workflows:[
    "duty","host","menu","inventory","costing","table_qr","tables","kitchen","bar","service","finance","stock_count","readiness","audit","operations","team","delivery",
  ],roleIsolation:true,productionWrites:false}));
  console.log("ALL 18 POS MENU SCOPES AND LOCAL BUSINESS WORKFLOWS VERIFIED");
}catch(error){
  console.error("MENU AUDIT FAILED:",error instanceof Error?error.stack:String(error));
  console.error("LOCAL WORKER LOG EXCERPT:",logs.slice(-2400));
  process.exitCode=1;
}finally{
  if(server?.pid){server.kill("SIGTERM");await sleep(500);}
}
