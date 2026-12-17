/**
 * Browser-only Office import. No external uploads or API keys.
 * Supports unencrypted ZIP-based XLSX/DOCX documents with standard deflate entries.
 * Each returned row is a table row; downstream recipe import validates the headers.
 */
type Entry = { method: number; compressedSize: number; offset: number };
const decoder = new TextDecoder("utf-8");
const u16 = (view: DataView, pos: number) => view.getUint16(pos, true);
const u32 = (view: DataView, pos: number) => view.getUint32(pos, true);

async function unzipOffice(file: File): Promise<Map<string, Uint8Array>> {
  if (file.size > 5 * 1024 * 1024) throw new Error("ไฟล์ Office ต้องไม่เกิน 5 MB");
  const data = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(data.buffer);
  // Locate the ZIP end-of-central-directory record, including ZIP comments.
  let end = -1;
  for (let pos = data.length - 22; pos >= Math.max(0, data.length - 65557); pos--) {
    if (u32(view, pos) === 0x06054b50) { end = pos; break; }
  }
  if (end < 0) throw new Error("ไฟล์ Office ไม่ใช่ ZIP ที่สมบูรณ์");
  const count = u16(view, end + 10);
  const directoryOffset = u32(view, end + 16);
  if (count > 500 || directoryOffset >= data.length) throw new Error("โครงสร้างไฟล์ Office เกินขนาดที่รองรับ");
  const entries = new Map<string, Entry>();
  let pos = directoryOffset;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > data.length || u32(view, pos) !== 0x02014b50) throw new Error("ZIP directory เสียหาย");
    const method = u16(view, pos + 10), compressedSize = u32(view, pos + 20);
    const nameLength = u16(view, pos + 28), extraLength = u16(view, pos + 30), commentLength = u16(view, pos + 32);
    const offset = u32(view, pos + 42);
    const name = decoder.decode(data.subarray(pos + 46, pos + 46 + nameLength));
    entries.set(name, { method, compressedSize, offset });
    pos += 46 + nameLength + extraLength + commentLength;
  }
  const extracted = new Map<string, Uint8Array>();
  let extractedBytes = 0;
  for (const [name, entry] of entries) {
    if (!/^(xl\/(worksheets\/sheet\d+\.xml|sharedStrings\.xml|workbook\.xml)|word\/document\.xml)$/.test(name)) continue;
    const start = entry.offset;
    if (start + 30 > data.length || u32(view, start) !== 0x04034b50) throw new Error("ข้อมูล ZIP เสียหาย");
    const contentStart = start + 30 + u16(view, start + 26) + u16(view, start + 28);
    if (contentStart + entry.compressedSize > data.length) throw new Error("ข้อมูล ZIP ไม่ครบ");
    const compressed = data.slice(contentStart, contentStart + entry.compressedSize);
    let plain: Uint8Array;
    if (entry.method === 0) plain = compressed;
    else if (entry.method === 8) {
      if (typeof DecompressionStream === "undefined") throw new Error("เบราว์เซอร์นี้ยังไม่รองรับการอ่าน Office กรุณาใช้ Chrome เวอร์ชันล่าสุด");
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      plain = new Uint8Array(await new Response(stream).arrayBuffer());
    } else throw new Error("ไฟล์ Office ใช้รูปแบบการบีบอัดที่ยังไม่รองรับ");
    extractedBytes += plain.length;
    if (extractedBytes > 15 * 1024 * 1024) throw new Error("ข้อมูลภายในไฟล์ Office ใหญ่เกินไป");
    extracted.set(name, plain);
  }
  return extracted;
}

function xmlOf(bytes?: Uint8Array): Document {
  if (!bytes) throw new Error("ไม่พบข้อมูลที่ต้องใช้ภายในไฟล์");
  const doc = new DOMParser().parseFromString(decoder.decode(bytes), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("อ่านข้อมูล XML ภายในไฟล์ไม่สำเร็จ");
  return doc;
}
function localChildren(parent: Element, tag: string): Element[] {
  return [...parent.children].filter(x => x.localName === tag);
}
function localDescendants(parent: Element, tag: string): Element[] {
  return [...parent.getElementsByTagName("*")].filter(x => x.localName === tag);
}
function cellText(cell: Element): string {
  return localDescendants(cell, "t").map(n => n.textContent ?? "").join("");
}
function columnIndex(address: string): number {
  let col = 0;
  for (const char of address.toUpperCase().match(/^[A-Z]+/)?.[0] ?? "") col = col * 26 + char.charCodeAt(0) - 64;
  return col - 1;
}
export async function readXlsxRows(file: File): Promise<string[][]> {
  const zipped = await unzipOffice(file);
  const sheetNames = [...zipped.keys()].filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/sheet(\d+)/)?.[1]) - Number(b.match(/sheet(\d+)/)?.[1]));
  if (!sheetNames.length) throw new Error("ไม่พบ Worksheet ใน Excel");
  // Import the first worksheet; the preview makes this explicit.
  const strings: string[] = [];
  if (zipped.has("xl/sharedStrings.xml")) {
    const shared = xmlOf(zipped.get("xl/sharedStrings.xml"));
    for (const si of localDescendants(shared.documentElement, "si")) strings.push(cellText(si));
  }
  const sheet = xmlOf(zipped.get(sheetNames[0]));
  const rows: string[][] = [];
  for (const row of localDescendants(sheet.documentElement, "row")) {
    const out: string[] = [];
    for (const cell of localChildren(row, "c")) {
      const column = columnIndex(cell.getAttribute("r") ?? "");
      if (column < 0 || column > 100) throw new Error("ตาราง Excel มีคอลัมน์เกินขอบเขตที่รองรับ");
      const kind = cell.getAttribute("t");
      const value = localChildren(cell, "v")[0]?.textContent ?? "";
      out[column] = kind === "s" ? strings[Number(value)] ?? "" : kind === "inlineStr" ? cellText(cell) : value;
    }
    if (out.some(Boolean)) rows.push(Array.from({ length: out.length }, (_, i) => out[i] ?? ""));
    if (rows.length > 5001) throw new Error("Excel มีข้อมูลเกิน 5,000 แถว");
  }
  return rows;
}
export async function readDocxRows(file: File): Promise<string[][]> {
  const zipped = await unzipOffice(file);
  const doc = xmlOf(zipped.get("word/document.xml"));
  const tables = localDescendants(doc.documentElement, "tbl");
  if (!tables.length) throw new Error("Word ต้องมีตารางหัวคอลัมน์ชื่อเมนู วัตถุดิบ ปริมาณ และหน่วย");
  const rows: string[][] = [];
  // Use the first table. Nested tables are excluded from cell text by choosing each cell's own paragraphs.
  for (const row of localDescendants(tables[0], "tr")) {
    const values = localChildren(row, "tc").map(cell =>
      localDescendants(cell, "p").map(p => localDescendants(p, "t").map(t => t.textContent ?? "").join("")).join(" ").trim()
    );
    if (values.some(Boolean)) rows.push(values);
    if (rows.length > 5001) throw new Error("Word มีข้อมูลเกิน 5,000 แถว");
  }
  const head = rows[0]?.map(x => x.trim().toLocaleLowerCase("th")) ?? [];
  const recipeCard = head.length >= 3 && /วัตถุดิบ|ingredient/.test(head[0]) && /ปริมาณ|quantity/.test(head[1]);
  if (recipeCard) {
    const body = localDescendants(doc.documentElement, "body")[0] ?? doc.documentElement;
    const intro: string[] = [];
    for (const element of [...body.children]) {
      if (element.localName === "tbl") break;
      if (element.localName === "p") {
        const value = localDescendants(element, "t").map(n => n.textContent ?? "").join("").trim();
        if (value) intro.push(value);
      }
    }
    const recipeName = intro.find(x => !/^(สูตรอาหาร|RECIPE CARD|[\d]+\.|Creamy |วิธีทำ|Ingredients)/i.test(x) && !/\s[|•]\s/.test(x));
    if (!recipeName) throw new Error("ไม่พบชื่อสูตรบนการ์ด Word กรุณาระบุชื่ออาหารด้านบนของตาราง");
    const servingsMatch = intro.join(" ").match(/(?:^|\s|[|•])(\d{1,3})\s*(?:ที่|เสิร์ฟ|servings?)(?:\s|$|[|•])/i);
    if (!servingsMatch) throw new Error("ไม่พบจำนวนเสิร์ฟในการ์ด Word กรุณาระบุ เช่น 4 ที่ เพื่อแปลงปริมาณต่อจาน");
    const servings = Number(servingsMatch[1]);
    if (!Number.isInteger(servings) || servings < 1 || servings > 200) throw new Error("จำนวนเสิร์ฟในการ์ดต้องอยู่ระหว่าง 1–200 ที่");
    const afterTable: string[] = [];
    let seenTable=false;
    for(const child of [...body.children]){
      if(child===tables[0]){seenTable=true;continue;}
      if(seenTable&&child.localName==="p"){
        const line=localDescendants(child,"t").map(t=>t.textContent??"").join("").trim();
        if(line)afterTable.push(line);
      }
    }
    const methodStart=afterTable.findIndex(x=>/^(?:2[.]|วิธีทำ|method)/i.test(x));
    const qualityStart=afterTable.findIndex((x,i)=>i>methodStart&&/^(?:3[.]|จุดควบคุมคุณภาพ|quality control)/i.test(x));
    const method=methodStart>=0?
      afterTable.slice(methodStart+1,qualityStart>=0?qualityStart:undefined).join("\n").slice(0,6000):"";
    const quality=qualityStart>=0?afterTable.slice(qualityStart+1).join("\n").slice(0,1200):"";
    const prep=Number(intro.join(" ").match(/เตรียม\s*(\d{1,4})\s*นาที/)?.[1]??0);
    const converted: string[][] = [["menu", "ingredient", "quantity", "unit", "servings", "steps", "notes", "prep_minutes"]];
    for (let i = 1; i < rows.length; i++) {
      const [rawIngredient, rawQty, rawUnit] = rows[i];
      if (!rawIngredient?.trim() || !rawQty?.trim()) continue;
      const name = rawIngredient.split(/\s+\/\s+/)[0].trim();
      const qty = Number(rawQty.replace(/,/g, "").trim());
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(`แถว ${i+1} มีปริมาณไม่ถูกต้อง`);
      const unit = (rawUnit ?? "").trim().match(/^(ช้อนโต๊ะ|ช้อนชา|กรัม|มิลลิลิตร|กิโลกรัม|กก\.?|ลิตร|ชิ้น|ฟอง|แพ็ก|แพ็ค|tbsp|tsp|kg|g|ml|l)(?=\s|$|\()/i)?.[1] ?? "";
      if (!unit) throw new Error(`แถว ${i+1} ไม่รู้จักหน่วย: ${rawUnit ?? ""}`);
      converted.push([recipeName, name, String(qty), unit, String(servings), method, quality, String(prep)]);
    }
    if (converted.length < 2) throw new Error("การ์ดสูตรนี้ไม่มีรายการวัตถุดิบที่อ่านได้");
    return converted;
  }
  // Word tables with explicit "menu, ingredient, quantity, unit" also belong to recipe
  // cards. Their yield/method may be outside the table (e.g. "4 ที่" in the title).
  // Preserve those rather than silently assuming one serving.
  if (head[0] === "menu" && head[1] === "ingredient" &&
      ["quantity", "qty", "ปริมาณ"].includes(head[2]) && ["unit", "หน่วย"].includes(head[3]) &&
      !head.includes("servings")) {
    const body = localDescendants(doc.documentElement, "body")[0] ?? doc.documentElement;
    const paragraphs = (beforeTable:boolean) => {
      const values:string[]=[];let passed=false;
      for(const child of [...body.children]) {
        if(child===tables[0]) {passed=true;continue;}
        if(child.localName!=="p"||passed===beforeTable)continue;
        const line=localDescendants(child,"t").map(t=>t.textContent??"").join("").trim();
        if(line)values.push(line);
      }
      return values;
    };
    const intro=paragraphs(true), remaining=paragraphs(false);
    const servingCandidates=intro.join(" ").match(/(?:^|[\s|•])(\d{1,3})\s*(?:ที่|เสิร์ฟ|servings?)(?:\s|$|[|•])/i);
    if(servingCandidates) {
      const servings=Number(servingCandidates[1]);
      if(!Number.isInteger(servings)||servings<1||servings>200)throw new Error("จำนวนเสิร์ฟที่ระบุบน Word ไม่ถูกต้อง");
      const methodStart=remaining.findIndex(x=>/^(?:2[.]|วิธีทำ|method)/i.test(x));
      const qualityStart=remaining.findIndex((x,i)=>i>methodStart&&/^(?:3[.]|จุดควบคุมคุณภาพ|quality control)/i.test(x));
      const method=methodStart>=0?remaining.slice(methodStart+1,qualityStart>=0?qualityStart:undefined).join("\n").slice(0,6000):"";
      const quality=qualityStart>=0?remaining.slice(qualityStart+1).join("\n").slice(0,1200):"";
      const prep=Number(intro.join(" ").match(/เตรียม\s*(\d{1,4})\s*นาที/)?.[1]??0);
      const cook=Number(intro.join(" ").match(/ปรุง\s*(\d{1,4})\s*นาที/)?.[1]??0);
      return [
        [...rows[0],"servings","steps","notes","prep_minutes"],
        ...rows.slice(1).map(row=>[...row,String(servings),method,quality,String(prep+cook)])
      ];
    }
  }
  return rows;
}
