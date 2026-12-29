/** สไตล์คลิป: guide = วิธีเล่าเรื่องให้ AI เขียนบท, look = ลักษณะภาพ, accent = สีในโหมดสไลด์ */
export const STYLES = {
  ugc: {
    name: 'เล่าให้เพื่อนฟัง',
    guide: 'พูดเป็นกันเองเหมือนเพื่อนแนะนำของที่น่าสนใจ ประโยคสั้น เปิดด้วยสถานการณ์ที่คนดูเจอบ่อย',
    look: 'handheld smartphone footage, natural window light, real lived-in Thai home, slight camera shake',
    accent: '#E4572E',
  },
  problem: {
    name: 'ปัญหา → ทางแก้',
    guide: 'ฉากแรกแสดงปัญหาให้เห็นชัด ฉากต่อมาให้สินค้าเข้ามาแก้ แล้วปิดด้วยผลลัพธ์ที่ข้อมูลสินค้ารองรับ',
    look: 'realistic documentary home footage, clear contrast between messy and tidy, soft daylight',
    accent: '#2E7D6B',
  },
  top3: {
    name: '3 เหตุผลที่น่าซื้อ',
    guide: 'นับ 1-2-3 ชัดเจน เหตุผลละหนึ่งฉาก ทุกเหตุผลต้องมาจากข้อมูลสินค้าจริง',
    look: 'clean product video, steady medium close-ups, tidy bright room',
    accent: '#3457A6',
  },
  demo: {
    name: 'สาธิตการใช้งาน',
    guide: 'พาดูวิธีใช้ทีละขั้น เน้นภาพมือกับสินค้า พูดน้อยแต่ชัด',
    look: 'top-down and close-up shots of hands using the product, shallow depth of field, realistic',
    accent: '#7A4EA3',
  },
  cinematic: {
    name: 'โฆษณาพรีเมียม',
    guide: 'พูดช้า คำน้อย เน้นอารมณ์และรายละเอียดของสินค้า',
    look: 'cinematic commercial, slow dolly movement, controlled studio light, fine material detail',
    accent: '#1F2933',
  },
  street: {
    name: 'พาเดินรีวิวนอกบ้าน',
    guide: 'จังหวะเร็ว เหมือนถ่ายระหว่างเดินทาง เปิดด้วยคำถามชวนหยุดดู',
    look: 'vlog style in a Bangkok street or cafe, natural daylight, lively background, realistic',
    accent: '#C28A00',
  },
};
