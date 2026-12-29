import fs from 'node:fs/promises';
import { cfg } from '../config.js';
import { json, request, sleep } from '../http.js';
import { accessToken, connected, ready } from './oauth.js';

export const status = () => ({ configured: ready('tiktok'), connected: ready('tiktok') && connected('tiktok') });

const MB = 1 << 20;
/** กติกา TikTok: ไฟล์ไม่เกิน 64MB ส่งก้อนเดียว ใหญ่กว่านั้นแบ่ง 32MB ก้อนท้ายรวมเศษ */
export function chunkPlan(size) {
  if (size <= 64 * MB) return { chunk: size, count: 1, ranges: [[0, size - 1]] };
  const chunk = 32 * MB, count = Math.floor(size / chunk);
  return { chunk, count, ranges: Array.from({ length: count }, (_, i) => [i * chunk, i === count - 1 ? size - 1 : (i + 1) * chunk - 1]) };
}

export async function publish({ file, caption }) {
  const token = await accessToken('tiktok');
  const post = async (path, body) => {
    const r = await json('TikTok', `${cfg.tiktok.base}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(body),
    });
    if (r.error?.code !== 'ok') throw new Error(`TikTok: ${r.error?.message || r.error?.code}`);
    return r.data;
  };
  const video = await fs.readFile(file);
  const plan = chunkPlan(video.length);
  const source_info = { source: 'FILE_UPLOAD', video_size: video.length, chunk_size: plan.chunk, total_chunk_count: plan.count };
  const direct = cfg.tiktok.mode === 'direct';
  let init, privacy;
  if (direct) {
    const info = await post('/post/publish/creator_info/query/', {});
    const options = info.privacy_level_options || [];
    // แอปที่ยังไม่ผ่านการตรวจของ TikTok จะได้เฉพาะ SELF_ONLY
    privacy = options.includes('PUBLIC_TO_EVERYONE') ? 'PUBLIC_TO_EVERYONE' : 'SELF_ONLY';
    init = await post('/post/publish/video/init/', {
      post_info: { title: caption.slice(0, 2200), privacy_level: privacy, disable_comment: Boolean(info.comment_disabled), disable_duet: Boolean(info.duet_disabled), disable_stitch: Boolean(info.stitch_disabled), brand_content_toggle: privacy !== 'SELF_ONLY', brand_organic_toggle: false, is_aigc: true },
      source_info,
    });
  } else init = await post('/post/publish/inbox/video/init/', { source_info });

  for (const [from, to] of plan.ranges) {
    const r = await request('TikTok อัปโหลด', init.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${from}-${to}/${video.length}` },
      body: video.subarray(from, to + 1),
    }, 600_000);
    if (r.status !== 201 && r.status !== 206) throw new Error(`TikTok อัปโหลด: HTTP ${r.status}`);
  }
  for (let i = 0; i < 40; i++) {
    await sleep(5000);
    const s = await post('/post/publish/status/fetch/', { publish_id: init.publish_id });
    if (s.status === 'FAILED') throw new Error(`TikTok: ${s.fail_reason || 'ประมวลผลไม่สำเร็จ'}`);
    if (s.status === 'SEND_TO_USER_INBOX') return { id: init.publish_id, state: 'inbox', message: 'ส่งร่างเข้าแอป TikTok แล้ว: เปิดการแจ้งเตือน วางแคปชัน ติดตะกร้า เปิดป้าย AI แล้วกดโพสต์' };
    if (s.status === 'PUBLISH_COMPLETE') return { id: init.publish_id, state: 'published', message: privacy === 'SELF_ONLY' ? 'โพสต์แบบเห็นเฉพาะตัวเอง (แอปยังไม่ผ่านการตรวจของ TikTok)' : '' };
  }
  return { id: init.publish_id, state: 'processing', message: 'TikTok ยังประมวลผลอยู่ ตรวจผลในแอป' };
}
