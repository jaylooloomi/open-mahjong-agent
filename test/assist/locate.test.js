import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locateCanvas } from '../../src/assist/locate.js';

/** 底色畫面，上方可選一條工具列，中間貼一塊「畫布」（亮色，邊緣夾一些接近底色的點）。 */
function screen(W, H, rect, toolbar = 0) {
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([13, 15, 18, 255], i * 4);
  for (let y = 0; y < toolbar; y++) for (let x = 0; x < W; x++) data.set([30, 34, 40, 255], (y * W + x) * 4);
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const dark = (x + y) % 7 === 0;
      data.set(dark ? [14, 16, 18, 255] : [20 + (x % 50), 90, 60, 255], (y * W + x) * 4);
    }
  }
  return { width: W, height: H, data };
}

test('locateCanvas：四周留底色', () => {
  const r = locateCanvas(screen(1400, 900, { x: 200, y: 150, w: 920, h: 576 }, 40));
  assert.ok(r);
  assert.deepEqual([r.x, r.y, r.w, r.h], [200, 150, 920, 576]);
  assert.ok(Math.abs(r.sx - 0.8) < 0.001 && Math.abs(r.sy - 0.8) < 0.001);
});

test('locateCanvas：塞滿寬度、上下留底色', () => {
  const r = locateCanvas(screen(1150, 840, { x: 0, y: 80, w: 1150, h: 720 }, 40));
  assert.ok(r);
  assert.deepEqual([r.x, r.y, r.w, r.h], [0, 80, 1150, 720]);
});

test('locateCanvas：塞滿高度、上方緊貼較寬的工具列', () => {
  const r = locateCanvas(screen(1600, 760, { x: 225, y: 40, w: 1150, h: 720 }, 40));
  assert.ok(r);
  assert.deepEqual([r.x, r.y, r.w, r.h], [225, 40, 1150, 720]);
});

test('locateCanvas：底色沒有夾住（貼齊畫面邊界）就不算', () => {
  assert.equal(locateCanvas(screen(1150, 760, { x: 0, y: 40, w: 1150, h: 720 }, 40)), null);
});

test('locateCanvas：沒有畫布回傳 null', () => {
  assert.equal(locateCanvas(screen(800, 600, { x: 0, y: 0, w: 0, h: 0 })), null);
});

test('locateCanvas：底色不是 #0d0f12 也找得到', () => {
  const img = screen(1400, 900, { x: 200, y: 150, w: 920, h: 576 }, 40);
  for (let i = 0; i < img.width * img.height; i++) if (img.data[i * 4] === 13) img.data.set([7, 27, 34, 255], i * 4);
  const r = locateCanvas(img);
  assert.ok(r);
  assert.deepEqual([r.x, r.y, r.w, r.h], [200, 150, 920, 576]);
});

test('locateCanvas：包住畫布、比例也接近的外框不算', () => {
  // 外框 1200×750（含工具列），裡面再留底色放 920×576 的畫布
  const img = screen(1300, 850, { x: 50, y: 50, w: 1200, h: 751 });
  for (let y = 120; y < 120 + 600; y++) for (let x = 140; x < 140 + 1010; x++) img.data.set([13, 15, 18, 255], (y * 1300 + x) * 4);
  for (let y = 132; y < 132 + 576; y++) for (let x = 185; x < 185 + 920; x++) img.data.set([20 + (x % 50), 90, 60, 255], (y * 1300 + x) * 4);
  const r = locateCanvas(img);
  assert.ok(r);
  assert.deepEqual([r.x, r.y, r.w, r.h], [185, 132, 920, 576]);
});
