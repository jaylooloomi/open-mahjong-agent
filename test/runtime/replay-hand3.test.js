// @ts-check
/**
 * 劇本重播（影片第三局）：每手 3 秒的倒數、別家還在決定吃碰時你先放棄、打牌後提示列的說明收掉，
 * 你補聽之後手牌鎖住變暗、你的「聽」圓章、聽牌後由一隻手代摸（摸到胡牌有金光與粉紅爆光），
 * 對家花牌的順序、你的牌河一排 10 張以上；你坐莊的狀態列與全開看牌（你聽的牌標金底、莊家標記、下家的花）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel, REPLAY_TIMING } from '../../src/runtime/replay.js';
import { snapToFrame } from '../../src/core/script.js';
import { VIDEO_HAND3 } from '../../src/core/scripts/video-hand3.js';
import { kindOf, labelOf } from '../../src/core/tiles.js';
import { buildScene } from '../../src/view/scene.js';
import * as L from '../../src/view/layout.js';
import { revealGoldKinds } from '../../src/view/win-scenes.js';

const model = new ReplayModel(VIDEO_HAND3);
const at = (/** @type {number} */ t) => /** @type {any} */ (model.frameAt(t));
const label = (/** @type {number} */ id) => labelOf(kindOf(id));
const fr = (/** @type {number} */ t) => snapToFrame(VIDEO_HAND3, t);
const FRAME = 1 / 59.711;
/** 你的手牌（不含另放的那張）在畫面上的牌 */
const handItems = (/** @type {any} */ frame) => buildScene(frame).items.filter((it) => it.gt?.area === 'hand' && it.gt?.seat === 0);

test('每手 3 秒：你出牌的回合從 3 倒數，別家的回合也是', () => {
  const draw = fr(268.845);
  assert.equal(at(draw + 0.2).ui.turnTimer?.seconds, 3);
  assert.equal(at(draw + 1.08).ui.turnTimer?.seconds, 2, '第一次翻頁 269.8615（劇本 clocks）');
  assert.equal(at(fr(270.386) + 0.2).ui.turnTimer?.seconds, 3, '下家摸牌後');
});

test('你放棄碰六萬：上家還在決定要不要吃（整批 267.522 才定），提示列照你放棄的那一格收（第 15947 格）', () => {
  const pass = fr(267.07);
  assert.equal(Math.round(pass / FRAME), 15947);
  const before = at(pass - 0.01).ui;
  assert.equal(before.promptMode, 'main');
  assert.equal(before.pressed, 'cancel', '放棄前 7 格取消鈕按下');
  assert.equal(at(pass - 8 * FRAME).ui.pressed, undefined);
  // 放開那一格手牌變亮、0.6 格後提示列開始往右滑
  const after = at(pass + 0.05).ui;
  assert.ok(Math.abs(after.promptOffset - (0.05 - REPLAY_TIMING.passBandDelay) / REPLAY_TIMING.bandOut) < 1e-9);
  assert.equal(after.handIdle, false, '手牌亮的');
  assert.equal(after.timer?.seconds, before.timer?.seconds ?? before.turnTimer?.seconds, '鬧鐘停在當時的秒數淡掉');
  assert.ok(after.timer.fade > 0 && after.timer.fade < 1);
  // 提示列滑完了，上家吃之前不再出現；上家吃的那一批不再滑一次
  assert.equal(at(pass + 0.3).ui.promptMode, 'none');
  assert.equal(at(fr(267.522) + 0.05).ui.promptOffset, undefined);
  assert.equal(at(fr(267.522) + 0.05).ui.promptMode, 'none');
});

test('第二次可以聽（268.845）：打出白板後提示列換回五顆鈕平均排開再滑出，說明不跟著滑', () => {
  const shown = at(fr(268.845) + 0.5);
  const hint = (/** @type {any} */ f) => buildScene(f).items.some((it) => it.type === 'text' && it.text === '喊聽牌可增加一台');
  assert.ok(hint(shown), '提示時有說明');
  const leaving = at(fr(269.967) + 0.04);
  assert.equal(leaving.ui.promptLeaving, true);
  assert.ok(leaving.ui.promptOffset > 0);
  assert.ok(!hint(leaving), '滑出時沒有說明');
  const ready = buildScene(leaving).items.find((it) => it.gt?.area === 'actionBar' && it.gt?.label === '聽');
  assert.equal(ready.cx, L.ACTION_BAR.x.ready, '聽回到平均排開的位置');
});

test('你補聽（278.089 打發）之後手牌鎖住：別家的回合灰上再暗（idleDim）、你的回合暗（dim）；你的聽章在 (889.5,499.5)', () => {
  const discard = fr(278.089);
  assert.ok(handItems(at(discard - 0.1)).every((it) => !it.dim), '打出前是亮的');
  const others = handItems(at(280.0));
  assert.equal(others.length, 13);
  assert.ok(others.every((it) => it.dim === 'idleDim'));
  const mine = handItems(at(285.0));
  assert.ok(mine.every((it) => it.dim === true));
  // 聽章：打出後第 3 格出現
  const badge = (/** @type {number} */ t) => buildScene(at(t)).items.find((it) => it.gt?.area === 'readyBadge' && it.gt?.seat === 0);
  assert.equal(badge(discard + 2 * FRAME), undefined);
  const b = badge(discard + 1);
  assert.deepEqual([b.cx, b.cy], [889.5, 499.5]);
});

test('聽牌後摸七條：一隻手拿著摸到的那張，另放的位置空著；倒數走完前一格放回去、第 17152 格自動打出', () => {
  const draw = fr(284.102);
  const holding = at(draw + 0.9);
  assert.equal(label(holding.ui.autoDraw.tile), '7s');
  assert.equal(holding.ui.autoDraw.win, false);
  const items = buildScene(holding).items;
  assert.equal(items.filter((it) => it.gt?.area === 'drawn').length, 0, '另放的位置空著');
  const held = items.find((it) => it.gt?.area === 'autoDraw');
  assert.ok(held.rotate && held.rotate.angle > 0.2, '牌往右轉');
  assert.ok(items.some((it) => it.type === 'polygon' && it.rotate === held.rotate), '手指跟著牌轉');
  // 放回去：第 17142 格（倒數走完前一格）
  const back = at(fr(287.083) + 0.005);
  assert.equal(back.ui.autoDraw, undefined);
  assert.equal(buildScene(back).items.filter((it) => it.gt?.area === 'drawn').length, 1);
  assert.equal(at(fr(287.083) - 0.01).ui.autoDraw?.tile, holding.ui.autoDraw.tile);
});

test('聽牌後摸到八筒（胡牌）：拿著時先一團金光、最後粉紅爆光，放回去的下一格才出自摸的提示', () => {
  const draw = fr(292.09);
  const gold = buildScene(at(draw + 1.8)).items;
  assert.equal(at(draw + 1.8).ui.autoDraw.win, true);
  const glow = (/** @type {any[]} */ items, /** @type {number} */ cx) => items.some((it) => it.type === 'circle' && it.cx === cx && it.fill?.kind === 'radial');
  assert.ok(glow(gold, L.AUTO_DRAW.gold.cx), '金光');
  assert.ok(!glow(gold, L.AUTO_DRAW.burst.cx), '還沒爆光');
  const burst = buildScene(at(draw + 2.8)).items;
  assert.ok(glow(burst, L.AUTO_DRAW.burst.cx), '粉紅爆光');
  const shown = burst.find((it) => it.gt?.area === 'autoDraw');
  assert.ok(shown.w > L.AUTO_DRAW.tileW * 1.15, '牌被亮出來放大');
  assert.equal(at(fr(295.088) + 0.005).ui.autoDraw, undefined);
  assert.equal(at(fr(295.105) + 0.005).ui.promptMode, 'main', '自摸的提示');
});

test('對家同一格摸到秋、補到春：桌上第一張（秋）在右、春在左；全開看牌照花的順序春在左', () => {
  const items = buildScene(at(240)).items.filter((it) => it.gt?.area === 'flower' && it.gt?.seat === 2);
  const byX = items.slice().sort((a, b) => a.x - b.x).map((it) => label(it.tileId));
  assert.deepEqual(byX, ['f1', 'f3']);
  const reveal = buildScene(at(306)).items.filter((it) => it.gt?.area === 'revealFlower' && it.gt?.seat === 2);
  assert.deepEqual(reveal.slice().sort((a, b) => a.x - b.x).map((it) => label(it.tileId)), ['f1', 'f3']);
});

test('你的牌河一排 10 張：補聽打的發與自動打出的七條都還在第一排（x 540、576）', () => {
  const river = buildScene(at(290)).items.filter((it) => it.gt?.area === 'river' && it.gt?.seat === 0);
  assert.equal(river.length, 10);
  assert.ok(river.every((it) => it.y === L.RIVER_GRIDS[0].y));
  assert.deepEqual(river.map((it) => it.x).slice(8), [540, 576]);
});

test('你坐莊：狀態列門風鈕左邊一顆紅色方塊「莊」(989,676)；補聽之後狀態列也不標聽', () => {
  for (const t of [230, 290]) {
    const items = buildScene(at(t)).items;
    const dealer = items.find((it) => it.gt?.type === 'dealer' && it.gt?.area === 'statusBar');
    assert.deepEqual([dealer.x, dealer.y, dealer.w, dealer.h], [L.STATUS_BAR.dealer.x, L.STATUS_BAR.dealer.y, L.STATUS_BAR.dealer.w, L.STATUS_BAR.dealer.h]);
    assert.deepEqual([dealer.x, dealer.y], [989, 676]);
    const status = items.filter((it) => it.type === 'text' && it.y > L.STATUS_BAR.y && it.x > 900);
    assert.ok(!status.some((it) => it.text === '聽' || it.text === '地聽'), `${t}s 狀態列沒有聽`);
  }
});

test('全開看牌：你自摸八筒，聽的五、八筒在你手牌以外的 7 張都是金底（下家 3 張八筒 1 張五筒、上家 2 張五筒、下方牌牆 1 張五筒）', () => {
  const frame = at(306);
  assert.deepEqual([...revealGoldKinds(frame.observation.result, 0)].map(labelOf), ['5p', '8p']);
  const items = buildScene(frame).items;
  const gold = items.filter((it) => it.gold).map((it) => `${label(it.tileId)} ${it.gt.area} ${it.gt.seat}`).sort();
  assert.deepEqual(gold, [
    '5p revealHand 1', '5p revealHand 3', '5p revealHand 3', '5p revealWall 0',
    '8p revealHand 1', '8p revealHand 1', '8p revealHand 1',
  ]);
  assert.ok(items.filter((it) => it.gt?.area === 'revealHand' && it.gt?.seat === 0).every((it) => !it.gold), '你自己那一排不標');
  assert.equal(at(296).ui.revealWall, undefined, '全開看牌之前沒有');
});

test('全開看牌：你坐莊，莊家標記在你那一排自摸章右邊 (854,688)；下家的花轉向他、梅在下菊在上', () => {
  const items = buildScene(at(306)).items;
  const dealer = items.find((it) => it.gt?.type === 'dealer' && it.gt?.area === 'reveal');
  assert.ok(Math.abs(dealer.x - 854) < 0.5 && dealer.y === 688, `莊家標記 (${dealer.x}, ${dealer.y})`);
  const badge = items.find((it) => it.gt?.type === 'winBadge');
  assert.ok(badge && dealer.x > badge.cx, '在自摸章右邊');
  const flowers = items.filter((it) => it.gt?.area === 'revealFlower' && it.gt?.seat === 1);
  assert.deepEqual(flowers.map((it) => [label(it.tileId), it.x, it.y, it.rotation]), [['f5', 1036, 634, -Math.PI / 2], ['f7', 1036, 607, -Math.PI / 2]]);
  assert.ok(flowers.every((it) => it.edge === 0), '沒有牌背色的厚邊');
});

test('碰西（226.993）：喊的那一格副露已在最後的位置、兩張西不見、放大圈收掉，手牌停一格再 0.1 秒滑到新位置（第 7 格到位）；一萬壓在副露底下、二萬蓋在上面', () => {
  const step = fr(226.993);
  assert.equal(Math.round(step * 59.711), 13554);
  const tiles = (/** @type {any} */ frame) => buildScene(frame).items.filter((it) => it.gt && (it.gt.area === 'hand' || it.gt.area === 'drawn' || it.gt.area === 'meld') && it.gt.seat === 0);
  const xOf = (/** @type {any[]} */ items, /** @type {string} */ name) => items.filter((it) => it.gt.area !== 'meld' && label(it.tileId) === name).map((it) => it.x);
  const extraX = (/** @type {any[]} */ items) => items.find((it) => it.gt.area === 'drawn')?.x;
  // 前一格還在決定：16 張、沒有副露
  const asking = at(step - FRAME);
  assert.equal(asking.observation.seats[0].melds.length, 0);
  assert.equal(handItems(asking).length, 16);
  // 喊的那一格：副露出現、放大圈收掉，手牌還在原位（中還在最右邊的槽位）
  const claim = at(step);
  assert.equal(claim.observation.seats[0].melds.length, 1);
  assert.equal(claim.ui.discardPop, null);
  assert.equal(claim.ui.meldIn?.slide, 0);
  const still = tiles(claim);
  assert.deepEqual([xOf(still, '1m'), xOf(still, '2m'), extraX(still)], [[L.handSlotX(0)], [L.handSlotX(1)], L.handSlotX(15)]);
  assert.deepEqual(still.filter((it) => it.gt.area === 'meld').map((it) => it.x), [12, 69, 126], '副露一開始就在最後的位置');
  const order = (/** @type {(it:any) => boolean} */ f) => still.findIndex(f);
  const meldAt = order((it) => it.gt.area === 'meld');
  assert.ok(order((it) => label(it.tileId) === '1m') < meldAt, '一萬在副露底下');
  assert.ok(order((it) => label(it.tileId) === '2m') > meldAt, '二萬蓋在副露上面');
  assert.deepEqual(tiles(at(step + FRAME)).map((it) => it.x), still.map((it) => it.x), '下一格也還沒動');
  // 第 4 格滑到一半、第 7 格到位
  const half = tiles(at(step + 4 * FRAME));
  assert.deepEqual([xOf(half, '1m'), xOf(half, '2m'), extraX(half)], [[(L.handSlotX(0) + L.handSlotX(3)) / 2], [(L.handSlotX(1) + L.handSlotX(4)) / 2], (L.handSlotX(15) + L.HAND.extraX) / 2]);
  const done = tiles(at(step + 7 * FRAME + 0.001));
  assert.equal(at(step + 7 * FRAME + 0.001).ui.meldIn, undefined);
  assert.deepEqual([xOf(done, '1m'), xOf(done, '2m'), extraX(done)], [[L.handSlotX(3)], [L.handSlotX(4)], L.HAND.extraX]);
});

test('碰西之後的鬧鐘與提示列：正中的 2 停住、0.03 秒後起 0.19 秒淡掉，新回合的 3 從喊的那一格起在你手牌上方；提示列第 2 格起滑出', () => {
  const step = fr(226.993);
  const clocks = (/** @type {number} */ t) => buildScene(at(t)).items.filter((it) => it.gt?.type === 'timer').map((it) => [it.gt.label, it.cx, it.cy, it.alpha ?? 1]);
  assert.deepEqual(clocks(step - FRAME), [['2', 575, 377, 1]], '還在決定：只有正中的鬧鐘');
  assert.deepEqual(clocks(step), [['2', 575, 377, 1], ['3', 576, 472, 1]]);
  const mid = at(step + 0.125).ui.timer;
  assert.ok(mid.fade > 0.45 && mid.fade < 0.55, `淡到一半 ${mid.fade}`);
  assert.deepEqual(clocks(step + 0.25), [['3', 576, 472, 1]], '淡完只剩你的鬧鐘');
  assert.equal(at(step + FRAME).ui.promptOffset, 0, '下一格提示列還在');
  const moved = at(step + 2 * FRAME).ui.promptOffset * L.WIDTH;
  assert.ok(moved > 80 && moved < 100, `第 2 格提示列已右移 ${moved} px（影片 80–100）`);
  assert.ok(at(step + 3 * FRAME).ui.promptOffset * L.WIDTH > 165, '第 3 格「取消」鈕已出畫面');
});

test('下家補梅（255.213）：字下方的粉紅月牙從左往右刷出來（0.2 秒刷完、蓋在倒數上面），之後補花兩個字才從中間展開', () => {
  const draw = fr(255.213);
  const F = L.FLOWER_CALLOUT;
  const scene = (/** @type {number} */ t) => buildScene(at(t)).items;
  const stroke = (/** @type {any[]} */ items) => items.find((it) => it.type === 'polygon' && it.fill === F.strokeColor);
  assert.equal(stroke(scene(draw + FRAME)), undefined, '摸到花的下一格還沒刷');
  const half = stroke(scene(draw + 0.1));
  assert.ok(half.clip, '刷到一半只露出左邊');
  assert.ok(Math.abs(half.clip.x + half.clip.w - (844 + F.strokeLeft + (F.strokeRight - F.strokeLeft) * (0.1 - F.strokeFrom) / (F.strokeTo - F.strokeFrom))) < 0.01);
  const items = scene(draw + 0.21);
  const full = stroke(items);
  assert.equal(full.clip, undefined);
  assert.deepEqual(full.points[0], [844 + 47, 336.5 - 24], '右上翹起的尖端在花字右上');
  const clock = items.findIndex((it) => it.gt?.type === 'timer' && it.gt.seat === 1);
  assert.ok(clock >= 0 && items.indexOf(full) > clock, '筆刷蓋在下家的倒數上面');
  assert.equal(items.some((it) => it.type === 'text' && it.text === '補'), false, '字還沒出來');
  assert.ok(scene(draw + 0.3).some((it) => it.type === 'text' && it.text === '補'));
});

test('補聽：第 16553 格按下補聽，那顆鈕暗到 0.62，拖發打出、提示列滑出時都暗著；按下前是亮的', () => {
  const press = fr(277.219);
  assert.equal(Math.round(press * 59.711), 16553);
  assert.equal(at(press - 0.005).ui.pressed, undefined);
  for (const t of [press + 0.001, 277.5, fr(278.089) - 0.005, fr(278.089) + 0.1]) assert.equal(at(t).ui.pressed, 'ready', `${t}s`);
  assert.equal(at(278.3).ui.pressed, undefined, '提示列收完');
  const items = buildScene(at(277.5)).items;
  const disc = items.find((it) => it.gt?.area === 'actionBar' && it.gt?.label === '補聽');
  const shade = items.find((it) => it.type === 'circle' && it.cx === disc.cx && it.cy === disc.cy && it.fill === 'rgba(0,0,0,0.38)');
  assert.ok(shade, '補聽鈕上蓋一層暗');
  assert.ok(items.indexOf(shade) > items.indexOf(disc));
});
