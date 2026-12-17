"use client";

import { type FormEvent, useMemo, useState } from "react";
import { AlertTriangle, BookOpen, Calculator, CheckCircle2, ChevronRight, CircleDollarSign, ClipboardList, PackagePlus, Plus, Save, Search, UtensilsCrossed } from "lucide-react";
import type { InventoryItem, ManagedMenuItem, MenuRecipe } from "./management-panels";
import {defaultRecipeUnit,recipeUnits,labelRecipeUnit,toStockQuantity,fromStockQuantity,formatRecipeMeasure} from "./recipe-measures.mjs";

export type RecipeBatchMeta = {
  yieldServings: number;
  prepMinutes: number;
  steps: string;
  notes: string;
  targetFoodCostPercent: number;
};

export type RecipeCostingPanelProps = {
  menus: ManagedMenuItem[];
  inventory: InventoryItem[];
  recipes: MenuRecipe[];
  latestUnitCosts: Record<string, number>;
  referenceUnitCosts: Record<string, number>;
  recipeMetadata: Record<string, RecipeBatchMeta>;
  working: boolean;
  onAction: (body: Record<string, unknown>) => Promise<boolean>;
};

const units: Record<InventoryItem["unit"], string> = {
  kg: "กก.", liter: "ลิตร", unit: "ชิ้น", pack: "แพ็ก",
};
const baht = (cents: number) => new Intl.NumberFormat("th-TH", {
  style: "currency", currency: "THB",
}).format(cents / 100);
const amount = (milli: number) => new Intl.NumberFormat("th-TH", {
  maximumFractionDigits: 3, minimumFractionDigits: 0,
}).format(milli / 1000);
const DEFAULT_META: RecipeBatchMeta = {
  yieldServings: 1, prepMinutes: 0, steps: "", notes: "", targetFoodCostPercent: 35,
};

export default function RecipeCostingPanel({
  menus, inventory, recipes, latestUnitCosts, referenceUnitCosts, recipeMetadata, working, onAction,
}: RecipeCostingPanelProps) {
  const activeMenus = useMemo(() => menus.filter((item) => item.active), [menus]);
  const [menuId, setMenuId] = useState<number | null>(activeMenus[0]?.id ?? null);
  const [query, setQuery] = useState("");
  const [showIncomplete, setShowIncomplete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [unitChoice, setUnitChoice] = useState<Record<string,string>>({});
  const [yieldServings, setYieldServings] = useState("1");
  const [prepMinutes, setPrepMinutes] = useState("0");
  const [targetPercent, setTargetPercent] = useState("35");
  const [steps, setSteps] = useState("");
  const [notes, setNotes] = useState("");
  const [ingredientName, setIngredientName] = useState("");
  const [ingredientSku, setIngredientSku] = useState("");
  const [ingredientUnit, setIngredientUnit] = useState<InventoryItem["unit"]>("kg");
  const [priceItem, setPriceItem] = useState("");
  const [priceBaht, setPriceBaht] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const stock = useMemo(() => inventory.filter((item) => item.active), [inventory]);
  const itemById = useMemo(() => new Map(inventory.map((item) => [item.id, item])), [inventory]);
  const selected = activeMenus.find((item) => item.id === menuId) ?? activeMenus[0] ?? null;
  const selectedLines = selected ? recipes.filter((line) => line.menuItemId === selected.id) : [];
  const metadata = (selected ? recipeMetadata?.[String(selected.id)] : undefined) ?? DEFAULT_META;
  const completed = new Set(recipes.map((line) => line.menuItemId));
  const filtered = activeMenus.filter((item) =>
    (item.name + " " + item.category).toLocaleLowerCase("th").includes(query.trim().toLocaleLowerCase("th")) &&
    (!showIncomplete || !completed.has(item.id)));
  const servings = Number(yieldServings);
  const displayLines = editing
    ? Object.entries(draft).filter(([, raw]) => Number(raw) > 0 && Number.isFinite(Number(raw))).map(([inventoryItemId, raw]) => ({
      id: inventoryItemId, inventoryItemId, quantity: Math.round(Number(raw) * 1000 / (servings > 0 ? servings : 1)),
    }))
    : selectedLines;
  const costFor = (inventoryItemId: string) => {
    const purchased = latestUnitCosts?.[inventoryItemId] ?? 0;
    return purchased > 0 ? purchased : (referenceUnitCosts?.[inventoryItemId] ?? 0);
  };
  const priced = displayLines.length > 0 && displayLines.every((line) => costFor(line.inventoryItemId) > 0);
  const missing = displayLines.filter((line) => costFor(line.inventoryItemId) <= 0);
  const total = displayLines.reduce((sum, line) => sum + Math.round(costFor(line.inventoryItemId) * line.quantity / 1000), 0);
  const grossProfit = selected ? selected.price - total : 0;
  const foodCost = selected && selected.price > 0 ? 100 * total / selected.price : 0;
  const target = editing ? Number(targetPercent) : metadata.targetFoodCostPercent;
  const suggestedPrice = priced && target >= 5 && target <= 80 ? Math.ceil(total / (target / 100) / 100) * 100 : 0;

  function changeMenu(id: number) {
    setMenuId(id); setEditing(false); setDraft({}); setUnitChoice({}); setMessage(""); setError("");
  }
  function beginEdit() {
    if (!selected) return;
    const saved = recipeMetadata?.[String(selected.id)] ?? DEFAULT_META;
    const values: Record<string, string> = {};
    for (const line of selectedLines) values[line.inventoryItemId] = String(Number((line.quantity / 1000 * saved.yieldServings).toFixed(3)));
    setDraft(values);
    setUnitChoice({});
    setYieldServings(String(saved.yieldServings));
    setPrepMinutes(String(saved.prepMinutes));
    setTargetPercent(String(saved.targetFoodCostPercent));
    setSteps(saved.steps); setNotes(saved.notes);
    setEditing(true); setMessage(""); setError("");
  }
  async function saveRecipe() {
    setError(""); setMessage("");
    if (!selected) return;
    const servingsCount = Number(yieldServings);
    if (!Number.isInteger(servingsCount) || servingsCount < 1 || servingsCount > 200) {
      setError("จำนวนที่ผลิตได้ต้องเป็นจำนวนเต็ม 1–200 เสิร์ฟ"); return;
    }
    const lines = Object.entries(draft).filter(([, raw]) => Number(raw) > 0 && Number.isFinite(Number(raw)))
      .map(([inventoryItemId, raw]) => ({ inventoryItemId, quantity: Number(raw) }));
    if (!lines.length) { setError("กรุณาเลือกวัตถุดิบและระบุปริมาณอย่างน้อย 1 รายการ"); return; }
    if (!Number.isInteger(Number(prepMinutes)) || Number(prepMinutes) < 0 || Number(prepMinutes) > 1440) {
      setError("เวลาเตรียม/ปรุงต้องเป็นจำนวนนาที 0–1,440"); return;
    }
    if (!Number.isFinite(Number(targetPercent)) || Number(targetPercent) < 5 || Number(targetPercent) > 80) {
      setError("เป้าหมาย Food Cost ต้องอยู่ระหว่าง 5–80%"); return;
    }
    if (await onAction({
      action: "setRecipe", menuItemId: selected.id, lines,
      yieldServings: servingsCount, prepMinutes: Number(prepMinutes),
      targetFoodCostPercent: Number(targetPercent),
      steps: steps.trim(), notes: notes.trim(),
    })) {
      setEditing(false); setMessage("บันทึกสูตรสำเร็จ ปริมาณต่อจานพร้อมใช้ตัดสต๊อกเมื่อขายแล้ว");
    }
  }
  async function createIngredient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setMessage("");
    const sku = ingredientSku.trim().toUpperCase();
    const name = ingredientName.trim();
    if (!sku || name.length < 2) { setError("กรุณาระบุรหัสและชื่อวัตถุดิบ"); return; }
    if (await onAction({ action: "createInventory", sku, name, unit: ingredientUnit, minimumStock: 0 })) {
      setIngredientSku(""); setIngredientName("");
      setMessage("เพิ่มวัตถุดิบแล้ว เลือกปริมาณในสูตรด้านบน และกำหนดราคาทุนอ้างอิงด้านล่าง");
    }
  }
  async function saveReferencePrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setMessage("");
    if (!priceItem || !Number.isFinite(Number(priceBaht)) || Number(priceBaht) <= 0 || Number(priceBaht) > 100000) {
      setError("เลือกวัตถุดิบและระบุราคาต่อหน่วยเป็นบาท (มากกว่า 0)"); return;
    }
    if (await onAction({
      action: "setRecipeReferenceCost", inventoryItemId: priceItem, unitCostBaht: Number(priceBaht),
    })) {
      setPriceBaht(""); setMessage("บันทึกราคาอ้างอิงแล้ว ไม่ได้เพิ่มสต๊อกหรือสร้างรายการซื้อจริง");
    }
  }

  return <div className="recipe-v2">
    <aside className="rv-list">
      <header className="rv-heading"><div><small>RECIPE COSTING</small><h2>สูตรอาหารและต้นทุน</h2></div><span>{completed.size}/{activeMenus.length} สูตร</span></header>
      <label className="rv-search"><Search size={17}/><input aria-label="ค้นหาเมนู" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ค้นหาชื่อหรือหมวดอาหาร"/></label>
      <label className="rv-check"><input type="checkbox" checked={showIncomplete} onChange={(event) => setShowIncomplete(event.target.checked)}/> แสดงเฉพาะเมนูที่ยังไม่มีสูตร</label>
      <nav className="rv-menu">{filtered.map((item) => {
        const lines = recipes.filter((line) => line.menuItemId === item.id);
        return <button type="button" key={item.id} className={selected?.id === item.id ? "active" : ""} onClick={() => changeMenu(item.id)}>
          <span className="rv-menu-icon">{item.imageUrl ? <img src={item.imageUrl} alt=""/> : <UtensilsCrossed size={21}/>}</span>
          <span><b>{item.name}</b><small>{item.category} · {lines.length ? String(lines.length) + " วัตถุดิบ" : "ยังไม่มีสูตร"}</small></span>
          <em>{lines.length ? "มีสูตร" : "รอทำ"}</em><ChevronRight size={17}/>
        </button>;
      })}{!filtered.length && <p className="rv-muted">ไม่พบเมนูที่ตรงกับตัวกรอง</p>}</nav>
    </aside>
    <section className="rv-detail">{selected ? <>
      <header className="rv-title"><div><small>สูตรมาตรฐาน · STANDARD RECIPE</small><h2>{selected.name}</h2><p>{selected.category} · ราคาขาย {baht(selected.price)} / จาน</p></div>
        {!editing && <button type="button" className="rv-primary" onClick={beginEdit}><Calculator size={18}/> {selectedLines.length ? "แก้ไขสูตร" : "เริ่มสร้างสูตร"}</button>}
      </header>
      <div className="rv-kpis">
        <article><small>ต้นทุนวัตถุดิบต่อจาน</small><strong>{priced ? baht(total) : "—"}</strong><span>{priced ? "จากราคาซื้อ / ราคาอ้างอิง" : "ยังไม่มีสูตรหรือราคาวัตถุดิบครบ"}</span></article>
        <article><small>กำไรขั้นต้นต่อจาน</small><strong>{priced ? baht(grossProfit) : "—"}</strong><span>ก่อนหักค่าแรง ค่าเช่า และค่าใช้จ่ายอื่น</span></article>
        <article><small>Food Cost</small><strong>{priced && selected.price > 0 ? foodCost.toFixed(1) + "%" : "—"}</strong><span>{priced ? "เป้าหมาย " + target + "%" : "รอข้อมูลต้นทุนที่สมบูรณ์"}</span></article>
        <article><small>ราคาขายแนะนำ</small><strong>{suggestedPrice ? baht(suggestedPrice) : "—"}</strong><span>คำนวณจากเป้าหมาย Food Cost · ไม่รวมค่าใช้จ่ายอื่น</span></article>
      </div>
      {message && <p className="rv-message" role="status"><CheckCircle2 size={18}/>{message}</p>}
      {error && <p className="rv-error" role="alert"><AlertTriangle size={18}/>{error}</p>}
      {!priced && <p className="rv-warning"><AlertTriangle size={18}/> {displayLines.length
        ? "ยังไม่มีราคาซื้อหรือราคาอ้างอิงของวัตถุดิบ " + missing.length + " รายการ จึงยังสรุปกำไรไม่ได้"
        : "ยังไม่มีสูตรวัตถุดิบ กรุณากดเริ่มสร้างสูตรเพื่อระบุส่วนประกอบ"}</p>}

      {!editing ? <>
        <div className="rv-section"><h3><BookOpen size={19}/> สูตรและวิธีผลิต</h3>
          {selectedLines.length ? <>
            <div className="rv-facts"><span>ผลิตได้ <b>{metadata.yieldServings} เสิร์ฟ/ชุด</b></span><span>เวลา <b>{metadata.prepMinutes} นาที</b></span></div>
            <div className="rv-line-list">{selectedLines.map((line) => {
              const item = itemById.get(line.inventoryItemId);
              const cost = costFor(line.inventoryItemId);
              return <div key={line.id} className="rv-line">
                <span><b>{item?.name ?? line.inventoryItemId}</b><small>{item ? units[item.unit] : "หน่วย"} · {cost ? baht(cost) : "ยังไม่กำหนดราคา"} / หน่วย</small></span>
                <span style={{display:"flex",alignItems:"center",gap:8,justifyContent:"flex-end",flexWrap:"wrap"}}>
                  <b>{item ? formatRecipeMeasure(line.quantity,item.unit,(unitChoice[item.id]??defaultRecipeUnit(item.unit)) as ReturnType<typeof defaultRecipeUnit>) : amount(line.quantity)+" หน่วย"} / จาน</b>
                  {item&&recipeUnits(item.unit).length>1&&<select aria-label={"หน่วยแสดงผล "+item.name} value={unitChoice[item.id]??defaultRecipeUnit(item.unit)}
                    onChange={e=>setUnitChoice(old=>({...old,[item.id]:e.target.value}))}
                    style={{border:"1px solid #b8d5ca",padding:"5px 7px",borderRadius:7,background:"#fff",fontSize:12}}>
                    {recipeUnits(item.unit).map(unit=><option key={unit} value={unit}>{labelRecipeUnit(unit as ReturnType<typeof defaultRecipeUnit>)}</option>)}
                  </select>}
                </span><strong>{cost ? baht(Math.round(cost * line.quantity / 1000)) : "—"}</strong>
              </div>;
            })}</div>
            <div className="rv-steps"><h4>ขั้นตอนการผลิต</h4><p>{metadata.steps || "ยังไม่ได้บันทึกวิธีทำ"}</p><h4>หมายเหตุ / การจัดเสิร์ฟ</h4><p>{metadata.notes || "—"}</p></div>
          </> : <div className="rv-empty"><ClipboardList size={34}/><b>เมนูนี้ยังไม่มีสูตรมาตรฐาน</b><p>เพิ่มวัตถุดิบ ปริมาณ ราคาทุน และวิธีทำ เพื่อใช้ฝึกคำนวณต้นทุนจริง</p><button type="button" className="rv-primary" onClick={beginEdit}><Plus size={17}/> สร้างสูตรแรก</button></div>}
        </div>
      </> : <div className="rv-editor">
        <section className="rv-section"><h3>1. ข้อมูลสูตรมาตรฐาน</h3><div className="rv-fields">
          <label>ผลิตได้ (เสิร์ฟ/ชุด)<input type="number" min="1" max="200" step="1" value={yieldServings} onChange={(e) => setYieldServings(e.target.value)}/></label>
          <label>เวลาเตรียมและปรุง (นาที)<input type="number" min="0" max="1440" step="1" value={prepMinutes} onChange={(e) => setPrepMinutes(e.target.value)}/></label>
          <label>เป้าหมาย Food Cost (%)<input type="number" min="5" max="80" step="1" value={targetPercent} onChange={(e) => setTargetPercent(e.target.value)}/></label>
        </div><p className="rv-help">ป้อนปริมาณวัตถุดิบสำหรับทั้งชุด ระบบหารตามจำนวนเสิร์ฟเพื่อเก็บสูตรต่อ 1 จานและใช้ตัดสต๊อก</p></section>

        <section className="rv-section"><h3>2. วัตถุดิบและปริมาณที่ใช้ทั้งชุด</h3>
          {stock.length ? <div className="rv-ingredient-list">{stock.map((item) => {
            const raw = draft[item.id] ?? "";
            const price = costFor(item.id);
            const used = Number(raw);
            const lineCost = Number.isFinite(used) && used > 0 && price > 0 ? Math.round(price * used) : 0;
            return <label key={item.id} className="rv-ingredient">
              <span><b>{item.name}</b><small>{item.sku} · {latestUnitCosts?.[item.id] ? "ราคาซื้อล่าสุด" : referenceUnitCosts?.[item.id] ? "ราคาอ้างอิง" : "ยังไม่มีราคา"} {price ? baht(price) : ""}/{units[item.unit]}</small></span>
              <span className="rv-quantity"><input aria-label={"ปริมาณ " + item.name} type="number" min="0" max="100000" step="0.001"
                value={raw===""?"":Number(fromStockQuantity(Number(raw),item.unit,(unitChoice[item.id]??defaultRecipeUnit(item.unit)) as ReturnType<typeof defaultRecipeUnit>).toFixed(3))}
                placeholder="0"
                onChange={e=>{
                  const entry=e.target.value;
                  if(entry===""){setDraft(old=>({...old,[item.id]:""}));return;}
                  try {const stockQty=toStockQuantity(entry,item.unit,(unitChoice[item.id]??defaultRecipeUnit(item.unit)) as ReturnType<typeof defaultRecipeUnit>);
                    setDraft(old=>({...old,[item.id]:String(stockQty)}));}
                  catch {setError("หน่วยที่เลือกไม่สัมพันธ์กับหน่วยสต๊อก");}
                }}/>
                <select aria-label={"หน่วยตวง "+item.name} value={unitChoice[item.id]??defaultRecipeUnit(item.unit)}
                  onChange={e=>setUnitChoice(old=>({...old,[item.id]:e.target.value}))}
                  style={{padding:"5px",minWidth:83,borderRadius:7,border:"1px solid #abcac1",background:"#fff"}}>
                  {recipeUnits(item.unit).map(unit=><option key={unit} value={unit}>{labelRecipeUnit(unit as ReturnType<typeof defaultRecipeUnit>)}</option>)}
                </select></span>
              <strong>{lineCost ? baht(lineCost) : "—"}</strong>
            </label>;
          })}</div> : <p className="rv-warning"><AlertTriangle size={17}/> ยังไม่มีรายการวัตถุดิบในร้าน กรุณาเพิ่มวัตถุดิบในหัวข้อ 3 ด้านล่างก่อน</p>}
          <p className="rv-help">กรอกปริมาณเป็นกรัม มิลลิลิตร หรือเลือกช้อนชา/ช้อนโต๊ะสำหรับวัตถุดิบที่เก็บสต๊อกเป็นลิตร (ช้อนชา 5 มล. / ช้อนโต๊ะ 15 มล.) • ห้ามแปลงผงหรือของแข็งจากช้อนเป็นกรัมโดยไม่รู้ความหนาแน่น</p>
        </section>

        <section className="rv-section"><h3>3. เพิ่มวัตถุดิบที่ยังไม่มีในระบบ</h3>
          <form onSubmit={(e) => void createIngredient(e)} className="rv-form"><div className="rv-fields">
            <label>รหัสวัตถุดิบ<input value={ingredientSku} onChange={(e) => setIngredientSku(e.target.value.toUpperCase())} maxLength={40} placeholder="RM-001" required/></label>
            <label>ชื่อวัตถุดิบ<input value={ingredientName} onChange={(e) => setIngredientName(e.target.value)} maxLength={100} placeholder="เช่น เนื้อหมู" required/></label>
            <label>หน่วยหลัก<select value={ingredientUnit} onChange={(e) => setIngredientUnit(e.target.value as InventoryItem["unit"])}><option value="kg">กิโลกรัม</option><option value="liter">ลิตร</option><option value="unit">ชิ้น</option><option value="pack">แพ็ก</option></select></label>
          </div><button className="rv-secondary" type="submit" disabled={working}><PackagePlus size={17}/> เพิ่มวัตถุดิบ (สต๊อกเริ่มต้น 0)</button></form>
        </section>

        <section className="rv-section"><h3>4. ราคาวัตถุดิบอ้างอิงเพื่อคำนวณต้นทุน</h3>
          <p className="rv-help">ใช้ราคาที่สืบค้นหรือใบเสนอราคาสำหรับการฝึกคำนวณ ไม่ใช่การรับสินค้าเข้า และจะไม่เปลี่ยนสต๊อกจริง หากมีราคาซื้อจากใบรับสินค้าแล้ว ระบบใช้ราคาซื้อล่าสุดก่อน</p>
          <form onSubmit={(e) => void saveReferencePrice(e)} className="rv-form rv-price-form">
            <label>เลือกวัตถุดิบ<select value={priceItem} onChange={(e) => {
              const itemId = e.target.value; setPriceItem(itemId);
              const prior = referenceUnitCosts?.[itemId] ?? latestUnitCosts?.[itemId] ?? 0;
              setPriceBaht(prior ? String(prior / 100) : "");
            }} required><option value="">— เลือกวัตถุดิบ —</option>{stock.map((item) => <option key={item.id} value={item.id}>{item.name} ({units[item.unit]})</option>)}</select></label>
            <label>ราคา (บาท/หน่วยหลัก)<input type="number" min="0.01" step="0.01" max="100000" value={priceBaht} onChange={(e) => setPriceBaht(e.target.value)} placeholder="เช่น 145.00" required/></label>
            <button className="rv-secondary" disabled={working}><Save size={17}/> บันทึกราคาอ้างอิง</button>
          </form>
        </section>

        <section className="rv-section"><h3>5. วิธีผลิตและการจัดเสิร์ฟ</h3>
          <label className="rv-textarea">ขั้นตอนการทำ<textarea rows={5} maxLength={6000} value={steps} onChange={(e) => setSteps(e.target.value)} placeholder="1. เตรียมวัตถุดิบ&#10;2. ลงมือปรุง&#10;3. ตรวจคุณภาพและจัดจาน"/></label>
          <label className="rv-textarea">หมายเหตุ / เทคนิค / การจัดจาน<textarea rows={3} maxLength={1200} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="เช่น อุณหภูมิ เสิร์ฟพร้อมอะไร ข้อควรระวัง"/></label>
        </section>
        <div className="rv-savebar"><button type="button" className="rv-secondary" onClick={() => {setEditing(false);setError("");setMessage("");}}>ยกเลิก</button>
          <button type="button" className="rv-primary" disabled={working} onClick={() => void saveRecipe()}><Save size={18}/> {working ? "กำลังบันทึก…" : "บันทึกสูตรมาตรฐาน"}</button></div>
      </div>}
      <p className="rv-disclaimer">ต้นทุนวัตถุดิบเป็นเพียงส่วนหนึ่งของต้นทุนร้านอาหาร ราคาขายที่แนะนำไม่ใช่กำไรสุทธิ และการบันทึกสูตรจะมีผลต่อการตัดสต๊อกเมื่อขายจริง</p>
    </> : <div className="rv-empty"><CircleDollarSign size={35}/><b>ยังไม่มีเมนูที่เปิดใช้งาน</b><p>กรุณาสร้างเมนูจากหน้าจัดการเมนูก่อน</p></div>}</section>
  </div>;
}
