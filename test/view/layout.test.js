// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../../src/view/layout.js';
import { INTRO } from '../../src/view/intro-scenes.js';

test('手牌槽位與參考畫面一致：x = round(7 + 65.625 × i)，第 17 張在 1076', () => {
  assert.equal(L.WIDTH, 1150);
  assert.equal(L.HEIGHT, 720);
  assert.equal(L.handSlotX(0), 7);
  assert.equal(L.handSlotX(1), 73);
  assert.equal(L.handSlotX(8), 532);
  assert.equal(L.handSlotX(15), 991);
  assert.deepEqual(L.HAND_SLOT_X, Array.from({ length: 16 }, (_, i) => Math.round(7 + 65.625 * i)));
  assert.equal(L.HAND.extraX, 1076);
  assert.equal(L.HAND.top, 556);
  assert.equal(L.HAND.top + L.HAND.tileH, 669);
  // 相鄰兩張不重疊
  for (let i = 1; i < 16; i++) assert.ok(L.handSlotX(i) - L.handSlotX(i - 1) >= L.HAND.tileW);
  assert.ok(L.HAND.extraX - L.handSlotX(15) >= L.HAND.tileW);
});

test('暗手靠右排：副露 m 組時從第 3m 槽開始，不碰到副露', () => {
  for (let m = 0; m <= 5; m++) {
    const cap = L.bottomHandCapacity(m);
    assert.equal(cap, 16 - 3 * m);
    const xs = L.bottomHandXs(m, cap);
    assert.equal(xs.length, cap);
    if (cap > 0) assert.equal(xs[0], L.handSlotX(3 * m));
    if (m > 0 && cap > 0) {
      const lastMeldEnd = L.MELD.starts[m - 1] + 2 * L.MELD.pitch + L.MELD.tileW;
      assert.ok(xs[0] >= lastMeldEnd, `副露 ${m} 組時手牌與副露重疊`);
    }
  }
});

test('座位與畫面位置互換：下家在右、對家在上、上家在左；旁觀時座位 0 在下', () => {
  assert.equal(L.relativePosition(1, 0), L.POSITION.RIGHT);
  assert.equal(L.relativePosition(2, 0), L.POSITION.TOP);
  assert.equal(L.relativePosition(3, 0), L.POSITION.LEFT);
  assert.equal(L.relativePosition(0, 2), L.POSITION.TOP);
  for (let viewer = -1; viewer < 4; viewer++) {
    for (let seat = 0; seat < 4; seat++) {
      assert.equal(L.seatAtPosition(L.relativePosition(seat, viewer), viewer), seat);
    }
  }
  for (let seat = 0; seat < 4; seat++) assert.equal(L.relativePosition(seat, -1), seat);
});

test('等比縮放置中，fixedScale = 1 為原尺寸', () => {
  assert.deepEqual(L.letterbox(1150, 720), { scale: 1, width: 1150, height: 720, offsetX: 0, offsetY: 0 });
  const wide = L.letterbox(2300, 720);
  assert.equal(wide.scale, 1);
  assert.equal(wide.offsetX, 575);
  assert.equal(wide.offsetY, 0);
  const small = L.letterbox(575, 720);
  assert.equal(small.scale, 0.5);
  assert.equal(small.height, 360);
  assert.equal(small.offsetY, 180);
  const fixed = L.letterbox(800, 600, 1);
  assert.equal(fixed.width, 1150);
  assert.equal(fixed.offsetX, 0);
  assert.equal(L.letterbox(0, 500).scale, 0);
  assert.deepEqual(L.toLogical(287.5, 180, 575, 360), { x: 575, y: 360 });
});

test('牌河：位置照參考影片（每張 35×51、間距 36），下方第二排從花牌後開始', () => {
  // 影片第三局：你打到第 10 張還在同一排；第十七局第 14 張（三萬）也還在同一排；第二排從花牌後開始到 8 張寬
  const bottom = L.riverPositions(L.POSITION.BOTTOM, 16);
  assert.deepEqual(bottom[0], { x: 252, y: 440, row: 0 });
  assert.deepEqual(bottom[9], { x: 252 + 9 * 36, y: 440, row: 0 });
  assert.deepEqual(bottom[13], { x: 252 + 13 * 36, y: 440, row: 0 });
  assert.deepEqual(bottom[14], { x: 252, y: 480, row: 1 });
  assert.equal(L.riverPositions(L.POSITION.BOTTOM, 16, 3)[14].x, 252 + 3 * 36);
  assert.equal(L.riverPositions(L.POSITION.BOTTOM, 22).at(-1)?.x, 252 + 7 * 36, '第二排滿了是 8 張');
  // 影片第一局：對家 7 張、左右 6 張都還在同一排
  const top = L.riverPositions(L.POSITION.TOP, 7);
  assert.deepEqual(top.map((p) => p.x), [721, 685, 649, 613, 577, 541, 505]);
  assert.ok(top.every((p) => p.y === 237));
  assert.deepEqual(L.riverPositions(L.POSITION.RIGHT, 6).map((p) => [p.x, p.y]), [805, 769, 733, 697, 661, 625].map((x) => [x, 318]));
  assert.deepEqual(L.riverPositions(L.POSITION.LEFT, 6).map((p) => [p.x, p.y]), [313, 349, 385, 421, 457, 493].map((x) => [x, 318]));
  assert.ok(L.RIVER_GRIDS.every((g) => g.w === 35 && g.h === 51));
});

test('左右兩家的牌河兩排（7 + 7）放滿之後接第三排，從第一格起（影片第十局第 15 張）', () => {
  for (const position of [L.POSITION.LEFT, L.POSITION.RIGHT]) {
    const g = L.RIVER_GRIDS[position];
    const spots = L.riverPositions(position, 15);
    assert.deepEqual(spots.map((p) => p.row), [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2]);
    assert.deepEqual([spots[14].x, spots[14].y], [g.x, g.y + 2 * g.dy]);
  }
});

test('你和對家的牌河超過兩排時壓縮間距，仍留在原本的區域', () => {
  for (const position of [L.POSITION.BOTTOM, L.POSITION.TOP]) {
    const g = L.RIVER_GRIDS[position];
    const lo = Math.min(g.x, g.x + (g.cols - 1) * g.dx);
    const hi = Math.max(g.x, g.x + (g.cols - 1) * g.dx);
    for (const count of [g.cols * 2 + 1, 24, 30]) {
      const spots = L.riverPositions(position, count);
      assert.equal(spots.length, count);
      for (const s of spots) {
        assert.ok(s.x >= lo - 1e-9 && s.x <= hi + 1e-9, `位置 ${position} 張數 ${count} 超出範圍：${s.x}`);
        assert.ok(s.row === 0 || s.row === 1);
      }
    }
  }
});

test('下方花牌不與第二排牌河重疊；超過五張時壓縮，佔的寬度不變', () => {
  for (let flowers = 1; flowers <= 8; flowers++) {
    const spots = L.riverPositions(L.POSITION.BOTTOM, 24, flowers);
    const lastFlower = L.bottomFlowerRect(flowers - 1, flowers);
    const firstRow1 = spots.find((s) => s.row === 1);
    assert.ok(firstRow1 && firstRow1.x >= lastFlower.x + lastFlower.w, `花牌 ${flowers} 張時重疊`);
    assert.ok(spots.filter((s) => s.row === 1).length >= 4, `花牌 ${flowers} 張時第二排至少 4 格`);
  }
  assert.equal(L.bottomFlowerRect(7, 8).x, L.bottomFlowerRect(4, 5).x);
  assert.equal(L.bottomFlowerRect(2, 3).x, L.FLOWER.x + 2 * L.FLOWER.dx);
});

test('對手牌架：上方由右往左（對家自己的左手邊在畫面右側），左右兩家越近越大', () => {
  assert.equal(L.rackSlot(L.POSITION.TOP, 16).x, 396);
  assert.equal(L.rackSlot(L.POSITION.TOP, 0).x, 396 + 24.75 * 16);
  assert.equal(L.rackSlot(L.POSITION.TOP, 17).x, 352);
  assert.ok(L.rackSlot(L.POSITION.LEFT, 16).scale > L.rackSlot(L.POSITION.LEFT, 0).scale);
  assert.ok(L.rackSlot(L.POSITION.RIGHT, 0).scale > L.rackSlot(L.POSITION.RIGHT, 16).scale);
});

test('牌局中別家的副露（量自影片第五局第 29250 格）：上家從遠端、下家從近端一組組平躺，組與組之間隔開；對家靠右一排', () => {
  const near = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ tol) => assert.ok(Math.abs(a - b) <= tol, `${a} 跟 ${b} 差太多`);
  // 上家：接縫 199.5、209.5、220.5 | 235.5、247.75、260.5 | 277.5、291.5、305.5，到 319
  const left = (/** @type {number} */ k, /** @type {number} */ j) => L.meldQuad(L.POSITION.LEFT, k, j);
  [[0, 0, 199.5], [0, 1, 209.5], [0, 2, 220.5], [1, 0, 235.5], [1, 1, 247.75], [1, 2, 260.5], [2, 0, 277.5], [2, 1, 291.5], [2, 2, 305.5]]
    .forEach(([k, j, y]) => near(left(k, j).farOuter[1], y, 1));
  near(left(2, 2).nearOuter[1] + 1, 319, 1);
  // 牌面外緣、內緣（第 29250 格逐列量白色牌面的兩端）
  near(left(0, 1).farOuter[0], 284, 1);
  near(left(2, 2).farInner[0], 254.5, 1);
  // 組裡的接縫 1 px，組與組之間多空一截（前一張近端那一面露出來）
  assert.ok(left(1, 0).farOuter[1] - left(0, 2).nearOuter[1] > 3);
  assert.ok(left(0, 1).farOuter[1] - left(0, 0).nearOuter[1] <= 1);
  // 下家：第一組在最近（440、456、474.5，到 494.5），第二組 384、398、414，第三組從 341
  const right = (/** @type {number} */ k, /** @type {number} */ j) => L.meldQuad(L.POSITION.RIGHT, k, j);
  [[0, 2, 440], [0, 1, 456], [0, 0, 474.5], [1, 2, 384], [1, 1, 398], [1, 0, 414], [2, 2, 341]].forEach(([k, j, y]) => near(right(k, j).farOuter[1], y, 2));
  near(right(0, 0).nearOuter[1] + 1, 494.5, 1);
  near(right(0, 0).nearOuter[0], 1061, 1);
  // 該家自己的左→右：上家遠→近、下家近→遠
  assert.ok(left(0, 0).farOuter[1] < left(0, 2).farOuter[1]);
  assert.ok(right(0, 0).farOuter[1] > right(0, 2).farOuter[1]);
  // 對家：第一組 727.5–794.5、第二組 653.5–720.5，對家自己的第一張在畫面最右邊；槓的第四張疊在中間那張上面
  assert.deepEqual([0, 1, 2].map((j) => Math.round(L.topMeldRect(0, j).x * 2) / 2), [772, 750, 727.5]);
  assert.equal(Math.round(L.topMeldRect(1, 2).x * 2) / 2, 653.5);
  const r = L.topMeldRect(0, 0);
  assert.deepEqual([r.y, r.y + r.h - L.MELD_STRIP.top.edge, r.y + r.h], [192.5, 222.5, 226.5]);
  assert.equal(L.topMeldRect(0, 3).x, L.topMeldRect(0, 1).x);
  assert.equal(L.topMeldRect(0, 3).y, 192.5 - 12.5);
});

test('對手花牌列不碰到牌河與牌架', () => {
  /** @param {{x:number,y:number,w:number,h:number}} a @param {{x:number,y:number,w:number,h:number}} b */
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const position of [L.POSITION.RIGHT, L.POSITION.TOP, L.POSITION.LEFT]) {
    const g = L.RIVER_GRIDS[position];
    const river = L.riverPositions(position, 14).map((p) => ({ x: p.x, y: p.y, w: g.w, h: g.h }));
    const rack = Array.from({ length: 18 }, (_, t) => L.rackSlot(position, Math.min(t, 17)));
    for (let i = 0; i < 8; i++) {
      const f = L.opponentFlowerRect(position, i, 8);
      for (const r of river) {
        // 參考影片：對家的花在牌河第一張後面，下緣被那張蓋住幾 px（牌河畫在花的前面）
        const behind = position === L.POSITION.TOP && f.y + f.h - r.y <= 10;
        assert.ok(!overlap(f, r) || behind, `位置 ${position} 第 ${i} 張花與牌河重疊`);
      }
      for (const r of rack) assert.ok(!overlap(f, r), `位置 ${position} 第 ${i} 張花與牌架重疊`);
    }
  }
});

test('左右牌架的斜帶不碰到同側的牌牆、花牌與牌河（全都在斜帶內緣朝桌心那一側）', () => {
  for (const position of [L.POSITION.LEFT, L.POSITION.RIGHT]) {
    const g = position === L.POSITION.LEFT ? L.SIDE_RACK.left : L.SIDE_RACK.right;
    const innerX = (/** @type {number} */ y) => g.inner[0] + g.inner[1] * (y - g.y0);
    /** 這一點在內緣朝桌心那側（左家在右邊、右家在左邊），留 1 px */
    const inside = (/** @type {number[]} */ p) => (position === L.POSITION.LEFT ? p[0] >= innerX(p[1]) + 1 : p[0] <= innerX(p[1]) - 1);
    const corners = (/** @type {{x:number,y:number,w:number,h:number}} */ r) => [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]];
    for (let j = 0; j < L.WALL.stacks; j++) {
      for (const part of L.wallStackShape(position, j, 2).parts) {
        for (const p of part.points) assert.ok(inside(p), `位置 ${position} 第 ${j} 墩碰到牌架 (${p})`);
      }
    }
    for (let i = 0; i < 8; i++) for (const p of corners(L.opponentFlowerRect(position, i, 8))) assert.ok(inside(p), `位置 ${position} 第 ${i} 張花碰到牌架`);
    const rg = L.RIVER_GRIDS[position];
    for (const r of L.riverPositions(position, 24)) for (const p of corners({ ...r, w: rg.w, h: rg.h })) assert.ok(inside(p), `位置 ${position} 牌河碰到牌架`);
  }
});

/** 牌牆每一墩（滿牆）的範圍 */
function fullWall(/** @type {number} */ position) {
  return Array.from({ length: L.WALL.stacks }, (_, j) => L.wallStackShape(position, j, 2).bounds);
}

test('牌牆：上下兩面照參考畫面的位置，墩序從牆主人的右手端數起', () => {
  const top = L.wallStackShape(L.POSITION.TOP, 0, 2).bounds;
  assert.equal(top.x, 326);
  assert.equal(top.y + top.h, 246);
  assert.equal(L.wallStackShape(L.POSITION.TOP, 17, 2).bounds.x, 326 + 17 * 14.9);
  const bottom = L.wallStackShape(L.POSITION.BOTTOM, 0, 2).bounds;
  assert.equal(bottom.x, 910);
  assert.equal(bottom.y + bottom.h, 514);
  assert.equal(L.wallStackShape(L.POSITION.BOTTOM, 17, 2).bounds.x, 570);
  // 只剩一張的墩比兩張的矮一張的厚度，底部不變
  const single = L.wallStackShape(L.POSITION.BOTTOM, 9, 1).bounds;
  assert.equal(single.y + single.h, 514);
  assert.equal(single.h, bottom.h - L.WALL.bottom.tile);
  // 左牆 j = 0 在近端（下方）、右牆 j = 0 在遠端（上方）：風車式排法
  assert.ok(L.wallStackShape(L.POSITION.LEFT, 0, 2).bounds.y > L.wallStackShape(L.POSITION.LEFT, 17, 2).bounds.y);
  assert.ok(L.wallStackShape(L.POSITION.RIGHT, 0, 2).bounds.y < L.wallStackShape(L.POSITION.RIGHT, 17, 2).bounds.y);
});

test('牌牆不碰到牌河（兩排滿）與四家的花', () => {
  /** @param {{x:number,y:number,w:number,h:number}} a @param {{x:number,y:number,w:number,h:number}} b */
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const walls = [0, 1, 2, 3].flatMap((position) => fullWall(position).map((b) => ({ position, b })));
  for (let position = 0; position < 4; position++) {
    const g = L.RIVER_GRIDS[position];
    const river = L.riverPositions(position, g.cols + g.cols2, 0).map((p) => ({ x: p.x, y: p.y, w: g.w, h: g.h }));
    for (const r of river) {
      for (const w of walls) {
        // 參考影片：對家牌河第一排在 y237，蓋在對家牌牆（中段牌墩下緣到 246）前面，最多 9 px（牌河在前、照樣看得到）；
        // 你的第一排第 10 張起下緣（牌底）蓋到下方牌牆左段牌墩的頂面 13 px（第三局你第 10 張還在同一排）
        const graze = (position === L.POSITION.TOP && w.position === L.POSITION.TOP && r.y === g.y && w.b.y + w.b.h - r.y <= 10)
          || (position === L.POSITION.BOTTOM && w.position === L.POSITION.BOTTOM && r.y === g.y && r.y + r.h - w.b.y <= 13);
        assert.ok(!overlap(r, w.b) || graze, `位置 ${position} 的牌河碰到位置 ${w.position} 的牌牆`);
      }
    }
  }
  for (let i = 0; i < 8; i++) {
    for (const w of walls) {
      assert.ok(!overlap(L.bottomFlowerRect(i, 8), w.b) || w.position === L.POSITION.BOTTOM, `下方第 ${i} 張花碰到牌牆`);
    }
    for (const position of [L.POSITION.RIGHT, L.POSITION.LEFT]) {
      const f = L.opponentFlowerRect(position, i, 8);
      for (const w of walls) assert.ok(!overlap(f, w.b), `位置 ${position} 第 ${i} 張花碰到位置 ${w.position} 的牌牆 ${JSON.stringify(f)} ${JSON.stringify(w.b)}`);
    }
  }
});

test('對話框都在畫面內，尾巴指向說話的那家', () => {
  for (let position = 0; position < 4; position++) {
    for (const w of [60, 124, 240]) {
      const r = L.chatBubbleRect(position, w);
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= L.WIDTH && r.y + r.h <= L.HEIGHT, `位置 ${position} 寬 ${w}`);
      const inside = r.tail.x >= r.x && r.tail.x <= r.x + r.w && r.tail.y >= r.y && r.tail.y <= r.y + r.h;
      assert.ok(!inside, `位置 ${position} 尾巴尖端在框身外`);
    }
  }
});

test('聽牌圓章（影片下家 73.469 宣告）：第 3 格才出現、彈出後每 2.7807 秒連跳兩下', () => {
  const F = 59.711;
  const age = (/** @type {number} */ k) => (k - 4387) / F;  // 宣告在第 4387 格
  assert.equal(L.readyBadgeMotion(age(4389)).scale, 0, '第 4389 格還沒出現');
  assert.ok(Math.abs(L.readyBadgeMotion(age(4390)).scale - 0.42) < 0.01, '第 4390 格出現（42%）');
  assert.ok(L.readyBadgeMotion(age(4398)).scale > 1.1, '第 8 格最大');
  assert.equal(L.readyBadgeMotion(age(4406)).scale, 1, '第 16 格回到原大小');
  // 影片看得到抬起的第一格（±1 格）：4538、4705、4871、5037、5202、5368、5535、5701
  for (const k of [4538, 4705, 4871, 5037, 5202, 5368, 5535, 5701]) {
    const lifted = [k - 1, k, k + 1].some((j) => L.readyBadgeMotion(age(j)).lift > 0);
    assert.ok(lifted, `第 ${k} 格附近在跳`);
    assert.equal(L.readyBadgeMotion(age(k - 3)).lift, 0, `第 ${k - 3} 格還沒跳`);
  }
});

test('上方那家的所在地標籤在右上剩餘張數正下方（量自影片第三到六局，外框 745..840 × 56..81）；名牌不壓到所在地與頂列', () => {
  const top = /** @type {NonNullable<typeof L.SEAT_SPOTS[number]>} */ (L.SEAT_SPOTS[L.POSITION.TOP]);
  assert.deepEqual({ ...top.location }, { x: 745, y: 56, w: 95, h: 25 });
  assert.deepEqual({ ...INTRO.pinSpots.top }, { ...top.location }, '開場抓位與牌局中是同一個標籤、同一個位置');
  const counter = L.TOP_BAR.counter;
  assert.ok(top.location.y >= counter.y + counter.h, '在剩餘張數下面');
  assert.ok(Math.abs(top.location.x + top.location.w / 2 - (counter.x + counter.w / 2)) <= 8, '跟剩餘張數左右大致對齊');
  /** @param {{x:number,y:number,w:number,h:number}} a @param {{x:number,y:number,w:number,h:number}} b */
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const spots = L.SEAT_SPOTS.filter((s) => s !== null);
  assert.equal(spots.length, 3);
  for (const spot of spots) {
    for (const other of spots) assert.ok(!overlap(spot.plate, other.location), '名牌不壓到任何一家的所在地');
    assert.ok(!overlap(spot.location, counter) && !overlap(spot.plate, counter), '不壓到剩餘張數');
    assert.ok(spot.plate.y >= L.TOP_BAR.height || spot.plate.x + spot.plate.w <= counter.x, '名牌不進頂列');
  }
});

test('對家牌河一排 10 張：第 11 張換到第二排最右（影片第七局 724.6 秒的北風在 x 721、y 277）', () => {
  const pos = L.riverPositions(L.POSITION.TOP, 12);
  assert.deepEqual([pos[9].x, pos[9].y, pos[9].row], [397, 237, 0]);
  assert.deepEqual([pos[10].x, pos[10].y, pos[10].row], [721, 277, 1]);
  assert.deepEqual([pos[11].x, pos[11].y], [685, 277]);
});
