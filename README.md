# PlantCheck – ระบบตรวจความเรียบร้อยภายในโรงงาน

PlantCheck คือ Mobile Web Application สำหรับตรวจหน้างานในโรงงาน ใช้ได้ทั้งบนมือถือและคอมพิวเตอร์ ครอบคลุม 5 หมวด ได้แก่ ความสะอาด ความปลอดภัย เครื่องจักร คุณภาพ และสุขอนามัย ข้อมูลทั้งหมดเก็บบน **Firebase** และ Deploy ผ่าน **Vercel**

- **บนคอมพิวเตอร์:** แสดงเป็นกรอบโทรศัพท์ขนาด 390×844 อยู่กลางจอ มีปุ่มสลับดูแบบจอคู่ (Fold/Duo)
- **บนโทรศัพท์:** ขยายเต็มจอ และเว้นขอบตาม Safe area ของเครื่อง
- **มือถือจอพับหรือจอคู่ที่กางออก:** แบ่งเป็น 2 ฝั่ง ซ้ายเป็นรายการ ขวาเป็นรายละเอียด

## ความสามารถ

| ส่วน | รายละเอียด |
|---|---|
| เข้าสู่ระบบ | Firebase Authentication (Email/Password): สมัครใช้งาน, เข้าสู่ระบบ, ลืมรหัสผ่าน (ส่งอีเมลรีเซ็ต) |
| หน้าแรก / Dashboard | อ่านข้อมูลจาก Firestore แบบ Real-time: จำนวนพื้นที่ที่ตรวจแล้ววันนี้, ข้อบกพร่อง, คะแนนเฉลี่ย, สถานะแต่ละพื้นที่ (ตรวจแล้ว / รอตรวจ / เกินกำหนด / ร่าง) |
| Checklist | ตอบ ผ่าน / ไม่ผ่าน / N/A, บังคับใส่รายละเอียดข้อที่ไม่ผ่าน, แนบรูปได้สูงสุด 6 รูปต่อข้อ, ร่างถูกบันทึกบน Cloud จึงทำต่อจากเครื่องอื่นได้ |
| ผลตรวจ / ปัญหาที่พบ | ส่งผลแล้วบันทึกเป็น `inspections` และแยกข้อที่ไม่ผ่านเป็น `issues` (สถานะ open) หัวหน้างานเป็นผู้ปิดปัญหาพร้อมบันทึกการแก้ไข |
| ประวัติ | สรุป 7 วัน, กราฟรายวัน, ค้นหา, กรองผลตรวจ, ดูรายละเอียดพร้อมรูปและสถานะการแก้ไข |
| แจ้งเตือน | พื้นที่ที่เกินกำหนดตรวจ (ไม่ได้ตรวจเกิน 2 วัน) และปัญหาที่ยังเปิดอยู่ |
| โปรไฟล์ | แก้ชื่อ รหัสพนักงาน สังกัด และอัปโหลดรูปโปรไฟล์ |
| ออฟไลน์ | Firestore เก็บ Cache ในเครื่อง ถ้าบันทึกผลตอนสัญญาณหลุด จะซิงก์ขึ้น Cloud อัตโนมัติเมื่อกลับมาออนไลน์ |

## สิทธิ์การใช้งาน (Roles)

| สิทธิ์ | Inspector (ผู้ตรวจ) – ค่าเริ่มต้นของทุกบัญชีใหม่ | Supervisor (หัวหน้างาน) |
|---|---|---|
| ดู Dashboard / ประวัติ / ปัญหาทั้งหมด | ✅ | ✅ |
| ส่งผลตรวจ (ต้องเป็นชื่อตัวเองเท่านั้น) | ✅ | ✅ |
| แก้ไขผลตรวจที่ส่งแล้ว | ❌ (ไม่มีใครแก้ได้) | ❌ (ลบได้) |
| ปิดปัญหา (Resolve issue) | ❌ | ✅ |
| เพิ่ม/แก้ไขพื้นที่และ Checklist | ❌ | ✅ |
| เปลี่ยนสิทธิ์ผู้ใช้อื่น | ❌ | ✅ |
| ดูร่างของผู้อื่น | ❌ | ❌ |

- **Firestore Security Rules:** สิทธิ์ทั้งหมดบังคับใช้ที่ `firestore.rules` และ `storage.rules` ไม่ได้พึ่งแค่การซ่อนปุ่มในหน้าแอป
- **การเปลี่ยนสิทธิ์:** ผู้ใช้ตั้งสิทธิ์ให้ตัวเองเป็น Supervisor ไม่ได้ ต้องให้ผู้ดูแลระบบแก้ใน Firebase Console (ดูขั้นตอนที่ 1.6)

## โครงสร้างโปรเจกต์

```
plantcheck/
├── index.html              # หน้าแอป (Vite entry)
├── src/
│   ├── main.js             # UI / หน้าจอ / การนำทาง
│   ├── api.js              # อ่าน-เขียน Firebase ทั้งหมด (Auth, Firestore, Storage)
│   ├── firebase.js         # เริ่มต้น Firebase จาก Environment Variables
│   ├── defaults.js         # พื้นที่ 8 แห่ง + หัวข้อ Checklist มาตรฐาน (ใช้ตอนติดตั้งครั้งแรก)
│   ├── icons.js            # ไอคอน SVG
│   └── styles.css
├── public/icon.svg
├── firestore.rules         # Security Rules ของ Firestore
├── storage.rules           # Security Rules ของ Cloud Storage
├── firestore.indexes.json
├── firebase.json           # ตั้งค่า Firebase CLI + Emulator
├── vercel.json             # ตั้งค่า Build/Headers สำหรับ Vercel
├── .env.example            # ตัวอย่างตัวแปรที่ต้องตั้ง (ไม่มีค่าจริง)
├── .env.emulator           # ค่าสำหรับทดสอบกับ Emulator (โปรเจกต์ demo ไม่ใช่ข้อมูลจริง)
└── tests/
    ├── rules.test.mjs      # ทดสอบ Security Rules (10 ชุด)
    ├── e2e.mjs             # ทดสอบทั้งระบบผ่านเบราว์เซอร์ (Playwright + Emulator)
    └── fixtures/defect.jpg
```

## โครงสร้างข้อมูลใน Firestore

| Collection | เอกสาร | ฟิลด์หลัก |
|---|---|---|
| `users/{uid}` | ผู้ใช้งาน | name, empId, dept, email, role (`inspector`/`supervisor`), avatar |
| `areas/{areaId}` | พื้นที่ตรวจ + Checklist | name, en, zone, icon, order, items[{cat, text}] |
| `inspections/{id}` | ผลการตรวจ | areaId, areaName, inspectorUid, inspectorName, shift, pass, fail, na, total, score, answers[], fails[{i, cat, text, note, photos[]}], createdAt |
| `issues/{id}` | ปัญหาที่พบ (1 เอกสารต่อ 1 ข้อที่ไม่ผ่าน) | inspectionId, areaId, text, note, photos[], status (`open`/`resolved`), createdBy, resolvedBy, resolution |
| `drafts/{uid}` | ร่าง Checklist ที่ยังไม่ส่ง | `{areaId: {ans, notes, photos}}` |
| `photos/{id}` | รูปที่บีบอัดแล้ว (ใช้เฉพาะเมื่อ `VITE_PHOTO_BACKEND=firestore`) | owner, data |

## ที่เก็บรูปภาพ: เลือกได้ 2 แบบ

| ค่า `VITE_PHOTO_BACKEND` | ที่เก็บ | แผน Firebase | หมายเหตุ |
|---|---|---|---|
| `storage` | Firebase Cloud Storage (`photos/{uid}/…`, `avatars/{uid}/…`) | **Blaze (Pay-as-you-go)** | ตั้งแต่ ต.ค. 2024 โปรเจกต์ใหม่ต้องใช้แผน Blaze ถึงจะสร้าง Storage bucket ได้ แต่ยังมีโควตาใช้ฟรีรายเดือน |
| `firestore` | เก็บรูปที่บีบอัดแล้ว (ด้านยาวสูงสุด 1024 px, ประมาณ 100–200 KB) ไว้ใน Firestore | **Spark (ฟรี)** | เหมาะกับช่วงทดลองใช้ ข้อจำกัดคือรูปละเอียดน้อยกว่า และใช้โควตา Firestore |

ทั้ง 2 แบบมี Security Rules คุมแล้ว สลับได้ภายหลังโดยเปลี่ยนตัวแปรแล้ว Deploy ใหม่ รูปเก่ายังเปิดดูได้ตามปกติ เพราะแต่ละรูปเก็บไว้แล้วว่าอยู่ที่ไหน

## การติดตั้ง

### 1. Firebase

1. ไปที่ https://console.firebase.google.com แล้วกด **Create a project** (เลือกแผน Spark ซึ่งฟรี ปิด Google Analytics ได้)
2. **Build → Authentication → Get started → Sign-in method** แล้วเปิด **Email/Password**
3. **Build → Firestore Database → Create database** เลือก Production mode และ Location `asia-southeast1` (สิงคโปร์)
4. (ถ้าใช้ Cloud Storage) **Build → Storage → Get started** ขั้นตอนนี้ต้องอัปเกรดเป็นแผน Blaze ก่อน ถ้าไม่ใช้ ให้ตั้ง `VITE_PHOTO_BACKEND=firestore`
5. **Project settings (ไอคอนเฟือง) → General → Your apps → Web (`</>`)** ตั้งชื่อแอปแล้วคัดลอกค่า `firebaseConfig` ไปใส่ `.env.local` หรือ Vercel
6. Deploy Security Rules (ดูหัวข้อถัดไป) แล้วสมัครบัญชีแรกผ่านแอป จากนั้นตั้งบัญชีนี้เป็นหัวหน้างาน: **Firestore → users → (เอกสารของบัญชีนั้น)** แก้ฟิลด์ `role` เป็น `supervisor`
7. เข้าแอปด้วยบัญชีหัวหน้างาน แล้วกด **ติดตั้งข้อมูลเริ่มต้น** ระบบจะสร้าง 8 พื้นที่พร้อม Checklist
8. (แนะนำ) เมื่อสร้างบัญชีพนักงานครบแล้ว ปิดการสมัครเอง: **Authentication → Settings → User actions** ยกเลิก *Enable create (sign-up)*

**Deploy Security Rules:**

วิธีที่ 1: คัดลอกเนื้อหา `firestore.rules` ไปวางที่ Firestore → Rules แล้วกด Publish และทำเหมือนกันกับ `storage.rules` ที่ Storage → Rules

วิธีที่ 2: ใช้ Firebase CLI

```bash
npx firebase login
```

```bash
npx firebase use --add
```

```bash
npx firebase deploy --only firestore:rules,firestore:indexes
```

```bash
npx firebase deploy --only storage
```

คำสั่งสุดท้ายใช้เฉพาะเมื่อเปิด Cloud Storage

### 2. รันในเครื่อง

```bash
npm install
```

```bash
cp .env.example .env.local
```

แก้ค่าใน `.env.local` ให้เป็นค่าจริงของโปรเจกต์ แล้วรัน

```bash
npm run dev
```

### 3. Deploy บน Vercel

1. ไปที่ https://vercel.com/new → **Import Git Repository** แล้วเลือก repo นี้ ระบบจะตรวจเจอ Framework เป็น Vite อัตโนมัติ
2. ที่ **Environment Variables** ใส่ตัวแปรทั้งหมดตาม `.env.example` ยกเว้น `VITE_USE_EMULATORS`
3. กด **Deploy** หลังจากนั้นทุกครั้งที่ Push ขึ้น branch `main` ระบบจะ Deploy อัตโนมัติ ส่วน branch อื่นจะได้ Preview URL
4. ที่ Firebase Console → **Authentication → Settings → Authorized domains** เพิ่มโดเมน `xxxx.vercel.app` ของโปรเจกต์ เพื่อให้ฟีเจอร์ลืมรหัสผ่านพาผู้ใช้กลับมาที่แอปได้

> **เรื่องความลับ:** ค่า Firebase Web config เช่น apiKey ไม่ใช่ความลับ เพราะทุกเบราว์เซอร์ที่เปิดแอปจะเห็นอยู่แล้ว ความปลอดภัยของข้อมูลมาจาก Security Rules ส่วนไฟล์ที่ห้ามขึ้น GitHub เด็ดขาด คือ Service Account (`*-firebase-adminsdk-*.json`), `.env`, `.env.local` และรหัสผ่านผู้ใช้ ซึ่ง `.gitignore` กันไว้แล้ว

## การทดสอบ

การทดสอบทั้งหมดรันกับ **Firebase Emulator Suite** ในเครื่อง จึงไม่แตะข้อมูลจริงและไม่มีค่าใช้จ่าย ต้องมี Java 11 ขึ้นไป และ Playwright (Chromium)

```bash
npm test
```

ถ้าต้องการรันแยกส่วน:

```bash
npm run test:rules
```

```bash
npm run build:emu && npm run test:e2e
```

| ชุดทดสอบ | สิ่งที่ตรวจ |
|---|---|
| `test:rules` | ผู้ไม่ล็อกอินอ่านไม่ได้, ตั้งสิทธิ์ตัวเองเป็น Supervisor ไม่ได้, ส่งผลตรวจในชื่อคนอื่นไม่ได้, แก้ผลตรวจที่ส่งแล้วไม่ได้, Inspector ปิดปัญหาไม่ได้, ร่างของแต่ละคนเป็นส่วนตัว, อัปโหลดรูปได้เฉพาะโฟลเดอร์ตัวเอง/เฉพาะไฟล์รูป |
| `test:e2e` | สมัคร/เข้าสู่ระบบ/รหัสผิด, ติดตั้งพื้นที่, ทำ Checklist พร้อมแนบรูป, ส่งผลแล้วตรวจว่าข้อมูลอยู่ใน Firestore/Storage, Dashboard อัปเดต Real-time, ร่างตามไปอีกเครื่อง, เปิดแอปใหม่บนอีกอุปกรณ์แล้วข้อมูลยังอยู่, ประวัติ + รูป, Supervisor ปิดปัญหา, รูปโปรไฟล์, ออกจากระบบ, การแสดงผลกรอบมือถือบนคอมพิวเตอร์และเต็มจอบนมือถือ |
