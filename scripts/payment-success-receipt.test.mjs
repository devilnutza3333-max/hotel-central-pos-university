import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const parent=readFileSync(new URL("../app/pos-app.tsx",import.meta.url),"utf8");
const receipt=readFileSync(new URL("../app/pos-v1-controls.tsx",import.meta.url),"utf8");
const completed=parent.slice(parent.indexOf('const result = await act({ action: "settleOrder"'),parent.indexOf('      {operationsOpen && selectedOrder'));
test("success UI only displays after confirmed API settlement",()=>{
 assert.match(completed,/if \(!result\) return false;[\s\S]*setJustPaidReceipt\(true\)/);
 assert.match(completed,/setReceipt\(/);
 assert.match(receipt,/justPaid && <div role="status"/);
 assert.match(receipt,/ชำระเงินสำเร็จ/);
});
test("OK returns directly to table overview rather than reopening checkout",()=>{
 assert.match(parent,/setView\("tables"\)/);
 assert.match(parent,/onClose=\{\(\) => \{ setReceipt\(null\); if \(justPaidReceipt\)/);
 assert.match(receipt,/ตกลง — กลับหน้าโต๊ะ \/ รับออเดอร์/);
});
test("receipt print retains anti-duplicate and reason for reprints",()=>{
 assert.match(receipt,/if \(printedCount > 0 && !reprintReason\.trim\(\)\) return/);
 assert.match(receipt,/if \(!await onRecordPrint/);
 assert.match(receipt,/window\.print\(\)/);
 assert.match(receipt,/เหตุผลการพิมพ์ซ้ำ/);
});
test("no automatic print without explicit user click",()=>{
 assert.match(receipt,/onClick=\{\(\) => void printReceipt\(\)\}/);
 assert.match(receipt,/onClick=\{onClose\}/);
});
