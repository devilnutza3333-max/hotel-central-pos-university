import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read = p => readFileSync(new URL(p, import.meta.url),"utf8");
const ui = read("../app/pos-app.tsx");
const api = read("../app/api/pos/route.ts");
const e2e = read("../scripts/test-pos-registration-local.mjs");

test("original controller and instructors can appoint students",()=>{
  assert.match(api,/action === "setRole"/);
  assert.match(api,/profile\.role === "instructor"\s*\|\| \(profile\.role === "manager" && profile\.id === "pos_mgr_cb5d4d0b40dadedb79c21010"\)/);
  assert.match(api,/if \(!canAssignRoles\) throw new Error/);
  assert.match(api,/target\.role === "instructor"/);
});
test("controller sees accessible role dropdown but no manual password reset button",()=>{
  assert.match(ui,/const canAssignRoles = current\.role === "instructor"/);
  assert.match(ui,/canAssignRoles && user\.id !== current\.id && user\.active && user\.role !== "instructor"/);
  assert.match(ui,/current\.role === "instructor" && <button type="button" disabled=\{working\} title="รีเซ็ตรหัสผ่าน"/);
  assert.match(ui,/href="\/controller\/accounts"/);
});
test("trainee managers remain excluded from user roster and role assignment",()=>{
  assert.match(ui,/canViewUsers \? \[\{ id: "team"/);
  assert.match(api,/scope === "team" && !canViewUsers/);
  assert.match(e2e,/traineeCantAssign\.status,400/);
});
test("isolated D1 integration exercises owner assignment, undo and forbidden changes",()=>{
  assert.match(e2e,/ownerPromote\.status,200/);
  assert.match(e2e,/ownerRevert\.status,200/);
  assert.match(e2e,/ownerCantDemoteTeacher\.status,400/);
  assert.match(e2e,/ownerCantDemoteSelf\.status,400/);
});
