import { createHash, randomBytes } from 'node:crypto';
import { cfg } from '../config.js';
import { json } from '../http.js';
import { kvGet, kvSet } from '../db.js';

const redirect = (p) => `http://localhost:${cfg.port}/oauth/${p}/callback`;
const providers = {
  youtube: {
    ready: () => cfg.youtube.clientId && cfg.youtube.clientSecret,
    authorize: (state) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: cfg.youtube.clientId, redirect_uri: redirect('youtube'), response_type: 'code', state,
      scope: 'https://www.googleapis.com/auth/youtube.upload', access_type: 'offline', prompt: 'consent',
    })}`,
    tokenUrl: 'https://oauth2.googleapis.com/token',
    client: () => ({ client_id: cfg.youtube.clientId, client_secret: cfg.youtube.clientSecret }),
  },
  tiktok: {
    ready: () => cfg.tiktok.clientKey && cfg.tiktok.clientSecret,
    // แอปแบบ Desktop ของ TikTok ใช้ PKCE โดย challenge เป็น hex ของ SHA-256
    authorize: (state, verifier) => `https://www.tiktok.com/v2/auth/authorize/?${new URLSearchParams({
      client_key: cfg.tiktok.clientKey, redirect_uri: redirect('tiktok'), response_type: 'code', state,
      scope: cfg.tiktok.mode === 'direct' ? 'user.info.basic,video.publish' : 'user.info.basic,video.upload',
      code_challenge: createHash('sha256').update(verifier).digest('hex'), code_challenge_method: 'S256',
    })}`,
    tokenUrl: `${cfg.tiktok.base}/oauth/token/`,
    client: () => ({ client_key: cfg.tiktok.clientKey, client_secret: cfg.tiktok.clientSecret }),
  },
};

const pending = new Map();

export const ready = (p) => Boolean(providers[p].ready());
export const connected = (p) => Boolean(kvGet(`oauth_${p}`));

export function begin(p) {
  if (!Object.hasOwn(providers, p) || !ready(p)) throw new Error(`ยังไม่ได้ใส่ client id/secret ของ ${p} ใน .env`);
  const state = randomBytes(24).toString('hex'), verifier = randomBytes(32).toString('hex');
  pending.set(state, { p, verifier, at: Date.now() });
  return providers[p].authorize(state, verifier);
}

async function token(p, params) {
  const r = await json(`${p} token`, providers[p].tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...providers[p].client(), ...params }),
  });
  if (!r.access_token) throw new Error(`${p}: ${r.error_description || r.error || 'ไม่ได้รับ token'}`);
  const old = kvGet(`oauth_${p}`, {});
  kvSet(`oauth_${p}`, { access: r.access_token, refresh: r.refresh_token || old.refresh, expiresAt: Date.now() + Number(r.expires_in) * 1000 });
  return r.access_token;
}

export async function finish(p, query) {
  const state = query.get('state');
  const s = pending.get(state);
  pending.delete(state);
  if (!s || s.p !== p || Date.now() - s.at > 10 * 60_000) throw new Error('การเชื่อมต่อหมดเวลา กรุณาเริ่มใหม่');
  if (query.get('error')) throw new Error(`ผู้ให้บริการปฏิเสธ: ${query.get('error')}`);
  await token(p, { grant_type: 'authorization_code', code: query.get('code') || '', redirect_uri: redirect(p), ...(p === 'tiktok' ? { code_verifier: s.verifier } : {}) });
}

export async function accessToken(p) {
  const t = kvGet(`oauth_${p}`);
  if (!t) throw new Error(`ยังไม่ได้เชื่อมบัญชี ${p}`);
  if (Date.now() < t.expiresAt - 5 * 60_000) return t.access;
  if (!t.refresh) throw new Error(`การเชื่อมต่อ ${p} หมดอายุ กรุณาเชื่อมใหม่`);
  return token(p, { grant_type: 'refresh_token', refresh_token: t.refresh });
}
