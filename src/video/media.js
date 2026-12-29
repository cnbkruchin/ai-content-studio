import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { request } from '../http.js';
import { FONT } from '../config.js';

const exec = promisify(execFile);
export const W = 1080, H = 1920, FPS = 30;

export async function ffmpeg(args, cwd) {
  try {
    await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd, maxBuffer: 8 << 20, timeout: 600_000 });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('ไม่พบโปรแกรม ffmpeg กรุณาติดตั้งก่อน (ดู README)');
    throw new Error(`ffmpeg: ${(e.stderr || e.message).trim().split('\n').slice(-3).join(' | ').slice(0, 500)}`);
  }
}

export async function duration(file) {
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const d = Number(stdout);
  if (!(d > 0)) throw new Error(`อ่านความยาวไฟล์ ${path.basename(file)} ไม่ได้`);
  return d;
}

export const exists = (f) => fs.access(f).then(() => true, () => false);

/** เขียนไฟล์ชั่วคราวแล้วเปลี่ยนชื่อ ไฟล์ที่ชื่อจริงมีอยู่จึงสมบูรณ์เสมอ ใช้เป็นแคชได้ */
export async function download(url, file, maxBytes = 300 << 20) {
  if (!/^https:\/\//.test(url)) throw new Error('ลิงก์ไฟล์ต้องเป็น https');
  const res = await request('ดาวน์โหลดไฟล์', url, {}, 300_000);
  if (!res.ok) throw new Error(`ดาวน์โหลดไฟล์ไม่ได้: HTTP ${res.status}`);
  const chunks = [];
  let n = 0;
  for await (const c of res.body) {
    n += c.length;
    if (n > maxBytes) throw new Error('ไฟล์ใหญ่เกินกำหนด');
    chunks.push(c);
  }
  await fs.writeFile(`${file}.part`, Buffer.concat(chunks));
  await fs.rename(`${file}.part`, file);
  return file;
}

/** แปลงภาพใด ๆ เป็น PNG ที่ ffmpeg อ่านได้จริง (เป็นการตรวจไฟล์ไปในตัว) */
export async function toPng(src, dest) {
  await ffmpeg(['-i', src, '-frames:v', '1', '-vf', "scale='min(1600,iw)':-2", '-f', 'image2', '-c:v', 'png', `${dest}.part`]);
  await fs.rename(`${dest}.part`, dest);
  return dest;
}

const segmenter = new Intl.Segmenter('th', { granularity: 'word' });
const width = (s) => s.replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, '').length; // สระบน/ล่างไม่กินที่

function fill(words, max) {
  const lines = [''];
  for (const w of words) {
    const last = lines.length - 1;
    if (width(lines[last] + w) > max && lines[last]) lines.push(w.trimStart());
    else lines[last] += w;
  }
  return lines.map((l) => l.trim()).filter(Boolean);
}

/** ตัดบรรทัดไทยตามคำ และเฉลี่ยความยาวให้ไม่เหลือคำโดดในบรรทัดท้าย */
export function wrapThai(text, max) {
  const words = [];
  for (const { segment, isWordLike } of segmenter.segment(text.trim())) {
    if (!isWordLike && segment.trim() && words.length) words[words.length - 1] += segment; // เครื่องหมายติดกับคำหน้า
    else words.push(segment);
  }
  const widest = fill(words, max);
  for (let m = Math.ceil(width(text) / widest.length); m < max; m++) {
    const lines = fill(words, m);
    if (lines.length === widest.length) return lines;
  }
  return widest;
}

/** แบ่งคำพูดเป็นช่วงละไม่เกิน 2 บรรทัด */
export function subtitleChunks(text, max = 20) {
  const lines = wrapThai(text, max);
  const out = [];
  for (let i = 0; i < lines.length; i += 2) out.push(lines.slice(i, i + 2));
  return out;
}

const stamp = (t) => {
  const cs = Math.round(t * 100);
  const p = (n) => String(n).padStart(2, '0');
  return `${Math.floor(cs / 360000)}:${p(Math.floor(cs / 6000) % 60)}:${p(Math.floor(cs / 100) % 60)}.${p(cs % 100)}`;
};
const clean = (s) => s.replace(/[{}\\\r\n]/g, ' ');

/** ซับไตเติล ASS: libass จัดสระ/วรรณยุกต์ไทยได้ถูกต้อง */
export function buildAss(scenes) {
  let t = 0;
  const ev = [];
  for (const s of scenes) {
    const chunks = subtitleChunks(s.voice);
    const total = chunks.reduce((n, c) => n + width(c.join('')), 0) || 1;
    let at = t;
    for (const c of chunks) {
      const d = (s.speech * width(c.join(''))) / total;
      ev.push(`Dialogue: 0,${stamp(at)},${stamp(at + d)},Sub,,0,0,0,,${c.map(clean).join('\\N')}`);
      at += d;
    }
    t += s.length;
  }
  ev.push(`Dialogue: 1,${stamp(0)},${stamp(t)},Tag,,0,0,0,,โฆษณา · สร้างด้วย AI`);
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,Kanit SemiBold,84,&H00FFFFFF,&H00FFFFFF,&H00201810,&H00000000,0,0,0,0,100,100,0,0,1,7,0,2,70,70,480,1
Style: Tag,Kanit SemiBold,34,&H00FFFFFF,&H00FFFFFF,&H00201810,&H00000000,0,0,0,0,100,100,0,0,1,3,0,7,48,48,150,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${ev.join('\n')}
`;
}

/**
 * รวมฉากเป็นวิดีโอเดียว scenes: [{ clip, audio|null, voice, speech, length }]
 * ทุก path ที่อยู่ใน filter เป็นชื่อไฟล์ใน dir เพื่อเลี่ยงปัญหาอักขระพิเศษ
 */
export async function assemble(scenes, dir, out) {
  await fs.writeFile(path.join(dir, 'subs.ass'), buildAss(scenes));
  await fs.mkdir(path.join(dir, 'fonts'), { recursive: true });
  await fs.copyFile(FONT, path.join(dir, 'fonts', path.basename(FONT)));
  const args = [], graph = [];
  scenes.forEach((s, i) => {
    args.push('-i', s.clip);
    if (s.audio) args.push('-i', s.audio);
    else args.push('-f', 'lavfi', '-t', String(s.length), '-i', 'anullsrc=r=48000:cl=stereo');
    const v = i * 2, L = s.length.toFixed(3);
    graph.push(`[${v}:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${FPS},setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=30,trim=duration=${L},setpts=PTS-STARTPTS[v${i}]`);
    graph.push(`[${v + 1}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${L},asetpts=PTS-STARTPTS[a${i}]`);
  });
  const voiced = scenes.some((s) => s.audio);
  graph.push(`${scenes.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${scenes.length}:v=1:a=1[v][a]`);
  graph.push('[v]ass=subs.ass:fontsdir=fonts[vo]', `[a]${voiced ? 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000' : 'anull'}[ao]`);
  await ffmpeg([...args, '-filter_complex', graph.join(';'), '-map', '[vo]', '-map', '[ao]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000',
    '-movflags', '+faststart', '-f', 'mp4', `${out}.part`], dir);
  await fs.rename(path.resolve(dir, `${out}.part`), path.resolve(dir, out));
}

