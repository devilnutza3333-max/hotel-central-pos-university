import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {bangkokDay} from "../app/sales-date.mjs";
const api=readFileSync(new URL("../app/api/pos/route.ts",import.meta.url),"utf8");
const checkout=readFileSync(new URL("../app/pos-v1-controls.tsx",import.meta.url),"utf8");
const pos=readFileSync(new URL("../app/pos-app.tsx",import.meta.url),"utf8");
const finance=readFileSync(new URL("../app/daily-finance-panel.tsx",import.meta.url),"utf8");
const settlement=api.slice(api.indexOf('if (action === "settleOrder")'),api.indexOf('if (action === "refundPayment")'));
test("checkout does not require a cash shift on the UI or the server",()=>{
  assert.ok(!settlement.includes('กรุณาเปิดกะ'));
  assert.match(settlement,/shiftId: null/);
  assert.ok(!checkout.includes('hasOpenShift'));
  assert.ok(!pos.includes('hasOpenShift='));
  assert.match(checkout,/!confirmed/);
  assert.match(settlement,/body.confirmed !== true/);
});
test("payment permissions, real-money confirmation, audit trail and receipt survive",()=>{
  assert.match(settlement,/!canReceivePayment/);
  assert.match(settlement,/receivedBy: profile.id/);
  assert.match(settlement,/receiptNumber: receipt/);
  assert.match(settlement,/status: "paid"/);
  assert.match(settlement,/PAYMENT/);
  assert.match(api,/order.shiftId && \(!shift \|\| shift.status !== "open"\)/);
});
test("daily finance replaces cash shift UI, without hiding backups or changing role rights",()=>{
  assert.match(pos,/DailyFinancePanel/);
  assert.ok(!pos.includes('<ShiftPanel'));
  assert.match(pos,/การเงิน \/ ยอดขาย/);
  assert.match(finance,/DataProtectionPanel/);
  assert.match(finance,/canRestore/);
  assert.match(finance,/reversedAt/);
  assert.match(finance,/RefundApprovalModal/);
});
test("Bangkok event dates distinguish day of payment from day of refund",()=>{
  const sale="2026-12-18T05:00:00.000Z";
  const refund="2026-12-19T05:00:00.000Z";
  assert.equal(bangkokDay(sale),"2026-12-18");
  assert.equal(bangkokDay(refund),"2026-12-19");
});
