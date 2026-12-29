const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safeUrl = (u) => (/^https:\/\//.test(u || '') ? esc(u) : '');
const nf = new Intl.NumberFormat('th-TH');
const PLATFORM = { tiktok: 'TikTok', facebook: 'Facebook', youtube: 'YouTube' };
const STATUS = { script_queued: 'รอเขียนบท', scripting: 'กำลังเขียนบท', script_ready: 'รอตรวจบท', render_queued: 'รอสร้างคลิป', rendering: 'กำลังสร้างคลิป', ready: 'รออนุมัติโพสต์', done: 'ส่งโพสต์แล้ว', failed: 'ไม่สำเร็จ' };
const PUB = { publishing: 'กำลังโพสต์', published: 'โพสต์แล้ว', inbox: 'อยู่ในแอป รอกดโพสต์', processing: 'กำลังประมวลผล', failed: 'ไม่สำเร็จ', unknown: 'ไม่ทราบผล' };
let S, shown = '', timer;

function toast(m) { $('#toast').textContent = m; clearTimeout(timer); timer = setTimeout(() => { $('#toast').textContent = ''; }, 6000); }
async function api(path, body) {
  const r = await fetch(`/api/${path}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error);
  return d;
}

const pubLine = (p) => `<li>${PLATFORM[p.platform]}: <span class="${['failed', 'unknown'].includes(p.status) ? 'err' : ''}">${PUB[p.status]}</span>${p.url ? ` <a href="${safeUrl(p.url)}" target="_blank" rel="noopener">เปิดดู</a>` : ''}${p.message ? ` <span class="mute">${esc(p.message)}</span>` : ''}</li>`;

function clip(j) {
  const b = (act, text, cls = '') => `<button class="${cls}" data-act="${act}" data-id="${j.id}">${text}</button>`;
  const acts = [];
  if (j.status === 'script_ready') acts.push(b('render', 'สร้างคลิป', 'main'));
  if (['script_ready', 'ready', 'failed'].includes(j.status) && j.script && !j.swap_of && !j.publications.length) acts.push(b('edit', 'แก้บท'));
  if (j.status === 'failed') acts.push(b('retry', 'ลองใหม่', 'main'));
  if (j.video) {
    if (j.source !== 'demo') acts.push(b('publish', 'โพสต์', j.status === 'ready' ? 'main' : ''));
    if (j.script.scenes.some((s) => s.kind === 'presenter')) acts.push(b('swap', 'สลับตัวละคร'));
    acts.push(`<a class="btn" href="/media/job/${j.id}?download">ดาวน์โหลด</a>`);
  }
  return `<article class="card clip">
    ${j.video ? `<video controls preload="metadata" playsinline src="/media/job/${j.id}?v=${j.updated_at}"></video>` : `<div class="blank">${esc(j.progress || STATUS[j.status])}</div>`}
    <div><h3>${esc(j.script?.title || j.product)}</h3>
    <p class="mute">#${j.id} · ${STATUS[j.status]}${j.progress ? ` (${esc(j.progress)})` : ''} · ${esc(S.styles.find((s) => s.id === j.style)?.name)}${j.character ? ` · ${esc(j.character)}` : ''}${j.auto ? ' · อัตโนมัติ' : ''}${j.swap_of ? ` · สลับจาก #${j.swap_of}` : ''}${j.engine === 'slideshow' ? ' · โหมดสไลด์' : ''}</p>
    ${j.script && j.script.title !== j.product ? `<p class="mute">สินค้า: ${esc(j.product)}</p>` : ''}
    ${j.source === 'demo' ? '<p class="warn">สินค้าตัวอย่าง โพสต์ไม่ได้</p>' : ''}
    ${j.error ? `<p class="err">${esc(j.error)}</p>` : ''}
    ${j.publications.length ? `<ul class="pubs">${j.publications.map(pubLine).join('')}</ul>` : ''}
    <div class="acts">${acts.join('')}</div>
    ${j.script ? `<details data-key="d${j.id}"><summary>บทและแคปชัน</summary><pre>${j.script.scenes.map((s, i) => `${i + 1}. ${esc(s.voice)}`).join('\n')}</pre>
      <pre>${esc(j.captions.other)}</pre><button data-act="copy" data-id="${j.id}" data-k="tiktok">คัดลอกแคปชัน TikTok</button> <button data-act="copy" data-id="${j.id}" data-k="other">คัดลอกแคปชันพร้อมลิงก์</button>
      ${j.script.ideas.length ? `<p class="mute">มุมเล่าอื่นที่ AI คิดไว้</p><pre>${j.script.ideas.slice(1).map((x) => `${esc(x.angle)}: ${esc(x.hook)}`).join('\n')}</pre>` : ''}</details>` : ''}
    </div></article>`;
}

const views = {
  clips: () => `<div class="bar"><h2>คลิป</h2><button data-act="auto">ให้ AI เลือกสินค้าและทำคลิปเลย</button><a class="btn" href="#products">เลือกสินค้าเอง</a></div>
    ${S.jobs.map(clip).join('') || '<div class="card empty"><h3>ยังไม่มีคลิป</h3><p class="mute">เริ่มจากหน้าสินค้า กด “ค้นหาสินค้า” แล้วเลือกชิ้นที่จะทำคลิป</p></div>'}`,

  products: () => `<div class="bar"><h2>สินค้า</h2><button class="main" data-act="discover">ค้นหาสินค้า</button><button data-act="csv">นำเข้า CSV</button></div>
    ${S.connections.shopee || S.connections.tiktokshop ? '' : '<p class="warn">ยังไม่ได้เชื่อม Shopee หรือ TikTok Shop การค้นหาจะได้สินค้าตัวอย่าง ใช้ CSV กับสินค้าจริงได้ทันที</p>'}
    ${S.products.length ? `<div class="card scroll"><table><tr><th></th><th>สินค้า</th><th class="n">คะแนน</th><th class="n">ราคา</th><th class="n">ค่าคอม/ชิ้น</th><th class="n">ขายแล้ว</th><th></th></tr>
    ${S.products.map((p) => `<tr class="${p.blocked ? 'off' : ''}"><td>${safeUrl(p.image) ? `<img src="${safeUrl(p.image)}" alt="" loading="lazy">` : ''}</td>
      <td>${esc(p.title)}<br><span class="mute">${esc({ shopee: 'Shopee', tiktok: 'TikTok Shop', csv: 'CSV', demo: 'ตัวอย่าง' }[p.source])}${p.rating ? ` · ${p.rating} ดาว` : ''}${p.blocked ? ` · <span class="warn">${esc(p.blocked)}</span>` : ''}</span></td>
      <td class="n"><strong>${p.score.toFixed(1)}</strong></td><td class="n">฿${nf.format(p.price)}</td><td class="n">฿${nf.format(Math.round(p.price * p.commission_rate))}<br><span class="mute">${(p.commission_rate * 100).toFixed(1)}%</span></td><td class="n">${nf.format(p.sold)}</td>
      <td><button data-act="make" data-id="${esc(p.id)}">ทำคลิป</button></td></tr>`).join('')}</table></div>` : '<div class="card empty"><h3>ยังไม่มีสินค้า</h3><p class="mute">กด “ค้นหาสินค้า” เพื่อดึงสินค้าขายดีค่าคอมสูงตามคำค้นที่ตั้งไว้</p></div>'}`,

  characters: () => `<div class="bar"><h2>ตัวละคร</h2><button class="main" data-act="newchar">เพิ่มตัวละคร</button></div>
    ${S.characters.length ? `<div class="grid">${S.characters.map((c) => `<div class="card"><img src="/media/character/${c.id}" alt="${esc(c.name)}"><h3>${esc(c.name)}</h3><p class="mute">${c.origin === 'ai' ? 'สร้างด้วย AI' : 'คนจริง มีความยินยอม'} · เสียง ${esc(c.voice)}</p><button class="bad" data-act="delchar" data-id="${c.id}">ลบ</button></div>`).join('')}</div>` : '<div class="card empty"><h3>ยังไม่มีตัวละคร</h3><p class="mute">เพิ่มตัวละครเพื่อให้มีคนนำเสนอในคลิป และใช้สลับหน้าในคลิปเดิมได้</p></div>'}`,

  settings: () => {
    const s = S.settings, c = S.connections;
    const f = (k, label, type = 'number') => `<label><span>${label}</span><input name="${k}" type="${type}" ${type === 'number' ? 'min="0" step="any"' : ''} value="${esc(Array.isArray(s[k]) ? s[k].join(', ') : s[k])}"></label>`;
    const ck = (name, v, label, on) => `<label class="check"><input type="checkbox" name="${name}" value="${esc(v)}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
    const conn = (name, ok, extra = '') => `<li><span>${name}</span><span class="${ok ? '' : 'mute'}">${ok ? 'พร้อมใช้' : 'ยังไม่เชื่อม'}</span>${extra}</li>`;
    const link = (p) => (c[p].configured ? `<a class="btn" href="/oauth/${p}/start">${c[p].connected ? 'เชื่อมใหม่' : 'เชื่อมบัญชี'}</a>` : '');
    return `<div class="bar"><h2>ตั้งค่า</h2></div><form id="settings" class="cols">
    <section class="card"><h3>ทำงานอัตโนมัติ</h3>
      ${ck('autoCreate', '1', 'หาสินค้า เขียนบท และสร้างคลิปเองตามเวลา', s.autoCreate)}
      ${ck('autoPublish', '1', 'โพสต์เองทันทีโดยไม่ต้องกดอนุมัติ', s.autoPublish)}
      ${f('times', 'เวลา (คั่นด้วยลูกน้ำ เวลาไทย)', 'text')}
      <div class="pair">${f('maxClipsPerDay', 'อัตโนมัติไม่เกิน คลิป/วัน')}${f('maxClipsPerMonth', 'ไม่เกิน คลิป/เดือน')}</div>
      ${f('repeatDays', 'ไม่ทำสินค้าเดิมซ้ำภายใน (วัน)')}
      <fieldset><legend>โพสต์ไปที่</legend>${Object.entries(PLATFORM).map(([k, v]) => ck('platforms', k, v, s.platforms.includes(k))).join('')}</fieldset></section>
    <section class="card"><h3>คัดเลือกสินค้า</h3>${f('keywords', 'คำค้น', 'text')}
      <div class="pair">${f('minCommissionPct', 'ค่าคอมขั้นต่ำ (%)')}${f('minSold', 'ขายแล้วขั้นต่ำ')}${f('minPrice', 'ราคาต่ำสุด')}${f('maxPrice', 'ราคาสูงสุด')}</div>
      ${f('minRating', 'คะแนนรีวิวขั้นต่ำ')}${f('blockedWords', 'คำต้องห้ามในชื่อสินค้า', 'text')}</section>
    <section class="card"><h3>คลิป</h3>
      <label><span>วิธีสร้างภาพ</span><select name="engine">${[['auto', 'เลือกให้ (AI ถ้ามีคีย์)'], ['fal', 'วิดีโอ AI สมจริง (เสียเงินต่อคลิป)'], ['slideshow', 'สไลด์จากรูปสินค้า (ฟรี)']].map(([v, t]) => `<option value="${v}" ${s.engine === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <fieldset><legend>สไตล์ที่หมุนใช้</legend>${S.styles.map((x) => ck('styles', x.id, esc(x.name), s.styles.includes(x.id))).join('')}</fieldset>
      ${S.characters.length ? `<fieldset><legend>ตัวละครที่หมุนใช้</legend>${S.characters.map((x) => ck('characterIds', x.id, esc(x.name), s.characterIds.includes(x.id))).join('')}</fieldset>` : ''}</section>
    <section class="card"><h3>การเชื่อมต่อ</h3><p class="mute">ใส่คีย์ในไฟล์ .env แล้วเปิดโปรแกรมใหม่</p><ul class="conn">
      ${conn('Claude (เขียนบท)', c.claude)}${conn('fal.ai (วิดีโอและเสียง)', c.fal)}${conn('Shopee Affiliate', c.shopee)}${conn('TikTok Shop Affiliate', c.tiktokshop)}
      ${conn('โพสต์ TikTok', c.tiktok.connected, link('tiktok'))}${conn('โพสต์ Facebook Page', c.facebook.connected)}${conn('โพสต์ YouTube', c.youtube.connected, link('youtube'))}</ul></section>
    <div><button class="main">บันทึกการตั้งค่า</button></div></form>`;
  },
};

const tab = () => (views[location.hash.slice(1)] ? location.hash.slice(1) : 'clips');
function render(force) {
  const t = tab(), html = views[t]();
  document.querySelectorAll('nav a').forEach((a) => { const on = a.hash === `#${t}`; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const s = S.settings;
  $('#auto').textContent = s.autoCreate ? `อัตโนมัติเปิดอยู่ ${s.times.join(', ')}${s.autoPublish ? ' และโพสต์เอง' : ' รออนุมัติก่อนโพสต์'}${S.lastAuto?.skipped ? ` · รอบล่าสุดข้าม: ${S.lastAuto.skipped}` : ''}` : 'อัตโนมัติปิดอยู่';
  if (!force && (html === shown || t === 'settings' || [...document.querySelectorAll('video')].some((v) => !v.paused))) return;
  shown = html;
  const open = new Set([...document.querySelectorAll('details[open]')].map((d) => d.dataset.key));
  $('#view').innerHTML = html;
  document.querySelectorAll('details').forEach((d) => { d.open = open.has(d.dataset.key); });
}
async function refresh(force) { S = await api('state'); render(force); }

function dialog(html, onSubmit) {
  const d = $('#dialog');
  d.innerHTML = `<form method="dialog">${html}<p class="err" role="alert"></p><div class="acts"><button class="main" value="ok">ตกลง</button><button type="button" data-close>ยกเลิก</button></div></form>`;
  $('[data-close]', d).onclick = () => d.close();
  const form = $('form', d);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('button.main', d);
    btn.disabled = true; btn.textContent = 'กำลังทำ…';
    try { await onSubmit(new FormData(form), form); d.close(); await refresh(true); } catch (err) { $('.err', d).textContent = err.message; }
    btn.disabled = false; btn.textContent = 'ตกลง';
  };
  d.showModal();
  return form;
}
const options = (list, v, t) => list.map((x) => `<option value="${esc(x[v])}">${esc(x[t])}</option>`).join('');
const readFile = (file, how) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('อ่านไฟล์ไม่ได้')); r[how](file); });

const acts = {
  async discover() { const r = await api('discover', {}); toast(r.errors.length ? r.errors.join(' · ') : r.demo ? 'ใส่สินค้าตัวอย่างให้แล้ว' : `พบ ${r.found} รายการ`); },
  async auto() { const r = await api('job/auto', {}); toast(r.id ? `เริ่มทำคลิป ${r.product}` : r.skipped); },
  render: (id) => api('job/render', { id }),
  retry: (id) => api('job/retry', { id }),
  copy: async (id, el) => { await navigator.clipboard.writeText(S.jobs.find((j) => j.id == id).captions[el.dataset.k]); toast('คัดลอกแล้ว'); },
  delchar: async (id) => { if (confirm('ลบตัวละครนี้?')) await api('character/delete', { id }); },
  make(id) {
    const p = S.products.find((x) => x.id === id);
    dialog(`<h2>ทำคลิป</h2><p class="mute">${esc(p.title)}</p><label><span>สไตล์</span><select name="style">${options(S.styles, 'id', 'name')}</select></label>
      <label><span>ตัวละคร</span><select name="characterId"><option value="">ไม่มี (ถ่ายเฉพาะสินค้า)</option>${options(S.characters, 'id', 'name')}</select></label>`,
    async (f) => { await api('job', { productId: id, style: f.get('style'), characterId: f.get('characterId') }); location.hash = 'clips'; });
  },
  swap(id) {
    const j = S.jobs.find((x) => x.id == id), list = S.characters.filter((c) => c.id !== j.character_id);
    if (!list.length) return toast('เพิ่มตัวละครอีกคนก่อนในหน้าตัวละคร');
    dialog(`<h2>สลับตัวละคร</h2><p class="mute">ได้คลิปใหม่ที่ใช้บทและภาพเดิม คลิปต้นฉบับยังอยู่</p><label><span>เปลี่ยนเป็น</span><select name="c">${options(list, 'id', 'name')}</select></label>`, (f) => api('job/swap', { id, characterId: f.get('c') }));
  },
  publish(id) {
    const j = S.jobs.find((x) => x.id == id), c = S.connections;
    const can = (p) => c[p].connected && !j.publications.some((x) => x.platform === p && x.status !== 'failed');
    if (!Object.keys(PLATFORM).some(can)) return toast('ไม่มีบัญชีที่โพสต์ได้: เชื่อมบัญชีในหน้าตั้งค่า หรือคลิปนี้โพสต์ครบแล้ว');
    dialog(`<h2>โพสต์คลิป</h2>${Object.entries(PLATFORM).map(([k, v]) => `<label class="check"><input type="checkbox" name="p" value="${k}" ${can(k) ? 'checked' : 'disabled'}><span>${v}${k === 'tiktok' && S.tiktokMode !== 'direct' ? ' (ส่งร่างเข้าแอป)' : ''}</span></label>`).join('')}<pre class="mute" style="white-space:pre-wrap;font-family:inherit">${esc(j.captions.other)}</pre>`,
      async (f) => { const platforms = f.getAll('p'); if (!platforms.length) throw new Error('เลือกอย่างน้อย 1 ที่'); api('job/publish', { id, platforms }).then(() => refresh(), (e) => toast(e.message)); });
  },
  edit(id) {
    const s = S.jobs.find((x) => x.id == id).script;
    dialog(`<h2>แก้บท</h2><label><span>ชื่อคลิป</span><input name="title" value="${esc(s.title)}"></label>
      ${s.scenes.map((x, i) => `<fieldset><legend>ฉาก ${i + 1}</legend><label><span>เสียงพากย์</span><textarea name="v${i}" rows="2">${esc(x.voice)}</textarea></label><label><span>ภาพ (ภาษาอังกฤษให้ผลดีกว่า)</span><textarea name="i${i}" rows="2">${esc(x.visual)}</textarea></label>
      <label><span>ใครอยู่ในฉาก</span><select name="k${i}"><option value="presenter">ตัวละคร</option><option value="product" ${x.kind === 'product' ? 'selected' : ''}>เฉพาะสินค้า</option></select></label></fieldset>`).join('')}
      <label><span>แคปชัน</span><textarea name="caption" rows="3">${esc(s.caption)}</textarea></label><label><span>แฮชแท็ก</span><input name="tags" value="${esc(s.hashtags.join(' '))}"></label><p class="mute">ลบข้อความเสียงพากย์ให้ว่างเพื่อตัดฉากนั้นออก</p>`,
    (f) => api('job/script', { id, script: { ...s, title: f.get('title'), caption: f.get('caption'), hashtags: f.get('tags').split(/[\s,]+/), scenes: s.scenes.map((_, i) => ({ kind: f.get(`k${i}`), voice: f.get(`v${i}`), visual: f.get(`i${i}`) })) } }));
  },
  csv() {
    dialog('<h2>นำเข้าสินค้าจาก CSV</h2><p class="mute">คอลัมน์ที่ต้องมี: title, price, commission_pct, image, link<br>ใส่เพิ่มได้: sold, rating, shop, details (ยิ่งละเอียด บทยิ่งดี)</p><label><span>ไฟล์ CSV</span><input type="file" name="f" accept=".csv,text/csv" required></label>',
      async (f) => { const r = await api('import', { csv: await readFile(f.get('f'), 'readAsText') }); toast(`นำเข้า ${r.found} รายการ`); });
  },
  newchar() {
    const form = dialog(`<h2>เพิ่มตัวละคร</h2><label><span>ชื่อ</span><input name="name" required maxlength="40"></label><label><span>เสียงพากย์</span><select name="voice">${S.voices.map((v) => `<option>${v}</option>`).join('')}</select></label>
      <label><span>ที่มา</span><select name="origin"><option value="ai">ให้ AI สร้างคนสมมติ</option><option value="consented">ใช้รูปคนจริงที่ยินยอม</option></select></label>
      <label><span>ลักษณะ (เช่น ผู้หญิงไทยวัย 30 ผมสั้น เสื้อเชิ้ตขาว)</span><textarea name="description" rows="2"></textarea></label>
      <div data-real hidden><label><span>รูปหน้าตรงครึ่งตัว</span><input type="file" name="photo" accept="image/png,image/jpeg,image/webp"></label><label><span>เป็นใคร ยินยอมเมื่อไร</span><input name="consentNote" maxlength="300"></label>
      <label class="check"><input type="checkbox" name="consent"><span>ยืนยันว่าเจ้าของใบหน้ายินยอมให้ใช้สร้างวิดีโอโฆษณาด้วย AI</span></label></div>`,
    async (f) => {
      const real = f.get('origin') === 'consented';
      if (real && !f.get('photo')?.size) throw new Error('แนบรูปก่อน');
      await api('character', { name: f.get('name'), voice: f.get('voice'), origin: f.get('origin'), description: f.get('description'), consentNote: f.get('consentNote'), consent: f.get('consent') === 'on', image: real ? await readFile(f.get('photo'), 'readAsDataURL') : undefined });
    });
    form.origin.onchange = () => { $('[data-real]', form).hidden = form.origin.value !== 'consented'; };
  },
};

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  el.disabled = true;
  try { await acts[el.dataset.act](el.dataset.id, el); await refresh(); } catch (err) { toast(err.message); }
  el.disabled = false;
});
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'settings') return;
  e.preventDefault();
  const f = new FormData(e.target), list = (k) => f.get(k).split(',').map((x) => x.trim()).filter(Boolean), out = {};
  for (const k of ['maxClipsPerDay', 'maxClipsPerMonth', 'repeatDays', 'minCommissionPct', 'minSold', 'minPrice', 'maxPrice', 'minRating']) out[k] = Number(f.get(k));
  Object.assign(out, { autoCreate: f.has('autoCreate'), autoPublish: f.has('autoPublish'), times: list('times'), keywords: list('keywords'), blockedWords: list('blockedWords'), engine: f.get('engine'), styles: f.getAll('styles'), platforms: f.getAll('platforms'), characterIds: f.getAll('characterIds').map(Number) });
  if (out.autoPublish && !S.settings.autoPublish && !confirm('คลิปจะขึ้นบัญชีจริงโดยไม่มีคนตรวจก่อน เปิดใช้ไหม?')) return;
  try { await api('settings', out); toast('บันทึกแล้ว'); await refresh(true); } catch (err) { toast(err.message); }
});
addEventListener('hashchange', () => render(true));
await refresh(true);
setInterval(() => refresh().catch(() => {}), 3000);
