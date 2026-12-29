import fs from 'node:fs/promises';
import path from 'node:path';
import { createFalClient } from '@fal-ai/client';
import { cfg } from '../config.js';
import { download, exists } from './media.js';

export const configured = () => Boolean(cfg.fal.key);
let client;
const fal = () => (client ??= createFalClient({ credentials: cfg.fal.key }));

export const VOICES = ['Kore', 'Puck', 'Charon', 'Zephyr', 'Aoede', 'Leda', 'Orus', 'Fenrir'];

async function call(model, input) {
  try {
    const r = await fal().subscribe(model, { input, logs: false, timeout: 20 * 60_000 });
    return r.data;
  } catch (e) {
    const d = e.body?.detail;
    throw new Error(`fal (${model}): ${Array.isArray(d) ? d.map((x) => x.msg).join(', ') : d || e.message}`);
  }
}

export async function upload(file, type) {
  return fal().storage.upload(new File([await fs.readFile(file)], path.basename(file), { type }));
}

export async function speech({ out, text, voice }) {
  if (await exists(out)) return;
  const r = await call(cfg.fal.tts, {
    prompt: text,
    style_instructions: 'Speak natural conversational Thai, warm and upbeat, at a brisk but clear pace.',
    language_code: 'Thai (Thailand)',
    voice,
    output_format: 'mp3',
  });
  await download(r.audio.url, out);
}

/** ภาพเริ่มฉาก: วางสินค้าจริง (และตัวละคร) ลงในฉากที่บทกำหนด */
export async function keyframe({ out, product, character, visual, look }) {
  if (await exists(out)) return;
  const who = character
    ? 'The first image is the product. The second image is the presenter: keep the same face, hair and build.'
    : 'The image is the product. Do not show any face.';
  const r = await call(cfg.fal.imageEdit, {
    prompt: `Photorealistic vertical video frame. ${who} Keep the product exactly as shown: same shape, colour, proportions, label and logo. Scene: ${visual}. Look: ${look}. No captions, no added text, no watermark.`,
    image_urls: character ? [product, character] : [product],
    aspect_ratio: '9:16',
    resolution: '2K',
    output_format: 'png',
    num_images: 1,
  });
  await download(r.images[0].url, out);
}

export async function animate({ out, frame, visual, look, seconds }) {
  if (await exists(out)) return;
  const r = await call(cfg.fal.video, {
    start_image_url: await upload(frame, 'image/png'),
    prompt: `${visual}. ${look}. One continuous shot, natural human movement, mouth closed or softly smiling, not talking. The product keeps its exact shape and label.`,
    negative_prompt: 'text, subtitles, watermark, extra fingers, deformed hands, warped product, blur, talking',
    duration: String(Math.min(15, Math.max(3, Math.ceil(seconds)))),
    generate_audio: false,
  });
  await download(r.video.url, out);
}

/** Character Swap: เปลี่ยนคนในคลิปเดิม โดยคงท่าทาง ฉาก และแสงไว้ */
export async function swapCharacter({ out, clip, character }) {
  if (await exists(out)) return;
  const r = await call(cfg.fal.swap, {
    video_url: await upload(clip, 'video/mp4'),
    image_url: await upload(character, 'image/png'),
    resolution: '720p',
    video_quality: 'high',
  });
  await download(r.video.url, out);
}

/** สร้างหน้าตัวละครใหม่ที่ไม่ใช่คนจริง */
export async function createCharacter({ out, description }) {
  const r = await call(cfg.fal.image, {
    prompt: `Photorealistic waist-up portrait of a fictional adult aged 25 or older who does not resemble any real or famous person. ${description}. Fully clothed in everyday clothes, facing camera, relaxed hands visible, plain light background, natural skin texture, soft daylight.`,
    aspect_ratio: '3:4',
    resolution: '2K',
    output_format: 'png',
    num_images: 1,
  });
  await download(r.images[0].url, out);
}
