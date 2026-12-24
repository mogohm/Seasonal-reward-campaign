// Thai display text for the back office. Codes (statuses, roles, audit actions, error codes) stay
// unchanged in the API and the database; only what staff read on screen is translated here.

export const STATUS_TH: Record<string, string> = {
  ACTIVE: 'เปิดใช้งาน', DRAFT: 'ฉบับร่าง', PAUSED: 'หยุดชั่วคราว', MAINTENANCE: 'ปิดปรับปรุง', ENDED: 'สิ้นสุดแล้ว',
  PENDING: 'รอดำเนินการ', CLAIMED: 'รับสิทธิ์แล้ว', DELIVERED: 'ส่งมอบแล้ว', CANCELLED: 'ยกเลิก', NOT_APPLICABLE: 'ไม่มีรางวัลให้รับ',
  ELIGIBLE: 'มีสิทธิ์', BLOCKED: 'ระงับ',
  PREVIEW: 'รอตรวจสอบ', COMMITTED: 'ยืนยันแล้ว', IMPORTED: 'นำเข้าแล้ว', EXPIRED: 'หมดอายุ', REJECTED: 'ถูกปฏิเสธ',
  NEW: 'รายการใหม่', UNCHANGED: 'ไม่เปลี่ยนแปลง', DUPLICATE: 'ซ้ำ', INVALID: 'ไม่ถูกต้อง', CONFLICT: 'ข้อมูลขัดแย้ง',
};
export const statusTh = (s: string): string => STATUS_TH[s] ?? s;

export const ROLE_TH: Record<string, string> = {
  OWNER: 'เจ้าของแคมเปญ', OPERATION: 'ฝ่ายปฏิบัติการ', CS: 'ฝ่ายบริการลูกค้า', AUDITOR: 'ผู้ตรวจสอบ', EXPORTER: 'สิทธิ์ส่งออกข้อมูล',
};

/** Server messages are English (part of the API contract). Exact message first, then error code. */
const MESSAGE_TH: Record<string, string> = {
  'Upload is too large.': 'ไฟล์ที่อัปโหลดมีขนาดใหญ่เกินไป',
  'Expected multipart form data.': 'รูปแบบการอัปโหลดไม่ถูกต้อง',
  'Invalid mapping.': 'การจับคู่คอลัมน์ไม่ถูกต้อง',
  'This record changed (for example the customer just used a chance). Reload and try again.': 'ข้อมูลนี้มีการเปลี่ยนแปลง (เช่น ลูกค้าเพิ่งใช้สิทธิ์) กรุณาโหลดใหม่แล้วลองอีกครั้ง',
  'Too many attempts. Try again later.': 'พยายามเข้าสู่ระบบหลายครั้งเกินไป กรุณาลองใหม่ภายหลัง',
  'Invalid credentials.': 'บัญชีหรือรหัสผ่านไม่ถูกต้อง',
  'Sign in required.': 'กรุณาเข้าสู่ระบบ',
  'You do not have permission for this action.': 'คุณไม่มีสิทธิ์ทำรายการนี้',
  'A password is required for a new admin.': 'ต้องกำหนดรหัสผ่านสำหรับผู้ดูแลรายใหม่',
  'You cannot remove your own OWNER grant.': 'ไม่สามารถถอนสิทธิ์ OWNER ของตัวเองได้',
  'Only an owner can cancel a claim.': 'เฉพาะเจ้าของแคมเปญเท่านั้นที่ยกเลิกการรับสิทธิ์ได้',
  'This claim was updated by someone else. Reload before acting.': 'รายการนี้ถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่ก่อนทำรายการ',
  'Payload too large': 'ข้อมูลที่ส่งมีขนาดใหญ่เกินไป',
  'Select at least one file.': 'กรุณาเลือกไฟล์อย่างน้อย 1 ไฟล์',
  'The same file was selected twice.': 'เลือกไฟล์เดียวกันซ้ำ',
  'This preview has expired. Upload the files again.': 'ผลตรวจสอบนี้หมดอายุแล้ว กรุณาอัปโหลดไฟล์ใหม่',
  'The preview changed. Review it again before confirming.': 'ผลตรวจสอบมีการเปลี่ยนแปลง กรุณาตรวจอีกครั้งก่อนยืนยัน',
  'Invalid date.': 'วันที่ไม่ถูกต้อง',
  'Image path is not in the asset allowlist.': 'ตำแหน่งรูปภาพไม่อยู่ในรายการที่อนุญาต',
  'This reward was changed by someone else. Reload and try again.': 'รางวัลนี้ถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่แล้วลองอีกครั้ง',
  'Invalid configuration.': 'การตั้งค่าไม่ถูกต้อง',
  'Settings were changed by someone else. Reload and try again.': 'การตั้งค่าถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่แล้วลองอีกครั้ง',
  'Only an owner can change a published campaign or its status.': 'เฉพาะเจ้าของแคมเปญเท่านั้นที่แก้ไขแคมเปญที่เผยแพร่แล้วหรือเปลี่ยนสถานะได้',
  'Unknown theme.': 'ไม่พบธีมนี้',
  'Terms version is not published.': 'เงื่อนไขเวอร์ชันนี้ยังไม่ได้เผยแพร่',
  'End must be after start.': 'วันสิ้นสุดต้องอยู่หลังวันเริ่ม',
  'No-reward mode needs an explicit positive no-reward weight.': 'โหมดที่มีผล “ไม่ได้รางวัล” ต้องกำหนดน้ำหนักของผลไม่ได้รางวัลเป็นจำนวนเต็มบวก',
  'Activation refused: required approved settings are missing.': 'ไม่สามารถเปิดใช้งานได้: การตั้งค่าที่ต้องได้รับอนุมัติยังไม่ครบ',
  'This terms version already exists and cannot be modified. Publish a new version.': 'มีเงื่อนไขเวอร์ชันนี้อยู่แล้วและแก้ไขไม่ได้ กรุณาเผยแพร่เป็นเวอร์ชันใหม่',
  'Only a platform admin can create campaigns.': 'เฉพาะผู้ดูแลระบบเท่านั้นที่สร้างแคมเปญได้',
  'Slug already in use.': 'ชื่อลิงก์ (slug) นี้ถูกใช้แล้ว',
};
const CODE_TH: Record<string, string> = {
  FILE_TOO_LARGE: 'ไฟล์มีขนาดใหญ่เกินกำหนด',
  TOO_MANY_FILES: 'จำนวนไฟล์ต่อครั้งเกินกำหนด',
  TOO_MANY_ROWS: 'จำนวนแถวในการนำเข้าครั้งนี้เกินกำหนด',
  INVALID_MOBILE: 'เบอร์มือถือไม่ถูกต้อง (ต้องเป็นเบอร์มือถือไทย 10 หลัก)',
  INVALID_BRAND_ID: 'ID ไม่ถูกต้อง',
  ID_REQUIRED: 'แคมเปญนี้ต้องระบุ ID ของสมาชิกทุกราย',
  CHANCES_REQUIRED: 'ต้องระบุจำนวนสิทธิ์อย่างน้อย 1',
  ALREADY_MEMBER: 'สมาชิกรายนี้อยู่ในแคมเปญแล้ว',
  PHONE_ALREADY_MEMBER: 'เบอร์นี้เป็นสมาชิกของแคมเปญอยู่แล้ว',
  PHONE_MISMATCH_EXISTING: 'ID นี้ลงทะเบียนไว้กับเบอร์อื่นแล้ว',
  SAME_MOBILE_MULTIPLE_IDS: 'เบอร์นี้ลงทะเบียนไว้กับ ID อื่นแล้ว',
  ID_UNCHANGED: 'ID นี้เป็น ID ปัจจุบันของสมาชิกอยู่แล้ว',
  ID_IN_USE: 'ID นี้เป็นของสมาชิกรายอื่นอยู่แล้ว',
  MEMBER_IN_OTHER_CAMPAIGN: 'สมาชิกรายนี้อยู่ในแคมเปญอื่นด้วย จึงแก้ ID จากหน้านี้ไม่ได้',
  BELOW_USED: 'จำนวนสิทธิ์รวมต้องไม่น้อยกว่าจำนวนที่ลูกค้าใช้ไปแล้ว',
  STOCK_BELOW_ISSUED: 'จำนวนสต็อกรวมต้องไม่น้อยกว่าจำนวนที่แจกไปแล้ว',
  INVALID_TRANSITION: 'ไม่สามารถเปลี่ยนสถานะตามที่เลือกได้',
  VERSION_CONFLICT: 'ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่แล้วลองอีกครั้ง',
  RATE_LIMITED: 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่',
  NETWORK: 'การเชื่อมต่อขัดข้อง กรุณาลองใหม่',
  INTERNAL: 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง',
};
/** Short Thai label for the audit actions people read most. Unknown actions fall back to the code. */
const ACTION_TH: Record<string, string> = {
  DRAW_COMMITTED: 'ลูกค้าเปิดของขวัญ', CLAIM_STATUS_CHANGED: 'เปลี่ยนสถานะการรับสิทธิ์', ELIGIBILITY_ADJUSTED: 'ปรับสิทธิ์ลูกค้า', MEMBER_ADDED: 'เพิ่มสมาชิกทีละราย', MEMBER_ID_CHANGED: 'แก้ไข ID สมาชิก',
  CUSTOMER_PII_VIEWED: 'เปิดดูข้อมูลลูกค้า', WINNER_PII_VIEWED: 'เปิดดูข้อมูลผู้ได้รับรางวัล', CUSTOMER_SEARCH: 'ค้นหาลูกค้า', IMPORT_PREVIEWED: 'ตรวจไฟล์นำเข้า', IMPORT_COMMITTED: 'ยืนยันการนำเข้า',
  REWARD_CREATED: 'เพิ่มรางวัล', REWARD_UPDATED: 'แก้ไขรางวัล', SETTINGS_UPDATED: 'แก้ไขการตั้งค่า', CAMPAIGN_ACTIVATED: 'เปิดใช้งานแคมเปญ', CAMPAIGN_STATUS_CHANGED: 'เปลี่ยนสถานะแคมเปญ',
  TERMS_PUBLISHED: 'เผยแพร่เงื่อนไข', WINNERS_EXPORTED: 'ส่งออกรายชื่อ', SHEET_SYNC_RUN: 'ส่งข้อมูลเข้าชีต', ADMIN_LOGIN: 'เข้าสู่ระบบหลังบ้าน', ACCESS_DENIED: 'ถูกปฏิเสธสิทธิ์',
};
export const actionTh = (a: string): string => ACTION_TH[a] ?? a;

export function errorTh(code: string | undefined, message: string | undefined): string {
  return (message && MESSAGE_TH[message]) || (code && CODE_TH[code]) || message || 'ทำรายการไม่สำเร็จ';
}

/** Readiness items arrive from the server with a stable key; the label is translated here. */
const READINESS_TH: Record<string, string> = {
  title: 'ชื่อแคมเปญ', theme: 'ธีมที่ลงทะเบียนแล้ว', startAt: 'วันและเวลาเริ่ม', endAtExclusive: 'วันและเวลาสิ้นสุด (ไม่รวมเวลานั้น)',
  timezone: 'เขตเวลา Asia/Bangkok', brandLogo: 'โลโก้แบรนด์ที่อนุมัติแล้ว', copy: 'ข้อความหน้าแรกที่อนุมัติแล้ว',
  defaultChances: 'จำนวนสิทธิ์ต่อคน (D01)', rewardMode: 'รูปแบบการแจกรางวัล (D02)', redistribution: 'นโยบายกระจายโอกาสใหม่ (D04)',
  rewardConfig: 'การตั้งค่ารางวัลที่อนุมัติแล้ว และมีรางวัลที่สุ่มได้อย่างน้อย 1 รายการ (D03)',
  termsVersion: 'เงื่อนไขเวอร์ชันที่เผยแพร่แล้ว', privacyNotice: 'ประกาศความเป็นส่วนตัว', csUrl: 'ลิงก์ CS อย่างเป็นทางการ (D08)',
  claimPolicy: 'นโยบายการรับรางวัล / SOP', importPolicy: 'นโยบายการนำเข้าและข้อมูลซ้ำ (D05/D06)',
  securityPolicy: 'ข้อตัดสินใจด้านความปลอดภัย รวมระดับการยืนยันตัวตน (D09)', peakConcurrency: 'จำนวนผู้ใช้พร้อมกันสูงสุดที่อนุมัติ',
  retentionPolicy: 'นโยบายการเก็บรักษาข้อมูล', uatApproval: 'การลงนามรับรอง UAT', approvalEvidence: 'หลักฐานการอนุมัติเปิดตัว',
  noMockValues: 'ไม่มีค่าจำลอง (MOCK)',
};
const DETAIL_TH: Record<string, string> = {
  'placeholder logo — not allowed in production': 'โลโก้ตัวอย่าง — ไม่อนุญาตบน production',
  'campaign is flagged as MOCK configuration': 'แคมเปญนี้ถูกระบุว่าใช้ค่าจำลอง (MOCK)',
  'MOCK configuration — tolerated only outside production': 'ค่าจำลอง (MOCK) — ยอมให้ใช้ได้เฉพาะนอก production',
};
export function readinessTh(key: string, label: string): string {
  if (key.startsWith('decision.')) return `ข้อตัดสินใจ ${key.slice(9)} ได้รับการลงนามแล้ว`;
  return READINESS_TH[key] ?? label;
}
export const detailTh = (d: string): string => DETAIL_TH[d] ?? d;
