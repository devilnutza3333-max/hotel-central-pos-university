"use client";

import { useRef, useState } from "react";
import type { InventoryItem, ManagedMenuItem, MenuRecipe } from "./management-panels";
type RecipeCostingAction = (body: {action: "setRecipe"; menuItemId: number; lines: Array<{inventoryItemId: string; quantity: number}>; yieldServings?: number}) => Promise<boolean>;
import { readXlsxRows, readDocxRows } from "./recipe-office-reader";

type ItemLine = { inventoryItemId: string; quantity: number };
type Preview = { menu: ManagedMenuItem; lines: ItemLine[]; errors: string[]; existing: boolean; servings?: number; rounding?: boolean };
const clean = (s: string) => s.trim().normalize("NFC").toLocaleLowerCase("th");
const headerNames: Record<string, string[]> = {
  menu: ["menu", "recipe", "menu_name", "ชื่อเมนู", "ชื่อสูตร"],
  ingredient: ["ingredient", "item", "sku", "วัตถุดิบ", "ชื่อวัตถุดิบ", "รหัสวัตถุดิบ"],
  quantity: ["quantity", "qty", "amount", "ปริมาณ", "จำนวน"],
  unit: ["unit", "หน่วย"],
  servings: ["servings", "yield_servings", "เสิร์ฟ", "จำนวนเสิร์ฟ"],
};
function parseDelimited(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const first = input.split(/\r?\n/).find(line => line.trim()) ?? "";
  const delimiter = first.includes("\t") ? "\t" : ",";
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') {
      if (quoted && input[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && c === delimiter) { row.push(cell.trim()); cell = ""; }
    else if (!quoted && (c === "\n" || c === "\r")) {
      if (c === "\r" && input[i + 1] === "\n") i++;
      row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
      row = []; cell = "";
    } else cell += c;
  }
  if (quoted) throw new Error("เครื่องหมายคำพูดใน CSV ไม่ครบคู่");
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  return rows;
}
function normalizedQuantity(raw: string, rawUnit: string, stockUnit: InventoryItem["unit"]): number {
  const qty = Number(raw.trim());
  if (!Number.isFinite(qty) || qty <= 0) throw new Error("ปริมาณต้องมากกว่า 0");
  const unit = clean(rawUnit).replace(/\./g, "");
  const conversions: Record<InventoryItem["unit"], Record<string, number>> = {
    kg: { kg: 1, กก: 1, กิโลกรัม: 1, g: .001, gram: .001, กรัม: .001 },
    liter: { liter: 1, l: 1, ลิตร: 1, ml: .001, มล: .001, มิลลิลิตร: .001 },
    unit: { unit: 1, piece: 1, pcs: 1, ชิ้น: 1, ฟอง: 1 },
    pack: { pack: 1, แพ็ก: 1, แพ็ค: 1, ห่อ: 1 },
  };
  // A missing unit inherits the inventory master unit; never infer unlike units.
  const factor = unit ? conversions[stockUnit][unit] : 1;
  if (factor === undefined) throw new Error(`หน่วย "${rawUnit}" ไม่ตรงกับหน่วยสต๊อก ${stockUnit}`);
  const amount = qty * factor;
  if (amount < .001 || amount > 1_000_000 || Math.abs(amount * 1000 - Math.round(amount * 1000)) > 1e-6) {
    throw new Error("ปริมาณต้องระบุได้ละเอียดไม่เกิน 0.001 ของหน่วยสต๊อก");
  }
  return amount;
}
function uniqueMatch<T>(items: T[], input: string, fields: (item: T) => string[]) {
  const found = items.filter(item => fields(item).some(value => clean(value) === clean(input)));
  return found.length === 1 ? found[0] : null;
}

export default function RecipeFileImport({ menus, inventory, recipes, working, onAction }: {
  menus: ManagedMenuItem[]; inventory: InventoryItem[]; recipes: MenuRecipe[];
  working: boolean; onAction: RecipeCostingAction;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFileName, setSelectedFileName] = useState("");
  const [preview, setPreview] = useState<Preview[]>([]);
  const [globalErrors, setGlobalErrors] = useState<string[]>([]);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState("");
  const [sourceRows, setSourceRows] = useState<string[][]>([]);
  const [unmatchedMenus, setUnmatchedMenus] = useState<string[]>([]);
  const [unmatchedIngredients, setUnmatchedIngredients] = useState<string[]>([]);
  const [menuOverrides, setMenuOverrides] = useState<Record<string,string>>({});
  const [ingredientOverrides, setIngredientOverrides] = useState<Record<string,string>>({});
  const [docxCard, setDocxCard] = useState(false);
  const [roundingAccepted, setRoundingAccepted] = useState(false);

  function processRows(rows: string[][], menuMaps: Record<string,string>, ingredientMaps: Record<string,string>) {
    const headers = (rows[0] ?? []).map(clean);
    const index = (field: keyof typeof headerNames) => headers.findIndex(h => headerNames[field].includes(h));
    const indices = {menu:index("menu"), ingredient:index("ingredient"), quantity:index("quantity"), unit:index("unit"), servings:index("servings")};
    if (indices.menu < 0 || indices.ingredient < 0 || indices.quantity < 0) throw new Error("ไม่พบคอลัมน์ menu, ingredient, quantity ที่จำเป็น");
    const pendingMenu = new Set<string>(), pendingStock = new Set<string>();
    const groups = new Map<string, {menu:ManagedMenuItem;lines:ItemLine[];errors:string[];servings?:number;rounding?:boolean}>();
    const activeMenus=menus.filter(x=>x.active), activeStock=inventory.filter(x=>x.active);
    for(let i=1;i<rows.length;i++){
      const row=rows[i], menuName=(row[indices.menu]??"").trim(), ingredient=(row[indices.ingredient]??"").trim();
      if(!menuName || !ingredient){ continue; }
      const mapped=activeMenus.find(x=>String(x.id)===menuMaps[clean(menuName)]);
      const menu=mapped ?? uniqueMatch(activeMenus,menuName,x=>[x.name]);
      if(!menu){pendingMenu.add(menuName);continue;}
      const key=String(menu.id);
      if(!groups.has(key))groups.set(key,{menu,lines:[],errors:[]});
      const group=groups.get(key)!;
      if(indices.servings >= 0) {
        const servings=Number(row[indices.servings]);
        if(!Number.isInteger(servings)||servings<1||servings>200) {group.errors.push("แถว "+(i+1)+": จำนวนเสิร์ฟไม่ถูกต้อง");continue;}
        if(group.servings!==undefined&&group.servings!==servings) {group.errors.push("แถว "+(i+1)+": จำนวนเสิร์ฟในสูตรไม่ตรงกัน");continue;}
        group.servings=servings;
      }
      const chosen=activeStock.find(x=>x.id===ingredientMaps[clean(ingredient)]);
      const item=chosen ?? uniqueMatch(activeStock,ingredient,x=>[x.name,x.sku]);
      if(!item){pendingStock.add(ingredient);continue;}
      if(group.lines.some(x=>x.inventoryItemId===item.id)){group.errors.push("แถว "+(i+1)+": วัตถุดิบซ้ำหลังจับคู่ "+ingredient);continue;}
      try {
        const normalized=normalizedQuantity(row[indices.quantity]??"",indices.unit<0?"":row[indices.unit]??"",item.unit);
        if(group.servings && Math.abs(normalized/group.servings*1000 - Math.round(normalized/group.servings*1000))>1e-6) group.rounding=true;
        group.lines.push({inventoryItemId:item.id,quantity:normalized});
      } catch(error){group.errors.push("แถว "+(i+1)+" ("+ingredient+"): "+(error instanceof Error?error.message:"ปริมาณไม่ถูกต้อง"));}
    }
    const output=[...groups.values()].map(g=>({...g,existing:recipes.some(r=>r.menuItemId===g.menu.id)}));
    setPreview(output);
    setUnmatchedMenus([...pendingMenu]);
    setUnmatchedIngredients([...pendingStock]);
    setGlobalErrors([]);
  }
  function chooseMenu(sourceName: string, id: string) {
    const mapped={...menuOverrides,[clean(sourceName)]:id};
    setMenuOverrides(mapped);
    try{processRows(sourceRows,mapped,ingredientOverrides);}catch(error){setGlobalErrors([String(error)]);}
  }
  function chooseIngredient(sourceName: string, id: string) {
    const mapped={...ingredientOverrides,[clean(sourceName)]:id};
    setIngredientOverrides(mapped);
    try{processRows(sourceRows,menuOverrides,mapped);}catch(error){setGlobalErrors([String(error)]);}
  }
  async function readFile(file?: File) {
    setPreview([]);setSourceRows([]);setGlobalErrors([]);setReplaceExisting(false);setResult("");
    setMenuOverrides({});setIngredientOverrides({});setUnmatchedMenus([]);setUnmatchedIngredients([]);
    setDocxCard(false);setRoundingAccepted(false);setSelectedFileName(file?.name ?? "");
    if(!file)return;
    if(!/\.(csv|tsv|txt|xlsx|docx)$/i.test(file.name)||file.size>5*1024*1024) {
      setGlobalErrors(["รองรับ CSV, TSV, TXT, XLSX และ DOCX ขนาดไม่เกิน 5 MB"]);return;
    }
    try{
      const ext=file.name.split(".").pop()?.toLowerCase();
      const rows=ext==="xlsx"?await readXlsxRows(file):ext==="docx"?await readDocxRows(file):parseDelimited(await file.text());
      if(rows.length<2||rows.length>5001)throw new Error("ต้องมีหัวตารางและข้อมูลไม่เกิน 5,000 แถว");
      setDocxCard(ext==="docx"&&rows[0]?.[0]==="menu"&&rows[0]?.[1]==="ingredient");
      setSourceRows(rows);
      processRows(rows,{},{});
    }catch(error){setGlobalErrors([error instanceof Error?error.message:"อ่านไฟล์ไม่สำเร็จ"]);}
  }
  const invalid = globalErrors.length > 0 || unmatchedMenus.length>0 || unmatchedIngredients.length>0 || preview.length === 0 || preview.some(p => p.errors.length || !p.lines.length);
  const needsReplace = preview.some(p => p.existing);
  const needsRounding = preview.some(p => p.rounding);
  async function apply() {
    if (invalid || (needsReplace && !replaceExisting) || (needsRounding && !roundingAccepted) || saving || working) return;
    setSaving(true); setResult("");
    let count = 0;
    for (const group of preview) {
      try {
        const ok = await onAction({ action: "setRecipe", menuItemId: group.menu.id, lines: group.lines, ...(group.servings ? {yieldServings:group.servings} : {}) });
        if (!ok) { setResult(`บันทึกได้ ${count} สูตร ก่อนหยุดที่ "${group.menu.name}" — ตรวจสอบข้อมูลเดิมก่อนลองอีกครั้ง`); setSaving(false); return; }
        count++;
      } catch (error) {
        setResult(`บันทึกได้ ${count} สูตร ก่อนเกิดข้อผิดพลาด: ${error instanceof Error ? error.message : "ไม่ทราบสาเหตุ"}`);
        setSaving(false); return;
      }
    }
    setResult(`บันทึกสำเร็จ ${count} สูตร กรุณาตรวจสอบข้อมูลต้นทุนและสต๊อกอีกครั้ง`);
    setPreview([]); setSaving(false);
  }
  function downloadTemplate() {
    const sample = "menu,ingredient,quantity,unit\nข้าวผัดหมู,ข้าวสาร,0.1,kg\nข้าวผัดหมู,น้ำมันพืช,20,ml\n";
    const url = URL.createObjectURL(new Blob(["\uFEFF", sample], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "recipe-import-template.csv"; link.click();
    URL.revokeObjectURL(url);
  }
  return <section style={{ border: "1px solid #cbded8", borderRadius: 12, padding: 14, background: "#f7fcfa", marginBottom: 14 }}>
    <h3 style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>นำเข้าสูตรอาหารจากไฟล์</h3>
    <p style={{ fontSize: 12, marginBottom: 10 }}>นำเข้าหลายสูตรจาก Excel (.xlsx), Word (.docx) แบบตาราง และ CSV/TSV โดยจับคู่กับเมนูและวัตถุดิบในสต๊อก ตรวจสอบก่อนบันทึก (PDF/รูปภาพยังไม่รองรับ)</p>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: 12, marginTop: 16 }}>
      <input ref={fileInputRef} aria-label="เลือกไฟล์สูตรอาหารจากอุปกรณ์" type="file" accept=".csv,.tsv,.txt,.xlsx,.docx,text/csv,text/tab-separated-values" disabled={saving} onChange={e => { void readFile(e.target.files?.[0]); e.target.value = ""; }} style={{ position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" }} tabIndex={-1}/>
      <button type="button" disabled={saving} onClick={() => fileInputRef.current?.click()} style={{ display: "flex", minHeight: 56, justifyContent: "center", alignItems: "center", padding: "14px 18px", background: "#087b69", color: "#fff", border: "1px solid #087b69", borderRadius: 12, fontSize: 16, fontWeight: 800, cursor: "pointer" }}>
        ↑ เลือกไฟล์สูตรอาหารเพื่อนำเข้า
      </button>
      <button type="button" onClick={downloadTemplate} style={{ display: "flex", minHeight: 56, justifyContent: "center", alignItems: "center", padding: "14px 18px", background: "#fff", color: "#087b69", border: "2px solid #087b69", borderRadius: 12, fontSize: 16, fontWeight: 800, cursor: "pointer" }}>
        ↓ ดาวน์โหลดแบบฟอร์มสูตร CSV
      </button>
    </div>
    <p role="status" style={{ margin: "10px 0 0", color: "#255a50", fontSize: 13 }}>
      {selectedFileName ? `ไฟล์ที่เลือก: ${selectedFileName}` : "ยังไม่ได้เลือกไฟล์ • รองรับ Excel, Word, CSV/TSV"}
    </p>
    <p style={{ margin: "6px 0 0", color: "#526e67", fontSize: 12 }}>ปุ่มสีเขียวใช้เลือกสูตรที่มีอยู่แล้วในเครื่อง ส่วนปุ่มสีขาวใช้ดาวน์โหลดแบบฟอร์มตัวอย่างเพื่อกรอกสูตรก่อนอัปโหลด</p>
    {globalErrors.map((e, i) => <p key={i} role="alert" style={{ color: "#a33131", fontSize: 12 }}>{e}</p>)}
    {docxCard && <p role="status" style={{color:"#176457",fontSize:13,margin:"8px 0"}}>อ่านการ์ดสูตร Word สำเร็จ • เก็บปริมาณสูตรทั้งชุดและจำนวนเสิร์ฟไว้ เพื่อให้ระบบคำนวณปริมาณต่อ 1 ที่ตอนบันทึก • กรุณาจับคู่ชื่อเมนูและวัตถุดิบก่อนบันทึก</p>}
    {unmatchedMenus.length>0 && <div style={{padding:12,background:"#fff8e9",borderRadius:10,marginTop:10}}>
      <b>จับคู่ชื่อเมนูจากไฟล์กับเมนูที่มีในร้าน</b>
      {unmatchedMenus.map(name=><label key={name} style={{display:"block",fontSize:13,marginTop:10}}>
        <span>{name}</span>
        <select aria-label={"จับคู่เมนู "+name} value={menuOverrides[clean(name)]??""} onChange={e=>chooseMenu(name,e.target.value)} style={{width:"100%",padding:10,borderRadius:8,border:"1px solid #9db8b0",background:"white"}}>
          <option value="">— กรุณาเลือกชื่อเมนูใน POS —</option>
          {menus.filter(m=>m.active).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </label>)}
    </div>}
    {unmatchedIngredients.length>0 && <div style={{padding:12,background:"#fff8e9",borderRadius:10,marginTop:10}}>
      <b>จับคู่วัตถุดิบจากไฟล์กับรายการสต๊อก</b>
      <p style={{fontSize:12}}>เลือกรายการจริงในสต๊อกเท่านั้น หากยังไม่มีวัตถุดิบ ให้เพิ่มในหน้าสต๊อกก่อน ไม่มีการเพิ่มสต๊อกหรือเดาวัตถุดิบอัตโนมัติ</p>
      {unmatchedIngredients.map(name=><label key={name} style={{display:"block",fontSize:13,marginTop:10}}>
        <span>{name}</span>
        <select aria-label={"จับคู่วัตถุดิบ "+name} value={ingredientOverrides[clean(name)]??""} onChange={e=>chooseIngredient(name,e.target.value)} style={{width:"100%",padding:10,borderRadius:8,border:"1px solid #9db8b0",background:"white"}}>
          <option value="">— กรุณาเลือกวัตถุดิบในสต๊อก —</option>
          {inventory.filter(x=>x.active).map(item=><option key={item.id} value={item.id}>{item.name} • {item.sku} ({item.unit})</option>)}
        </select>
      </label>)}
    </div>}

    {preview.length > 0 && <div style={{ marginTop: 12 }}>
      <strong style={{ fontSize: 12 }}>ตัวอย่างก่อนนำเข้า: {preview.length} สูตร</strong>
      <div style={{ maxHeight: 250, overflowY: "auto" }}>{preview.map(p => <div key={p.menu.id} style={{ borderBottom: "1px solid #d6e6e1", padding: "7px 0", fontSize: 12 }}>
        <b>{p.menu.name}</b> — {p.lines.length} วัตถุดิบ {p.servings ? `• ${p.servings} เสิร์ฟ/ชุด` : ""} {p.existing ? "(มีสูตรเดิม: จะถูกแทนที่)" : "(สูตรใหม่)"}
        {p.errors.map((e, i) => <p key={i} role="alert" style={{ color: "#a33131" }}>{e}</p>)}
      </div>)}</div>
      {needsRounding && <label style={{display:"block",fontSize:12,marginTop:10,color:"#8a4b09"}}><input type="checkbox" checked={roundingAccepted} onChange={e=>setRoundingAccepted(e.target.checked)}/> ยืนยันการปัดปริมาณต่อจานตามความละเอียดสต๊อก 0.001 หน่วย (กิโลกรัม=1 กรัม / ลิตร=1 มล.) ของสูตรหลายเสิร์ฟ</label>}
      {needsReplace && <label style={{ display: "block", fontSize: 12, marginTop: 10 }}><input type="checkbox" checked={replaceExisting} onChange={e => setReplaceExisting(e.target.checked)}/> ยืนยันแทนที่สูตรเดิมทั้งหมดสำหรับเมนูที่พบในไฟล์</label>}
      <button type="button" disabled={invalid || (needsReplace && !replaceExisting) || (needsRounding && !roundingAccepted) || saving || working} onClick={() => void apply()}
        style={{ marginTop: 10, padding: "9px 14px", background: "#087b69", color: "white", borderRadius: 8, opacity: invalid || (needsReplace && !replaceExisting) || (needsRounding && !roundingAccepted) || saving || working ? .45 : 1, fontSize: 12 }}>
        {saving ? "กำลังนำเข้า…" : "ยืนยันนำเข้าสูตร"}
      </button>
    </div>}
    {result && <p role="status" style={{ marginTop: 10, fontSize: 12 }}>{result}</p>}
  </section>;
}
