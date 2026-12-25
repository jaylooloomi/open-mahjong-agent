// @ts-check
/** 瀏覽器有沒有書籤列，遊戲畫面會上下移：截圖要移回固定位置，點的時候換算回去 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasShift, shiftDown } from '../../platform/align.js';
import { pointer } from '../../scripts/live-options.js';

const C = { top: 168, bottom: 761, gray: 51 };
/** 上面是瀏覽器的工具列，中間是遊戲，上下留白 @param {number} up 遊戲往上移多少 @param {number} [bar] 工具列多高 */
function shot(up, bar = 121) {
  const im = { width: 100, height: 812, data: new Uint8Array(4 * 100 * 812) };
  for (let y = 0; y < 812; y++) im.data.fill(y < bar ? 40 : y >= C.top - up && y < C.bottom - up ? 60 + (y + up) % 190 : 51, 400 * y, 400 * (y + 1));
  return im;
}

test('看得出畫面上下移了多少，移回去就跟平常一樣', () => {
  assert.equal(canvasShift(shot(0), C), 0);
  const im = shot(17, 87);
  assert.equal(canvasShift(im, C), 17);
  assert.deepEqual(shiftDown(im, 17).data.subarray(400 * C.top, 400 * C.bottom), shot(0).data.subarray(400 * C.top, 400 * C.bottom));
  assert.equal(canvasShift(shot(-10), C), -10);
  assert.deepEqual(shiftDown(shot(-10), -10).data.subarray(400 * C.top, 400 * C.bottom), shot(0).data.subarray(400 * C.top, 400 * C.bottom));
});

test('看不出上下緣就不猜：高度不一樣、整張同色', () => {
  const cut = shot(0);
  cut.data.fill(51, 400 * 740, 400 * 761);
  assert.equal(canvasShift(cut, C), null);
  assert.equal(canvasShift({ ...cut, data: new Uint8Array(cut.data.length).fill(51) }, C), null);
});

test('點擊、滾輪要換算回視窗上真正的位置', async () => {
  /** @type {any[]} */
  const got = [];
  const io = pointer({ click: async (...a) => { got.push(a); }, wheel: async (...a) => { got.push(a); } }, '甲', () => 7, () => 17);
  await io.click(100, 500); await io.wheel(100, 500, -1);
  assert.deepEqual(got, [[7, 100, 483, '甲'], [7, 100, 483, -1, '甲']]);
});
