import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(ROOT, '.env');
if (!process.env.STUDIO_IGNORE_ENV_FILE && fs.existsSync(envFile)) process.loadEnvFile(envFile);

const env = (k, d = '') => (process.env[k] || '').trim() || d;

export const DATA = env('STUDIO_DATA', path.join(ROOT, 'data'));
export const ASSETS = path.join(ROOT, 'assets');
export const FONT = path.join(ASSETS, 'Kanit-SemiBold.ttf');

export const cfg = {
  port: Number(env('PORT', '8787')),
  claudeModel: 'claude-opus-5-6',
  anthropicKey: env('ANTHROPIC_API_KEY'),
  fal: {
    key: env('FAL_KEY'),
    imageEdit: env('FAL_IMAGE_EDIT_MODEL', 'google/nano-banana-2.1/edit'),
    image: env('FAL_IMAGE_MODEL', 'google/nano-banana-2.1'),
    video: env('FAL_VIDEO_MODEL', 'fal-ai/kling-video/v3/standard/image-to-video'),
    tts: env('FAL_TTS_MODEL', 'fal-ai/gemini-3.1-flash-tts'),
    swap: env('FAL_SWAP_MODEL', 'fal-ai/wan/v2.2-14b/animate/replace'),
  },
  shopee: {
    appId: env('SHOPEE_APP_ID'),
    secret: env('SHOPEE_SECRET'),
    endpoint: env('SHOPEE_ENDPOINT', 'https://open-api.affiliate.shopee.co.th/graphql'),
  },
  tts: {
    appKey: env('TTS_APP_KEY'),
    appSecret: env('TTS_APP_SECRET'),
    accessToken: env('TTS_ACCESS_TOKEN'),
    refreshToken: env('TTS_REFRESH_TOKEN'),
    base: 'https://open-api.tiktokglobalshop.com',
    authBase: 'https://auth.tiktok-shops.com',
  },
  tiktok: {
    clientKey: env('TIKTOK_CLIENT_KEY'),
    clientSecret: env('TIKTOK_CLIENT_SECRET'),
    mode: env('TIKTOK_MODE', 'inbox'),
    base: 'https://open.tiktokapis.com/v2',
  },
  facebook: {
    pageId: env('FB_PAGE_ID'),
    token: env('FB_PAGE_TOKEN'),
    version: env('FB_GRAPH_VERSION', 'v26.0'),
  },
  youtube: {
    clientId: env('YOUTUBE_CLIENT_ID'),
    clientSecret: env('YOUTUBE_CLIENT_SECRET'),
    privacy: env('YOUTUBE_PRIVACY', 'public'),
  },
};
