// @ts-check
/** 用標註好的手牌截圖（assets/tiles）學每種牌的樣板。學一次要好幾秒，可以存成快取檔，各執行緒直接讀。 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DIM, tileVector } from '../../src/vision/tiles.js';
import { tileShots, tilesStamp } from './assets.js';
import { layout } from './layout.js';

/** @typedef {import('../../src/vision/tiles.js').TileTemplates} TileTemplates */

/** 上下位移幾像素各取一次，畫面稍微偏了也認得 */
const SHIFTS = [-6, -3, 0, 3, 6];

/**
 * 學樣板。part：只取牌面的一段（從上面 from 開始、高 h），牌河的小牌用。
 * @param {{from:number, h:number}} [part] @param {ReturnType<typeof tileShots>} [shots] @returns {TileTemplates}
 */
export function train(part, shots = tileShots()) {
  const { slots, face } = layout.hand, pop = layout.pop.train;
  const from = part?.from ?? 0, h = part?.h ?? face.h;
  /** @type {TileTemplates} */
  const T = {};
  for (const { im, shot } of shots) {
    [...shot.hand, shot.drawn].forEach((label, k) => {
      if (label) for (const dy of SHIFTS) (T[label] ??= []).push(tileVector(im, [slots[k] + face.dx, face.y + dy + from, face.w, h]));
    });
    if (!shot.pop) continue;
    // 放大圈裡的大牌：同一段換算成大牌的比例
    const { cx, cy, label } = shot.pop, zoom = pop.h / face.h;
    for (let x = cx + pop.dx[0]; x <= cx + pop.dx[1]; x += pop.dx[2]) for (let y = cy + pop.dy[0]; y <= cy + pop.dy[1]; y += pop.dy[2]) {
      (T[label] ??= []).push(tileVector(im, [x, Math.round(y + from * zoom), pop.w, Math.round(h * zoom)]));
    }
  }
  return T;
}

/**
 * 同 train；cacheDir 有給就存成檔案（樣板圖或標註有改，內容指紋不同，會自動重算）。
 * @param {string|null} [cacheDir] @param {{from:number, h:number}} [part] @returns {TileTemplates}
 */
export function loadTiles(cacheDir = null, part) {
  if (!cacheDir) return train(part);
  const file = path.join(cacheDir, part ? `tiles-${part.from}-${part.h}.bin` : 'tiles.bin'), stamp = `${tilesStamp()}|3`;
  if (existsSync(file)) {
    try {
      const buf = readFileSync(file), len = buf.readUInt32LE(0);
      const head = JSON.parse(buf.subarray(4, 4 + len).toString('utf8'));
      if (head.stamp === stamp) {
        const data = new Float32Array(buf.buffer.slice(buf.byteOffset + 4 + len));
        /** @type {TileTemplates} */
        const T = {};
        let off = 0;
        for (const [label, n] of head.counts) T[label] = Array.from({ length: n }, () => data.subarray(off, (off += DIM)));
        return T;
      }
    } catch { /* 壞掉就重算 */ }
  }
  const T = train(part);
  const counts = Object.entries(T).map(([label, vs]) => [label, vs.length]);
  const head = Buffer.from(JSON.stringify({ stamp, counts }), 'utf8'), len = Buffer.alloc(4);
  len.writeUInt32LE(head.length);
  const body = Object.values(T).flat().map((v) => Buffer.from(Float32Array.from(v).buffer));
  mkdirSync(cacheDir, { recursive: true });
  // 先寫暫存檔再改名：好幾條執行緒同時算，也不會讀到寫一半的檔
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
  writeFileSync(tmp, Buffer.concat([len, head, ...body]));
  // 別條執行緒正在讀那個檔時 Windows 不給改名：它已經寫好了，這份不用
  try { renameSync(tmp, file); } catch { rmSync(tmp, { force: true }); }
  return T;
}
