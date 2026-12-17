"use client";

import { useRef, useState } from "react";
import type { InventoryItem, ManagedMenuItem, MenuRecipe } from "./management-panels";
type RecipeCostingAction = (body: Record<string,unknown>) => Promise<boolean>;
import { readXlsxRows, readDocxRows } from "./recipe-office-reader";
import { importedRecipeUnit } from "./recipe-measures.mjs";
import { massToInventoryUnits } from "./recipe-stock-measures.mjs";
import { splitIngredientAlternatives, resolveIngredientAlternative } from "./recipe-alternatives.mjs";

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
  const spoon=importedRecipeUnit(rawUnit);
  if (spoon && stockUnit !== "liter") throw new Error("ช้อนตวงเป็นหน่วยปริมาตร ต้องมีสต๊อกเป็นลิตรหรือข้อมูลความหนาแน่นก่อนแปลงเป็นกรัม");
  const conversions: Record<InventoryItem["unit"], Record<string, number>> = {
    kg: { kg: 1, กก: 1, กิโลกรัม: 1, g: .001, gram: .001, กรัม: .001 },
    liter: { liter: 1, l: 1, ลิตร: 1, ml: .001, มล: .001, มิลลิลิตร: .001, ช้อนชา: .005, ชช: .005, tsp: .005, teaspoon: .005, teaspoons: .005, ช้อนโต๊ะ: .015, ชต: .015, tbsp: .015, tablespoon: .015, tablespoons: .015 },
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
function sameWithoutFormatting(value: string) {
  return clean(value).replace(/[\s\u200b\u00a0.,()\-–—_]+/g,"");
}
function safeUniqueMatch<T>(items: T[], name: string, fields: (item: T)=>string[], menu=false): T | null {
  const exact=uniqueMatch(items,name,fields);
  if(exact)return exact;
  if(/(?:หรือ|\bor\b|\/)/i.test(name))return null;
  const normalized=sameWithoutFormatting(name);
  const candidates=items.filter(item=>fields(item).some(value=>{
    const valueKey=sameWithoutFormatting(value);
    if(valueKey===normalized)return true;
    const stripped=(s:string)=>s.replace(/(?:สด|ใหม่)$/,"").replace(menu?/(?:น้ำข้น|น้ำใส)$/:"/$^/", "");
    return stripped(valueKey)===stripped(normalized);
  }));
  return candidates.length===1?candidates[0]:null;
}
function inferredStockUnit(raw: string): InventoryItem["unit"] | null {
  const unit=clean(raw).replace(/\./g,"");
  if(importedRecipeUnit(raw))return "liter";
  if(/^(กรัม|กิโลกรัม|กก|g|gram|kg)(?:\s|$|\()/i.test(unit))return "kg";
  if(/^(มิลลิลิตร|มล|ลิตร|ml|liter|l)(?:\s|$|\()/i.test(unit))return "liter";
  if(/^(ชิ้น|ฟอง|pcs|piece|unit)(?:\s|$|\()/i.test(unit))return "unit";
  if(/^(แพ็ค|แพ็ก|ห่อ|pack)(?:\s|$|\()/i.test(unit))return "pack";
  return null;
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
  const [createMissingAccepted,setCreateMissingAccepted]=useState(false);
  const [createMenusAccepted,setCreateMenusAccepted]=useState(false);
  const [alternativeSelections,setAlternativeSelections]=useState<Record<string,string>>({});
  const [stockUnitWeights,setStockUnitWeights]=useState<Record<string,string>>({});
  const [autoRunning,setAutoRunning]=useState(false);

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
      const menu=mapped ?? safeUniqueMatch(activeMenus,menuName,x=>[x.name],true);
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
      const item=chosen ?? safeUniqueMatch(activeStock,ingredient,x=>[x.name,x.sku]);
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
    setDocxCard(false);setRoundingAccepted(false);setCreateMissingAccepted(false);setCreateMenusAccepted(false);setAlternativeSelections({});setStockUnitWeights({});setSelectedFileName(file?.name ?? "");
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

  type AutoLine = { inventoryItemId?: string; name?: string; stockUnit: InventoryItem["unit"]; quantity: number };
  type AutoBatch = {menuItemId?:number;menuName?:string;servings:number;lines:AutoLine[];allowReplace:boolean;acceptRounding:boolean;steps?:string;notes?:string;prepMinutes?:number};
  function buildAutoPlan(): {batches:AutoBatch[];newIngredients:string[];newMenus:string[];warnings:string[];existing:number;rounding:boolean} {
    if(sourceRows.length<2)return {batches:[],newIngredients:[],newMenus:[],warnings:[],existing:0,rounding:false};
    const headers=sourceRows[0].map(clean);
    const index=(key:keyof typeof headerNames)=>headers.findIndex(h=>headerNames[key].includes(h));
    const mi=index("menu"),ii=index("ingredient"),qi=index("quantity"),ui=index("unit"),si=index("servings"),stepsIndex=headers.indexOf("steps"),notesIndex=headers.indexOf("notes"),prepIndex=headers.indexOf("prep_minutes");
    const byMenu=new Map<string,AutoBatch>();
    const newMenus=new Set<string>();
    const newNames=new Set<string>(),warnings:string[]=[];
    let rounding=false;
    if(mi<0||ii<0||qi<0) return {batches:[],newIngredients:[],newMenus:[],warnings:["ไฟล์ไม่มีหัวคอลัมน์ที่จำเป็น"],existing:0,rounding:false};
    for(let rowNumber=1;rowNumber<sourceRows.length;rowNumber++){
      const row=sourceRows[rowNumber],menuName=(row[mi]??"").trim(),sourceIngredient=(row[ii]??"").trim();
      const ingredient=resolveIngredientAlternative(sourceIngredient,alternativeSelections[clean(sourceIngredient)]);
      if(!menuName||!sourceIngredient){warnings.push("แถว "+(rowNumber+1)+": ชื่อเมนูหรือวัตถุดิบว่าง");continue;}
      if(!ingredient){warnings.push("แถว "+(rowNumber+1)+": กรุณาเลือกหนึ่งรายการสำหรับ "+sourceIngredient);continue;}
      const menu=menus.find(m=>m.active&&String(m.id)===menuOverrides[clean(menuName)]) ??
        safeUniqueMatch(menus.filter(m=>m.active),menuName,m=>[m.name],true);
      if(!menu&&menus.some(m=>sameWithoutFormatting(m.name)===sameWithoutFormatting(menuName))){
        warnings.push("พบเมนูชื่อเดียวกันที่ปิดใช้งาน กรุณาตรวจสอบ: "+menuName);continue;
      }
      if(!menu&&(menuName.includes("หรือ")||menuName.toLowerCase().includes(" or ")||menuName.includes("/"))){warnings.push("ชื่อเมนูมีทางเลือก กรุณาระบุให้ชัด: "+menuName);continue;}
      if(!menu)newMenus.add(menuName);
      const servings=si<0?1:Number(row[si]);
      if(!Number.isInteger(servings)||servings<1||servings>200){warnings.push("แถว "+(rowNumber+1)+": จำนวนเสิร์ฟไม่ถูกต้อง");continue;}
      const menuKey=menu?"id:"+menu.id:"new:"+sameWithoutFormatting(menuName);
      let batch=byMenu.get(menuKey);
      if(!batch){batch={...(menu?{menuItemId:menu.id}:{menuName}),servings,lines:[],allowReplace:replaceExisting,acceptRounding:roundingAccepted,
        ...(stepsIndex>=0?{steps:row[stepsIndex]??""}:{}),
        ...(notesIndex>=0?{notes:row[notesIndex]??""}:{}),
        ...(prepIndex>=0?{prepMinutes:Number(row[prepIndex]??0)}:{})};byMenu.set(menuKey,batch);}
      if(batch.servings!==servings){warnings.push("แถว "+(rowNumber+1)+": จำนวนเสิร์ฟในเมนูไม่ตรงกัน");continue;}
      const chosen=inventory.find(x=>x.active&&x.id===ingredientOverrides[clean(sourceIngredient)]) ??
        safeUniqueMatch(inventory.filter(x=>x.active),ingredient,x=>[x.name,x.sku]);
      const unitString=ui<0?"":row[ui]??"";
      const expectedUnit=inferredStockUnit(unitString);
      const stockUnit=chosen?.unit??expectedUnit;
      if(!stockUnit||!expectedUnit){warnings.push("แถว "+(rowNumber+1)+": ไม่ทราบหน่วยของ "+ingredient+" ("+unitString+")");continue;}
      if(!chosen&&/(?:หรือ|\bor\b|\/)/i.test(ingredient)){warnings.push("แถว "+(rowNumber+1)+": วัตถุดิบมีทางเลือก ต้องระบุให้ชัด: "+ingredient);continue;}
      try {
        const measuredWeight=stockUnitWeights[clean(sourceIngredient)];
        if(chosen&&expectedUnit!==stockUnit&&!(expectedUnit==="kg"&&(stockUnit==="unit"||stockUnit==="pack"))) {
          warnings.push("แถว "+(rowNumber+1)+": "+ingredient+" ในสูตรใช้หน่วย "+unitString+" แต่สต๊อกใช้ "+stockUnit+" • โปรดตรวจหน่วยของรายการสต๊อก");continue;
        }
        if(chosen&&expectedUnit==="kg"&&(stockUnit==="unit"||stockUnit==="pack")&&!Number(measuredWeight)) {
          warnings.push("แถว "+(rowNumber+1)+": "+ingredient+" สูตรใช้กรัม แต่สต๊อกนับเป็น "+(stockUnit==="pack"?"แพ็ก":"ชิ้น")+" • กรุณาระบุน้ำหนักจริงต่อ 1 หน่วยสต๊อกด้านล่าง");continue;
        }
        const qty=(chosen&&expectedUnit==="kg"&&(stockUnit==="unit"||stockUnit==="pack"))
          ?massToInventoryUnits(row[qi]??"",unitString,measuredWeight)
          :normalizedQuantity(row[qi]??"",unitString,stockUnit);
        if(Math.abs(qty/servings*1000-Math.round(qty/servings*1000))>1e-6)rounding=true;
        const next:AutoLine=chosen?{inventoryItemId:chosen.id,stockUnit,quantity:qty}:{name:ingredient,stockUnit,quantity:qty};
        if(batch.lines.some(x=>x.inventoryItemId&&x.inventoryItemId===next.inventoryItemId||
          x.name&&next.name&&clean(x.name)===clean(next.name))){warnings.push("แถว "+(rowNumber+1)+": วัตถุดิบซ้ำ");continue;}
        batch.lines.push(next);
        if(!chosen)newNames.add(ingredient);
      }catch(error){warnings.push("แถว "+(rowNumber+1)+": "+(error instanceof Error?error.message:"ปริมาณไม่ถูกต้อง"));}
    }
    const batches=[...byMenu.values()];
    if(batches.length>15||batches.reduce((n,b)=>n+b.lines.length,0)>250)warnings.push("สูตรเกินขีดจำกัด 15 สูตร / 250 วัตถุดิบต่อครั้ง");
    if(batches.some(b=>!b.lines.length))warnings.push("พบสูตรที่ไม่มีวัตถุดิบ");
    return {batches,newIngredients:[...newNames],newMenus:[...newMenus],warnings,existing:batches.filter(b=>b.menuItemId!==undefined&&recipes.some(r=>r.menuItemId===b.menuItemId)).length,rounding};
  }
  const ambiguousIngredients=(() => {
    if(sourceRows.length<2)return [] as {name:string;options:string[]}[];
    const column=sourceRows[0].map(clean).findIndex(x=>headerNames.ingredient.includes(x));
    if(column<0)return [] as {name:string;options:string[]}[];
    const distinct=new Map<string,{name:string;options:string[]}>();
    for(const row of sourceRows.slice(1)) {
      const name=(row[column]??"").trim(),options=splitIngredientAlternatives(name);
      if(options.length&&!distinct.has(clean(name))) distinct.set(clean(name),{name,options});
    }
    return [...distinct.values()];
  })();
  const incompatibleStockItems=(()=>{
    if(sourceRows.length<2)return [] as {name:string;stockName:string;fileUnit:string;stockUnit:InventoryItem["unit"]}[];
    const headers=sourceRows[0].map(clean);
    const ingredientCol=headers.findIndex(h=>headerNames.ingredient.includes(h));
    const unitCol=headers.findIndex(h=>headerNames.unit.includes(h));
    if(ingredientCol<0||unitCol<0)return [];
    const unique=new Map<string,{name:string;stockName:string;fileUnit:string;stockUnit:InventoryItem["unit"]}>();
    for(const row of sourceRows.slice(1)){
      const name=(row[ingredientCol]??"").trim(),fileUnit=(row[unitCol]??"").trim();
      if(!name)continue;
      const chosen=inventory.find(i=>i.active&&i.id===ingredientOverrides[clean(name)]) ??
        safeUniqueMatch(inventory.filter(i=>i.active),name,i=>[i.name,i.sku]);
      const expected=inferredStockUnit(fileUnit);
      if(chosen&&expected&&chosen.unit!==expected&&!unique.has(clean(name)))
        unique.set(clean(name),{name,stockName:chosen.name,fileUnit,stockUnit:chosen.unit});
    }
    return [...unique.values()];
  })();
  const autoPlan=buildAutoPlan();
  async function applyAutomatic() {
    if(autoRunning||saving||working||autoPlan.warnings.length||!autoPlan.batches.length||
      (autoPlan.newIngredients.length>0&&!createMissingAccepted)||(autoPlan.newMenus.length>0&&!createMenusAccepted)||
      (autoPlan.existing>0&&!replaceExisting)||(autoPlan.rounding&&!roundingAccepted))return;
    setAutoRunning(true);setResult("");
    try {
      const batches=autoPlan.batches.map(b=>({...b,allowReplace:replaceExisting,acceptRounding:roundingAccepted}));
      const preflight=await onAction({action:"autoImportRecipes",dryRun:true,batches,allowCreateInventory:createMissingAccepted,allowCreateMenus:createMenusAccepted});
      if(!preflight){setResult("การตรวจสอบก่อนบันทึกไม่ผ่าน • ตรวจข้อความแจ้งจากระบบ");return;}
      const ok=await onAction({action:"autoImportRecipes",batches,allowCreateInventory:createMissingAccepted,allowCreateMenus:createMenusAccepted});
      if(ok){setResult("บันทึกสูตรอัตโนมัติแล้ว • ตรวจต้นทุนที่ยังไม่มีราคาและสต๊อกก่อนเปิดขาย");
        setPreview([]);setSourceRows([]);setUnmatchedMenus([]);setUnmatchedIngredients([]);}
      else setResult("บันทึกไม่สำเร็จ ตรวจข้อความแจ้งจากระบบและข้อมูลสูตร");
    }catch(error){setResult("เกิดข้อผิดพลาด: "+(error instanceof Error?error.message:String(error)));}
    finally{setAutoRunning(false);}
  }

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
    const sample = "menu,ingredient,quantity,unit\nข้าวผัดหมู,ข้าวสาร,100,กรัม\nข้าวผัดหมู,น้ำมันพืช,1,ช้อนโต๊ะ\nต้มยำกุ้ง,น้ำปลา,2,ช้อนชา\n";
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

    {sourceRows.length>1&&<div style={{margin:"14px 0",padding:14,border:"1px solid #8dc4b3",borderRadius:12,background:"#effbf6"}}>
      <h4 style={{fontSize:16,fontWeight:800,marginBottom:7}}>Smart Auto Recipe V3.0 — จัดการอัตโนมัติ</h4>
      <p style={{fontSize:13}}>วิเคราะห์ไฟล์และเทียบชื่อเมนู/วัตถุดิบกับสต๊อกเดิมโดยอัตโนมัติ • {autoPlan.batches.length} สูตร • {autoPlan.newIngredients.length} วัตถุดิบใหม่ • {autoPlan.newMenus.length} เมนูใหม่</p>
      <p style={{fontSize:12,color:"#4b635c"}}>ยังไม่ใช่ AI OCR: รองรับ Word แบบตาราง, Excel, CSV • 1 ช้อนชา = 5 มล. และ 1 ช้อนโต๊ะ = 15 มล. เฉพาะวัตถุดิบที่มีหน่วยสต๊อกเป็นลิตร • ไม่เดาราคาและไม่เพิ่มยอดคงเหลือ</p>
      {ambiguousIngredients.map(({name,options})=><label key={name} style={{display:"block",background:"#fff9e6",border:"1px solid #e4c576",borderRadius:9,padding:12,margin:"12px 0",fontSize:13}}>
        <strong>เลือกวัตถุดิบ 1 รายการ: {name}</strong>
        <select aria-label={"เลือกระหว่างวัตถุดิบ "+name} value={alternativeSelections[clean(name)]??""}
          onChange={event=>{setAlternativeSelections(previous=>({...previous,[clean(name)]:event.target.value}));setCreateMissingAccepted(false);}}
          style={{display:"block",width:"100%",fontSize:15,padding:12,border:"1px solid #abc3b9",borderRadius:8,background:"white",marginTop:8}}>
          <option value="">— เลือกวัตถุดิบที่จะใช้จริง —</option>
          {options.map(option=><option value={option} key={option}>{option}</option>)}
        </select>
        <small style={{display:"block",marginTop:6}}>ระบบจะใช้ตัวเลือกนี้กับสูตรทั้งหมดที่อ้างถึงข้อความเดียวกัน โดยไม่เลือกแทนโดยอัตโนมัติ</small>
      </label>)}
      {incompatibleStockItems.map(item=><div key={item.name} role="group" style={{border:"1px solid #e2c49b",background:"#fff9ef",borderRadius:10,padding:12,margin:"12px 0"}}>
        <strong style={{fontSize:13}}>ตรวจหน่วยวัตถุดิบ: {item.name}</strong>
        <p style={{fontSize:12,margin:"5px 0"}}>ไฟล์สูตรใช้ {item.fileUnit} แต่รายการสต๊อก “{item.stockName}” ใช้ {item.stockUnit==="unit"?"ชิ้น":item.stockUnit==="pack"?"แพ็ก":item.stockUnit==="kg"?"กิโลกรัม":"ลิตร"} — ระบบไม่สามารถเดาน้ำหนักต่อหน่วยได้</p>
        {(item.stockUnit==="unit"||item.stockUnit==="pack")&&inferredStockUnit(item.fileUnit)==="kg"
          ?<label style={{display:"block",fontSize:12}}>
            น้ำหนักที่ชั่งได้ต่อ 1 {item.stockUnit==="pack"?"แพ็ก":"หน่วยสต๊อก"} (กรัม)
            <input aria-label={"น้ำหนักต่อหนึ่งหน่วยสต๊อก "+item.name} type="number" min="0.001" max="1000000" step="0.001" placeholder="กรอกน้ำหนักจริง เช่น 125"
              value={stockUnitWeights[clean(item.name)]??""}
              onChange={e=>setStockUnitWeights(old=>({...old,[clean(item.name)]:e.target.value}))}
              style={{display:"block",width:"100%",padding:12,border:"1px solid #cbb388",borderRadius:8,background:"white",fontSize:14,marginTop:7}}/>
            <small>เช่น ถ้าไข่ปลา 1 หน่วยในสต๊อกชั่งได้ 125 กรัม สูตรใช้ 250 กรัม = 2 หน่วยสำหรับทั้งชุด • ต้องชั่งน้ำหนักจริงก่อนบันทึก</small>
          </label>
          :<p style={{fontSize:12,color:"#9a3129"}}>หน่วยไม่ใช่ประเภทเดียวกัน กรุณาปรับข้อมูลหน่วยในสต๊อกให้ตรงกับเอกสารก่อนนำเข้า</p>}
      </div>)}
      {autoPlan.warnings.length>0?<div role="alert" style={{color:"#8b291d",fontSize:12}}>
        <b>ต้องแก้ข้อมูลที่ไม่ชัดเจนก่อนบันทึกอัตโนมัติ</b>
        {autoPlan.warnings.slice(0,20).map((w,i)=><p key={i}>{w}</p>)}
      </div>:<p style={{fontSize:12,color:"#176457"}}>ตรวจโครงสร้างสูตรเบื้องต้นผ่าน พร้อมนำเข้าโดยยืนยันครั้งเดียว</p>}
      {autoPlan.newMenus.length>0&&<label style={{display:"block",fontSize:13,margin:"12px 0"}}>
        <input type="checkbox" checked={createMenusAccepted} onChange={e=>setCreateMenusAccepted(e.target.checked)}/>
        ยืนยันสร้างเมนูใหม่ {autoPlan.newMenus.length} รายการในสถานะยังไม่เปิดขายและราคา 0 บาท (รอตรวจสอบ)
        <small style={{display:"block",marginLeft:20,color:"#687871"}}>{autoPlan.newMenus.slice(0,12).join(" · ")}</small>
      </label>}
      {autoPlan.newIngredients.length>0&&<label style={{display:"block",fontSize:13,margin:"12px 0"}}>
        <input type="checkbox" checked={createMissingAccepted} onChange={e=>setCreateMissingAccepted(e.target.checked)}/>
        ยืนยันให้ระบบสร้างวัตถุดิบใหม่ {autoPlan.newIngredients.length} รายการ โดยสต๊อกเริ่มต้น 0 และยังไม่มีราคาซื้อ
        <small style={{display:"block",marginLeft:20,color:"#687871"}}>{autoPlan.newIngredients.slice(0,12).join(" · ")}</small>
      </label>}
      {autoPlan.existing>0&&<label style={{display:"block",fontSize:13,margin:"10px 0"}}><input type="checkbox" checked={replaceExisting} onChange={e=>setReplaceExisting(e.target.checked)}/> ยืนยันเขียนทับสูตรเดิม {autoPlan.existing} สูตร</label>}
      {autoPlan.rounding&&<label style={{display:"block",fontSize:13,margin:"10px 0"}}><input type="checkbox" checked={roundingAccepted} onChange={e=>setRoundingAccepted(e.target.checked)}/> ยืนยันปัดเศษปริมาณต่อจานตามความละเอียดสต๊อก</label>}
      <button type="button" onClick={()=>void applyAutomatic()} disabled={autoRunning||working||autoPlan.warnings.length>0||autoPlan.batches.length===0||
        autoPlan.newIngredients.length>0&&!createMissingAccepted||autoPlan.newMenus.length>0&&!createMenusAccepted||autoPlan.existing>0&&!replaceExisting||autoPlan.rounding&&!roundingAccepted}
        style={{marginTop:12,width:"100%",minHeight:50,padding:12,borderRadius:10,border:0,background:"#087b69",color:"white",fontSize:15,fontWeight:800,cursor:"pointer",
        opacity:autoRunning||working||autoPlan.warnings.length>0||autoPlan.batches.length===0||(autoPlan.newIngredients.length>0&&!createMissingAccepted)||(autoPlan.newMenus.length>0&&!createMenusAccepted)||(autoPlan.existing>0&&!replaceExisting)||(autoPlan.rounding&&!roundingAccepted)?0.5:1}}>
        {autoRunning?"กำลังจัดการสูตร…":"ยืนยันครั้งเดียว — สร้างวัตถุดิบที่ขาดและบันทึกสูตรทั้งหมด"}
      </button>
    </div>}

    {globalErrors.map((e, i) => <p key={i} role="alert" style={{ color: "#a33131", fontSize: 12 }}>{e}</p>)}
    {docxCard && <p role="status" style={{color:"#176457",fontSize:13,margin:"8px 0"}}>อ่านการ์ดสูตร Word สำเร็จ • ระบบจับคู่เมนูและวัตถุดิบให้อัตโนมัติเท่าที่ตรวจสอบได้ • เก็บปริมาณสูตรทั้งชุด จำนวนเสิร์ฟ และวิธีทำไว้</p>}
    {sourceRows.length>1&&<details style={{marginTop:12,border:"1px solid #dbe6e3",padding:12,borderRadius:10}}>
      <summary style={{cursor:"pointer",color:"#316b60",fontWeight:700}}>ตัวเลือกขั้นสูง: จับคู่วัตถุดิบด้วยตนเอง (ไม่จำเป็นสำหรับการนำเข้าอัตโนมัติ)</summary>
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
    </details>}
    {result && <p role="status" style={{ marginTop: 10, fontSize: 12 }}>{result}</p>}
  </section>;
}
