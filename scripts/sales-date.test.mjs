import test from "node:test";import assert from "node:assert/strict";import {bangkokDay} from "../app/sales-date.mjs";
test("daily sales uses Asia/Bangkok date boundaries",()=>{
  assert.equal(bangkokDay("2026-12-17T16:59:59.000Z"),"2026-12-17");
  assert.equal(bangkokDay("2026-12-17T17:00:00.000Z"),"2026-12-18");
  assert.equal(bangkokDay("2026-12-18T03:00:00.000Z"),"2026-12-18");
});
test("invalid timestamp fails rather than being placed in wrong day",()=>assert.throws(()=>bangkokDay("invalid")));
