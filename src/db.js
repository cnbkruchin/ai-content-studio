import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA } from './config.js';

fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
const file = path.join(DATA, 'studio.db');
export const db = new DatabaseSync(file);
fs.chmodSync(file, 0o600); // มี token ของบัญชีโซเชียลอยู่ข้างใน

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, title TEXT NOT NULL, price REAL NOT NULL,
  commission_rate REAL NOT NULL, sold INTEGER NOT NULL DEFAULT 0, rating REAL,
  image TEXT, link TEXT, shop TEXT, details TEXT NOT NULL DEFAULT '',
  score REAL NOT NULL DEFAULT 0, blocked TEXT, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS characters (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL, voice TEXT NOT NULL, origin TEXT NOT NULL CHECK (origin IN ('ai','consented')),
  consent_note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id),
  character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL,
  style TEXT NOT NULL, status TEXT NOT NULL, auto INTEGER NOT NULL DEFAULT 0,
  engine TEXT, script TEXT, video TEXT, error TEXT, swap_of INTEGER REFERENCES jobs(id),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS publications (
  job_id INTEGER NOT NULL REFERENCES jobs(id), platform TEXT NOT NULL,
  status TEXT NOT NULL, remote_id TEXT, url TEXT, message TEXT, updated_at INTEGER NOT NULL,
  PRIMARY KEY (job_id, platform)
);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

export const all = (sql, ...a) => db.prepare(sql).all(...a);
export const get = (sql, ...a) => db.prepare(sql).get(...a);
export const run = (sql, ...a) => db.prepare(sql).run(...a);

export function kvGet(key, fallback = null) {
  const row = get('SELECT value FROM kv WHERE key = ?', key);
  return row ? JSON.parse(row.value) : fallback;
}
export function kvSet(key, value) {
  run('INSERT INTO kv VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
}

export const DEFAULT_SETTINGS = {
  autoCreate: false, // สร้างคลิปเองตามเวลา
  autoPublish: false, // โพสต์เองโดยไม่ต้องกดอนุมัติ
  times: ['10:00', '18:00'],
  timezone: 'Asia/Bangkok',
  maxClipsPerDay: 2,
  maxClipsPerMonth: 40,
  repeatDays: 30,
  platforms: ['tiktok', 'facebook', 'youtube'],
  styles: ['ugc', 'problem', 'top3'],
  characterIds: [],
  engine: 'auto', // auto | fal | slideshow
  keywords: ['ของใช้ในบ้าน', 'ครัว', 'จัดระเบียบ'],
  minCommissionPct: 8,
  minSold: 100,
  minRating: 4.5,
  minPrice: 50,
  maxPrice: 2000,
  blockedWords: ['ลดน้ำหนัก', 'อาหารเสริม', 'ยา', 'บุหรี่', 'พอต', 'เหล้า', 'เบียร์', 'ไวน์', 'พนัน', 'หวย', 'อาวุธ', 'มีดพก', 'ครีมขาว'],
};
export const settings = () => ({ ...DEFAULT_SETTINGS, ...kvGet('settings', {}) });

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** ตรวจค่าตั้งค่าที่ส่งมาจากหน้าเว็บ รับเฉพาะช่องที่รู้จักและชนิดถูกต้อง */
export function saveSettings(patch) {
  const next = settings();
  for (const [k, v] of Object.entries(patch)) {
    const d = DEFAULT_SETTINGS[k];
    if (d === undefined) throw new Error(`ไม่รู้จักการตั้งค่า ${k}`);
    if (Array.isArray(d) ? !Array.isArray(v) : typeof v !== typeof d) throw new Error(`ค่า ${k} ไม่ถูกต้อง`);
    if (typeof v === 'number' && (!Number.isFinite(v) || v < 0)) throw new Error(`ค่า ${k} ต้องเป็นตัวเลขตั้งแต่ 0`);
    next[k] = v;
  }
  if (next.times.some((t) => !HHMM.test(t))) throw new Error('เวลาต้องเป็นรูปแบบ HH:MM เช่น 18:00');
  if (!['auto', 'fal', 'slideshow'].includes(next.engine)) throw new Error('engine ไม่ถูกต้อง');
  if (next.platforms.some((p) => !['tiktok', 'facebook', 'youtube'].includes(p))) throw new Error('แพลตฟอร์มไม่ถูกต้อง');
  if (!next.styles.length) throw new Error('เลือกสไตล์อย่างน้อย 1 แบบ');
  new Intl.DateTimeFormat('en', { timeZone: next.timezone }); // โยน error ถ้าเขตเวลาผิด
  kvSet('settings', next);
  return next;
}
