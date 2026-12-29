import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA } from '../config.js';
import { STYLES } from '../styles.js';
import * as fal from './fal.js';
import { slideshowClip, readingTime } from './slideshow.js';
import { assemble, download, duration, exists, ffmpeg, toPng } from './media.js';

export const jobDir = (id) => path.join(DATA, 'jobs', String(id));
export const characterFile = (c) => path.join(DATA, 'characters', c.image);

export function resolveEngine(setting) {
  if (setting === 'fal' && !fal.configured()) throw new Error('ยังไม่ได้ใส่ FAL_KEY จึงสร้างวิดีโอ AI ไม่ได้');
  return setting === 'auto' ? (fal.configured() ? 'fal' : 'slideshow') : setting;
}

async function productImage(product, dir) {
  const out = path.join(dir, 'product.png');
  if (await exists(out)) return out;
  if (product.source === 'demo') {
    // ภาพแทนสินค้าสมมติ
    await ffmpeg(['-f', 'lavfi', '-i', 'color=c=0xEDE6DA:s=1200x1200', '-vf', 'drawbox=x=300:y=300:w=600:h=600:color=0xC9B99B:t=fill,drawbox=x=300:y=300:w=600:h=120:color=0xA8916B:t=fill', '-frames:v', '1', out]);
    return out;
  }
  if (!product.image) throw new Error('สินค้านี้ไม่มีรูป');
  const raw = path.join(dir, 'product.raw');
  await download(product.image, raw, 30 << 20);
  return toPng(raw, out);
}

/** ฉากของงาน พร้อมเสียงและความยาว */
async function timeline(script, dir, engine, voice) {
  const scenes = [];
  for (const [i, s] of script.scenes.entries()) {
    const audio = engine === 'fal' ? path.join(dir, `voice-${i}.mp3`) : null;
    if (audio) await fal.speech({ out: audio, text: s.voice, voice });
    const speech = audio ? await duration(audio) : readingTime(s.voice);
    if (speech > 14.6) throw new Error(`ฉาก ${i + 1} พูดนานเกิน 15 วินาที กรุณาย่อบท`);
    scenes.push({ ...s, audio, speech, length: speech + 0.35, clip: path.join(dir, `clip-${i}.mp4`) });
  }
  return scenes;
}

/** สร้างคลิปทั้งงาน ไฟล์ของแต่ละฉากเก็บไว้ ถ้าหยุดกลางคันจะทำต่อโดยไม่เสียเงินซ้ำ */
export async function renderJob({ id, script, product, character, style, engine, onProgress = () => {} }) {
  const dir = jobDir(id);
  await fs.mkdir(dir, { recursive: true });
  const st = STYLES[style];
  const image = await productImage(product, dir);
  onProgress('เสียงพากย์');
  const scenes = await timeline(script, dir, engine, character?.voice || 'Kore');
  const face = character ? characterFile(character) : null;
  const productUrl = engine === 'fal' ? await fal.upload(image, 'image/png') : null;
  const faceUrl = engine === 'fal' && face ? await fal.upload(face, 'image/png') : null;
  for (const [i, s] of scenes.entries()) {
    onProgress(`ฉาก ${i + 1}/${scenes.length}`);
    const withFace = s.kind === 'presenter' && face;
    if (engine === 'fal') {
      const frame = path.join(dir, `frame-${i}.png`);
      await fal.keyframe({ out: frame, product: productUrl, character: withFace ? faceUrl : null, visual: s.visual, look: st.look });
      await fal.animate({ out: s.clip, frame, visual: s.visual, look: st.look, seconds: s.length });
    } else {
      await slideshowClip({ out: s.clip, image, character: withFace ? face : null, length: s.length, accent: st.accent, index: i });
    }
  }
  return finish(scenes, dir, onProgress);
}

/** Character Swap: ใช้คลิปเดิมทุกฉาก เปลี่ยนเฉพาะฉากที่มีตัวละคร และพากย์ใหม่ด้วยเสียงของตัวละครใหม่ */
export async function renderSwap({ id, from, script, product, character, style, engine, onProgress = () => {} }) {
  const dir = jobDir(id), src = jobDir(from);
  await fs.mkdir(dir, { recursive: true });
  const st = STYLES[style];
  onProgress('เสียงพากย์');
  const scenes = await timeline(script, dir, engine, character.voice);
  const face = characterFile(character);
  for (const [i, s] of scenes.entries()) {
    onProgress(`สลับตัวละคร ฉาก ${i + 1}/${scenes.length}`);
    const original = path.join(src, `clip-${i}.mp4`);
    if (engine === 'slideshow') {
      const image = await productImage(product, dir);
      await slideshowClip({ out: s.clip, image, character: s.kind === 'presenter' ? face : null, length: s.length, accent: st.accent, index: i });
    } else if (s.kind === 'presenter') await fal.swapCharacter({ out: s.clip, clip: original, character: face });
    else if (!(await exists(s.clip))) await fs.copyFile(original, s.clip);
  }
  return finish(scenes, dir, onProgress);
}

async function finish(scenes, dir, onProgress) {
  onProgress('รวมคลิป');
  await assemble(scenes, dir, 'final.mp4');
  return 'final.mp4';
}

/** ลบไฟล์ฉากเมื่อแก้บท เพื่อไม่ให้ใช้ของเก่าที่ไม่ตรงบท */
export async function clearRender(id) {
  await fs.rm(jobDir(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); // Windows ลบไม่ได้ทันทีถ้าเบราว์เซอร์กำลังอ่านวิดีโอ
}
