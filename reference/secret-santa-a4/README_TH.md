# SECRET SANTA — A4 Champagne Terrace
## ส่งมอบภาพสำหรับ Developer / Theme christmas-v4

ยึดดีไซน์ A4 ที่อนุมัติ: ระเบียงพระราชวังสีครีมด้านนอก ต้นคริสต์มาสกลางภาพ ริบบิ้นแชมเปญทอง กล่องสี Cognac, Ivory และ Dark Walnut แสงธรรมชาติไม่ย้อมเหลือง

### ไฟล์ในชุด
- รูป WebP คุณภาพ 90 จำนวน **26 ไฟล์** ใน public/themes/christmas-v4/
- **18 ไฟล์** ตามขนาด, ชื่อ และประเภทพื้นหลังใน christmas-v4-asset-sizing.pdf ทุกไฟล์
- **8 ไฟล์เสริม** เพื่อทำภาพให้ใกล้ A4 มากขึ้น: ฉาก Landing, Select และ Opening (อย่างละ mobile และ desktop/tablet) + reveal-glow + snow-contact
- asset-manifest.csv: รายการ ขนาด ชนิดพื้นหลัง และสถานะไฟล์
- Approved_A4_Mockup.png: Mockup 6 หน้าที่เลือก (ไม่ใช่ไฟล์สำหรับใช้เป็น background)
- preview.html: บอร์ดตัวอย่างการประกอบภาพและ HTML/CSS แบบ static 7 หน้า, ไม่เชื่อมระบบจริง
- scene-layout-example.css: แนวทางวางฉากและกล่อง
- Flow_Preview.png / Landing_Preview.png: ภาพประกอบตรวจองค์ประกอบจาก Asset จริง (ไม่ใช่ screenshot production)
- Asset_Contact_Sheet.jpg: รายการภาพทุกไฟล์

### วิธีนำไปใช้ (สำคัญ: ไม่ใช่แค่แทนรูปเดิมอย่างเดียว)
| หน้า | Background mobile | Layer |
|---|---|---|
| 01 Landing | landing-scene-mobile.webp | ภาพรวมต้นไม้และกล่องอยู่ในฉากแล้ว ห้ามซ้อน tree.webp, กล่อง, garland หรือ snow-floor เดิมทับซ้ำ วางชื่อ SECRET SANTA, คำโปรย และ CTA เป็น HTML จริง |
| 02 Terms | festive-background-mobile.webp | ทำการ์ดเงื่อนไขสีครีม โปร่งแสงเล็กน้อย ข้อความเข้ม เช็กบ็อกซ์และ CTA |
| 03 Verify | festive-background-mobile.webp | Form Customer ID และเบอร์มือถือที่ลงทะเบียนไว้ ไม่ต้องเพิ่มต้นไม้/กล่องเพราะ A4 ใช้ฉากเรียบ |
| 04 Select | gift-selection-scene-mobile.webp | ต้นไม้และริบบิ้นอยู่ในฉากแล้ว เพิ่มกล่องปิด 3 ไฟล์เป็นปุ่มแยกที่กดได้ วางบนแนวพื้นจริง ใช้เงาสัมผัสพื้นเล็กน้อย; ไม่ซ้อนพื้นทึบ/ต้นไม้/garland |
| 05 Opening | opening-scene-mobile.webp | ใช้ body + lid ของสีที่เลือกและ reveal-glow.webp ให้จุดกำเนิดแสงอยู่ที่ปากกล่อง วางแสงหลัง body แล้วเลื่อน lid ขึ้นตาม animation เดิม |
| 06 Mystery | opening-scene-mobile.webp | ใช้ mystery-coupon.webp, coupon-back.webp และ bow-red.webp ตาม logic พลิกคูปองเดิม |
| 07 Reward | festive-background-mobile.webp | ใช้ coupon-frame.webp เป็นพื้นหลังคูปอง ข้อความรางวัล, Brand ID, เบอร์มือถือ และ CTA ติดต่อ CS เป็น HTML |

Desktop / Tablet: ใช้คู่ไฟล์ที่ไม่มี suffix -mobile (1600 × 2400) ใน stage แนวตั้งแบบ centered portrait. ใช้ background-size: cover, background-position: center bottom; ห้าม stretch. คุมสัดส่วน safe area และทดสอบการครอปทุก breakpoint. ฉากจากต้นฉบับ 2:3 เดียวกันถูกจัด crop เป็น 9:16.

### Key สีไฟล์เดิม (อย่าเปลี่ยนชื่อ)
- gift-red-* = Cognac (ส้มอมน้ำตาล)
- gift-green-* = Dark Walnut (น้ำตาลเข้ม)
- gift-ivory-* = Ivory (ครีม)
- bow-red.webp = Champagne Gold bow
- mystery-coupon / coupon-back มีรูปทรงและขนาดเท่ากัน 1280 × 800
- คูปอง 3 ไฟล์ที่เดิมอ้าง .svg เปลี่ยน path ใน config/theme.christmas.json เป็น .webp

### Layout และ Typography
- ใช้ center alignment กับหัวข้อและ CTA, กรอกข้อมูลและข้อกำหนด align ซ้าย
- Landing: CHRIS​TMAS REWARDS ตัวเล็ก, SECRET SANTA serif สีเขียวเข้ม (#203B27) สองบรรทัด, Thai font Kanit, คำโปรยเข้มและ cognac
- Primary buttons: cognac (#984A1B) ขอบทอง (#D5AA64) ไม่ใช้พื้นหลังน้ำตาลเข้มทั้งหน้า
- ชื่อแคมเปญ, รางวัล, โทรศัพท์, วันที่, เงื่อนไข เป็น live HTML; รูป production ไม่มีตัวหนังสือ
- บริเวณต้นไม้และกล่อง integrated ให้อยู่ในย่าน 34–85% โดยประมาณของจอ; preview ใช้ 390×844, ปรับ responsive ตามความสูงจริง
- อย่าใส่ animation แบบลอยขึ้นลงบนกล่องที่ตั้งพื้น ให้ใช้ focus/hover outline หรือ slight scale กับ contact shadow แทน
- กล่อง, คูปอง และโบว์ใช้ชุด Asset 3 สีเดิมที่ตรงกับสีที่ยืนยันแล้วเพื่อรักษามุมกล้องและความต่อเนื่องของ Animation ส่วนฉาก, ต้นไม้, พื้นหิมะและ garland ทำใหม่สำหรับ A4
- garland.webp และ snow-floor.webp ยังคงส่งให้ครบ spec เดิม แต่ไม่จำเป็นสำหรับหน้า integrated ตาม Mockup A4
- snow-contact.webp เป็นทางเลือก หากซ้อนให้ใช้น้อยเฉพาะแนวพื้นและทดสอบสีในแต่ละ breakpoint

### ตรวจรับ
ตรวจไฟล์ WebP ทั้ง 26 ไฟล์ด้วยการเปิดอ่าน ตรวจ pixel dimensions / alpha ตาม manifest และดูตัวอย่างภาพประกอบจาก Asset จริงแล้ว. ภาพ preview เป็นการประกอบภาพเพื่อเช็กตำแหน่ง ไม่ใช่ screenshot หน้า production. ยังไม่ได้ทดสอบโค้ดเว็บจริงหรือ live backend; Dev ต้องตรวจ responsive/interaction/animation/claim flow บนอุปกรณ์จริง โดยเฉพาะตำแหน่งปากกล่องกับฝา, ปุ่มเลือกและการ flip คูปอง. ชื่อรางวัลและจำนวนสิทธิ์ใน preview เป็นตัวอย่างเท่านั้น. Final assets สร้าง/แก้ด้วย ImageGen และ resample/crop ไปยัง canvas ขนาดตรงสเปก; ไม่ใช่รายละเอียดต้นฉบับ native ทุกขนาด.
