import * as tiktok from './tiktok.js';
import * as facebook from './facebook.js';
import * as youtube from './youtube.js';

export const publishers = { tiktok, facebook, youtube };
export const statuses = () => Object.fromEntries(Object.entries(publishers).map(([k, p]) => [k, p.status()]));
