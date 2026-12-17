// Error codes are part of the API contract. Messages are safe for end users (Thai for customer surface).
export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string, public details?: unknown) {
    super(message ?? code);
  }
}

export const PUBLIC_MESSAGES: Record<string, string> = {
  COMING_SOON: 'กิจกรรมกำลังจะเริ่ม',
  ENDED: 'กิจกรรมสิ้นสุดแล้ว',
  MAINTENANCE: 'ระบบกำลังปรับปรุง',
  CAMPAIGN_NOT_ACTIVE: 'ขณะนี้กิจกรรมยังไม่เปิดให้ร่วมสนุก',
  INVALID_VERIFICATION: 'ไม่สามารถยืนยันสิทธิ์ได้ กรุณาตรวจสอบข้อมูลและลองใหม่',
  RATE_LIMITED: 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่',
  NO_CHANCES: 'คุณใช้สิทธิ์ครบแล้ว ดูผลรางวัลเดิมได้',
  POOL_UNAVAILABLE: 'ขณะนี้ไม่สามารถเปิดกล่องได้ สิทธิ์ของคุณยังคงอยู่',
  NETWORK: 'การเชื่อมต่อขัดข้อง กรุณาตรวจสอบผลอีกครั้ง',
  TERMS_REQUIRED: 'กรุณาอ่านและยอมรับเงื่อนไข',
  TERMS_VERSION_MISMATCH: 'เงื่อนไขมีการปรับปรุง กรุณาอ่านและยอมรับฉบับล่าสุด',
  SESSION_EXPIRED: 'เซสชันหมดอายุ กรุณายืนยันสิทธิ์อีกครั้ง',
  NOT_FOUND: 'ไม่พบข้อมูล',
  INTENT_STALE: 'รายการนี้ไม่สามารถใช้ได้แล้ว กรุณาตรวจสอบผลอีกครั้ง',
  IDEMPOTENCY_KEY_REUSED: 'คำขอซ้ำไม่ถูกต้อง กรุณาตรวจสอบผลอีกครั้ง',
  RESULT_PENDING: 'กรุณาดูผลรางวัลล่าสุดก่อนเปิดกล่องถัดไป',
  REVEAL_REQUIRED: 'กรุณาแตะคูปองเพื่อเปิดดูรางวัลก่อน',
  FORBIDDEN: 'ไม่ได้รับอนุญาต',
  VALIDATION: 'ข้อมูลไม่ถูกต้อง',
  INTERNAL: 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง',
};

export const fail = (status: number, code: string, details?: unknown): ApiError =>
  new ApiError(status, code, PUBLIC_MESSAGES[code] ?? code, details);
