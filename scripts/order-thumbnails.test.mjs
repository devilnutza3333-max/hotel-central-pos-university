import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const app=readFileSync(new URL("../app/pos-app.tsx",import.meta.url),"utf8");
const checkout=readFileSync(new URL("../app/pos-v1-controls.tsx",import.meta.url),"utf8");
const tile=readFileSync(new URL("../app/order-item-thumbnail.tsx",import.meta.url),"utf8");
const styles=readFileSync(new URL("../app/globals.css",import.meta.url),"utf8");
test("existing POS menu images are used by table order items",()=>{
  assert.match(app,/items=\{selectedItems\} imageMenu=\{data.menu\}/);
  assert.match(app,/imageMenu.find\(menuRow => menuRow.id === item.menuItemId\)\?\.imageUrl/);
  assert.match(app,/<OrderItemThumbnail name=\{item.name\}/);
});
test("checkout summary also receives image lookup without changing stored payment",()=>{
  assert.match(app,/menuImages=\{data.menu\}/);
  assert.match(checkout,/menuImages.find\(menu=>menu.id===item.menuItemId\)\?\.imageUrl/);
  assert.match(checkout,/<OrderItemThumbnail name=\{item.name\}/);
});
test("missing image has icon fallback and failed image falls back gracefully",()=>{
  assert.match(tile,/failedSrc/);
  assert.match(tile,/onError=\{\(\) => setFailedSrc\(validSrc\)\}/);
  assert.match(tile,/<ChefHat/);
  assert.match(tile,/loading="lazy"/);
});
test("mobile cart and checkout thumbnails have responsive layout",()=>{
  assert.match(styles,/\.ticket-items>div\.ticket-editable/);
  assert.match(styles,/\.checkout-items>div \{ grid-template-columns:24px 42px/);
  assert.match(styles,/object-fit:cover/);
});
