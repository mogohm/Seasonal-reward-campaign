// Customer-facing Thai strings (proposed copy from docs/01-requirements.md; final wording pending D07/D10).
export const MSG: Record<string, string> = {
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
  NO_REWARD: 'ครั้งนี้ไม่ได้รับคูปอง',
  NETWORK_REVEAL: 'การเชื่อมต่อขัดข้อง คูปองของคุณยังอยู่ กรุณาแตะคูปองอีกครั้ง',
  REVEAL_REQUIRED: 'กรุณาแตะคูปองเพื่อเปิดดูรางวัลก่อน',
  INTERNAL: 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง',
};

/** Stable pick from a list: the same reference always shows the same line, so a refresh never changes the message. */
export function pickStable(list: readonly string[] | null | undefined, seed: string): string | null {
  const items = (list ?? []).filter((x) => x.trim() !== '');
  if (items.length === 0) return null;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return items[(h >>> 0) % items.length]!;
}

export const msg = (code: string, fallback?: string): string => MSG[code] ?? fallback ?? MSG.INTERNAL!;

/** Campaign period in Asia/Bangkok with Buddhist-era year, e.g. "15 – 31 ธ.ค. 2569". End is exclusive in storage. */
export function formatPeriod(startIso: string | null, endExclusiveIso: string | null, timeZone = 'Asia/Bangkok'): string | null {
  if (!startIso || !endExclusiveIso) return null;
  const start = new Date(startIso);
  const lastDay = new Date(new Date(endExclusiveIso).getTime() - 1);
  const parts = (d: Date) => {
    const p = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', { timeZone, day: 'numeric', month: 'short', year: 'numeric' }).formatToParts(d);
    const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
    return { d: get('day'), m: get('month'), y: get('year') };
  };
  const a = parts(start), b = parts(lastDay);
  if (a.y === b.y && a.m === b.m) return `${a.d} – ${b.d} ${b.m} ${b.y}`;
  if (a.y === b.y) return `${a.d} ${a.m} – ${b.d} ${b.m} ${b.y}`;
  return `${a.d} ${a.m} ${a.y} – ${b.d} ${b.m} ${b.y}`;
}

export function formatDateTime(iso: string, timeZone = 'Asia/Bangkok'): string {
  return new Intl.DateTimeFormat('th-TH-u-ca-buddhist', { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}
