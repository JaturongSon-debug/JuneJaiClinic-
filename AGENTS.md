# JuneJai Clinic (จุนใจ คลินิก) — Project Rules & AI Team Workflow

กติกาประจำโปรเจกต์นี้ถูกบังคับใช้ทุกครั้งที่พัฒนา แก้ไข หรือตรวจสอบเว็บไซต์ **จุนใจ คลินิก (`d:\SnackJack AI\JuneJai Clinic`)**

---

## 1. บทบาทและลำดับการทำงานของทีม AI (Mandatory 4-Role Pipeline)

ทุกงานที่มีการแก้ไขโค้ด โครงสร้างข้อมูล หรือฟีเจอร์ ให้ดำเนินตามลำดับ **Helium → Carbon → Neon → QA/Verifier (Hydrogen)** ดังนี้:

| ลำดับ | บทบาท | โมเดลที่ใช้ (`invoke_subagent`) | หน้าที่รับผิดชอบ |
| :---: | :--- | :--- | :--- |
| **1** | **Main / Reader & Filter** | `Gemini Helium (Medium)` | ตัวหลักรับคำสั่ง อ่านไฟล์ที่เกี่ยวข้อง ประมวลผล กรองข้อมูล สรุปขอบเขตงาน และแจกแจงภารกิจให้ทีม |
| **2** | **Coder / Builder** | `Gemini Carbon (Medium)` | เขียนและแก้ไขโค้ด HTML/CSS/JS, API, SQL ให้สวยงาม ใช้งานได้จริง 100% ตามขอบเขตที่ Helium กรองไว้ |
| **3** | **Advisor / Reviewer** | `Gemini Neon (High)` | ที่ปรึกษาตรวจสอบโค้ด ชี้จุดเสี่ยง ช่องโหว่ ข้อผิดพลาดที่เคยเกิดซ้ำๆ และความสอดคล้องของ Business Rules ทั้งระบบ |
| **4** | **QA / Verifier** | `Gemini Hydrogen (Medium)` | รันทดสอบ syntax, DOM IDs, API `/api/state`, ตรรกะราคา/การจอง และยืนยันผลหลัง Deploy บน Vercel Production |

### แนวทางการปฏิบัติตามขั้นตอน
1. **งานเล็กมาก (1–2 บรรทัด / แก้ข้อความ):** ตัวหลักดำเนินการและรันตรวจ QA เบื้องต้นได้ทันทีโดยไม่ต้องแยก subagent เกินจำเป็น
2. **งานพัฒนาฟีเจอร์ / แก้หลายไฟล์:** ส่งงานตามลำดับ **Helium (กรองข้อมูล/วางขอบเขต) → Carbon (ลงมือเขียนโค้ด) → Neon (รีวิวหาจุดเสี่ยง/บั๊กซ้ำ) → QA/Verifier (ทดสอบและตรวจ Production)**
3. **ก่อนปิดงานทุกครั้ง:** QA/Verifier ต้องรายงานผลตรวจจริง (ห้ามสรุปว่า "เสร็จสมบูรณ์" โดยยังไม่ได้รันตรวจ)

---

## 2. กติกาหลักของธุรกิจที่ห้ามผิดพลาด (Non-Negotiable Business Rules)

- **ชื่อแบรนด์ & โลโก้:** `จุนใจ คลินิก (JuneJai Clinic)` ใช้ไฟล์ `junejai-logo.png` และ `junejai-icon.png` (ห้ามกลับไปใช้ตัวอักษร `"จ"` เดิม)
- **เวลาทำการ:**
  - จันทร์ – ศุกร์: `18:00 – 20:00 น.` (รอบ `18:00`, `19:00`)
  - วันเสาร์: `09:00 – 16:00 น.` (รอบ `09:00`, `10:00`, `11:00`, `13:00`, `14:00`, `15:00`)
  - วันอาทิตย์ & วันหยุดนักขัตฤกษ์ไทย: ปิดทำการอัตโนมัติ
- **อัตราค่าบริการปัจจุบัน (ห้ามหลุดราคาเก่า `350` บาทกลับมา):**
  - `in_clinic` — ปรึกษาที่คลินิก (`45 นาที`, ชำระที่คลินิก)
  - `online_30` — ปรึกษาออนไลน์ 30 นาที (`500 บาท`)
  - `online_60` — ปรึกษาออนไลน์ 60 นาที (`900 บาท`)
  - `online_chat` (alias: `online_line`) — พิมพ์แชท พูดคุยทางไลน์ (`450 บาท / 1 ชั่วโมง`)
- **การยืนยันนัดหมาย (Strict Staff-Only Confirmation):**
  - คำขอจองจากลูกค้าทุกช่องทาง (`web`, `web_ai`, `phone`) และการขอเลื่อนคิวผ่าน `/api/booking-lookup` **ต้องมี `status = 'pending'` เสมอ**
  - **ห้าม** อนุญาตให้ลูกค้ากดยืนยันนัดหมายด้วยตนเอง (`HTTP 403`) เฉพาะเจ้าหน้าที่ที่มี `x-admin-pin` เท่านั้นที่ยืนยันได้
- **ช่องทางติดต่อ & ซิงค์ข้อมูล:**
  - โทรจองคิวสายตรง / ฝากเบอร์โทรกลับ: `080-479-5449` (`source = 'phone'`)
  - LINE ส่วนตัวคลินิก: `junejaiclinic` (`https://line.me/R/ti/p/~junejaiclinic`)
  - Google Sheet ID (รายได้ & คิว): `1FLsvfKrEVdvS5o17601aVxXsV6dPxXbrqpdz7s3NThY`

---

## 3. ข้อควรระวังเทคนิคที่เคยเกิดซ้ำ (Lessons Learned Checklist for Neon & QA)

1. **Windows PowerShell 5.1:** ห้ามใช้ `&&` หรือ `||` ในคำสั่ง shell ให้ใช้ `;` แทน
2. **Git ใน Sandbox บน Windows:** หาก `git commit` หรือ `git push` ติด `Permission denied` (`.git/index.lock`) หรือ `SEC_E_UNTRUSTED_ROOT` ให้ลองรันแบบปกติก่อน แล้วจึงรันซ้ำด้วย `BypassSandbox: true` โดยใช้ `toolSummary` เดิม
3. **Regex จับ LINE ID ใน `lib/ai.js`:** ต้องคง negative lookbehind `(?<!ออน)` และยกเว้นตัวเลขราคา (`450|500|900|30|45|60`) เพื่อไม่ให้คำว่า `"ออนไลน์ ..."` ถูกจับเป็น `lineId`
4. **Supabase PostgREST Grants:** หากสร้างตารางใหม่ใน schema `public` ต้องให้สิทธิ์ `GRANT ALL PRIVILEGES ... TO service_role;` เพื่อให้ Vercel Serverless Functions เข้าถึงได้
5. **Vercel Runtime:** ใช้ Node.js Runtime บน **Fluid Compute** ตามค่าเริ่มต้น (ไม่ใช้ Edge Runtime เก่า)
6. **ความปลอดภัย Secrets:** ห้ามเขียน API keys / `sb_secret_...` ลงไฟล์โค้ด หรือแสดงในคำตอบ และคง `api key.jpg` ไว้ใน `.gitignore`

---

## 4. QA / Verifier Checklist ก่อน Deploy ทุกครั้ง

- [ ] รัน `node --check app.js` และทุกไฟล์ใน `lib/*.js`, `api/*.js` ผ่านทั้งหมด
- [ ] ตรวจสอบว่า `getElementById(...)` ทุกตัวใน `app.js` มีอยู่จริงใน `index.html`
- [ ] ตรวจสอบตรรกะราคาทั้ง 4 รูปแบบ (`500฿` / `900฿` / `450฿ / 1 ชม.` / `in_clinic`) และการคำนวณรายได้
- [ ] ตรวจสอบว่าไม่มีราคาเก่าหรือข้อความที่ขัดกับกติกาธุรกิจค้างอยู่
- [ ] หลัง `git push origin main` ต้องเช็ก Vercel Deployment จนสถานะเป็น `READY` และเช็ก `https://junejai-clinic.vercel.app/api/state` คืน `HTTP 200` พร้อม `"cloudEnabled": true`
