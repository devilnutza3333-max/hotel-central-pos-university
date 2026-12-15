/**
 * Browser-only Office import. No external uploads or API keys.
 * Supports unencrypted ZIP-based XLSX/DOCX documents with standard deflate entries.
 * Each returned row is a table row; downstream recipe import validates the headers.
 */
type Entry = { method: number; compressedSize: number; uncompressedSize: number; offset: number };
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
    if (u16(view, pos + 8) & 1) throw new Error("ไม่รองรับไฟล์เข้ารหัส");
    const method = u16(view, pos + 10), compressedSize = u32(view, pos + 20), uncompressedSize = u32(view, pos + 24);
    const nameLength = u16(view, pos + 28), extraLength = u16(view, pos + 30), commentLength = u16(view, pos + 32);
    const offset = u32(view, pos + 42);
    const name = decoder.decode(data.subarray(pos + 46, pos + 46 + nameLength));
    if (entries.has(name)) throw new Error("ZIP มีชื่อไฟล์ซ้ำ");
    entries.set(name, { method, compressedSize, uncompressedSize, offset });
    pos += 46 + nameLength + extraLength + commentLength;
  }
  const extracted = new Map<string, Uint8Array>();
  let extractedBytes = 0;
  for (const [name, entry] of entries) {
    if (!/^(xl\/(worksheets\/sheet\d+\.xml|sharedStrings\.xml|workbook\.xml)|word\/document\.xml)$/.test(name)) continue;
    if (entry.uncompressedSize > 15 * 1024 * 1024 - extractedBytes) throw new Error("ข้อมูลภายในไฟล์ Office ใหญ่เกินไป");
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
      const reader = stream.getReader();
      const chunks: Uint8Array[] = []; let size = 0;
      try {
        while (true) {
          const {done,value} = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > entry.uncompressedSize || size > 15 * 1024 * 1024 - extractedBytes) {
            await reader.cancel(); throw new Error("ข้อมูล Office ขยายเกินขนาดที่ประกาศ");
          }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      plain = new Uint8Array(size); let cursor = 0;
      for (const chunk of chunks) { plain.set(chunk,cursor); cursor += chunk.length; }
    } else throw new Error("ไฟล์ Office ใช้รูปแบบการบีบอัดที่ยังไม่รองรับ");
    if (plain.length !== entry.uncompressedSize) throw new Error("ขนาดข้อมูล ZIP ไม่ตรงกัน");
    extractedBytes += plain.length;
    if (extractedBytes > 15 * 1024 * 1024) throw new Error("ข้อมูลภายในไฟล์ Office ใหญ่เกินไป");
    extracted.set(name, plain);
  }
  return extracted;
}

function xmlOf(bytes?: Uint8Array): Document {
  if (!bytes) throw new Error("ไม่พบข้อมูลที่ต้องใช้ภายในไฟล์");
  const text = decoder.decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error("ไม่รองรับ XML ที่มี DTD หรือ entity");
  const doc = new DOMParser().parseFromString(text, "application/xml");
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
  if (sheetNames.length !== 1) throw new Error("กรุณารวมสูตรไว้ใน Excel ชีตเดียวก่อนนำเข้า เพื่อป้องกันข้อมูลตกหล่น");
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
      if (localChildren(cell, "f").length) throw new Error("กรุณาแปลงสูตร Excel เป็นค่าก่อนนำเข้า (Paste Values)");
      const kind = cell.getAttribute("t");
      if (kind === "e") throw new Error("Excel มีเซลล์ข้อผิดพลาด");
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
  if (tables.length !== 1) throw new Error("Word ต้องมีตารางสูตรเดียว รวมทุกเมนูไว้ในตารางเดียว");
  const rows: string[][] = [];
  // Use the first table. Nested tables are excluded from cell text by choosing each cell's own paragraphs.
  for (const row of localDescendants(tables[0], "tr")) {
    const values = localChildren(row, "tc").map(cell =>
      localDescendants(cell, "p").map(p => localDescendants(p, "t").map(t => t.textContent ?? "").join("")).join(" ").trim()
    );
    if (values.some(Boolean)) rows.push(values);
    if (rows.length > 5001) throw new Error("Word มีข้อมูลเกิน 5,000 แถว");
  }
  return rows;
}
