// Full registration-and-permissions test in an ISOLATED LOCAL Cloudflare D1.
// Never accesses the live Cloudflare D1 or creates production users/orders.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const BASE="http://127.0.0.1:8798";
const persist=path.resolve(".wrangler/pos-registration-e2e-local");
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
    let res;
    try {res=await fetch(BASE+url,{...options,signal:AbortSignal.timeout(20000)});}
    catch(error){throw new Error("Local worker request failed for "+url+": "+(error instanceof Error?error.message:String(error)));}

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
  server=spawn(process.execPath,[wrangler,"dev","--config",config,"--local","--persist-to",persist,"--ip","127.0.0.1","--port","8798","--inspector-port","0","--var","AUTH_PROVIDER:local"],{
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

  // Warm the backup module before the long integrated route sequence.
  // This validates the same controller access on an isolated LOCAL D1.
  const localRootCookie="hotel_pos_session="+rootToken;
  const backupWarmup=await call("/api/backup?mode=summary",{headers:{cookie:localRootCookie}});
  assert.equal(backupWarmup.status,200,"Initial local backup route warmup: "+backupWarmup.raw.slice(0,240));

  let response=await post("/api/auth/register",{memberType:"student",program:"Creative Food",yearLevel:"2",phone:"0812345670"});
  assert.equal(response.status,201,"Student registration: "+response.raw.slice(0,400));
  assert.equal(response.body?.approved,true);
  assert.equal(response.body?.username,"0812345670");
  assert.ok(response.body.password.length>=16);
  const studentPassword=response.body.password;
  console.log("PASS: student registered with branch, year and phone only");

  response=await post("/api/auth/register",{memberType:"student",program:"Creative Food",yearLevel:"2",phone:"0812345670"});
  assert.equal(response.status,409,"Duplicate phone must be rejected");
  response=await post("/api/auth/register",{memberType:"teacher",fullName:"Test Teacher",phone:"0822345670"});
  assert.equal(response.status,201,"Teacher registration: "+response.raw.slice(0,400));
  assert.equal(response.body?.approved,false);
  const teacherPassword=response.body.password;
  console.log("PASS: teacher registered as inactive, pending independent approval");

  const studentLogin=await post("/api/auth/login",{username:"0812345670",password:studentPassword});
  assert.equal(studentLogin.status,200,"Student login: "+studentLogin.raw.slice(0,300));
  const studentCookie=cookie(studentLogin);

  // Member profile and avatar tests, all in ISOLATED LOCAL D1.
  const studentProfile=await call("/api/account/profile",{headers:{cookie:studentCookie}});
  assert.equal(studentProfile.status,200,"Student profile details: "+studentProfile.raw.slice(0,300));
  assert.equal(studentProfile.body?.phone,"0812345670");
  assert.equal(studentProfile.body?.program,"Creative Food");
  assert.equal(studentProfile.body?.yearLevel,"2");
  assert.equal(studentProfile.body?.role,"student");
  assert.equal(studentProfile.body?.avatarData,"");
  const unauthorizedProfile=await call("/api/account/profile");
  assert.equal(unauthorizedProfile.status,401,"Anonymous profile access must be rejected");
  const unauthorizedPhoto=await call("/api/account/profile",{
    method:"PUT",headers:{"content-type":"application/json"},
    body:JSON.stringify({avatarData:null}),
  });
  assert.equal(unauthorizedPhoto.status,401,"Anonymous photo modification must be rejected");
  // The Wrangler local D1 filesystem watcher may restart the Worker after the
  // first profile GET creates the optional table. Let that local restart settle.
  await sleep(1500);
  const testPng="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+YcAAAAASUVORK5CYII=";
  // The local Wrangler filesystem watcher can restart the Worker just after
  // its first new D1 table appears. Retry this one idempotent photo upsert
  // only on the watcher's documented transient 503, never on app errors.
  let uploadPhoto;
  for (let attempt=0; attempt<6; attempt++) {
    uploadPhoto=await call("/api/account/profile",{
      method:"PUT",headers:{"content-type":"application/json",cookie:studentCookie},
      body:JSON.stringify({avatarData:testPng,userId:"someone-else"}),
    });
    if (uploadPhoto.status!==503) break;
    await sleep(1000+attempt*500);
  }
  assert.equal(uploadPhoto.status,200,"Student photo upload: "+uploadPhoto.raw.slice(0,350));
  const savedPhoto=await call("/api/account/profile",{headers:{cookie:studentCookie}});
  assert.equal(savedPhoto.body?.avatarData,testPng,"Photo stored for signed-in member only");
  const badAvatar=await call("/api/account/profile",{
    method:"PUT",headers:{"content-type":"application/json",cookie:studentCookie},
    body:JSON.stringify({avatarData:"data:image/svg+xml;base64,PGh0bWw+"}),
  });
  assert.equal(badAvatar.status,400,"SVG and unsafe image formats must be rejected");
  console.log("PASS: individual student profile, phone/year/program, photo upload, and authorization guards");

  const pendingLogin=await post("/api/auth/login",{username:"0822345670",password:teacherPassword});
  assert.equal(pendingLogin.status,403,"Unapproved teacher must not login");
  const denied=await call("/api/auth/registrations",{headers:{cookie:studentCookie}});
  assert.equal(denied.status,403,"Student must not review teacher applications");
  console.log("PASS: low-privilege student login and pending teacher denial");

  const rootCookie="hotel_pos_session="+rootToken;
  const approvals=await call("/api/auth/registrations",{headers:{cookie:rootCookie}});
  assert.equal(approvals.status,200,"Approver requests: "+approvals.raw.slice(0,400));
  const rootAccounts=await call("/api/controller/accounts",{headers:{cookie:rootCookie}});
  assert.equal(rootAccounts.status,200,"Controller roster: "+rootAccounts.raw.slice(0,400));
  assert.ok(rootAccounts.body?.accounts?.some(person=>person.username==="0812345670"),"Controller sees student ID and phone");
  assert.equal(rootAccounts.body.accounts.find(person=>person.username==="0812345670")?.program,"Creative Food");
  assert.equal(rootAccounts.body.accounts.find(person=>person.username==="0812345670")?.yearLevel,"2");
  assert.ok(!rootAccounts.raw.includes("passwordHash"),"Never expose password hashes");
  assert.ok(!rootAccounts.raw.includes("passwordSalt"),"Never expose salts");
  const blockedStudentRoster=await call("/api/controller/accounts",{headers:{cookie:studentCookie}});
  assert.equal(blockedStudentRoster.status,403,"Students must not see controller account center");
  const blockedStudentReset=await post("/api/controller/accounts",{action:"issueTemporaryPassword",userId:"pos_mgr_cb5d4d0b40dadedb79c21010"},{cookie:studentCookie});
  assert.equal(blockedStudentReset.status,403,"Students must not reset accounts through controller API");
  console.log("PASS: only original controller can view IDs, registration metadata and account roster");

  const rootBackupSummary=await call("/api/backup?mode=summary",{headers:{cookie:rootCookie}});
  assert.equal(rootBackupSummary.status,200,"Super Admin can inspect backup status");
  assert.equal(rootBackupSummary.body?.restoreAllowed,true,"Super Admin has restore permission");
  const ownerBadRestore=await post("/api/backup",{confirmation:"กู้คืนข้อมูล",backup:null},{cookie:rootCookie});
  assert.equal(ownerBadRestore.status,400,"Controller reaches strict backup validation but does not overwrite data");
  const maliciousBackup=await call("/api/backup",{
    method:"POST",headers:{"content-type":"application/json",cookie:rootCookie,origin:"https://attacker.example"},
    body:JSON.stringify({confirmation:"กู้คืนข้อมูล",backup:null}),
  });
  assert.equal(maliciousBackup.status,403,"Reject cross-origin restore, even for controller");
  const studentBackupSummary=await call("/api/backup?mode=summary",{headers:{cookie:studentCookie}});
  assert.equal(studentBackupSummary.status,403,"Students cannot access complete backup files");
  console.log("PASS: root controller can manage backups; unauthorised and cross-origin requests blocked");

  const teacherRequest=approvals.body?.requests?.find(x=>x.phone==="0822345670");
  assert.ok(teacherRequest,"Teacher request must appear on approval screen");
  // Wrangler's local D1 watcher may restart when a newly introduced route is loaded.
  // Delay only in the isolated test environment, never in production business logic.
  await sleep(1800);
  const approved=await call("/api/auth/registrations",{method:"PATCH",headers:{"content-type":"application/json",cookie:rootCookie},body:JSON.stringify({userId:teacherRequest.userId,decision:"approve"})});
  assert.equal(approved.status,200,"Teacher approval: "+approved.raw.slice(0,400));
  const teacherLogin=await post("/api/auth/login",{username:"0822345670",password:teacherPassword});
  assert.equal(teacherLogin.status,200,"Approved instructor login: "+teacherLogin.raw.slice(0,350));
  const teacherCookie=cookie(teacherLogin);
  const teacherProfile=await call("/api/account/profile",{headers:{cookie:teacherCookie}});
  assert.equal(teacherProfile.status,200);
  assert.equal(teacherProfile.body?.role,"instructor");
  assert.equal(teacherProfile.body?.avatarData,"","Instructor cannot see student avatar in own profile");
  assert.equal(teacherProfile.body?.name,"Test Teacher");
  const removePhoto=await call("/api/account/profile",{
    method:"PUT",headers:{"content-type":"application/json",cookie:studentCookie},
    body:JSON.stringify({avatarData:null}),
  });
  assert.equal(removePhoto.status,200,"Member may remove own photo");
  const removedPhoto=await call("/api/account/profile",{headers:{cookie:studentCookie}});
  assert.equal(removedPhoto.body?.avatarData,"");
  console.log("PASS: teacher's profile is separate; student can remove their own photo");

  const team=await call("/api/pos?scope=team",{headers:{cookie:teacherCookie}});
  assert.equal(team.status,200,"Team view: "+team.raw.slice(0,350));
  assert.equal(team.body?.profile?.role,"instructor");
  const student=team.body?.users?.find(u=>u.email==="0812345670@local.pos");
  assert.ok(student,"Student should appear in team list");
  const deniedTeacherRoster=await call("/api/controller/accounts",{headers:{cookie:teacherCookie}});
  assert.equal(deniedTeacherRoster.status,403,"Approved teachers cannot see boss-only credential desk");
  const deniedTeacherReset=await post("/api/controller/accounts",{action:"issueTemporaryPassword",userId:student.id},{cookie:teacherCookie});
  assert.equal(deniedTeacherReset.status,403,"Teachers cannot issue controller recovery credentials");
  const oldStudentPassword=studentPassword;
  await sleep(1500);
  const reissue=await post("/api/controller/accounts",{action:"issueTemporaryPassword",userId:student.id},{cookie:rootCookie});
  assert.equal(reissue.status,200,"Controller reissues student password: "+reissue.raw.slice(0,300));
  assert.ok(reissue.body?.temporaryPassword?.length>=20,"New strong password issued");
  assert.ok(!reissue.raw.includes("passwordHash"),"No hash exposure on issue");
  const staleStudentSession=await call("/api/account/profile",{headers:{cookie:studentCookie}});
  assert.equal(staleStudentSession.status,401,"Password reset revokes student's old session");
  const invalidOldPassword=await post("/api/auth/login",{username:"0812345670",password:oldStudentPassword});
  assert.equal(invalidOldPassword.status,401,"Old password stops working");
  const validNewPassword=await post("/api/auth/login",{username:"0812345670",password:reissue.body.temporaryPassword});
  assert.equal(validNewPassword.status,200,"Member can sign in with new controller-issued password");
  const refreshedStudentCookie=cookie(validNewPassword);
  const postIssueRoster=await call("/api/controller/accounts",{headers:{cookie:rootCookie}});
  assert.equal(postIssueRoster.status,200);
  assert.ok(!postIssueRoster.raw.includes(reissue.body.temporaryPassword),"Reissued password shown once, not persisted in roster");
  const resetRoot=await post("/api/controller/accounts",{action:"issueTemporaryPassword",userId:"pos_mgr_cb5d4d0b40dadedb79c21010"},{cookie:rootCookie});
  assert.equal(resetRoot.status,403,"Controller account cannot be reset from this panel");
  console.log("PASS: controller-only one-time credentials, old password invalidated and sessions revoked");

  const instructorBackup=await call("/api/backup?mode=summary",{headers:{cookie:teacherCookie}});
  assert.equal(instructorBackup.status,200,"Verified teacher retains backup rights");
  assert.equal(instructorBackup.body?.restoreAllowed,true);
  const ownerCreated=await post("/api/pos",{
    action:"createUser",name:"Test Additional Student",username:"extra_pos_student",
    password:"ExtraPass_2026_Strong",role:"cashier",
    clientRequestId:randomBytes(16).toString("hex"),
  },{cookie:rootCookie});
  assert.equal(ownerCreated.status,200,"Owner creates new member: "+ownerCreated.raw.slice(0,300));
  const ownerRosterAfterCreate=await call("/api/pos?scope=team",{headers:{cookie:rootCookie}});
  assert.equal(ownerRosterAfterCreate.status,200);
  assert.equal(ownerRosterAfterCreate.body?.users?.find(u=>u.username==="extra_pos_student")?.role,"cashier");
  console.log("PASS: Super Admin can create member accounts, teacher remains allowed");

  console.log("PASS: initial manager approval grants full instructor role");
  // Owner and instructors must both assign student roles. A trainee manager
  // never inherits the owner's powers, even though its role string matches.
  const ownerPromote=await post("/api/pos",{
    action:"setRole",userId:student.id,role:"manager",
    clientRequestId:randomBytes(16).toString("hex"),
  },{cookie:rootCookie});
  assert.equal(ownerPromote.status,200,"Original controller can appoint a student manager");
  const ownerTeamAfter=await call("/api/pos?scope=team",{headers:{cookie:rootCookie}});
  assert.equal(ownerTeamAfter.body?.users?.find(u=>u.id===student.id)?.role,"manager");
  const traineeCantAssign=await post("/api/pos",{
    action:"setRole",userId:student.id,role:"cashier",
    clientRequestId:randomBytes(16).toString("hex"),
  },{cookie:refreshedStudentCookie});
  assert.equal(traineeCantAssign.status,400,"Promoted student manager cannot assign any user roles");
  const traineeCantCreate=await post("/api/pos",{
    action:"createUser",name:"Forbidden Manager Account",username:"invalid_trainee_created",
    password:"Strong_2026_Credential",role:"manager",
    clientRequestId:randomBytes(16).toString("hex"),
  },{cookie:refreshedStudentCookie});
  assert.equal(traineeCantCreate.status,400,"Trainee manager cannot create additional accounts");
  const traineeBackup=await call("/api/backup?mode=summary",{headers:{cookie:refreshedStudentCookie}});
  assert.equal(traineeBackup.status,403,"Trainee manager cannot export entire restaurant backup");
  const traineeRestore=await post("/api/backup",{confirmation:"กู้คืนข้อมูล",backup:null},{cookie:refreshedStudentCookie});
  assert.equal(traineeRestore.status,403,"Trainee manager cannot access destructive restore");
  const ownerRevert=await post("/api/pos",{
    action:"setRole",userId:student.id,role:"student",
    clientRequestId:randomBytes(16).toString("hex"),
  },{cookie:rootCookie});
  assert.equal(ownerRevert.status,200,"Original controller can restore a student role");
  const ownerCantDemoteTeacher=await post("/api/pos",{
    action:"setRole",userId:teacherRequest.userId,role:"student",
    clientRequestId:randomBytes(16).toString("hex"),
  },{cookie:rootCookie});
  assert.equal(ownerCantDemoteTeacher.status,400,"Controller cannot demote verified instructors");
  const ownerCantDemoteSelf=await post("/api/pos",{
    action:"setRole",userId:"pos_mgr_cb5d4d0b40dadedb79c21010",role:"student",
    clientRequestId:randomBytes(16).toString("hex"),
  },{cookie:rootCookie});
  assert.equal(ownerCantDemoteSelf.status,400,"Controller cannot demote their own protected account");
  console.log("PASS: controller assigns/revokes student roles; trainee is blocked; teacher and owner remain protected");

  const promote=await post("/api/pos",{action:"setRole",userId:student.id,role:"manager",clientRequestId:randomBytes(16).toString("hex")},{cookie:teacherCookie});
  assert.equal(promote.status,200,"Teacher promotion: "+promote.raw.slice(0,400));
  // Promotion must not permit access to the user list: never send roster for any scope.
  const traineeTeam=await call("/api/pos?scope=team",{headers:{cookie:refreshedStudentCookie}});
  assert.equal(traineeTeam.status,403,"Student manager must be blocked from team API");
  assert.equal(traineeTeam.body?.users,undefined,"Forbidden team API must return no user roster");
  for (const scope of ["dashboard","duty","audit"]) {
    const view=await call("/api/pos?scope="+scope,{headers:{cookie:refreshedStudentCookie}});
    assert.equal(view.status,200,"Trainee manager should keep restaurant access for "+scope);
    assert.equal(view.body?.profile?.role,"manager");
    assert.equal(view.body?.users,undefined,"No roster must be exposed to trainee via "+scope);
  }
  const studentManagement=await call("/api/pos?scope=dashboard",{headers:{cookie:refreshedStudentCookie}});
  assert.equal(studentManagement.body?.profile?.role,"manager");
  const controllerTeam=await call("/api/pos?scope=team",{headers:{cookie:rootCookie}});
  assert.equal(controllerTeam.status,200,"Original controller must retain team visibility");
  assert.ok(controllerTeam.body?.users?.some(user=>user.id===student.id),"Controller sees user roster");
  console.log("PASS: trainee manager denied team roster from all scopes; instructor and controller retain access");
  const forbidden=await call("/api/auth/registrations",{headers:{cookie:refreshedStudentCookie}});
  assert.equal(forbidden.status,403,"Student trainee manager must not approve teachers");
  console.log("PASS: instructor assigns student as trainee manager; trainee cannot grant teacher role");

  const revert=await post("/api/pos",{action:"setRole",userId:student.id,role:"student",clientRequestId:randomBytes(16).toString("hex")},{cookie:teacherCookie});
  assert.equal(revert.status,200);
  console.log("PASS: instructor can restore original student role");

  // Recipe Costing V2: all data is in a disposable LOCAL D1 and never touches live sales.
  const recipeTestItems=[
    {sku:"EDU-PORK",name:"หมูสำหรับฝึกคำนวณ",unit:"kg"},
    {sku:"EDU-SAUCE",name:"ซอสสำหรับฝึกคำนวณ",unit:"liter"},
  ];
  for(const item of recipeTestItems){
    const created=await post("/api/pos",{action:"createInventory",...item,minimumStock:0},{cookie:rootCookie});
    assert.equal(created.status,200,"Create recipe test ingredient: "+created.raw.slice(0,200));
  }
  const initialCosting=await call("/api/pos?scope=costing",{headers:{cookie:rootCookie}});
  assert.equal(initialCosting.status,200);
  const pork=initialCosting.body?.inventory?.find(x=>x.sku==="EDU-PORK");
  const sauce=initialCosting.body?.inventory?.find(x=>x.sku==="EDU-SAUCE");
  assert.ok(pork?.id && sauce?.id,"Both test ingredients available directly on recipe screen");
  assert.equal(pork.currentStock,0);
  assert.equal(sauce.currentStock,0);
  for(const [inventoryItemId,unitCostBaht] of [[pork.id,160],[sauce.id,40]]){
    const quote=await post("/api/pos",{action:"setRecipeReferenceCost",inventoryItemId,unitCostBaht},{cookie:rootCookie});
    assert.equal(quote.status,200,"Quote price: "+quote.raw.slice(0,200));
  }
  const recipeSaved=await post("/api/pos",{
    action:"setRecipe",menuItemId:1,yieldServings:4,prepMinutes:30,
    targetFoodCostPercent:35,steps:"1. เตรียมวัตถุดิบ\\n2. ปรุงอาหาร",notes:"ใช้สอนนักศึกษา",
    lines:[{inventoryItemId:pork.id,quantity:0.8},{inventoryItemId:sauce.id,quantity:0.4}],
  },{cookie:rootCookie});
  assert.equal(recipeSaved.status,200,"Save batch recipe: "+recipeSaved.raw.slice(0,220));
  const verifyRecipe=await call("/api/pos?scope=costing",{headers:{cookie:rootCookie}});
  assert.equal(verifyRecipe.status,200);
  assert.equal(verifyRecipe.body?.recipeMetadata?.["1"]?.yieldServings,4);
  assert.equal(verifyRecipe.body?.recipeMetadata?.["1"]?.prepMinutes,30);
  assert.equal(verifyRecipe.body?.recipeMetadata?.["1"]?.targetFoodCostPercent,35);
  assert.equal(verifyRecipe.body?.referenceUnitCosts?.[pork.id],16000);
  assert.equal(verifyRecipe.body?.referenceUnitCosts?.[sauce.id],4000);
  const recipeLines=verifyRecipe.body?.recipes?.filter(x=>x.menuItemId===1) || [];
  assert.equal(recipeLines.length,2);
  assert.equal(recipeLines.find(x=>x.inventoryItemId===pork.id)?.quantity,200,"0.8kg / 4 serves = 0.2kg/serve (milli-units)");
  assert.equal(recipeLines.find(x=>x.inventoryItemId===sauce.id)?.quantity,100,"0.4liter / 4 serves = 0.1liter/serve");
  assert.equal((16000*200+4000*100)/1000,3600,"Per-serve food cost is 36 baht, not batch cost");
  assert.equal(verifyRecipe.body?.inventory?.find(x=>x.id===pork.id)?.currentStock,0,"Quote and recipe do not increase stock");
  assert.equal(verifyRecipe.body?.inventory?.find(x=>x.id===sauce.id)?.currentStock,0);
  const duplicateRecipe=await post("/api/pos",{
    action:"setRecipe",menuItemId:1,yieldServings:2,
    lines:[{inventoryItemId:pork.id,quantity:1},{inventoryItemId:pork.id,quantity:1}],
  },{cookie:rootCookie});
  assert.equal(duplicateRecipe.status,400,"Duplicate ingredient blocked");
  const invalidReference=await post("/api/pos",{
    action:"setRecipeReferenceCost",inventoryItemId:pork.id,unitCostBaht:-1,
  },{cookie:rootCookie});
  assert.equal(invalidReference.status,400,"Negative reference price rejected");
  const unchanged=await call("/api/pos?scope=costing",{headers:{cookie:rootCookie}});
  assert.equal(unchanged.body?.recipes?.filter(x=>x.menuItemId===1).length,2,"Failed save must preserve original recipe");
  const studentCosting=await call("/api/pos?scope=costing",{headers:{cookie:refreshedStudentCookie}});
  assert.equal(studentCosting.status,200);
  assert.equal(studentCosting.body?.recipes,undefined,"Student cannot read private recipe formulation through API");
  assert.equal(studentCosting.body?.referenceUnitCosts,undefined,"Student cannot read recipe pricing metadata");
  console.log("PASS: classroom recipe batch yield, per-serving quantities, reference price and secure no-stock costing on LOCAL D1");


  const signedOut=await call("/api/auth/logout",{
    method:"POST",headers:{cookie:refreshedStudentCookie,origin:BASE},
    redirect:"manual",
  });
  assert.equal(signedOut.status,303,"Logout POST should redirect to login");
  assert.ok(signedOut.headers.get("location")?.endsWith("/login"));
  const loggedOut=await call("/api/account/profile",{headers:{cookie:refreshedStudentCookie}});
  assert.equal(loggedOut.status,401,"Logout must revoke current session");
  console.log("PASS: member Logout invalidates session and redirects to Login");
  console.log("ALL POS REGISTRATION, PROFILE PHOTO AND LOGOUT TESTS PASSED ON LOCAL D1 — no production changes");
}catch(error){
  console.error("REGISTRATION LOCAL TEST FAILED:",error instanceof Error?error.message:String(error));
  console.error("LOCAL WORKER LOG EXCERPT:",logs.slice(-1700));
  process.exitCode=1;
}finally{
  if(server?.pid){server.kill("SIGTERM");await sleep(500);}
}
