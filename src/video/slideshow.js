import { ffmpeg, W, H, FPS, exists } from './media.js';
import fs from 'node:fs/promises';

/** โหมดฟรี: ใช้ภาพสินค้าจริงเคลื่อนไหวช้า ๆ บนพื้นสีของสไตล์ + รูปตัวละครในฉากพูด */
export async function slideshowClip({ out, image, character, length, accent, index }) {
  if (await exists(out)) return;
  const frames = Math.ceil(length * FPS);
  const zoom = index % 2 ? `1.10-0.08*on/${frames}` : `1.02+0.08*on/${frames}`;
  const args = ['-f', 'lavfi', '-i', `color=c=${accent.replace('#', '0x')}:s=${W}x${H}:r=${FPS}:d=${length}`, '-i', image];
  if (character) args.push('-i', character);
  const graph = [
    `[1:v]scale=1840:1840:force_original_aspect_ratio=decrease,pad=1840:1840:(ow-iw)/2:(oh-ih)/2:white,zoompan=z='${zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=920x920:fps=${FPS}[p]`,
    `[0:v][p]overlay=80:300:shortest=0[b]`,
  ];
  if (character) {
    graph.push('[2:v]scale=360:360:force_original_aspect_ratio=increase,crop=360:360:(iw-360)/2:0,pad=376:376:8:8:white[c]', '[b][c]overlay=W-w-60:850[o]');
  } else graph.push('[b]null[o]');
  await ffmpeg([...args, '-filter_complex', graph.join(';'), '-map', '[o]', '-t', String(length), '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-f', 'mp4', `${out}.part`]);
  await fs.rename(`${out}.part`, out);
}

/** ความยาวฉากเมื่อไม่มีเสียงพากย์: ประมาณจากเวลาที่ใช้อ่าน */
export const readingTime = (text) => Math.min(8, Math.max(2.5, 1 + text.length / 14));
