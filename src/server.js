import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { cfg, ROOT, DATA, ASSETS } from './config.js';
import { all, get, run, settings, saveSettings, kvGet } from './db.js';
import { STYLES } from './styles.js';
import { aiConfigured } from './script.js';
import * as fal from './video/fal.js';
import { toPng } from './video/media.js';
import { jobDir } from './video/index.js';
import * as shopee from './products/shopee.js';
import * as tiktokshop from './products/tiktokshop.js';
import { discover, saveProducts, rescreen } from './products/index.js';
import { productsFromCsv } from './products/csv.js';
import { statuses } from './publish/index.js';
import * as oauth from './publish/oauth.js';
import * as pipe from './pipeline.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.ttf': 'font/ttf', '.png': 'image/png', '.mp4': 'video/mp4' };
const CHAR_DIR = path.join(DATA, 'characters');
fs.mkdirSync(CHAR_DIR, { recursive: true });

async function body(req, limit = 15 << 20) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new Error('ต้องส่งเป็น JSON');
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > limit) throw new Error('ข้อมูลใหญ่เกินกำหนด');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function sendFile(req, res, file, extra = {}) {
  let st;
  try { st = fs.statSync(file); } catch { res.writeHead(404).end(); return; }
  const h = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', ...extra };
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  const from = m ? Number(m[1]) : 0;
  const to = m && m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
  if (from > to) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end(); return; }
  if (m) h['Content-Range'] = `bytes ${from}-${to}/${st.size}`;
  res.writeHead(m ? 206 : 200, { ...h, 'Content-Length': to - from + 1 });
  fs.createReadStream(file, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
}

function state() {
  const pubs = Object.groupBy(all('SELECT * FROM publications'), (p) => p.job_id);
  return {
    settings: settings(),
    styles: Object.entries(STYLES).map(([id, s]) => ({ id, name: s.name })),
    voices: fal.VOICES,
    connections: { claude: aiConfigured(), fal: fal.configured(), shopee: shopee.configured(), tiktokshop: tiktokshop.configured(), ...statuses() },
    tiktokMode: cfg.tiktok.mode,
    lastAuto: kvGet('last_auto'),
    products: all('SELECT * FROM products ORDER BY blocked IS NOT NULL, score DESC LIMIT 200'),
    characters: all('SELECT * FROM characters ORDER BY id'),
    jobs: all(`SELECT j.*, p.title AS product, p.source AS source, c.name AS character FROM jobs j JOIN products p ON p.id = j.product_id
      LEFT JOIN characters c ON c.id = j.character_id ORDER BY j.id DESC LIMIT 100`).map((j) => ({
      ...j, script: j.script ? JSON.parse(j.script) : null, progress: pipe.progress.get(j.id) || null, publications: pubs[j.id] || [],
      captions: j.script ? { tiktok: pipe.captionFor({ ...j, script: JSON.parse(j.script) }, 'tiktok'), other: pipe.captionFor({ ...j, script: JSON.parse(j.script) }, 'other') } : null,
    })),
  };
}

async function addCharacter(b) {
  const name = String(b.name || '').trim().slice(0, 40), description = String(b.description || '').trim().slice(0, 400);
  if (!name) throw new Error('ใส่ชื่อตัวละคร');
  if (!fal.VOICES.includes(b.voice)) throw new Error('เลือกเสียงพากย์');
  const image = `${randomUUID()}.png`, out = path.join(CHAR_DIR, image);
  let note = '';
  if (b.origin === 'ai') {
    if (!fal.configured()) throw new Error('ต้องใส่ FAL_KEY ก่อนจึงจะสร้างหน้าตัวละครด้วย AI ได้');
    if (!description) throw new Error('บรรยายลักษณะตัวละคร');
    await fal.createCharacter({ out, description });
  } else if (b.origin === 'consented') {
    note = String(b.consentNote || '').trim().slice(0, 300);
    if (b.consent !== true || !note) throw new Error('รูปคนจริงต้องมีความยินยอม: ติ๊กยืนยันและระบุว่าเป็นใคร ยินยอมเมื่อไร');
    const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(b.image || '');
    if (!m) throw new Error('แนบรูป PNG, JPG หรือ WebP');
    const raw = `${out}.raw`;
    await fsp.writeFile(raw, Buffer.from(m[2], 'base64'));
    try { await toPng(raw, out); } finally { await fsp.rm(raw, { force: true }); }
  } else throw new Error('เลือกที่มาของตัวละคร');
  run('INSERT INTO characters (name, description, image, voice, origin, consent_note, created_at) VALUES (?,?,?,?,?,?,?)', name, description, image, b.voice, b.origin, note, Date.now());
}

const id = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new Error('รหัสไม่ถูกต้อง'); return n; };

const actions = {
  discover: () => discover(),
  import: (b) => { const l = productsFromCsv(String(b.csv || '')); saveProducts(l); return { found: l.length }; },
  settings: (b) => { const s = saveSettings(b); rescreen(); return s; },
  character: (b) => addCharacter(b),
  'character/delete': async (b) => {
    const c = get('SELECT * FROM characters WHERE id = ?', id(b.id));
    if (!c) return;
    if (get("SELECT 1 FROM jobs WHERE character_id = ? AND status IN ('script_queued','scripting','render_queued','rendering')", c.id)) throw new Error('ตัวละครนี้กำลังใช้ในงานที่ทำอยู่');
    run('DELETE FROM characters WHERE id = ?', c.id);
    await fsp.rm(path.join(CHAR_DIR, c.image), { force: true });
  },
  job: (b) => ({ id: pipe.createJob({ productId: String(b.productId), style: String(b.style), characterId: b.characterId ? id(b.characterId) : null, auto: false }) }),
  'job/auto': () => pipe.autoCreate(),
  'job/script': (b) => pipe.editScript(id(b.id), b.script),
  'job/render': (b) => pipe.requestRender(id(b.id)),
  'job/retry': (b) => pipe.retry(id(b.id)),
  'job/swap': (b) => ({ id: pipe.swapJob(id(b.id), id(b.characterId)) }),
  'job/publish': (b) => pipe.publishJob(id(b.id), Array.isArray(b.platforms) ? b.platforms.map(String) : []),
};

export async function handle(req, res) {
  // เซิร์ฟเวอร์นี้ไม่มีล็อกอิน จึงรับเฉพาะเครื่องตัวเอง และกันเว็บอื่นยิงคำสั่งเข้ามา
  const host = req.headers.host || '';
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) || (req.headers.origin && req.headers.origin !== `http://${host}`)) { res.writeHead(403).end('Forbidden'); return; }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https: data:; frame-ancestors 'none'");
  const url = new URL(req.url, `http://${host}`);
  const p = url.pathname;
  const send = (code, data) => res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(data ?? { ok: true }));
  try {
    if (req.method === 'POST') {
      const a = p.replace('/api/', '');
      if (!p.startsWith('/api/') || !Object.hasOwn(actions, a)) return send(404, { error: 'ไม่พบคำสั่ง' });
      return send(200, await actions[a](await body(req)));
    }
    if (req.method !== 'GET') return res.writeHead(405).end();
    if (p === '/api/state') return send(200, state());
    let m;
    if ((m = /^\/oauth\/(youtube|tiktok)\/(start|callback)$/.exec(p))) {
      if (m[2] === 'start') return res.writeHead(302, { Location: oauth.begin(m[1]) }).end();
      await oauth.finish(m[1], url.searchParams);
      return res.writeHead(302, { Location: '/#settings' }).end();
    }
    if ((m = /^\/media\/job\/(\d+)$/.exec(p))) return sendFile(req, res, path.join(jobDir(m[1]), 'final.mp4'), url.searchParams.has('download') ? { 'Content-Disposition': `attachment; filename="clip-${m[1]}.mp4"` } : {});
    if ((m = /^\/media\/character\/(\d+)$/.exec(p))) {
      const c = get('SELECT image FROM characters WHERE id = ?', Number(m[1]));
      return c ? sendFile(req, res, path.join(CHAR_DIR, c.image)) : res.writeHead(404).end();
    }
    const file = { '/': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css' }[p];
    if (file) return sendFile(req, res, path.join(ROOT, 'public', file));
    if (p === '/Kanit-Regular.ttf' || p === '/Kanit-SemiBold.ttf') return sendFile(req, res, path.join(ASSETS, p.slice(1)));
    res.writeHead(404).end();
  } catch (e) {
    const msg = e.name === 'ZodError' ? 'ข้อมูลบทไม่ครบหรือผิดรูปแบบ' : e.message;
    if (res.headersSent) res.destroy(); else send(400, { error: msg });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  pipe.start();
  http.createServer(handle).listen(cfg.port, '127.0.0.1', () => console.log(`AI Content Studio: เปิด http://localhost:${cfg.port}`));
}
