import fs from 'node:fs/promises';
import { cfg } from '../config.js';
import { json, request } from '../http.js';
import { accessToken, connected, ready } from './oauth.js';

export const status = () => ({ configured: ready('youtube'), connected: ready('youtube') && connected('youtube') });

export function metadata(script, caption) {
  return {
    snippet: { title: script.title.replace(/[<>]/g, '').slice(0, 100), description: caption.replace(/[<>]/g, ''), tags: script.hashtags, categoryId: '26', defaultLanguage: 'th' },
    status: { privacyStatus: cfg.youtube.privacy, selfDeclaredMadeForKids: false, containsSyntheticMedia: true },
    paidProductPlacementDetails: { hasPaidProductPlacement: true },
  };
}

export async function publish({ file, caption, script }) {
  const auth = { Authorization: `Bearer ${await accessToken('youtube')}` };
  const video = await fs.readFile(file);
  const init = await request('YouTube', 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status,paidProductPlacementDetails', {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(video.length) },
    body: JSON.stringify(metadata(script, caption)),
  });
  if (!init.ok) throw new Error(`YouTube: ${(await init.json().catch(() => null))?.error?.message || `HTTP ${init.status}`}`);
  const r = await json('YouTube อัปโหลด', init.headers.get('location'), { method: 'PUT', headers: { ...auth, 'Content-Type': 'video/mp4' }, body: video }, 900_000);
  const locked = r.status?.privacyStatus && r.status.privacyStatus !== cfg.youtube.privacy;
  return { id: r.id, state: 'published', url: `https://www.youtube.com/shorts/${r.id}`, message: locked ? `YouTube ตั้งเป็น ${r.status.privacyStatus} ให้` : '' };
}
