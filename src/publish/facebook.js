import fs from 'node:fs/promises';
import { cfg } from '../config.js';
import { json, sleep } from '../http.js';

export const status = () => {
  const ok = Boolean(cfg.facebook.pageId && cfg.facebook.token);
  return { configured: ok, connected: ok };
};

export async function publish({ file, caption }) {
  const { pageId, token, version } = cfg.facebook;
  const graph = `https://graph.facebook.com/${version}`;
  const auth = { Authorization: `Bearer ${token}` };
  const reels = (body) => json('Facebook', `${graph}/${pageId}/video_reels`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const start = await reels({ upload_phase: 'start' });
  const video = await fs.readFile(file);
  const up = await json('Facebook อัปโหลด', start.upload_url, {
    method: 'POST', headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(video.length) }, body: video,
  }, 600_000);
  if (!up.success) throw new Error('Facebook: อัปโหลดไม่สำเร็จ');
  const fin = await reels({ upload_phase: 'finish', video_id: start.video_id, video_state: 'PUBLISHED', description: caption });
  if (!fin.success) throw new Error('Facebook: สั่งเผยแพร่ไม่สำเร็จ');
  const url = `https://www.facebook.com/reel/${start.video_id}`;
  for (let i = 0; i < 40; i++) {
    await sleep(5000);
    const s = (await json('Facebook', `${graph}/${start.video_id}?fields=status`, { headers: auth })).status;
    if (s?.video_status === 'error') throw new Error('Facebook: ประมวลผลวิดีโอไม่สำเร็จ');
    if (s?.publishing_phase?.status === 'complete') return { id: start.video_id, state: 'published', url };
  }
  return { id: start.video_id, state: 'processing', url, message: 'Facebook ยังประมวลผลอยู่' };
}
