"use client";
import { useRef, useState } from "react";
import { parseCsv, planRows, type ImportGroup } from "./recipe-import.mjs";
import { readXlsxRows, readDocxRows } from "./recipe-office-reader";
import type { ManagedMenuItem, InventoryItem, MenuRecipe } from "./management-panels";
type Props={menus:ManagedMenuItem[];inventory:InventoryItem[];recipes:MenuRecipe[];costs:Record<string,number>;working:boolean;onAction:(body:Record<string,unknown>)=>Promise<boolean>};
const header="menu,ingredient,quantity,unit,servings,prep_minutes,food_cost_target,steps,notes";
function download(name:string,content:string){const url=URL.createObjectURL(new Blob(["\uFEFF",content],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function csvCell(value:unknown){const raw=String(value??"");const safe=/^[=+\-@\t\r]/.test(raw)?"'"+raw:raw;return '"'+safe.replace(/"/g,'""')+'"';}
export default function RecipeImportPanel({menus,inventory,recipes,costs,working,onAction}:Props){
 const [source,setSource]=useState<string[][]>([]);const [reading,setReading]=useState(false);const [filename,setFilename]=useState("");const [fileError,setFileError]=useState("");const [busy,setBusy]=useState(false);const [progress,setProgress]=useState("");const [saved,setSaved]=useState(false);
 const locked=useRef(false);
 let preview:{groups:ImportGroup[];errors:string[]}={groups:[],errors:[]};
 if(source.length&&!saved&&!busy){try{preview=planRows(source,menus,inventory,recipes,costs);}catch(e){preview.errors=[e instanceof Error?e.message:"ไฟล์ไม่ถูกต้อง"];}}
 async function read(file:File|undefined){if(!file||locked.current)return;locked.current=true;setReading(true);setSource([]);setSaved(false);setProgress("");setFileError("");setFilename(file.name);
 try{if(!/\.(csv|xlsx|docx)$/i.test(file.name)||file.size>5*1024*1024)throw Error("เลือก CSV, Excel หรือ Word ขนาดไม่เกิน 5 MB");const ext=file.name.split(".").pop()?.toLowerCase();const rows=ext==="xlsx"?await readXlsxRows(file):ext==="docx"?await readDocxRows(file):parseCsv(new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()));setSource(rows);}catch(e){setFileError(e instanceof Error?e.message:"อ่านไฟล์ไม่สำเร็จ");}finally{locked.current=false;setReading(false);}}
 async function saveAll(){if(locked.current||working||preview.errors.length||!preview.groups.length)return;const groups=preview.groups;locked.current=true;setBusy(true);setProgress("กำลังนำเข้า 0/"+groups.length);
 let count=0;
 try{for(const g of groups){const {menuItemId,yieldServings,prepMinutes,targetFoodCostPercent,steps,notes}=g;
 const ok=await onAction({action:"setRecipe",onlyIfMissing:true,menuItemId,yieldServings,prepMinutes,targetFoodCostPercent,steps,notes,lines:g.lines.map(({inventoryItemId,quantity})=>({inventoryItemId,quantity}))});
 if(!ok){setProgress("บันทึกแล้ว "+count+"/"+groups.length+" สูตร หยุดที่ "+g.name+" กรุณาตรวจสอบก่อนนำเข้ารายการที่เหลือ");return;}
 count++;setProgress("บันทึก "+count+"/"+groups.length+" สูตร");}
 setProgress("นำเข้าสำเร็จ "+count+" สูตร");}
 catch{setProgress("หยุดนำเข้าหลังบันทึก "+count+" สูตร กรุณาตรวจสอบข้อมูลก่อนลองใหม่");}
 finally{setSaved(true);setBusy(false);locked.current=false;}}
 return <details style={{margin:"12px 0",padding:12,border:"1px solid #cddfd9",borderRadius:12,background:"#f6fbf9"}}>
 <summary style={{fontWeight:800,color:"#087b69",cursor:"pointer"}}>นำเข้าสูตรจากไฟล์ Excel / Word / CSV</summary>
 <p>รองรับ Excel (.xlsx) ชีตเดียว, Word (.docx) ตารางเดียว และ CSV UTF-8 ใช้รหัสเมนูและ SKU หรือชื่อที่ตรงกับระบบ ปริมาณคือยอดรวมต่อรอบผลิต หากไม่มีคอลัมน์ servings จะถือว่าเป็นสูตร 1 เสิร์ฟ</p>
 <div style={{display:"flex",gap:8,flexWrap:"wrap",margin:"10px 0"}}>
 <button type="button" disabled={busy} onClick={()=>download("recipe-template.csv",header+"\r\n")}>ดาวน์โหลดแบบฟอร์ม CSV (เปิดด้วย Excel)</button>
 <button type="button" disabled={busy} onClick={()=>download("recipe-menu-reference.csv","id,name\r\n"+menus.filter(m=>m.active).map(m=>[m.id,m.name].map(csvCell).join(",")).join("\r\n"))}>รหัสเมนู</button>
 <button type="button" disabled={busy} onClick={()=>download("recipe-stock-reference.csv","sku,name,unit\r\n"+inventory.filter(i=>i.active).map(i=>[i.sku,i.name,i.unit].map(csvCell).join(",")).join("\r\n"))}>รหัสวัตถุดิบ</button>
 </div>
 <p>รองรับ g, kg, ml, liter, unit, pack หรือหน่วยไทยที่ตรงกัน กำหนด servings ในแถวแรกของแต่ละเมนู; แถวถัดไปเว้นข้อมูลสูตรซ้ำได้ วิธีทำและหมายเหตุไม่บังคับ ระบบไม่สร้างเมนูหรือวัตถุดิบใหม่ และไม่ทับสูตรเดิม</p>
 <label style={{display:"block",margin:"10px 0"}}>เลือกไฟล์ <input aria-label="เลือกไฟล์สูตรอาหาร" type="file" accept=".csv,.xlsx,.docx" disabled={busy||working||reading} onChange={e=>{void read(e.target.files?.[0]);e.target.value="";}}/></label>
 {reading&&<p role="status">กำลังอ่านและตรวจสอบไฟล์…</p>}{filename&&<p>{filename}</p>}{fileError&&<p role="alert">{fileError}</p>}
 {preview.errors.length>0&&<div role="alert" style={{color:"#944421"}}><b>ตรวจพบ {preview.errors.length} ปัญหา — ยังไม่บันทึก</b><ul style={{maxHeight:200,overflow:"auto"}}>{preview.errors.slice(0,100).map((e,i)=><li key={i}>{e}</li>)}</ul></div>}
 {preview.groups.length>0&&<div><b>ตรวจสอบ {preview.groups.length} เมนูก่อนบันทึก</b>
 <div style={{maxHeight:380,overflow:"auto"}}>{preview.groups.map(g=><details key={g.menuItemId} style={{padding:8,borderBottom:"1px solid #cddfd9"}}><summary>{g.name} • {g.yieldServings} เสิร์ฟ • {g.lines.length} วัตถุดิบ</summary>
 <p>{g.missingCosts.length?"ต้นทุนยังไม่ครบ: "+g.missingCosts.join(", "):"ต้นทุนวัตถุดิบต่อจาน ฿"+(g.costCents/100).toFixed(2)}</p>
 {g.lines.map(l=><p key={l.inventoryItemId}>{l.name}: {l.quantity} {l.unit}/รอบ → {l.perServing} {l.unit}/เสิร์ฟ</p>)}
 <p>เวลา {g.prepMinutes} นาที • Food Cost เป้าหมาย {g.targetFoodCostPercent}%</p>{g.steps&&<p>วิธีทำ: {g.steps}</p>}{g.notes&&<p>หมายเหตุ: {g.notes}</p>}</details>)}</div>
 <button className="rv-primary" type="button" disabled={working||busy||!!preview.errors.length} onClick={()=>void saveAll()}>ยืนยันนำเข้า {preview.groups.length} สูตร</button></div>}
 {progress&&<p role="status">{progress}</p>}
 </details>;
}
