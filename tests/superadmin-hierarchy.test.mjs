import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
const pos=read("../app/api/pos/route.ts");
const backup=read("../app/api/backup/route.ts");
const ui=read("../app/pos-app.tsx");
const shift=read("../app/pos-v1-controls.tsx");
const panel=read("../app/data-protection-panel.tsx");
const profile=read("../app/account/profile/page.tsx");
const e2e=read("../scripts/test-pos-registration-local.mjs");

test("immutable manager account is the single highest system controller",()=>{
 assert.match(ui,/function displayRole\(profile:/);
 assert.match(ui,/ผู้ดูแลระบบสูงสุด \(Super Admin\)/);
 assert.match(profile,/member\.id === "pos_mgr_cb5d4d0b40dadedb79c21010"/);
 assert.match(profile,/ผู้ดูแลระบบสูงสุด \(Super Admin\)/);
 assert.match(ui,/manager: "ผู้จัดการฝึกปฏิบัติ"/);
});
test("root and instructor can create students; trainee managers cannot",()=>{
 assert.match(pos,/const canCreateAccounts = profile\.role === "instructor"/);
 assert.match(pos,/profile\.role === "manager" && profile\.id === "pos_mgr_cb5d4d0b40dadedb79c21010"/);
 assert.match(pos,/if \(!canCreateAccounts\) throw/);
 assert.match(ui,/\{canAssignRoles && <article className="panel account-creator">/);
 assert.match(e2e,/traineeCantCreate\.status,400/);
 assert.match(e2e,/ownerCreated\.status,200/);
});
test("only approved teacher and exact controller may export or restore backup",()=>{
 assert.match(backup,/function isBackupAdministrator\(profile:/);
 assert.match(backup,/profile\.id === SYSTEM_CONTROLLER_ID/);
 assert.match(backup,/if \(!profile \|\| !isBackupAdministrator\(profile\)\)/);
 assert.match(backup,/restoreAllowed: isBackupAdministrator\(profile\)/);
 assert.match(backup,/if \(origin && origin !== new URL\(request\.url\)\.origin\)/);
 assert.match(ui,/canRestore=\{data\.profile\.role === "instructor" \|\| isSystemController\}/);
 assert.match(shift,/canRestore && <DataProtectionPanel canRestore=\{canRestore\}/);
 assert.match(panel,/\{canRestore && <form/);
 assert.match(e2e,/traineeRestore\.status,403/);
 assert.match(e2e,/maliciousBackup\.status,403/);
});
test("never allow any student manager to read member roster or original root secrets",()=>{
 assert.match(pos,/scope === "team" && !canViewUsers/);
 assert.match(pos,/targetId === "pos_mgr_cb5d4d0b40dadedb79c21010"/);
 assert.match(e2e,/traineeCantAssign\.status,400/);
});
