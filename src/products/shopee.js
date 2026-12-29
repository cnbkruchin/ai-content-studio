import { createHash } from 'node:crypto';
import { cfg } from '../config.js';
import { json } from '../http.js';

export const configured = () => Boolean(cfg.shopee.appId && cfg.shopee.secret);

export function authHeader(appId, secret, payload, timestamp) {
  const sig = createHash('sha256').update(appId + timestamp + payload + secret).digest('hex');
  return `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${sig}`;
}

const SOLD = 2;
const COMMISSION = 5;

const buildQuery = (keyword, sortType, limit) => `{
  productOfferV2(keyword: ${JSON.stringify(keyword)}, sortType: ${sortType}, page: 1, limit: ${limit}) {
    nodes { itemId productName priceMin sales commissionRate ratingStar imageUrl shopName productLink offerLink }
  }
}`;

export function normalize(n) {
  return {
    id: `shopee:${n.itemId}`,
    source: 'shopee',
    title: n.productName,
    price: Number(n.priceMin),
    commissionRate: Number(n.commissionRate), // "0.12" = 12%
    sold: Number(n.sales) || 0,
    rating: Number(n.ratingStar) || null,
    image: n.imageUrl,
    link: n.offerLink || n.productLink,
    shop: n.shopName || '',
    details: '',
  };
}

export async function search(keyword, limit = 50) {
  const out = new Map();
  for (const sort of [SOLD, COMMISSION]) {
    const payload = JSON.stringify({ query: buildQuery(keyword, sort, limit) });
    const ts = Math.floor(Date.now() / 1000);
    const body = await json('Shopee', cfg.shopee.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader(cfg.shopee.appId, cfg.shopee.secret, payload, ts) },
      body: payload,
    });
    if (body.errors?.length) throw new Error(`Shopee: ${body.errors[0].message}`);
    for (const n of body.data?.productOfferV2?.nodes ?? []) out.set(n.itemId, normalize(n));
  }
  return [...out.values()];
}
