// @ts-check
/**
 * 參考畫面（影片第二局第 7166 格，120.011 秒，就是 /goal 那張圖）的版面細節：
 * 頂列的齒輪與笑臉、場次編號、聊天鈕、莊家方塊、桌面正中的鬧鐘（形狀與上下順序）。
 * 量法見 docs/compare.md 的「參考畫面的圖示」。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { VIDEO_HAND2 } from '../../src/core/taiwan/scripts/video-hand2.js';
import { bellOutline, buildScene, groundTruth } from '../../src/view/scene.js';
import * as L from '../../src/view/layout.js';

const FPS = 59.711;
const ref = buildScene(new ReplayModel(VIDEO_HAND2).frameAt(7166 / FPS));

test('頂列：白色實心齒輪 (1056,33) 齒尖半徑 22.75、笑臉 (1116,33.5) 半徑 21.75；場次後面是劇本自編的 14 字編號、字級 26', () => {
  const gear = ref.items.find((i) => i.type === 'icon' && i.name === 'gear');
  assert.deepEqual([gear?.cx, gear?.cy, gear?.size], [1056, 33, 45.5]);
  const face = ref.items.find((i) => i.type === 'circle' && i.cx === 1116 && i.fill === '#ffffff');
  assert.equal(face?.r, 21.75);
  const title = ref.items.find((i) => i.type === 'text' && String(i.text).startsWith('場次'));
  assert.equal(title?.text, '場次 tHxNEvobLS2617');
  assert.equal(title?.size, 26);
  assert.equal(String(VIDEO_HAND1.room).length, 14);
  assert.equal(String(VIDEO_HAND2.room).length, 14);
});

test('聊天鈕：中心 (42.5,158) 半徑 42 的半透明圖，畫在人物與胡牌暗幕的上面；重播時頭像沒有輪到誰的光暈', () => {
  const btn = ref.items.findIndex((i) => i.type === 'chatButton');
  assert.ok(btn >= 0);
  assert.deepEqual([ref.items[btn].cx, ref.items[btn].cy, ref.items[btn].r], [42.5, 158, 42]);
  assert.ok(btn > ref.items.findIndex((i) => i.type === 'avatar'), '疊在左邊人物上面');
  // 影片的人物頭像不會因為輪到誰而發光（對家剛打出東，重播畫面三家都沒有光暈）
  assert.deepEqual(ref.items.filter((i) => i.type === 'avatar').map((i) => i.active), [false, false, false]);
  // 第一局第 5870 格（自摸大字時整個畫面暗 0.71）：聊天鈕沒有被壓暗
  const dim = buildScene(new ReplayModel(VIDEO_HAND1).frameAt(5870 / FPS)).items;
  const shade = dim.findIndex((i) => i.type === 'rect' && i.w === 1150 && i.h === 720 && String(i.fill).startsWith('rgba(0,0,0,'));
  assert.ok(shade >= 0);
  assert.ok(dim.findIndex((i) => i.type === 'chatButton') > shade);
});

test('莊家方塊：頂面菱形 765..807 × 260..288、側面厚 10.5；「莊」逆時針轉 45° 再壓扁；白色 ▲ 在 246.5..256', () => {
  const top = ref.items.find((i) => i.type === 'polygon' && i.fill === '#e10352');
  assert.deepEqual(top?.points, [[786, 260], [807, 274], [786, 288], [765, 274]]);
  const glyph = ref.items.find((i) => i.type === 'text' && i.text === '莊' && i.rotate);
  assert.equal(glyph?.rotate.angle, -Math.PI / 4);
  assert.equal(glyph?.squashY.k, 0.75);
  const arrow = ref.items.find((i) => i.type === 'polygon' && i.fill === '#fdfafe');
  assert.deepEqual(arrow?.points, [[786, 246.5], [793.75, 256], [778.25, 256]]);
  assert.deepEqual(groundTruth(ref).find((g) => g.type === 'dealer')?.bounds, [765, 260, 42, 38.5]);
});

test('桌面正中的鬧鐘：金框 37.6、Arial 粗體數字；鈴比半圓飽滿（影片左鈴 533..551 × 336..355）、左右對稱；畫在提示列上緣的漸暗之上', () => {
  const items = ref.items;
  const ring = items.findIndex((i) => i.gt?.type === 'timer');
  assert.deepEqual([items[ring].cx, items[ring].cy, items[ring].r], [575, 377, 37.6]);
  const band = items.findIndex((i) => i.type === 'band');
  assert.ok(band >= 0 && ring > band, '鬧鐘在提示列之後才畫，不被那片漸暗壓暗');
  const digit = items.slice(ring).find((i) => i.type === 'text' && i.text === '4');
  assert.equal(digit?.family, 'num');
  assert.equal(digit?.y, 381.5);
  /** @param {number[][]} pts */
  const box = (pts) => [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
  const left = bellOutline(575, 377, -1, L.ALARM_CLOCK.bell);
  const [x0, x1, y0, y1] = box(left);
  assert.ok(Math.abs(x0 - 533) < 1 && Math.abs(x1 - 552) < 1.5 && Math.abs(y0 - 336) < 1 && Math.abs(y1 - 355.5) < 1.5, String(box(left)));
  const [rx0, rx1] = box(bellOutline(575, 377, 1, L.ALARM_CLOCK.bell));
  assert.ok(Math.abs(rx0 - (1150 - x1)) < 0.01 && Math.abs(rx1 - (1150 - x0)) < 0.01, '左右對稱');
  for (const [x, y] of left) assert.ok(Math.hypot(x - 575, y - 377) > 41, '鈴的斜邊跟金框中間留著描邊的縫');
});
