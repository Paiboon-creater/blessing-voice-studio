# 🎙️ Blessing Voice Studio — สตูดิโออัดเสียงการ์ดคำอวยพร ไทย–พม่า

เว็บแอพสำหรับเลือกการ์ดคำอวยพร ฟังเสียงต้นแบบจาก AI (ไทย/พม่า) และบันทึกเสียงอ่านจริงของคนไทยและคนพม่าเก็บไว้บน Cloud (Supabase) เพื่อดูประวัติ ฟังย้อนหลัง และอัดเสียงเซฟทับใหม่ได้ข้ามเครื่อง

## วิธีเปิดใช้งาน Cloud Sync (Supabase + Vercel)
1. เปิด **Supabase Dashboard → SQL Editor** แล้วรันคำสั่งในไฟล์ `supabase-schema.sql` 1 ครั้ง
2. สร้าง Repository ใหม่บน GitHub (เช่น `blessing-voice-studio`) แล้ว Push โค้ดนี้ขึ้นไป
3. นำเข้าโปรเจกต์ใน **Vercel** แล้วเพิ่ม Environment Variables 2 ค่า:
   - `SUPABASE_URL` = URL ของโปรเจกต์ Supabase
   - `SUPABASE_KEY` = Anon Key หรือ Service Role Key ของ Supabase
4. กด Deploy — จะได้ลิงก์ออนไลน์ที่คนไทยและคนพม่าเปิดอัดเสียงและฟังร่วมกันได้ทันที!

## ทดสอบในเครื่องทันที
```bash
node local-server.js
```
เปิดเบราว์เซอร์ไปที่ `http://localhost:3005`
