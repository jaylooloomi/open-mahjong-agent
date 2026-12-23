// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cropMask, encodePng, loadPng, placeAt } from '../../platform/png.js';

/** @param {number} w @param {number} h */
function noise(w, h) {
  const data = new Uint8ClampedArray(w * h * 4); let s = 7;
  for (let i = 0; i < data.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; data[i] = i % 4 === 3 ? 255 : (s >> 8) & 255; }
  return { width: w, height: h, data };
}

test('PNG 存檔再讀回來，像素完全一樣（一般與省空間兩種存法）', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'png-'));
  try {
    const im = noise(37, 23);
    for (const small of [false, true]) {
      const f = path.join(dir, `a${small}.png`);
      writeFileSync(f, encodePng(im, { small }));
      const back = loadPng(f);
      assert.equal(back.width, 37); assert.equal(back.height, 23);
      assert.deepEqual([...back.data], [...im.data]);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('裁切遮罩：只留指定區域，貼回原位後那些區域跟原圖一樣、其他是黑的', () => {
  const im = noise(40, 30);
  const { img, at } = cropMask(im, [[5, 6, 10, 8], [20, 10, 6, 6]]);
  const back = placeAt(img, at, 40, 30);
  const inside = (/** @type {number} */ x, /** @type {number} */ y) => (x >= 5 && x < 15 && y >= 6 && y < 14) || (x >= 20 && x < 26 && y >= 10 && y < 16);
  for (let y = 0; y < 30; y++) for (let x = 0; x < 40; x++) {
    const i = 4 * (y * 40 + x);
    for (let c = 0; c < 3; c++) assert.equal(back.data[i + c], inside(x, y) ? im.data[i + c] : 0, `${x},${y}`);
  }
});
