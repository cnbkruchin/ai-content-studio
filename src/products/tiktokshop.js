import { createHmac } from 'node:crypto';
import { cfg } from '../config.js';
import { json } from '../http.js';
import { kvGet, kvSet } from '../db.js';

const PATH = '/affiliate_creator/202405/open_collaborations/products/search';

export const configured = () => Boolean(cfg.tts.appKey && cfg.tts.appSecret && (cfg.tts.accessToken || kvGet('tts_token')));

export function sign(secret, path, query, body) {
  const pairs = Object.keys(query).filter((k) => k !== 'sign' && k !== 'access_token').sort().map((k) => k + query[k]).join('');
  return createHmac('sha256', secret).update(secret + path + pairs + body + secret).digest('hex');
}

async function accessToken() {
  // ผูกกับ token ใน .env: ถ้าผู้ใช้ใส่ token ชุดใหม่ ให้ใช้ชุดใหม่แทนที่บันทึกไว้
  let t = kvGet('tts_token');
  if (!t || t.seed !== cfg.tts.accessToken) t = { seed: cfg.tts.accessToken, access: cfg.tts.accessToken, refresh: cfg.tts.refreshToken, expiresAt: Infinity };
  if (Date.now() < (t.expiresAt ?? Infinity) - 3600_000) return t.access;
  return refresh(t);
}

async function refresh(t) {
  if (!t.refresh) throw new Error('TikTok Shop: token หมดอายุ ใส่ TTS_ACCESS_TOKEN ใหม่');
  const q = new URLSearchParams({ app_key: cfg.tts.appKey, app_secret: cfg.tts.appSecret, refresh_token: t.refresh, grant_type: 'refresh_token' });
  const r = await json('TikTok Shop token', `${cfg.tts.authBase}/api/v2/token/refresh?${q}`);
  if (r.code !== 0) throw new Error(`TikTok Shop token: ${r.message}`);
  // access_token_expire_in เป็นเวลา unix ที่หมดอายุ ไม่ใช่จำนวนวินาที
  kvSet('tts_token', { seed: cfg.tts.accessToken, access: r.data.access_token, refresh: r.data.refresh_token, expiresAt: r.data.access_token_expire_in * 1000 });
  return r.data.access_token;
}

export function normalize(p) {
  return {
    id: `tiktok:${p.id}`,
    source: 'tiktok',
    title: p.title,
    price: Number(p.sales_price?.minimum_amount ?? p.original_price?.minimum_amount),
    commissionRate: Number(p.commission?.rate) / 10000, // 3000 = 30%
    sold: Number(p.units_sold) || 0,
    rating: null, // API นี้ไม่มีคะแนนรีวิว
    image: p.main_image_url,
    link: p.detail_link || '',
    shop: p.shop?.name || '',
    details: '',
  };
}

async function page(keyword, sortField, minRate) {
  const body = JSON.stringify({ title_keywords: [keyword], commission_rate_range: { rate_ge: Math.max(100, Math.round(minRate * 10000)) } });
  const call = async (token) => {
    const query = { app_key: cfg.tts.appKey, timestamp: String(Math.floor(Date.now() / 1000)), page_size: '20', sort_field: sortField, sort_order: 'DESC' };
    query.sign = sign(cfg.tts.appSecret, PATH, query, body);
    return json('TikTok Shop', `${cfg.tts.base}${PATH}?${new URLSearchParams(query)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-tts-access-token': token },
      body,
    });
  };
  const r = await call(await accessToken());
  if (r.code !== 0) throw new Error(`TikTok Shop: ${r.message} (code ${r.code})`);
  return r.data?.products ?? [];
}

export async function search(keyword, minRate) {
  const out = new Map();
  for (const sort of ['units_sold', 'commission']) {
    for (const p of await page(keyword, sort, minRate)) if (p.has_inventory !== false) out.set(p.id, normalize(p));
  }
  return [...out.values()];
}
