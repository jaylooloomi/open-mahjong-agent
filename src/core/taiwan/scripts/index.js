// @ts-check
/**
 * 可以重播的劇本清單（依 id 查）。
 */
import { VIDEO_HAND1 } from './video-hand1.js';
import { VIDEO_HAND2 } from './video-hand2.js';
import { VIDEO_HAND3 } from './video-hand3.js';
import { VIDEO_HAND4 } from './video-hand4.js';
import { VIDEO_HAND5 } from './video-hand5.js';
import { VIDEO_HAND6 } from './video-hand6.js';
import { VIDEO_HAND7 } from './video-hand7.js';
import { VIDEO_HAND8 } from './video-hand8.js';
import { VIDEO_HAND9 } from './video-hand9.js';
import { VIDEO_HAND10 } from './video-hand10.js';
import { VIDEO_HAND11 } from './video-hand11.js';
import { VIDEO_HAND12 } from './video-hand12.js';
import { VIDEO_HAND13 } from './video-hand13.js';
import { VIDEO_HAND14 } from './video-hand14.js';
import { VIDEO_HAND15 } from './video-hand15.js';
import { VIDEO_HAND16 } from './video-hand16.js';
import { VIDEO_HAND17 } from './video-hand17.js';
import { VIDEO_HAND18 } from './video-hand18.js';
import { VIDEO_HAND19 } from './video-hand19.js';
import { VIDEO_HAND20 } from './video-hand20.js';
import { VIDEO_HAND21 } from './video-hand21.js';
import { VIDEO_HAND22 } from './video-hand22.js';
import { VIDEO_HAND23 } from './video-hand23.js';
import { VIDEO_HAND24 } from './video-hand24.js';
import { VIDEO_HAND25 } from './video-hand25.js';
import { VIDEO_HAND26 } from './video-hand26.js';
import { VIDEO_HAND27 } from './video-hand27.js';
import { VIDEO_HAND28 } from './video-hand28.js';
import { VIDEO_HAND29 } from './video-hand29.js';
import { VIDEO_HAND30 } from './video-hand30.js';
import { VIDEO_HAND31 } from './video-hand31.js';

/** @typedef {import('../script.js').HandScript & Record<string, any>} AnyScript */

/** @type {Readonly<Record<string, AnyScript>>} */
export const SCRIPTS = Object.freeze({
  [VIDEO_HAND1.id]: VIDEO_HAND1, [VIDEO_HAND2.id]: VIDEO_HAND2, [VIDEO_HAND3.id]: VIDEO_HAND3, [VIDEO_HAND4.id]: VIDEO_HAND4,
  [VIDEO_HAND5.id]: VIDEO_HAND5, [VIDEO_HAND6.id]: VIDEO_HAND6, [VIDEO_HAND7.id]: VIDEO_HAND7, [VIDEO_HAND8.id]: VIDEO_HAND8, [VIDEO_HAND9.id]: VIDEO_HAND9, [VIDEO_HAND10.id]: VIDEO_HAND10,
  [VIDEO_HAND11.id]: VIDEO_HAND11,
  [VIDEO_HAND12.id]: VIDEO_HAND12,
  [VIDEO_HAND13.id]: VIDEO_HAND13,
  [VIDEO_HAND14.id]: VIDEO_HAND14,
  [VIDEO_HAND15.id]: VIDEO_HAND15,
  [VIDEO_HAND16.id]: VIDEO_HAND16,
  [VIDEO_HAND17.id]: VIDEO_HAND17,
  [VIDEO_HAND18.id]: VIDEO_HAND18,
  [VIDEO_HAND19.id]: VIDEO_HAND19,
  [VIDEO_HAND20.id]: VIDEO_HAND20,
  [VIDEO_HAND21.id]: VIDEO_HAND21,
  [VIDEO_HAND22.id]: VIDEO_HAND22,
  [VIDEO_HAND23.id]: VIDEO_HAND23,
  [VIDEO_HAND24.id]: VIDEO_HAND24,
  [VIDEO_HAND25.id]: VIDEO_HAND25,
  [VIDEO_HAND26.id]: VIDEO_HAND26,
  [VIDEO_HAND27.id]: VIDEO_HAND27,
  [VIDEO_HAND28.id]: VIDEO_HAND28,
  [VIDEO_HAND29.id]: VIDEO_HAND29,
  [VIDEO_HAND30.id]: VIDEO_HAND30,
  [VIDEO_HAND31.id]: VIDEO_HAND31,
});

/** @param {string} id @returns {AnyScript} */
export function scriptById(id) {
  const script = SCRIPTS[id];
  if (!script) throw new RangeError(`沒有這個劇本：${id}（可用：${Object.keys(SCRIPTS).join('、')}）`);
  return script;
}
