// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScene, groundTruth } from '../../src/view/scene.js';
import { hitTest } from '../../src/view/hit-test.js';
import { FIXTURE_NAMES, buildFixture } from '../../src/view/fixtures.js';
import * as L from '../../src/view/layout.js';
import { LABELS, kindOf } from '../../src/core/tiles.js';

/** @typedef {import('../../src/view/scene.js').Scene} Scene */

/** @param {Scene} scene @param {string} area @param {number} [seat] */
const tilesIn = (scene, area, seat) => scene.items.filter((it) => it.type === 'tile' && it.gt?.area === area && (seat === undefined || it.gt.seat === seat));

const BOARD_AREAS = new Set(['hand', 'drawn', 'meld', 'flower', 'river', 'rack']);

test('自己的手牌照參考槽位排列，剛摸的牌在 x = 1076，選起的牌上浮', () => {
  const frame = buildFixture('turn');
  const scene = buildScene(frame);
  const hand = tilesIn(scene, 'hand', 0);
  assert.equal(hand.length, 16);
  hand.forEach((t, i) => assert.equal(t.x, L.handSlotX(i)));
  for (const t of hand) assert.equal(t.y, t.tileId === frame.ui.selectedTile ? L.HAND.top - L.HAND.raise : L.HAND.top);
  assert.ok(hand.some((t) => t.outline === 'selected'));
  const drawn = tilesIn(scene, 'drawn', 0);
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0].x, 1076);
  assert.equal(drawn[0].tileId, frame.observation.seats[0].drawn);
});

test('副露從參考起點 12.5、205 排列（牌距 57.5），槓的第四張疊在中間；暗手接在副露右邊', () => {
  const frame = buildFixture('opponentMelds');
  const scene = buildScene(frame);
  const melds = tilesIn(scene, 'meld', 0);
  const base = melds.filter((t) => t.y === L.MELD.top).map((t) => t.x);
  assert.deepEqual(base, [12.5, 70, 127.5, 205, 262.5, 320]);
  const raised = melds.filter((t) => t.y === L.MELD.raisedTop);
  assert.equal(raised.length, 1);
  assert.equal(raised[0].x, 205 + L.MELD.pitch);
  // 自己的暗槓：底下三張蓋著，上面那張看得到
  assert.ok(melds.filter((t) => t.x >= 205 && t.y === L.MELD.top).every((t) => t.kind === null));
  assert.notEqual(raised[0].kind, null);
  const hand = tilesIn(scene, 'hand', 0);
  assert.equal(hand.length, 10);
  hand.forEach((t, j) => assert.equal(t.x, L.handSlotX(6 + j)));
  assert.equal(tilesIn(scene, 'drawn', 0)[0].x, 1076);
});

test('可碰時只有碰與取消可按，停用的按鈕點不到', () => {
  const scene = buildScene(buildFixture('claim'));
  const buttons = groundTruth(scene).filter((g) => g.type === 'button' && g.area === 'actionBar');
  const enabled = Object.fromEntries(buttons.map((b) => [b.label, b.enabled]));
  assert.deepEqual(enabled, { 吃: false, 碰: true, 槓: false, 聽: false, 胡: false, 取消: true });
  assert.deepEqual(hitTest(scene, 317, 490), { kind: 'button', button: 'pong' });
  assert.equal(hitTest(scene, 137, 490), null);
  assert.deepEqual(hitTest(scene, 1035, 490), { kind: 'button', button: 'cancel' });
  // 吃碰時不能打牌：手牌沒有點擊區
  assert.equal(hitTest(scene, L.handSlotX(3) + 30, 600), null);
});

test('看不到的牌不帶牌種、也不帶實體 id', () => {
  for (const name of FIXTURE_NAMES) {
    const scene = buildScene(buildFixture(name));
    for (const it of scene.items) {
      if (it.type === 'tile' && it.kind == null) assert.equal(it.tileId, undefined, `${name} 的蓋牌帶了 id`);
      if (it.type === 'tile' && it.kind != null && it.tileId != null) assert.ok(it.kind >= 0 && it.kind < 42);
    }
  }
  const claim = buildScene(buildFixture('claim'));
  const racks = tilesIn(claim, 'rack');
  assert.equal(racks.length, 48);
  assert.ok(racks.every((t) => t.kind === null));
  // 對家暗槓：觀看者看不到，四張都是牌背
  const melds = buildScene(buildFixture('opponentMelds'));
  const topConcealedKong = tilesIn(melds, 'meld', 2).filter((t) => t.gt?.index !== undefined && t.gt.index >= 8);
  assert.equal(topConcealedKong.length, 4);
  assert.ok(topConcealedKong.every((t) => t.kind === null));
});

test('旁觀模式：座位 0 在下方，四家暗手都看得到', () => {
  const frame = buildFixture('spectator');
  const scene = buildScene(frame);
  const racks = tilesIn(scene, 'rack');
  assert.ok(racks.length > 0);
  assert.ok(racks.every((t) => t.kind !== null && t.tileId != null));
  assert.equal(tilesIn(scene, 'hand', 0).length, 10);
  // 左右兩家的牌側躺（旋轉 ±90°）
  assert.ok(tilesIn(scene, 'rack', 1).every((t) => t.rotation === -Math.PI / 2));
  assert.ok(tilesIn(scene, 'rack', 3).every((t) => t.rotation === Math.PI / 2));
});

test('被吃碰槓拿走的捨牌不留在牌河，後面的牌往前補', () => {
  const frame = buildFixture('opponentMelds');
  const scene = buildScene(frame);
  for (const seat of frame.observation.seats) {
    const shown = seat.discards.filter((d) => !d.claimed).map((d) => d.tile);
    const river = tilesIn(scene, 'river', seat.seat);
    assert.deepEqual(river.map((t) => t.tileId).sort((a, b) => a - b), [...shown].sort((a, b) => a - b));
    const position = L.relativePosition(seat.seat, frame.observation.viewer);
    const spots = L.riverPositions(position, shown.length);
    const byIndex = [...river].sort((a, b) => (a.gt?.index ?? 0) - (b.gt?.index ?? 0));
    byIndex.forEach((t, i) => assert.deepEqual([t.x, t.y], [spots[i].x, spots[i].y]));
  }
});

test('最新一張捨牌上方有長三角指標、尖端壓到牌的上緣（參考影片，不加外框）；宣告聽牌的捨牌有「聽」標記', () => {
  const frame = buildFixture('ready');
  const scene = buildScene(frame);
  const last = /** @type {{seat:number, tile:number}} */ (frame.observation.lastDiscard);
  assert.equal(scene.items.filter((it) => it.type === 'tile' && it.outline === 'latest').length, 0);
  const marks = scene.items.filter((it) => it.type === 'pointer' && it.forTileId === last.tile);
  assert.equal(marks.length, 1);
  const tile = scene.items.find((it) => it.type === 'tile' && it.tileId === last.tile);
  assert.ok(tile);
  // 影片：寬 24、高 24，停在最上面時尖端在牌上緣上方 1.5 px、比牌中心偏右 1 px
  assert.equal(marks[0].tipY, tile.y - 1.5);
  assert.equal(marks[0].cx, tile.x + tile.w / 2 + 1);
  assert.deepEqual([marks[0].w, marks[0].h], [24, 24]);
  // 落進牌河後一上一下地跳：先停 0.2 秒，0.34 秒等速往下 15 px、停 0.08 秒、0.32 秒回來、在上面停 0.28 秒
  const bob = (/** @type {number} */ age) => /** @type {number} */ (buildScene({ ...frame, ui: { ...frame.ui, pointerAge: age } }).items.find((it) => it.type === 'pointer' && it.forTileId === last.tile)?.tipY);
  assert.equal(bob(0.1), tile.y - 1.5);
  assert.ok(Math.abs(bob(0.37) - (tile.y - 1.5 + 7.5)) < 1e-9, '往下到一半');
  assert.equal(bob(0.6), tile.y - 1.5 + 15);
  assert.ok(Math.abs(bob(0.78) - (tile.y - 1.5 + 7.5)) < 1e-9, '回來到一半');
  assert.equal(bob(1.0), tile.y - 1.5);
  assert.ok(Math.abs(bob(1.39) - (tile.y - 1.5 + 7.5)) < 1e-9, '下一輪 1.02 秒後');
  const readyTile = frame.observation.seats[1].discards.find((d) => d.readyDeclared);
  assert.ok(readyTile);
  assert.ok(scene.items.some((it) => it.type === 'text' && it.text === '聽' && it.forTileId === readyTile.tile));
});

test('每種點擊目標都點得到（沒有被其他區域蓋住）', () => {
  const reachable = new Set();
  for (const name of FIXTURE_NAMES) {
    const scene = buildScene(buildFixture(name));
    for (const h of scene.hits) {
      if (!h.target) continue;
      const [x, y] = h.shape === 'circle' ? [h.cx, h.cy] : [h.x + h.w / 2, h.y + h.h / 2];
      if (JSON.stringify(hitTest(scene, x, y)) === JSON.stringify(h.target)) {
        reachable.add(h.target.kind === 'top' ? `top:${h.target.id}` : h.target.kind);
      }
    }
  }
  for (const kind of ['handTile', 'button', 'variant', 'settlementNext', 'closePanel', 'top:pause', 'top:autoPlay', 'top:scoreboard', 'top:settings', 'top:mode']) {
    assert.ok(reachable.has(kind), `點不到 ${kind}`);
  }
});

test('結算面板：點任何地方都是下一局，頂列仍可點', () => {
  const scene = buildScene(buildFixture('settlement'));
  assert.deepEqual(hitTest(scene, 575, 300), { kind: 'settlementNext' });
  assert.deepEqual(hitTest(scene, 40, 600), { kind: 'settlementNext' });
  assert.deepEqual(hitTest(scene, 575, 76 + 568 - 36), { kind: 'settlementNext' });
  assert.deepEqual(hitTest(scene, 1115, 33), { kind: 'top', id: 'mode' });
  assert.deepEqual(hitTest(scene, 100, 30), { kind: 'top', id: 'autoPlay' });
});

test('戰況與設定面板：擋住下面的牌，關閉鈕可點', () => {
  for (const name of ['scoreboard', 'settings']) {
    const scene = buildScene(buildFixture(name));
    assert.equal(hitTest(scene, L.handSlotX(5) + 30, 620), null, name);
    const close = groundTruth(scene).find((g) => g.type === 'button' && g.label === '關閉');
    assert.ok(close, name);
    const [x, y, w, h] = close.bounds;
    assert.deepEqual(hitTest(scene, x + w / 2, y + h / 2), { kind: 'closePanel' });
    assert.deepEqual(hitTest(scene, 205, 30), { kind: 'top', id: 'scoreboard' });
  }
});

test('一將結束時戰況面板有「繼續」（下一局）', () => {
  const frame = buildFixture('scoreboard');
  frame.observation.match.over = true;
  const scene = buildScene(frame);
  const cont = groundTruth(scene).find((g) => g.type === 'button' && g.label === '繼續');
  assert.ok(cont);
  const [x, y, w, h] = cont.bounds;
  assert.deepEqual(hitTest(scene, x + w / 2, y + h / 2), { kind: 'settlementNext' });
});

test('吃的組合取代五顆按鈕放在動作列，不蓋到自己的倒數', () => {
  const frame = buildFixture('chowVariants');
  const scene = buildScene(frame);
  const gt = groundTruth(scene);
  const panels = gt.filter((g) => g.type === 'button' && g.area === 'variants');
  assert.equal(panels.length, 3);
  assert.deepEqual(gt.filter((g) => g.type === 'button' && g.area === 'actionBar').map((g) => g.label), ['取消']);
  const [tcx, tcy] = L.TIMER.center;
  for (const p of panels) {
    const [x, y, w, h] = p.bounds;
    assert.ok(y >= tcy + L.TIMER.size / 2, '組合蓋到倒數');
    assert.ok(y >= L.ACTION_BAR.top && y + h <= L.ACTION_BAR.bottom);
    assert.deepEqual(hitTest(scene, x + w / 2, y + h / 2)?.kind, 'variant');
    assert.ok(x + w <= L.ACTION_BAR.cancel.cx - L.ACTION_BAR.cancel.w / 2, '組合蓋到取消');
  }
  // 參考影片第七局：被吃的那張在每一框裡都是暗灰的
  const claimKind = frame.observation.request?.tile != null ? scene.items.filter((it) => it.gt?.area === 'variant' && it.tint) : [];
  assert.equal(claimKind.length, 3);
});

test('可以碰時，手牌只亮碰得到的兩張，其他變暗；可取的那張移出牌河、放大在桌面上方', () => {
  const frame = buildFixture('claim');
  const scene = buildScene(frame);
  const req = frame.observation.request;
  assert.ok(req && req.tile != null);
  const claimed = kindOf(/** @type {number} */ (req.tile));
  const hand = tilesIn(scene, 'hand', 0);
  const lit = hand.filter((t) => !t.dim);
  assert.equal(lit.length, 2);
  assert.ok(lit.every((t) => kindOf(t.tileId) === claimed));
  assert.ok(hand.length > 10);
  assert.ok(!tilesIn(scene, 'river').some((t) => t.tileId === req.tile), '可取的那張不在牌河');
  assert.equal(tilesIn(scene, 'claim').length, 1);
  // 輪到自己打牌時不因吃碰變暗
  assert.ok(tilesIn(buildScene(buildFixture('turn')), 'hand', 0).every((t) => !t.dim));
});

test('宣告聽牌：可打的牌有聽數標籤，其他牌變暗，預覽在動作列內', () => {
  const frame = buildFixture('ready');
  const scene = buildScene(frame);
  const selectable = new Set(frame.ui.selectableTiles);
  for (const t of [...tilesIn(scene, 'hand', 0), ...tilesIn(scene, 'drawn', 0)]) {
    assert.equal(Boolean(t.dim), !selectable.has(t.tileId), `牌 ${t.tileId}`);
  }
  const pills = scene.items.filter((it) => it.type === 'text' && /^聽\d+$/.test(it.text));
  assert.deepEqual(pills.map((p) => p.text).sort(), ['聽2', '聽3', '聽7']);
  const preview = tilesIn(scene, 'preview');
  assert.equal(preview.length, 3);
  for (const t of preview) assert.ok(t.y >= L.ACTION_BAR.top && t.y + t.h <= L.ACTION_BAR.bottom);
  assert.ok(!scene.items.some((it) => it.type === 'text' && it.text === '選一張牌打出並宣告聽牌'));
});

test('標註資料：剩餘牌數、倒數與牌名正確，且全部在 1150×720 之內', () => {
  const labels = new Set([...LABELS, 'back']);
  for (const name of FIXTURE_NAMES) {
    const frame = buildFixture(name);
    const gt = groundTruth(buildScene(frame));
    const counter = gt.find((g) => g.type === 'counter');
    assert.equal(counter?.label, String(frame.observation.wall.drawable), name);
    const timer = gt.find((g) => g.type === 'timer');
    if (frame.ui.timer && frame.ui.mode !== 'headless') assert.equal(timer?.label, String(frame.ui.timer.seconds), name);
    for (const g of gt) {
      if (g.type === 'tile') assert.ok(labels.has(g.label), `${name}：${g.label}`);
      const [x, y, w, h] = g.bounds;
      assert.ok(x >= 0 && y >= 0 && x + w <= L.WIDTH + 1e-6 && y + h <= L.HEIGHT + 1e-6, `${name}：${g.type} ${g.label} 超出畫面 ${g.bounds}`);
    }
  }
});

test('同一張實體牌在牌桌上只畫一次', () => {
  for (const name of FIXTURE_NAMES) {
    const scene = buildScene(buildFixture(name));
    const ids = scene.items.filter((it) => it.type === 'tile' && it.tileId != null && BOARD_AREAS.has(it.gt?.area)).map((it) => it.tileId);
    assert.equal(new Set(ids).size, ids.length, name);
  }
});

test('自己的手牌、副露、花牌、牌河互不重疊（沒有超出兩排時）', () => {
  /** @param {any} a @param {any} b */
  const overlap = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
  for (const name of ['turn', 'opponentMelds', 'flowers', 'claim']) {
    const scene = buildScene(buildFixture(name));
    const hand = [...tilesIn(scene, 'hand', 0), ...tilesIn(scene, 'drawn', 0)];
    const melds = tilesIn(scene, 'meld', 0).filter((t) => t.y === L.MELD.top);
    const flowers = tilesIn(scene, 'flower', 0);
    for (const group of [hand, melds, flowers]) {
      for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) assert.ok(!overlap(group[i], group[j]), `${name} 同組重疊`);
    }
    for (const a of hand) for (const b of [...melds, ...flowers]) assert.ok(!overlap(a, b), `${name} 手牌與副露／花牌重疊`);
    const river = tilesIn(scene, 'river', 0);
    for (const f of flowers) {
      for (const r of river.filter((t) => t.y > L.RIVER_GRIDS[0].y)) assert.ok(!overlap(f, r), `${name} 花牌與第二排牌河重疊`);
    }
  }
});

test('無畫面模式只蓋一層提示，頂列仍可切回', () => {
  const scene = buildScene(buildFixture('headless'));
  assert.ok(scene.items.some((it) => it.type === 'text' && it.text === '無畫面模式運行中'));
  assert.deepEqual(hitTest(scene, 1115, 33), { kind: 'top', id: 'mode' });
  const mode = groundTruth(scene).find((g) => g.type === 'button' && g.area === 'topBar' && g.index === 4);
  assert.equal(mode?.label, '無畫面');
  // 不畫牌桌：沒有牌、也沒有手牌點擊區
  assert.equal(groundTruth(scene).filter((g) => g.type === 'tile').length, 0);
  assert.ok(scene.hits.every((h) => h.target?.kind === 'top'));
});

test('buildScene 是純函式：同一個 Frame 產生相同結果，也不改動 Frame', () => {
  for (const name of FIXTURE_NAMES) {
    const frame = buildFixture(name);
    const before = JSON.stringify(frame);
    const a = JSON.stringify(buildScene(frame));
    const b = JSON.stringify(buildScene(frame));
    assert.equal(a, b, name);
    assert.equal(JSON.stringify(frame), before, name);
  }
});
