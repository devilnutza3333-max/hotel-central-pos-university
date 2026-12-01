# รายงานตรวจความพร้อม — GitHub Actions และ Cloudflare

ตรวจจาก Repository และประวัติ GitHub Actions วันที่ **1 ธันวาคม 2569** (การเข้าถึง Dashboard Cloudflare โดยตรงยังไม่ได้ยืนยันในรอบนี้)

## 1. GitHub — ตรวจสอบจากแหล่งจริง
- Repo ปัจจุบัน: `devilnutza3333-max/hotel-central-pos-university`, Public, มีสิทธิ์เขียนผ่าน GitHub connector
- Branch Deploy ที่ยืนยันจากการตั้งค่าครั้งก่อน: `deploy/cloudflare-account-20261120`
- Default Branch: `main`; โค้ดไม่ตรงกับ Branch Deploy
- ทั้ง `main` และ Branch Deploy เดิมยัง **ไม่มี AGENTS.md** ก่อนงานนี้
- GitHub Actions มีทั้งงาน Build/Smoke และงาน Deploy/Migration; ห้ามตีความว่า Workflow ทุกตัวปลอดภัยต่อ Production
- CI ประเภท test บน Branch ฟีเจอร์เคยผ่านเมื่อ 21 พฤศจิกายน 2569 เช่น owner account recovery และ member-role tests

## 2. Cloudflare — ยืนยันได้จากไฟล์ใน Branch Deploy
- Worker: `hotel-central-pos-university`
- URL: `https://hotel-central-pos-university.devilnutza3333.workers.dev`
- D1 binding: `DB`
- D1 name: `hotel-central-pos-db`
- D1 ID: `387ccbd0-087e-4714-b3da-d1e58783cee5`
- Cloudflare Account ID ที่ใช้ตอนตั้งค่า: `21dc6a21cc6b21a88c545bf75d39c861`
- `wrangler.jsonc`, `vite.config.ts`, และ `scripts/normalize-cloudflare-d1.mjs` ระบุ D1 ID เดียวกัน
- `package.json` ใช้ Node >= 22.13, pnpm 11.25.0, Wrangler 4.92.0

## 3. พบความเสี่ยง ต้องแยกแก้ในงานต่อไป (ยังไม่ได้แก้ไฟล์เดิม)
| ประเด็น | ผลกระทบ | แนวทาง |
|---|---|---|
| `main` ต่างจาก Deploy Branch | Codex หรือ PR อาจแก้ฐานโค้ดผิดเวอร์ชัน | เริ่ม Agent Branch จาก Deploy HEAD และห้าม auto-merge |
| `.github/workflows/cloudflare-deploy.yml` อ้าง D1 ID เก่า `bf87916e-...` | Workflow บน `main` อาจรันไม่ผ่านหรือชี้เป้าผิด | ระงับการสั่ง workflow จนแก้พร้อมตรวจปลายทาง |
| `.github/workflows/prepare-cloudflare.yml` อ้าง ID เก่า และมีสิทธิ์ commit ไป `main` | เสี่ยงเปลี่ยน config โดยไม่ตั้งใจ | ไม่สั่งรัน; ตรวจสิทธิ์/trigger ก่อนเปลี่ยน |
| `.github/workflows/production-smoke.yml` อ้างโดเมน `markparametbubchaiya.workers.dev` | ผล Smoke ไม่สะท้อน Worker ที่ใช้ปัจจุบัน | วางแผนแก้ URL ใน PR แยก |
| `.github/workflows/delivery-free-staging-200.yml` อ้างบัญชี/ทรัพยากร Stage เก่า | อาจใช้ staging ผิดแห่ง | ห้ามสั่งรันจนพิสูจน์ D1 ที่แยกจริง |
| `tests/static-spa-build.test.mjs` และ `scripts/attach-spa-assets.mjs` อ้าง D1 ID เก่า | ไม่สามารถใช้ชุดทดสอบ Static SPA เดิมกับ Deploy Branch ปัจจุบันได้ | แยกออกจาก CI Agent และทำ PR แก้ Legacy Build ภายหลัง |
| `README.md` มีส่วนเนื้อหา starter ไม่ตรงกับระบบจริง | Agent อาจใช้คู่มือผิด | ยึดโค้ด/AGENTS.md และจัดทำ README ใหม่เมื่ออนุมัติ |

## 4. สถานะการยืนยันแบบสด
- GitHub Actions ล่าสุดที่พบใน Repository ก่อนเริ่ม Agent ลงวันที่ **21 พฤศจิกายน 2569**; ไม่ใช่หลักฐานว่าระบบจะพร้อมในวันที่ 1 ธันวาคม
- ผล Read-only Cloudflare ที่เคยผ่าน: `/controller/accounts` 200, unauthenticated API 403, `/login` 200, `/api/delivery` 200 (ตรวจ 21 พ.ย.)
- ยังไม่ยืนยันสถานะล่าสุดใน Cloudflare Dashboard, บัญชี/Secret ที่ใช้งานจริง, Cloudflare Builds production branch/preview settings, CPU quotas, และการทำงานรับออเดอร์/ชำระเงินจริง
- Agent CI ใหม่มี Public HTTP GET checks เท่านั้น ไม่มี login, ไม่ส่ง credentials, ไม่แก้ Cloudflare หรือ D1

## 5. เกณฑ์ก่อนอนุมัติ Deploy จริง
1. ยืนยัน Production Branch ใน Cloudflare Dashboard ว่ายังตรงกับที่ระบุ
2. ตรวจ Worker name, Account ID, D1 name/ID, Secrets และ Build command จาก Dashboard
3. ตัดการอ้าง D1 เก่าจาก Workflow ที่จะนำมาใช้; แยกสิทธิ์ staging/live
4. Backup D1 และตรวจความปลอดภัยของ migration/rollback หากมีการแก้ Schema
5. Unit + Role security + Local D1 + Typecheck + Build ผ่าน; ทดสอบ UX มือถือ
6. เจ้าของอนุมัติ Commit/PR และเวลาเผยแพร่ **ก่อน** ย้าย Branch หรือ Deploy
7. Smoke Test หลัง Deploy แบบไม่สร้างบัญชี/ยอดขายทดสอบลง Production

**สรุป:** พร้อมเริ่ม Agent แบบพัฒนาและทดสอบบน Branch แยก; **ยังไม่พร้อมปล่อยให้ Agent Deploy Production อัตโนมัติ**
