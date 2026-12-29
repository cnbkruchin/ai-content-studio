import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash, createHmac } from 'node:crypto';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-'));
process.env.STUDIO_IGNORE_ENV_FILE = '1';
process.env.STUDIO_DATA = dir;
for (const k of ['ANTHROPIC_API_KEY', 'FAL_KEY', 'SHOPEE_APP_ID', 'TTS_APP_KEY', 'FB_PAGE_ID']) delete process.env[k];
const { cfg } = await import('../src/config.js');
const db = await import('../src/db.js');
const products = await import('../src/products/index.js');
const shopee = await import('../src/products/shopee.js');
const tts = await import('../src/products/tiktokshop.js');
const { parseCsv, productsFromCsv } = await import('../src/products/csv.js');
const script = await import('../src/script.js');
const media = await import('../src/video/media.js');
const { chunkPlan } = await import('../src/publish/tiktok.js');
const youtube = await import('../src/publish/youtube.js');
const facebook = await import('../src/publish/facebook.js');
const pipe = await import('../src/pipeline.js');
const { handle } = await import('../src/server.js');
after(() => { db.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const base = { id: 'csv:1', source: 'csv', title: 'กล่องเก็บของพับได้', price: 200, commissionRate: 0.15, sold: 5000, rating: 4.8, image: 'https://x/i.jpg', link: 'https://x/1', shop: 'ร้าน', details: 'พับเก็บได้' };
const realFetch = globalThis.fetch;
async function withFetch(fn, body) { globalThis.fetch = fn; try { return await body(); } finally { globalThis.fetch = realFetch; } }
const waitFor = async (id, status) => {
  for (let i = 0; i < 600; i++) {
    const j = pipe.getJob(id);
    if (j.status === status) return j;
    if (j.status === 'failed') throw new Error(j.error);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('หมดเวลา');
};

test('คะแนน: ค่าคอมและยอดขายสูงกว่าได้คะแนนมากกว่า', () => {
  assert.ok(products.score(base) > products.score({ ...base, commissionRate: 0.05 }));
  assert.ok(products.score(base) > products.score({ ...base, sold: 50 }));
});

test('คัดกรอง: คำสั้นเทียบเป็นคำ ไม่ชนกับคำอื่น', () => {
  const s = db.settings();
  assert.equal(products.rejectReason(base, s), null);
  assert.equal(products.rejectReason({ ...base, title: 'สายยางยาวพิเศษ' }, s), null);
  assert.match(products.rejectReason({ ...base, title: 'ยา แก้ปวด' }, s), /ยา/);
  assert.match(products.rejectReason({ ...base, title: 'กาแฟลดน้ำหนักสูตรใหม่' }, s), /ลดน้ำหนัก/);
  assert.match(products.rejectReason({ ...base, commissionRate: 0.05 }, s), /ค่าคอม/);
});

test('CSV: ช่องที่มีลูกน้ำ/คำพูด และข้อผิดพลาดบอกเลขแถว', () => {
  assert.deepEqual(parseCsv('a,"b,""c"""\r\n1,2'), [['a', 'b,"c"'], ['1', '2']]);
  const h = 'title,price,commission_pct,image,link\n';
  const [p] = productsFromCsv(`${h}ก,"1,290",12%,https://a/i.png,https://a/1`);
  assert.equal(p.price, 1290); assert.equal(p.commissionRate, 0.12);
  assert.throws(() => productsFromCsv(`${h}ก,10,5,javascript:1,https://a`), /แถว 2/);
});

test('Shopee: ลายเซ็นตรงกับ body ที่ส่ง และแปลงค่าคอม', async () => {
  Object.assign(cfg.shopee, { appId: 'A1', secret: 'S1' });
  const list = await withFetch(async (url, init) => {
    const ts = /Timestamp=(\d+)/.exec(init.headers.Authorization)[1];
    assert.ok(init.headers.Authorization.endsWith(`Signature=${createHash('sha256').update(`A1${ts}${init.body}S1`).digest('hex')}`));
    assert.match(JSON.parse(init.body).query, /keyword: "ก\\"ข"/);
    return Response.json({ data: { productOfferV2: { nodes: [{ itemId: 9, productName: 'x', priceMin: '99', commissionRate: '0.12', sales: 5, ratingStar: '4.9', imageUrl: 'https://i', offerLink: 'https://o' }] } } });
  }, () => shopee.search('ก"ข'));
  Object.assign(cfg.shopee, { appId: '', secret: '' });
  assert.equal(list.length, 1); assert.equal(list[0].commissionRate, 0.12); assert.equal(list[0].link, 'https://o');
});

test('TikTok Shop: ลายเซ็นและหน่วยค่าคอม', () => {
  const want = createHmac('sha256', 's').update('s/pa1b2{}s').digest('hex');
  assert.equal(tts.sign('s', '/p', { b: '2', a: '1', sign: 'x' }, '{}'), want);
  assert.equal(tts.normalize({ id: '1', title: 't', commission: { rate: 3000 }, sales_price: { minimum_amount: '10' } }).commissionRate, 0.3);
});

test('ซับไทย: ไม่ตัดกลางคำ ไม่ทำข้อความหาย และกันโค้ด ASS', () => {
  const text = 'กล่องเก็บของพับได้ช่วยจัดระเบียบบ้านให้ดูเรียบร้อยขึ้น';
  const lines = media.wrapThai(text, 20);
  assert.equal(lines.join(''), text);
  const starts = new Set([...new Intl.Segmenter('th', { granularity: 'word' }).segment(text)].map((x) => x.index));
  let at = 0;
  for (const l of lines) { assert.ok(starts.has(at)); at += l.length; }
  assert.ok(!media.buildAss([{ voice: '{\\pos(1,1)}ทดสอบ', speech: 1, length: 1 }]).includes('{'));
});

test('แคปชัน: ข้อความโฆษณา/AI อยู่เสมอ', () => {
  const c = script.buildCaption({ caption: 'x', hashtags: [] }, { link: 'https://l' }, { link: false });
  assert.match(c, /ค่าคอมมิชชั่น.*AI/); assert.ok(!c.includes('https://l'));
});

test('Claude: ส่งคำขอถูกรูปแบบและตรวจผลลัพธ์', async () => {
  cfg.anthropicKey = 'k';
  const out = { ideas: [{ angle: 'a', hook: 'h' }], title: 'ชื่อ', caption: 'แคป', hashtags: ['#ของ ดี'], scenes: [{ kind: 'presenter', voice: 'สวัสดี', visual: 'v' }, { kind: 'product', voice: 'ดูนี่', visual: 'v' }] };
  let sent, stop = 'end_turn';
  const reply = async (u, init) => { sent = JSON.parse(init.body); return Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'm', stop_reason: stop, content: [{ type: 'text', text: JSON.stringify(out) }], usage: { input_tokens: 1, output_tokens: 1 } }); };
  await withFetch(reply, async () => {
    const s = await script.writeScript(base, 'ugc', null);
    assert.deepEqual(s.hashtags, ['ของดี']);
    assert.ok(s.scenes.every((x) => x.kind === 'product'), 'ไม่มีตัวละครต้องไม่มีฉาก presenter');
    assert.equal(sent.output_config.format.type, 'json_schema');
    assert.equal(sent.fallbacks, 'default');
    stop = 'max_tokens';
    await assert.rejects(script.writeScript(base, 'ugc', null), /ไม่สำเร็จ/);
  });
  cfg.anthropicKey = '';
});

test('TikTok: แบ่งไฟล์ครบทุกไบต์', () => {
  for (const size of [10, 64 << 20, (64 << 20) + 1, 200 << 20]) {
    const p = chunkPlan(size);
    assert.equal(p.ranges.length, p.count);
    assert.equal(p.ranges.at(-1)[1], size - 1);
    p.ranges.forEach(([a], i) => assert.equal(a, i ? p.ranges[i - 1][1] + 1 : 0));
  }
});

test('YouTube: แจ้งว่าเป็นสื่อสังเคราะห์และโฆษณา', () => {
  const m = youtube.metadata({ title: 'ก', hashtags: [] }, 'c');
  assert.equal(m.status.containsSyntheticMedia, true); assert.equal(m.paidProductPlacementDetails.hasPaidProductPlacement, true);
});

test('Facebook: เริ่ม → อัปโหลด → เผยแพร่ และไม่ใส่ token ใน URL', async () => {
  Object.assign(cfg.facebook, { pageId: '1', token: 'SECRET' });
  const f = path.join(dir, 'v.mp4'); fs.writeFileSync(f, 'video');
  const calls = [], st = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => st(fn, ms === 5000 ? 0 : ms, ...a);
  try {
    const r = await withFetch(async (u, i) => {
      assert.ok(!u.includes('SECRET')); calls.push(typeof i.body === 'string' ? JSON.parse(i.body).upload_phase : i.body ? 'binary' : 'status');
      return Response.json(calls.length === 1 ? { video_id: '7', upload_url: 'https://rupload/7' } : calls.at(-1) === 'status' ? { status: { publishing_phase: { status: 'complete' } } } : { success: true });
    }, () => facebook.publish({ file: f, caption: 'c' }));
    assert.deepEqual(calls, ['start', 'binary', 'finish', 'status']); assert.equal(r.state, 'published');
  } finally { globalThis.setTimeout = st; Object.assign(cfg.facebook, { pageId: '', token: '' }); }
});

test('ตารางเวลา: เวลาไทย ไม่ทำซ้ำ และไม่ย้อนทำรอบที่เลยไปนาน', () => {
  assert.deepEqual(pipe.localClock('Asia/Bangkok', new Date('2026-12-31T17:05:00Z')), { day: '2027-01-01', time: '00:05' });
  assert.deepEqual(pipe.dueSlots(['10:00', '18:00'], '10:30', []), ['10:00']);
  assert.deepEqual(pipe.dueSlots(['10:00', '18:00'], '10:30', ['10:00']), []);
  assert.deepEqual(pipe.dueSlots(['10:00', '18:00'], '17:59', []), []);
});

test('ทั้งสาย: สินค้า → บท → คลิป → สลับตัวละคร → โพสต์ไม่ซ้ำ', { timeout: 240_000 }, async () => {
  const px = path.join(dir, 'px.png');
  await media.ffmpeg(['-f', 'lavfi', '-i', 'color=c=red:s=300x400', '-frames:v', '1', px]);
  fs.mkdirSync(path.join(dir, 'characters'), { recursive: true });
  for (const n of [1, 2]) {
    fs.copyFileSync(px, path.join(dir, 'characters', `${n}.png`));
    db.run("INSERT INTO characters (name, image, voice, origin, created_at) VALUES (?,?,'Kore','ai',0)", `c${n}`, `${n}.png`);
  }
  await products.discover();
  const id = pipe.createJob({ productId: 'demo:1', style: 'ugc', characterId: 1 });
  await waitFor(id, 'script_ready');
  pipe.requestRender(id);
  await waitFor(id, 'ready');
  const file = path.join(dir, 'jobs', String(id), 'final.mp4');
  assert.ok(await media.duration(file) > 8);
  const swap = pipe.swapJob(id, 2);
  assert.equal((await waitFor(swap, 'ready')).character_id, 2);

  await assert.rejects(pipe.publishJob(id, ['fake'], {}), /ตัวอย่าง/);
  products.saveProducts([base]);
  db.run('UPDATE jobs SET product_id = ? WHERE id = ?', base.id, id);
  let sent = 0;
  const fake = (fail) => ({ youtube: { status: () => ({ connected: true }), publish: async () => { sent++; if (fail) throw new Error('ล่ม'); return { id: 'r', state: 'published' }; } } });
  await pipe.publishJob(id, ['youtube'], fake(true));
  assert.equal(pipe.getJob(id).status, 'ready');
  await pipe.publishJob(id, ['youtube'], fake(false)); // ล้มเหลวแล้วลองใหม่ได้
  await assert.rejects(pipe.publishJob(id, ['youtube'], fake(false)), /โพสต์ไปแล้ว/);
  assert.equal(sent, 2);
});

test('อัตโนมัติ: หยุดเมื่อครบโควตาต่อวัน', async () => {
  db.saveSettings({ maxClipsPerDay: 0 });
  assert.match((await pipe.autoCreate()).skipped, /ต่อวัน/);
  assert.throws(() => db.saveSettings({ times: ['25:00'] }), /HH:MM/);
});

test('เซิร์ฟเวอร์: กันคำสั่งจากเว็บอื่นและ host แปลก', async () => {
  const srv = http.createServer(handle).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const { port } = srv.address();
  const call = (method, p, headers = {}, body) => new Promise((ok, no) => { const r = http.request({ port, host: '127.0.0.1', method, path: p, headers }, (x) => { x.resume(); x.on('end', () => ok(x.statusCode)); }); r.on('error', no); r.end(body); });
  assert.equal(await call('GET', '/api/state'), 200);
  assert.equal(await call('GET', '/api/state', { Host: 'evil.example' }), 403);
  assert.equal(await call('POST', '/api/discover', { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, '{}'), 403);
  assert.equal(await call('POST', '/api/discover', { 'Content-Type': 'text/plain' }, '{}'), 400);
  assert.equal(await call('GET', '/..%2f.env'), 404);
  srv.close();
});

test('วิดีโอ AI: เรียก fal ครบขั้น ทำต่อโดยไม่จ่ายซ้ำ และสลับเฉพาะฉากที่มีคน', { timeout: 240_000 }, async () => {
  const mp4 = path.join(dir, 's.mp4'), mp3 = path.join(dir, 's.mp3'), png = path.join(dir, 'px.png');
  await media.ffmpeg(['-f', 'lavfi', '-i', 'testsrc=s=360x640:d=2', '-pix_fmt', 'yuv420p', mp4]);
  await media.ffmpeg(['-f', 'lavfi', '-i', 'sine=d=2', mp3]);
  cfg.fal.key = 'k';
  const { renderJob, renderSwap } = await import('../src/video/index.js');
  const used = [];
  let breakVideo = true;
  const fake = async (input, init) => {
    const u = String(input?.url ?? input);
    if (u.includes('storage')) return Response.json({ upload_url: 'https://up.test/x', file_url: 'https://up.test/file' });
    if (u.startsWith('https://up.test')) return new Response('');
    if (u.startsWith('https://out.test')) return new Response(fs.readFileSync({ v: mp4, a: mp3, i: png }[u.at(-1)]));
    const req = /requests\/([^/?]+)(\/status)?/.exec(u);
    if (!req) {
      const model = new URL(u).pathname.slice(1);
      const b = JSON.parse(init.body);
      if (model === cfg.fal.video && breakVideo) { breakVideo = false; return Response.json({ detail: 'เครดิตหมด' }, { status: 403 }); }
      used.push([model, b]);
      return Response.json({ request_id: String(used.length - 1), status: 'IN_QUEUE', status_url: '', response_url: '' });
    }
    if (req[2]) return Response.json({ status: 'COMPLETED', request_id: req[1], logs: [] });
    const [model] = used[req[1]];
    return Response.json(model === cfg.fal.tts ? { audio: { url: 'https://out.test/a' } } : model === cfg.fal.imageEdit ? { images: [{ url: 'https://out.test/i' }] } : { video: { url: 'https://out.test/v' } });
  };
  const count = (m) => used.filter(([x]) => x === m).length;
  const args = { id: 900, style: 'ugc', engine: 'fal', product: { source: 'demo' }, character: { image: '1.png', voice: 'Puck' },
    script: { scenes: [{ kind: 'presenter', voice: 'หนึ่ง', visual: 'a' }, { kind: 'product', voice: 'สอง', visual: 'b' }] } };
  await withFetch(fake, async () => {
    await assert.rejects(renderJob(args), /เครดิตหมด/);
    await renderJob(args);
    assert.equal(count(cfg.fal.tts), 2); assert.equal(count(cfg.fal.imageEdit), 2); assert.equal(count(cfg.fal.video), 2);
    const edits = used.filter(([m]) => m === cfg.fal.imageEdit).map(([, b]) => b.image_urls.length);
    assert.deepEqual(edits, [2, 1]);
    await renderSwap({ ...args, id: 901, from: 900 });
    assert.equal(count(cfg.fal.swap), 1); assert.equal(count(cfg.fal.video), 2);
  });
  cfg.fal.key = '';
  assert.ok(await media.duration(path.join(dir, 'jobs', '901', 'final.mp4')) > 4);
});
