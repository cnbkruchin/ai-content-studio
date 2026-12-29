/** fetch ที่มี timeout และแปลงข้อผิดพลาดให้อ่านรู้เรื่อง โดยไม่ใส่ URL (อาจมี token) ลงในข้อความ */
export async function request(label, url, init = {}, timeoutMs = 60_000) {
  let res;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new Error(`${label}: เชื่อมต่อไม่ได้ (${e.cause?.code || e.name})`);
  }
  return res;
}

export async function json(label, url, init, timeoutMs) {
  const res = await request(label, url, init, timeoutMs);
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { throw new Error(`${label}: HTTP ${res.status} ตอบกลับไม่ใช่ JSON`); }
  if (!res.ok) {
    const e = body.error;
    const msg = e?.message || body.error_description || body.message || (typeof e === 'string' ? e : '') || 'ไม่ทราบสาเหตุ';
    throw new Error(`${label}: HTTP ${res.status} ${msg}`);
  }
  return body;
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
