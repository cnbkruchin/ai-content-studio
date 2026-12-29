import { all, run, get, settings } from '../db.js';
import * as shopee from './shopee.js';
import * as tiktokshop from './tiktokshop.js';
import { demoProducts } from './demo.js';

/**
 * คะแนน 0–100: ค่าคอมต่อชิ้น (บาท) 45% + ยอดขาย 40% + คะแนนรีวิว 15%
 * ใช้สเกล log เพราะยอดขายและราคาต่างกันเป็นร้อยเท่า
 */
export function score(p) {
  const commission = Math.min(1, Math.log10(1 + p.price * p.commissionRate) / Math.log10(301));
  const sold = Math.min(1, Math.log10(1 + p.sold) / Math.log10(50001));
  const rating = p.rating ? Math.max(0, Math.min(1, (p.rating - 3.5) / 1.5)) : 0.5;
  return Math.round((commission * 0.45 + sold * 0.4 + rating * 0.15) * 1000) / 10;
}

/** เหตุผลที่ไม่เอาสินค้านี้ หรือ null ถ้าผ่าน */
export function rejectReason(p, s) {
  // ตัดคำก่อน เพื่อไม่ให้ "ยา" ไปชนกับ "พัดลมไอเย็นขนาดยาว"
  const words = new Set([...new Intl.Segmenter('th', { granularity: 'word' }).segment(p.title)].map((x) => x.segment));
  const hit = s.blockedWords.find((w) => (w.length <= 3 ? words.has(w) : p.title.includes(w)));
  if (hit) return `มีคำต้องห้าม "${hit}"`;
  if (!(p.price > 0) || !Number.isFinite(p.commissionRate)) return 'ข้อมูลราคาหรือค่าคอมไม่ครบ';
  if (p.price < s.minPrice || p.price > s.maxPrice) return 'ราคานอกช่วงที่ตั้งไว้';
  if (p.commissionRate * 100 < s.minCommissionPct - 1e-9) return 'ค่าคอมต่ำกว่าที่ตั้งไว้';
  if (p.sold < s.minSold) return 'ยอดขายต่ำกว่าที่ตั้งไว้';
  if (p.rating && p.rating < s.minRating) return 'คะแนนรีวิวต่ำกว่าที่ตั้งไว้';
  return null;
}

export function saveProducts(list) {
  const s = settings();
  for (const p of list) {
    run(`INSERT INTO products (id, source, title, price, commission_rate, sold, rating, image, link, shop, details, score, blocked, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET title=excluded.title, price=excluded.price, commission_rate=excluded.commission_rate, sold=excluded.sold,
           rating=excluded.rating, image=excluded.image, link=excluded.link, shop=excluded.shop,
           details=CASE WHEN excluded.details = '' THEN products.details ELSE excluded.details END,
           score=excluded.score, blocked=excluded.blocked, updated_at=excluded.updated_at`,
    p.id, p.source, p.title, p.price || 0, p.commissionRate || 0, p.sold, p.rating, p.image || '', p.link || '', p.shop, p.details,
    score({ ...p, price: p.price || 0, commissionRate: p.commissionRate || 0 }), rejectReason(p, s), Date.now());
  }
}

/** คำนวณผลคัดกรองใหม่หลังเปลี่ยนการตั้งค่า */
export function rescreen() {
  const s = settings();
  for (const r of all('SELECT * FROM products')) {
    run('UPDATE products SET blocked = ? WHERE id = ?', rejectReason({ ...r, commissionRate: r.commission_rate }, s), r.id);
  }
}

/** ค้นทุกแหล่งที่เชื่อมไว้ แหล่งหนึ่งล่มไม่ทำให้แหล่งอื่นหยุด */
export async function discover() {
  const s = settings();
  const errors = [];
  let found = 0;
  const sources = [];
  if (shopee.configured()) sources.push((k) => shopee.search(k));
  if (tiktokshop.configured()) sources.push((k) => tiktokshop.search(k, s.minCommissionPct / 100));
  if (!sources.length) {
    saveProducts(demoProducts);
    return { found: demoProducts.length, errors, demo: true };
  }
  for (const search of sources) {
    for (const k of s.keywords) {
      try {
        const list = await search(k);
        saveProducts(list);
        found += list.length;
      } catch (e) {
        errors.push(e.message);
        break; // คีย์ผิดหรือโดนจำกัด ลองคำอื่นก็ไม่ผ่าน
      }
    }
  }
  return { found, errors, demo: false };
}

/** สินค้าคะแนนสูงสุดที่ผ่านเกณฑ์และยังไม่ได้ทำคลิปในช่วง repeatDays */
export function pickNext() {
  const s = settings();
  const since = Date.now() - s.repeatDays * 86400_000;
  return get(`SELECT * FROM products p WHERE blocked IS NULL AND source <> 'demo' AND link <> ''
    AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.product_id = p.id AND j.created_at > ?)
    ORDER BY score DESC LIMIT 1`, since);
}
