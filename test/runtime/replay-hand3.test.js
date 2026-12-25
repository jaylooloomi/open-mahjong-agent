// @ts-check
/**
 * 劇本重播（影片第三局）：每手 3 秒的倒數、別家還在決定吃碰時你先放棄、打牌後提示列的說明收掉，
 * 你補聽之後手牌鎖住變暗、你的「聽」圓章、聽牌後由一隻手代摸（摸到胡牌有金光與粉紅爆光），
 * 對家花牌的順序、你的牌河一排 10 張以上；你坐莊的狀態列與全開看牌（你聽的牌標金底、莊家標記、下家的花）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPLAY_TIMING } from '../../src/runtime/timing.js';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { snapToFrame } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND3 } from '../../src/core/taiwan/scripts/video-hand3.js';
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
/**
 * 聽牌後自動摸到的那張：牌面下緣在中軸上的那一點與角度（度）。影片是量牌底那條邊（上緣、斜率）與牌面最下面那條白，
 * 同一套量法量我們自己畫的牌：小的那張 x 偏左 0.6–1 px、角度少 0.05°，放大完的偏左 1.5 px、少約 0.5°，下面的影片數字都已補回。
 */
const facePoint = (/** @type {any} */ frame) => {
  const it = /** @type {any} */ (buildScene(frame).items.find((i) => i.gt?.area === 'autoDraw'));
  const { cx, cy, angle } = it.rotate;
  const d = it.h / 2 - it.edge;
  return { x: cx - d * Math.sin(angle), y: cy + d * Math.cos(angle), angle: (angle * 180) / Math.PI };
};
/** 自動摸牌那張上的食指：指尖在牌面下緣上方幾 px（沿牌的中軸；同一套量法量我們畫的手指會多 2.5 px，下面的影片數字都已扣掉） */
const fingerLift = (/** @type {any} */ frame) => {
  const items = buildScene(frame).items;
  const tile = /** @type {any} */ (items.find((i) => i.gt?.area === 'autoDraw'));
  const index = /** @type {any} */ (items.find((i) => i.type === 'polygon' && i.rotate === tile.rotate && i.fill?.kind === 'linear'));
  const tipY = Math.max(...index.points.map((/** @type {number[]} */ p) => p[1]));
  return tile.rotate.cy + tile.h / 2 - tile.edge - tipY;
};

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
  // 逐格量的位置（牌面下緣在中軸上的那一點、角度；量法的偏差已補回）：
  // 0.5 秒時轉到一半；1.0–1.83 秒停在 (1079.2,585.3)、24.05°；手指抬開時往右下掉，2.11 秒起 (1085.7,600.3)、21.8°
  const half = facePoint(at(draw + 0.5));
  assert.ok(Math.abs(half.angle - 12.1) < 0.4 && Math.abs(half.x - 1091.3) < 1 && Math.abs(half.y - 607) < 1.5, JSON.stringify(half));
  for (const [age, x, y, deg] of [[1.2, 1079.2, 585.3, 24.05], [1.8, 1079.2, 585.3, 24.05], [2.5, 1085.7, 600.3, 21.8]]) {
    const p = facePoint(at(draw + age));
    assert.ok(Math.abs(p.x - x) < 1 && Math.abs(p.y - y) < 1 && Math.abs(p.angle - deg) < 0.5, `${age} 秒 ${JSON.stringify(p)}`);
  }
  // 指尖在牌面下緣上方：1.0–1.86 秒停在 32 px，0.25 秒內抬到 69 px（影片第 17024–17090 格）
  assert.ok(Math.abs(fingerLift(at(draw + 1.5)) - (32 - 2.5)) < 0.5);
  assert.ok(Math.abs(fingerLift(at(draw + 2.3)) - (69 - 2.5)) < 0.5);
  assert.ok(items.some((it) => it.type === 'polygon' && it.rotate === held.rotate), '手指跟著牌轉');
  // 大小：影片量牌兩側白色最外緣從頭到尾 50.5（我們畫的牌量起來比寬度少 2.5），也就是 53 寬、0.862 倍
  for (const age of [0.05, 1.5, 2.5]) {
    const t = /** @type {any} */ (buildScene(at(draw + age)).items.find((i) => i.gt?.area === 'autoDraw'));
    assert.ok(Math.abs(t.w - 53) < 0.1 && Math.abs(t.h - 78.4) < 0.1 && Math.abs(t.edge - 9.3) < 0.05, `${age} 秒 ${t.w}×${t.h}`);
  }
  // 放回去：第 17142 格（倒數走完前一格）
  const back = at(fr(287.083) + 0.005);
  assert.equal(back.ui.autoDraw, undefined);
  assert.equal(buildScene(back).items.filter((it) => it.gt?.area === 'drawn').length, 1);
  assert.equal(at(fr(287.083) - 0.01).ui.autoDraw?.tile, holding.ui.autoDraw.tile);
});

test('聽牌後摸到八筒（胡牌）：拿著時先一團金光、最後粉紅爆光，放回去的下一格才出自摸的提示', () => {
  const draw = fr(292.09);
  // 胡牌那張幾乎不抬（牌面下緣在中軸上的那一點）：1.2 秒 (1084.8,610.8)，比摸七條那次低 26 px；
  // 1.3–2.5 秒慢慢往右下挪到 (1089.3,616)；2.588 秒起手指抬開、牌往下滑到 (1092.3,628.5)、20.95°
  for (const [age, x, y, deg] of [[1.2, 1084.8, 610.8, 24.15], [2.4, 1089.3, 616, 23.15], [2.9, 1092.3, 628.5, 20.95]]) {
    const p = facePoint(at(draw + age));
    assert.ok(Math.abs(p.x - x) < 1.2 && Math.abs(p.y - y) < 1 && Math.abs(p.angle - deg) < 0.6, `${age} 秒 ${JSON.stringify(p)}`);
  }
  assert.ok(Math.abs(facePoint(at(draw + 0.5)).y - 621.1) < 1, '0.5 秒時才抬一點（影片 621.1）');
  // 手指：1.0 秒在牌面下緣上方 36 px，2.41 秒（294.5）52 px，2.83 秒抬到牌的上緣
  assert.ok(Math.abs(fingerLift(at(draw + 1.0)) - (36 - 2.5)) < 0.5);
  assert.ok(Math.abs(fingerLift(at(draw + 2.41)) - (52 - 2.5)) < 1);
  assert.ok(Math.abs(fingerLift(at(draw + 2.9)) - (80 - 2.5)) < 0.5, '手指抬到牌的上緣（牌面 80 長）');
  const gold = buildScene(at(draw + 1.8)).items;
  assert.equal(at(draw + 1.8).ui.autoDraw.win, true);
  const glow = (/** @type {any[]} */ items, /** @type {number} */ cx) => items.some((it) => it.type === 'circle' && it.cx === cx && it.fill?.kind === 'radial');
  assert.ok(glow(gold, L.AUTO_DRAW.gold.cx), '金光');
  assert.ok(!glow(gold, L.AUTO_DRAW.burst.cx), '還沒爆光');
  const burst = buildScene(at(draw + 2.8)).items;
  assert.ok(glow(burst, L.AUTO_DRAW.burst.cx), '粉紅爆光');
  // 大小：影片量牌兩側白色最外緣，一開始跟摸七條那次一樣 51，0.1 到 1.0 秒等速放大到 59–60，之後不再變（含手指抬開之後）
  const width = (/** @type {number} */ age) => /** @type {any} */ (buildScene(at(draw + age)).items.find((i) => i.gt?.area === 'autoDraw')).w;
  assert.ok(Math.abs(width(0.05) - 53) < 0.1, '一開始 53 寬');
  assert.ok(Math.abs(width(0.55) - (53 + 61.5) / 2) < 0.2, '0.55 秒放大一半');
  const shown = burst.find((it) => it.gt?.area === 'autoDraw');
  assert.deepEqual([shown.w, shown.h, shown.edge], [L.AUTO_DRAW.tileW, L.AUTO_DRAW.tileH, L.AUTO_DRAW.edge], '1.0 秒起 61.5×91');
  assert.equal(width(1.0), L.AUTO_DRAW.tileW);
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

test('碰西（226.993）：喊的那一格副露已在最後的位置、兩張西不見、放大圈收掉，手牌停一格再逐格滑到新位置（第 7 格到位）；一萬壓在副露底下、二萬蓋在上面', () => {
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
  assert.deepEqual(still.filter((it) => it.gt.area === 'meld').map((it) => it.x), [12.5, 70, 127.5], '副露一開始就在最後的位置');
  const order = (/** @type {(it:any) => boolean} */ f) => still.findIndex(f);
  const meldAt = order((it) => it.gt.area === 'meld');
  assert.ok(order((it) => label(it.tileId) === '1m') < meldAt, '一萬在副露底下');
  assert.ok(order((it) => label(it.tileId) === '2m') > meldAt, '二萬蓋在副露上面');
  assert.deepEqual(tiles(at(step + FRAME)).map((it) => it.x), still.map((it) => it.x), '下一格也還沒動');
  // 照 REPLAY_TIMING.claimSlide：第 2–6 格走了 0.11、0.33、0.45、0.67、0.77（原動畫每兩格一大步；這一次量到 0.44、0.78 兩格差 0.01），第 7 格到位
  assert.deepEqual([2, 3, 4, 5, 6].map((d) => at(step + d * FRAME).ui.meldIn?.slide), [0.11, 0.33, 0.45, 0.67, 0.77]);
  const part = (/** @type {number} */ a, /** @type {number} */ b) => a + (b - a) * 0.45;
  const half = tiles(at(step + 4 * FRAME));
  const got = [xOf(half, '1m')[0], xOf(half, '2m')[0], extraX(half)];
  const want = [part(L.handSlotX(0), L.handSlotX(3)), part(L.handSlotX(1), L.handSlotX(4)), part(L.handSlotX(15), L.HAND.extraX)];
  got.forEach((x, n) => assert.ok(Math.abs(x - want[n]) <= 0.051, `第 4 格 ${x} 應在 ${want[n]}（畫面座標取到 0.1 px）`));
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

test('碰西的大字從左上方飛進來：喊之後第 1 格在 (374.5,348.5)，等速飛到第 7 格到定位（第 13555–13561 格）', () => {
  const step = fr(226.993);
  const spot = L.CALLOUT.spots[L.POSITION.BOTTOM];
  const pos = (/** @type {number} */ t) => {
    const it = /** @type {any} */ (buildScene(at(t)).items.find((i) => i.gt?.type === 'callout'));
    return it && [it.x, it.y];
  };
  assert.equal(pos(step + FRAME + 1e-6), undefined, '第 1 格還沒出現（影片這格的字只有約 12 px）');
  for (const n of [2, 4, 6]) {
    const p = (n - 1) / 6;
    const [x, y] = pos(step + n * FRAME + 1e-6);
    assert.ok(Math.abs(x - (374.5 + (spot.cx - 374.5) * p)) < 0.01 && Math.abs(y - (348.5 + (spot.cy - 348.5) * p)) < 0.01, `第 ${n} 格 (${x},${y})`);
  }
  assert.deepEqual(pos(step + 7 * FRAME + 1e-6), [spot.cx, spot.cy], '第 7 格到定位');
  assert.deepEqual(pos(step + 30 * FRAME + 1e-6), [spot.cx, spot.cy]);
  // 其他喊聲在定位放大：對家碰 262.799 第 2 格就在定位
  const top = L.CALLOUT.spots[L.POSITION.TOP];
  assert.deepEqual(pos(fr(262.799) + 2 * FRAME + 1e-6), [top.cx, top.cy]);
});

test('碰西的金黃筆刷（大小固定、不跟字縮放、跟著字飛）：第 5 格左下一團出現，第 12–19 格右側一條從下往上長出來，第 51 格收起', () => {
  const step = fr(226.993);
  // 相對字的中心（字還在飛的時候筆刷跟著字走；去掉浮點誤差）
  const round = (/** @type {number} */ v) => Math.round(v * 1e6) / 1e6;
  const brush = (/** @type {number} */ n) => {
    const items = buildScene(at(step + n * FRAME + 1e-6)).items;
    const text = /** @type {any} */ (items.find((it) => it.gt?.type === 'callout'));
    return items
      .filter((it) => it.type === 'polygon' && it.fill === L.CALLOUT.brush.color)
      .map((it) => /** @type {Array<[number, number]>} */ (it.points).map(([x, y]) => [round(x - text.x), round(y - text.y)]));
  };
  const top = (/** @type {Array<[number, number]>} */ pts) => Math.min(...pts.map(([, y]) => y));
  assert.equal(brush(4).length, 0, '第 4 格還沒有');
  const blob = brush(5);
  assert.equal(blob.length, 1, '第 5 格只有左下一團');
  assert.deepEqual(blob[0], L.CALLOUT.brush.blob.map(([x, y]) => [x, y]), '整塊出現、大小固定（字這時還在放大）');
  assert.ok(Math.min(...blob[0].map(([x]) => x)) === -84 && Math.max(...blob[0].map(([, y]) => y)) === 79, '左緣 -84、下緣 +79（蓋到手牌上緣）');
  // 右條：影片第 13、14、16、17、18 格露出的上緣約 +20、+9、-18、-26、-40
  assert.equal(brush(11).length, 1, '第 11 格右條還沒出來');
  for (const [n, want] of [[13, 20], [14, 9], [16, -18], [17, -26], [18, -40]]) {
    const shapes = brush(n);
    assert.equal(shapes.length, 2);
    assert.ok(Math.abs(top(shapes[1]) - want) <= 6, `第 ${n} 格右條上緣 ${top(shapes[1]).toFixed(1)}（影片約 ${want}）`);
  }
  const full = brush(19);
  assert.equal(top(full[1]), -52, '第 19 格整條長完（最上面的火焰尖）');
  assert.ok(Math.min(...full[1].map(([x]) => x)) >= 48 && Math.max(...full[1].map(([x]) => x)) <= 77, '右條在字的右緣外 48..77');
  assert.deepEqual(brush(50), full, '第 50 格還在、不再變');
  assert.equal(brush(51).length, 0, '第 51 格收起（字還在）');
  assert.ok(buildScene(at(step + 51 * FRAME + 1e-6)).items.some((it) => it.gt?.type === 'callout'), '大字還在');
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

test('倒數翻成 2 之後你的鬧鐘左右搖：繞鐘心上方 15 px 擺 ±14°、每 0.2 秒來回（275.845 補聽，第 16533 格翻成 2）；別家的圓盤不搖', () => {
  const ring = (/** @type {number} */ k) => buildScene(at(k / 59.711 + 1e-4)).items.find((it) => it.gt?.type === 'timer' && it.gt.seat === 0);
  assert.equal(ring(16533).rotate, undefined, '剛翻成 2 還沒搖');
  assert.equal(ring(16520).rotate, undefined, '3 的時候不搖');
  const pivot = ring(16540).rotate;
  assert.deepEqual([pivot.cx, pivot.cy], [L.TURN_TIMER.raised.cx, L.TURN_TIMER.raised.cy - 15]);
  // 影片逐格量的旋轉（度，負的是逆時針）
  for (const [k, deg] of [[16535, -1.5], [16537, -7], [16539, -12], [16540, -14], [16542, -5.5], [16546, 14], [16552, -14], [16558, 14], [16564, -13.5]]) {
    const got = (ring(k).rotate?.angle ?? 0) * 180 / Math.PI;
    assert.ok(Math.abs(got - deg) <= 2.5, `第 ${k} 格 ${got.toFixed(1)}°（影片 ${deg}°）`);
  }
  // 整個鬧鐘一起轉（鈴、腳、閃電、數字都帶同一個旋轉）
  const items = buildScene(at(16546 / 59.711 + 1e-4)).items;
  const own = items.find((it) => it.gt?.type === 'timer' && it.gt.seat === 0);
  const rotated = items.filter((it) => it.rotate && it.rotate === own.rotate);
  assert.ok(rotated.length >= 10, `一起轉的 ${rotated.length} 個`);
  assert.ok(rotated.some((it) => it.type === 'text' && it.text === '2'), '數字也一起轉');
  // 下家 217.447 翻成 2，217.548 才打：圓盤不搖
  const disc = buildScene(at(217.53)).items.find((it) => it.gt?.type === 'timer' && it.gt.seat === 1);
  assert.equal(disc.gt.label, '2');
  assert.equal(disc.rotate, undefined);
});
