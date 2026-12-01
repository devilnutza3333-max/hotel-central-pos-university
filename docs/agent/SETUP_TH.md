# Hotel Central POS AI Developer Agent V1.0

วันที่ตรวจเริ่มต้น: **1 ธันวาคม 2569**  
สถานะ: **ตั้งค่า Agent บน Branch แยก / ยังไม่อนุมัติ Production**

## เป้าหมาย
ใช้ ChatGPT และ Codex Cloud วิเคราะห์ วางแผน แก้โค้ด ทดสอบ และจัดทำข้อเสนอ Deploy สำหรับ **Hotel Central POS เดิม** โดยไม่สร้างโปรแกรมใหม่ทับของเดิม ผู้ใช้งานหลักเป็นอาจารย์และนักศึกษาฝึกงานร้านอาหาร ใช้โทรศัพท์เป็นหลัก

## ตรวจ Repository แล้ว
- GitHub: `devilnutza3333-max/hotel-central-pos-university`
- Branch ที่เคย Deploy: `deploy/cloudflare-account-20261120`, commit `329c726dff8e5c276d3ad4d789a4da096e64404a`
- Default `main` ไม่เท่ากับ Branch Deploy จึง **ห้ามให้ Agent เริ่มจาก main แล้ว Merge เข้า Production โดยอัตโนมัติ**
- ก่อนตั้งค่า Agent ไม่มี `AGENTS.md` หรือไฟล์คำสั่ง Agent อื่นใน GitHub tree ทั้ง `main` และ Branch Deploy
- Stack: Next.js/Vinext + TypeScript, Node 22, pnpm 11.25.0, Cloudflare Workers Free + D1/Drizzle
- โค้ดหลัก: `app/`, `db/`, `drizzle/`, `worker/`, `tests/`, `scripts/`

## ขอบเขต
**รวม:** POS, ครัว, บาร์, โต๊ะ, ออเดอร์, ชำระเงิน, เดลิเวอรี, สมาชิก, โปรไฟล์, สิทธิ์อาจารย์และนักศึกษา, พัฒนา Training Mode แบบแยกจาก Live Sales (งานในอนาคต)

**ไม่รวม:** FoodBiz POS Student V1, FoodBiz Planner, Food Formula, FoodBiz Story AI, PBRU Smart International 2027 และแอป/ฐานข้อมูลอื่นทั้งหมด การแก้ชื่อไฟล์คล้ายกันไม่ใช่เหตุผลให้นำข้อมูลข้ามระบบ

## Agent ทำงานอย่างไร
1. รับโจทย์งานจากแชทหรือ Codex Cloud แล้วตรวจ `AGENTS.md`
2. อ่านโค้ดใน Branch ปัจจุบันและผล GitHub Actions ที่เกี่ยวข้อง
3. ทำ Task Brief: จุดที่แก้, สิทธิ์/ข้อมูลที่กระทบ, ความเสี่ยง, เกณฑ์ผ่าน
4. แก้เฉพาะ Branch `agent/*` / `feature/*` ที่แยกจาก Production
5. รันการทดสอบ Unit, TypeScript, Build และ D1 จำลอง (ห้ามใช้ D1 จริงทำธุรกรรมทดสอบ)
6. แจ้งผลและเปิด Draft PR ให้ผู้ใช้ตรวจ ก่อน Deploy ต้องมีการอนุมัติ **แยกเป็นครั้ง ๆ**
7. เมื่อได้รับอนุมัติจึงจัดทำแผน Release + Backup/Rollback, ตรวจ Cloudflare แล้วค่อยดำเนินการ

## ใช้งานผ่าน Codex Cloud
- เลือก Repository `devilnutza3333-max/hotel-central-pos-university`
- เลือก Branch `agent/hotel-central-pos-v1-20261201` ที่มี `AGENTS.md` (อย่าเริ่มจาก `main` เดิมโดยไม่ตรวจ)
- งานแรกที่แนะนำ: “อ่าน AGENTS.md, audit CI/Cloudflare แบบ read-only และเสนอ Task Brief สำหรับ Training Mode; ห้าม Deploy”
- ตรวจ PR และผล CI ใน GitHub ได้จากโทรศัพท์ ไม่จำเป็นต้องใช้คอม
- การมี `AGENTS.md` เพียงอย่างเดียว **ไม่ทำให้ Agent ทำงานเองตลอดเวลา** การเริ่ม Task หรือระบบตามกำหนดต้องตั้งค่าเพิ่มเติม

## เกณฑ์ส่งมอบ
- Repo และ Branch ถูกต้อง
- GitHub Actions ผ่านอย่างน้อย static checks, unit tests, TypeScript, Build และ D1 จำลอง
- การทดสอบ Cloudflare จริงต้องแยก Read-only กับ Writes
- จัดทำรายการการเปลี่ยนแปลง พร้อมสถานะ: ผ่าน / ไม่ผ่าน / ยังไม่ตรวจ
- ไม่ Deploy หรือแก้ข้อมูลขายจริงก่อนเจ้าของอนุมัติ

## เรื่องสำคัญ
`AGENTS.md` บน Branch แยกนี้จะไม่ได้ปรากฏใน `main` หรือ Deploy Branch จนกว่าจะอนุมัติ Merge ดังนั้นต้องกำหนดฐานงาน Codex ให้เป็น Agent Branch ที่สร้างไว้ในระยะแรก
