/** อ่าน CSV (รองรับเครื่องหมายคำพูด ลูกน้ำและขึ้นบรรทัดในช่อง) */
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const num = (v) => Number(String(v ?? '').replace(/[,฿%\s]/g, ''));

/** หัวตาราง: title,price,commission_pct,sold,rating,image,link,shop,details */
export function productsFromCsv(text) {
  const [head, ...rows] = parseCsv(text);
  if (!head) throw new Error('ไฟล์ CSV ว่าง');
  const cols = head.map((h) => h.trim().toLowerCase());
  for (const need of ['title', 'price', 'commission_pct', 'image', 'link']) {
    if (!cols.includes(need)) throw new Error(`CSV ไม่มีคอลัมน์ ${need}`);
  }
  return rows.map((r, i) => {
    const o = Object.fromEntries(cols.map((c, j) => [c, (r[j] ?? '').trim()]));
    const line = i + 2;
    const price = num(o.price), pct = num(o.commission_pct);
    if (!o.title) throw new Error(`แถว ${line}: ไม่มีชื่อสินค้า`);
    if (!(price > 0)) throw new Error(`แถว ${line}: ราคาไม่ถูกต้อง`);
    if (!(pct >= 0 && pct <= 100)) throw new Error(`แถว ${line}: commission_pct ต้องอยู่ระหว่าง 0–100`);
    for (const k of ['image', 'link']) if (!/^https:\/\//.test(o[k])) throw new Error(`แถว ${line}: ${k} ต้องขึ้นต้นด้วย https://`);
    return {
      id: `csv:${o.link}`, source: 'csv', title: o.title, price, commissionRate: pct / 100,
      sold: num(o.sold) || 0, rating: num(o.rating) || null, image: o.image, link: o.link, shop: o.shop || '', details: o.details || '',
    };
  });
}
