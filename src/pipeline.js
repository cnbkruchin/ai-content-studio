import path from 'node:path';
import { all, get, run, settings, kvGet, kvSet } from './db.js';
import { STYLES } from './styles.js';
import { writeScript, checkScript, buildCaption } from './script.js';
import { renderJob, renderSwap, resolveEngine, jobDir, clearRender } from './video/index.js';
import { publishers } from './publish/index.js';
import { discover, pickNext } from './products/index.js';

/*
 * สถานะงาน: script_queued → scripting → script_ready → render_queued → rendering → ready → done
 * งานอัตโนมัติ (auto = 1) ข้าม script_ready ไปเอง และโพสต์เองเมื่อเปิด autoPublish
 */
export const progress = new Map();
const now = () => Date.now();
const setStatus = (id, status, error = null) => run('UPDATE jobs SET status = ?, error = ?, updated_at = ? WHERE id = ?', status, error, now(), id);

export function getJob(id) {
  const j = get('SELECT * FROM jobs WHERE id = ?', id);
  if (!j) throw new Error('ไม่พบงานนี้');
  return { ...j, script: j.script ? JSON.parse(j.script) : null };
}
const getProduct = (id) => get('SELECT * FROM products WHERE id = ?', id);
const getCharacter = (id) => (id ? get('SELECT * FROM characters WHERE id = ?', id) : null);

function insertJob(o) {
  const r = run('INSERT INTO jobs (product_id, character_id, style, status, auto, script, engine, swap_of, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    o.productId, o.characterId ?? null, o.style, o.status, o.auto ? 1 : 0, o.script ? JSON.stringify(o.script) : null, o.engine ?? null, o.swapOf ?? null, now(), now());
  kick();
  return Number(r.lastInsertRowid);
}

export function createJob({ productId, style, characterId = null, auto = false }) {
  const p = getProduct(productId);
  if (!p) throw new Error('ไม่พบสินค้า');
  if (p.blocked?.startsWith('มีคำต้องห้าม')) throw new Error(`สินค้านี้ถูกกันไว้: ${p.blocked}`);
  if (!Object.hasOwn(STYLES, style)) throw new Error('ไม่รู้จักสไตล์นี้');
  if (characterId && !getCharacter(characterId)) throw new Error('ไม่พบตัวละคร');
  return insertJob({ productId, style, characterId, auto, status: 'script_queued' });
}

export async function editScript(id, script) {
  const j = getJob(id);
  if (!['script_ready', 'ready', 'failed'].includes(j.status)) throw new Error('แก้บทตอนนี้ไม่ได้');
  if (j.swap_of) throw new Error('คลิปที่สลับตัวละครใช้บทเดียวกับต้นฉบับ แก้ที่ต้นฉบับแทน');
  if (get('SELECT 1 FROM publications WHERE job_id = ?', id)) throw new Error('คลิปนี้โพสต์ไปแล้ว แก้บทไม่ได้');
  const next = checkScript({ ...script, by: 'user' }, Boolean(j.character_id));
  await clearRender(id);
  run("UPDATE jobs SET script = ?, video = NULL, engine = NULL, status = 'script_ready', error = NULL, updated_at = ? WHERE id = ?", JSON.stringify(next), now(), id);
}

export function requestRender(id) {
  const j = getJob(id);
  if (j.status !== 'script_ready') throw new Error('งานนี้ยังไม่พร้อมสร้างคลิป');
  setStatus(id, 'render_queued');
  kick();
}

export function retry(id) {
  const j = getJob(id);
  if (j.status !== 'failed') throw new Error('งานนี้ไม่ได้ล้มเหลว');
  setStatus(id, j.script ? 'render_queued' : 'script_queued');
  kick();
}

export function swapJob(id, characterId) {
  const j = getJob(id);
  if (!j.video) throw new Error('ต้องสร้างคลิปต้นฉบับให้เสร็จก่อน');
  if (!getCharacter(characterId)) throw new Error('ไม่พบตัวละคร');
  if (j.character_id === characterId) throw new Error('เลือกตัวละครที่ต่างจากเดิม');
  if (!j.script.scenes.some((s) => s.kind === 'presenter')) throw new Error('คลิปนี้ไม่มีฉากที่มีตัวละคร');
  return insertJob({ productId: j.product_id, style: j.style, characterId, script: j.script, engine: j.engine, swapOf: j.id, status: 'render_queued' });
}

// ---------- คิวงาน: ทำทีละงาน ----------
let working = false;
let wake = null;
function kick() {
  if (wake) return;
  wake = setImmediate(() => { wake = null; work(); });
}

async function work() {
  if (working) return;
  working = true;
  try {
    for (;;) {
      const next = get("SELECT id FROM jobs WHERE status IN ('script_queued','render_queued') ORDER BY id LIMIT 1");
      if (!next) break;
      try { await step(getJob(next.id)); } catch (e) {
        console.error(`งาน #${next.id}:`, e.message);
        setStatus(next.id, 'failed', e.message);
      }
      progress.delete(next.id);
    }
  } finally { working = false; }
}

async function step(j) {
  const product = getProduct(j.product_id), character = getCharacter(j.character_id);
  if (j.status === 'script_queued') {
    setStatus(j.id, 'scripting');
    progress.set(j.id, 'เขียนสคริปต์');
    const recent = all('SELECT script FROM jobs WHERE script IS NOT NULL ORDER BY id DESC LIMIT 8').map((r) => JSON.parse(r.script).scenes[0].voice);
    const script = await writeScript(product, j.style, character, recent);
    run('UPDATE jobs SET script = ? WHERE id = ?', JSON.stringify(script), j.id);
    setStatus(j.id, j.auto ? 'render_queued' : 'script_ready');
    return;
  }
  // จำ engine ไว้กับงาน เพื่อไม่ให้ไฟล์ฉากของสอง engine ปนกันเมื่อทำต่อ
  const engine = j.engine || resolveEngine(settings().engine);
  run('UPDATE jobs SET engine = ? WHERE id = ?', engine, j.id);
  setStatus(j.id, 'rendering');
  const args = { id: j.id, script: j.script, product, character, style: j.style, engine, onProgress: (m) => progress.set(j.id, m) };
  if (j.swap_of && !character) throw new Error('ตัวละครถูกลบไปแล้ว');
  const video = j.swap_of ? await renderSwap({ ...args, from: j.swap_of }) : await renderJob(args);
  run('UPDATE jobs SET video = ? WHERE id = ?', video, j.id);
  setStatus(j.id, 'ready');
  if (j.auto && settings().autoPublish) publishJob(j.id, settings().platforms).catch((e) => console.error(`โพสต์งาน #${j.id}:`, e.message));
}

// ---------- โพสต์ ----------
const pub = (id, platform, status, r = {}) => run(`INSERT INTO publications (job_id, platform, status, remote_id, url, message, updated_at) VALUES (?,?,?,?,?,?,?)
  ON CONFLICT(job_id, platform) DO UPDATE SET status=excluded.status, remote_id=excluded.remote_id, url=excluded.url, message=excluded.message, updated_at=excluded.updated_at`,
id, platform, status, r.id ?? null, r.url ?? null, r.message ?? null, now());

export function captionFor(j, platform) {
  // ลิงก์ในแคปชัน TikTok กดไม่ได้ ต้องใช้ตะกร้าสินค้าแทน
  return buildCaption(j.script, getProduct(j.product_id), { link: platform !== 'tiktok' });
}

export async function publishJob(id, platforms, impl = publishers) {
  const j = getJob(id);
  if (!['ready', 'done'].includes(j.status)) throw new Error('คลิปยังไม่พร้อมโพสต์');
  const product = getProduct(j.product_id);
  if (product.source === 'demo') throw new Error('คลิปของสินค้าตัวอย่างโพสต์ไม่ได้');
  if (!platforms.length || platforms.some((p) => !Object.hasOwn(impl, p))) throw new Error('เลือกแพลตฟอร์มที่จะโพสต์');
  const todo = platforms.filter((p) => {
    if (!impl[p].status().connected) return false;
    const old = get('SELECT status FROM publications WHERE job_id = ? AND platform = ?', id, p);
    return !old || old.status === 'failed'; // โพสต์แล้ว หรือไม่แน่ใจว่าโพสต์แล้ว: ไม่ส่งซ้ำ
  });
  if (!todo.length) throw new Error('ไม่มีแพลตฟอร์มที่โพสต์ได้: ยังไม่เชื่อมบัญชี หรือโพสต์ไปแล้ว');
  for (const p of todo) pub(id, p, 'publishing');
  await Promise.all(todo.map(async (p) => {
    try {
      const r = await impl[p].publish({ file: path.join(jobDir(id), j.video), caption: captionFor(j, p), script: j.script });
      pub(id, p, r.state, r);
    } catch (e) { pub(id, p, 'failed', { message: e.message }); }
  }));
  if (get("SELECT 1 FROM publications WHERE job_id = ? AND status IN ('published','inbox','processing')", id)) setStatus(id, 'done');
}

// ---------- ทำงานอัตโนมัติตามเวลา ----------
export function localClock(tz, d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** รอบเวลาที่ถึงกำหนดแล้วแต่ยังไม่ได้ทำ (ช้าได้ไม่เกิน 60 นาที เผื่อเครื่องเพิ่งเปิด) */
export function dueSlots(times, time, done) {
  const m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  return times.filter((t) => !done.includes(t) && m(time) >= m(t) && m(time) - m(t) <= 60);
}

export async function autoCreate() {
  const s = settings();
  const { day } = localClock(s.timezone);
  const days = all('SELECT created_at FROM jobs WHERE auto = 1 AND created_at > ?', now() - 32 * 86400_000).map((r) => localClock(s.timezone, new Date(r.created_at)).day);
  if (days.filter((d) => d === day).length >= s.maxClipsPerDay) return { skipped: 'ครบจำนวนคลิปต่อวันแล้ว' };
  if (days.filter((d) => d.slice(0, 7) === day.slice(0, 7)).length >= s.maxClipsPerMonth) return { skipped: 'ครบจำนวนคลิปต่อเดือนแล้ว' };
  const { errors, demo } = await discover();
  const p = pickNext();
  if (!p) return { skipped: errors[0] || (demo ? 'ยังไม่ได้เชื่อมแหล่งสินค้า' : 'ไม่มีสินค้าใหม่ที่ผ่านเกณฑ์') };
  const n = get('SELECT COUNT(*) AS n FROM jobs WHERE auto = 1').n;
  const chars = s.characterIds.filter((c) => getCharacter(c));
  const id = createJob({ productId: p.id, style: s.styles[n % s.styles.length], characterId: chars.length ? chars[n % chars.length] : null, auto: true });
  return { id, product: p.title };
}

let ticking = false;
export async function tick() {
  const s = settings();
  if (!s.autoCreate || ticking) return;
  ticking = true;
  try {
    const { day, time } = localClock(s.timezone);
    const mark = kvGet('slots', { day: '', done: [] });
    const done = mark.day === day ? mark.done : [];
    for (const slot of dueSlots(s.times, time, done)) {
      done.push(slot);
      kvSet('slots', { day, done }); // บันทึกก่อนทำ เพื่อไม่ให้รอบเดียวกันทำซ้ำหลังเปิดเครื่องใหม่
      let result;
      try { result = await autoCreate(); } catch (e) { result = { skipped: e.message }; }
      kvSet('last_auto', { at: now(), slot, ...result });
    }
  } finally { ticking = false; }
}

export function start() {
  // งานที่ค้างตอนปิดเครื่อง: ทำต่อได้ ส่วนโพสต์ที่ค้างไม่รู้ผล จึงให้คนตรวจแทนการส่งซ้ำ
  run("UPDATE jobs SET status = 'script_queued' WHERE status = 'scripting'");
  run("UPDATE jobs SET status = 'render_queued' WHERE status = 'rendering'");
  run("UPDATE publications SET status = 'unknown', message = 'โปรแกรมปิดระหว่างโพสต์ กรุณาตรวจในแอปว่าโพสต์แล้วหรือยัง' WHERE status = 'publishing'");
  kick();
  const t = setInterval(() => tick().catch((e) => console.error(e.message)), 30_000);
  tick();
  return () => clearInterval(t);
}
