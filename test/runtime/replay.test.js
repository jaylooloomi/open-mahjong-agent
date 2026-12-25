// @ts-check
/**
 * 劇本重播：畫面是時間的純函式，任一秒的倒數、放大圈、提示列、喊聲、自摸後的分段都照影片。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { snapToFrame } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { kindOf, labelOf } from '../../src/core/tiles.js';

const model = new ReplayModel(VIDEO_HAND1);
const at = (/** @type {number} */ t) => /** @type {any} */ (model.frameAt(t));
const label = (/** @type {number} */ id) => labelOf(kindOf(id));
/** 劇本的秒數對齊到影片的格子（第 k 格 = k / 59.711 秒） */
const fr = (/** @type {number} */ t) => snapToFrame(VIDEO_HAND1, t);

test('開場：抓位、玩家資訊、四輪配牌（128 → 64）、補花理牌（→ 60），20.5 秒莊家摸牌（→ 59）才開始打', () => {
  assert.equal(at(17).ui.stage, 'intro');
  assert.equal(at(17).ui.intro.stage, 'seatDraw');
  assert.equal(at(17).observation.seats[0].hand.length, 0);
  assert.equal(at(18.5).ui.intro.stage, 'info');
  // 影片 19.75 秒你有 12 張、20.0 秒 16 張，照配牌當下的順序（還沒理牌，花還在手上）
  const twelve = at(19.75).observation;
  assert.equal(twelve.seats[0].hand.map(label).join(' '), VIDEO_HAND1.hands[0].split(' ').slice(0, 12).join(' '));
  assert.equal(twelve.seats[1].concealedCount, 12);
  assert.equal(at(19.9).observation.wall.drawable, 80);
  assert.equal(at(19.8).ui.intro.counter, null, '剩餘張數還沒滑下來');
  assert.ok(at(19.9).ui.intro.counter > 0 && at(19.9).ui.intro.counter < 1, '正在從上方滑下來');
  const sixteen = at(20.1);
  assert.equal(sixteen.ui.intro.stage, 'deal');
  assert.equal(sixteen.observation.wall.drawable, 64);
  assert.equal(sixteen.ui.intro.counter, 1);
  assert.equal(sixteen.observation.seats[0].hand.map(label).join(' '), VIDEO_HAND1.hands[0]);
  // 補花理牌：你的梅菊換成北、中，排好
  const sorted = at(20.4).observation;
  assert.equal(sorted.wall.drawable, 60);
  assert.equal(sorted.seats[0].hand.map(label).join(' '), '6m 6m 1p 6p 7p 8p 1s 4s 6s 6s N N N C P P');
  assert.equal(sorted.seats[1].concealedCount, 16, '莊家還沒摸第 17 張');
  assert.equal(at(20.6).ui.stage, 'play');
  assert.equal(at(20.6).observation.wall.drawable, 59);
});

test('四家都有 5 秒倒數，從摸牌（第一手從補花理牌後）起算，倒數完就消失', () => {
  assert.deepEqual(at(21.0).ui.turnTimer, { seat: 1, seconds: 5 });
  assert.equal(at(21.55).ui.turnTimer.seconds, 5, '影片 21.57 秒才變 4');
  assert.equal(at(21.6).ui.turnTimer.seconds, 4);
  assert.equal(at(22.0).ui.turnTimer.seconds, 4);
  assert.equal(at(22.8).ui.turnTimer, null, '出牌後到下一家摸牌前沒有倒數');
  assert.deepEqual(at(23.5).ui.turnTimer, { seat: 2, seconds: 5 });
  assert.deepEqual(at(27.49).ui.turnTimer, { seat: 0, seconds: 5 }, '影片第 1643 格才變 4（劇本 clocks）');
  assert.deepEqual(at(27.52).ui.turnTimer, { seat: 0, seconds: 4 });
  // 沒寫 clocks 的回合：出現後第 62 格才變 4（上家 24.82 秒：第 1482 格出現、1544 格變 4）
  assert.equal(at(1543 / 59.711).ui.turnTimer?.seconds, 5);
  assert.equal(at(1544 / 59.711).ui.turnTimer?.seconds, 4);
  assert.equal(at(50.5).ui.turnTimer.seconds, 1, '下家那手想了很久');
  assert.equal(at(51.5).ui.turnTimer, null, '倒數完就消失');
  assert.deepEqual(at(32.0).ui.turnTimer, { seat: 2, seconds: 4 }, '槓完補牌也重新倒數');
});

test('出牌放大圈：打出後短暫出現在出牌那家；輪到你決定吃碰時一直留著', () => {
  assert.equal(at(22.7).ui.discardPop.seat, 1);
  assert.equal(label(at(22.7).ui.discardPop.tile), 'F');
  assert.equal(at(23.2).ui.discardPop, null);
  const claim = at(44.5);
  assert.equal(claim.ui.discardPop.seat, 3);
  assert.equal(label(claim.ui.discardPop.tile), 'P');
  assert.equal(claim.ui.buttons.pong, true);
  assert.equal(claim.ui.promptMode, 'main', '提示列在 → 鬧鐘移到正中');
  // 影片：上家 43.469 打白板，第 2598 格（43.51）才出現鬧鐘，第 2657 格（44.497）還是 5、第 2658 格（44.514）變 4
  assert.equal(at(fr(43.469) + 1 / 59.711).ui.turnTimer, null, '打牌後第 1 格還沒有提示');
  assert.equal(at(44.0).ui.turnTimer.seconds, 5);
  assert.equal(at(2657 / 59.711).ui.turnTimer.seconds, 5);
  assert.equal(at(2658 / 59.711).ui.turnTimer.seconds, 4);
});

test('你的提示列：碰後可聽、取消就收起、之後是補聽；吃的提示、自摸', () => {
  const afterPong = at(45.2);
  assert.equal(afterPong.ui.callout.kind, 'pong');
  assert.equal(afterPong.ui.callout.seat, 0);
  assert.equal(afterPong.ui.buttons.ready, true);
  assert.equal(afterPong.ui.readyStyle, 'ready');
  assert.equal(at(59.5).ui.promptMode, 'main');
  assert.equal(at(59.5).ui.readyStyle, 'ready');
  // 60.06 打出南風：要不要聽的提示列 0.03 秒後起往右滑走，0.12 秒滑完
  const sliding = at(fr(60.06) + 0.09);
  assert.equal(sliding.ui.promptMode, 'main', '還看得到正在滑走的提示列');
  assert.ok(Math.abs(sliding.ui.promptOffset - 0.5) < 1e-6);
  assert.equal(sliding.ui.promptKind, 'turn');
  assert.equal(at(60.25).ui.promptMode, 'none');
  assert.equal(at(69.0).ui.readyStyle, 'lateReady');
  assert.equal(at(80.0).ui.readyStyle, 'lateReady');
  assert.equal(at(95.8).ui.buttons.chow, true);
  assert.equal(label(at(95.8).ui.discardPop.tile), '3p');
  const tsumo = at(97.0);
  assert.equal(tsumo.ui.buttons.win, true);
  assert.equal(tsumo.ui.buttons.winLabel, '自摸');
});

test('出牌放大圈的一生（量自影片）：在出牌處縮小出現、0.1 秒飛到定位、停到 0.335 秒、0.1 秒（6 格）飛回牌河落下，指標才出現', () => {
  // 下家 22.469 打發財（影片第 1342 格），放大圈從 (928,338) 出現
  const D = fr(22.469);
  assert.equal(at(D - 0.001).ui.discardPop, null);
  const born = at(D).ui.discardPop;
  assert.deepEqual([born.flyIn, born.flyOut, born.from], [0, null, [928, 338]]);
  assert.ok(Math.abs(at(D + 0.067).ui.discardPop.flyIn - 0.5) < 1e-6);
  const held = at(D + 0.2).ui.discardPop;
  assert.deepEqual([held.flyIn, held.flyOut], [1, null]);
  const out = D + 0.335;
  assert.ok(Math.abs(at(out + 0.05).ui.discardPop.flyOut - 0.5) < 1e-6, '第 20 格之後飛回牌河（影片每格約走 1/6）');
  assert.equal(at(out + 0.11).ui.discardPop.flyOut, 1, '第 6 格停在牌河那一格');
  assert.equal(at(out + 0.11).ui.pointerAge, undefined, '還沒落下沒有指標');
  const landed = at(out + 0.13).ui;
  assert.equal(landed.discardPop, null);
  assert.ok(Math.abs(landed.pointerAge - 0.013) < 1e-6, '第 7 格落進牌河');
  // 輪到你決定碰：放大圈一直停著，碰的那一刻消失（沒有飛回牌河）
  assert.equal(at(44.7).ui.discardPop.flyOut, null);
  assert.equal(at(44.8).ui.discardPop, null);
  assert.equal(at(44.8).ui.pointerAge, undefined, '被碰走的牌沒有指標');
  // 你放棄吃：等你摸牌（96.62）才飛回牌河
  const draw = fr(96.62);
  assert.equal(at(draw - 0.005).ui.discardPop.flyOut, null);
  assert.ok(Math.abs(at(draw + 0.05).ui.discardPop.flyOut - 0.5) < 1e-6);
  // 劇本寫了 out 的（上家 34.619 打二萬，影片第 2086.1 格就起飛，比平常早將近一格；out 不對齊影格）
  const early = 34.9365;
  assert.ok(Math.abs(early - (fr(34.619) + 0.335 - 0.9 / 59.711)) < 1e-3, '早 0.9 格');
  assert.equal(at(early - 0.005).ui.discardPop.flyOut, null);
  assert.ok(Math.abs(at(early + 0.05).ui.discardPop.flyOut - 0.5) < 1e-6);
  assert.ok(Math.abs(at(early + 0.12).ui.pointerAge - 0.003) < 1e-6, '第 7 格落進牌河');
});

test('放大圈飛回牌河：直線飛到那一格牌的中間（牌高 0.33 處），縮到 0.30（影片左家 67.95→68.06 落在 (437,335)）', async () => {
  const { buildScene } = await import('../../src/view/scene.js');
  const L = await import('../../src/view/layout.js');
  const disk = (/** @type {number} */ t) => /** @type {any} */ (buildScene(at(t)).items.find((it) => it.gt?.type === 'pop'));
  const out = fr(67.619) + 0.335;
  const start = disk(out);
  assert.deepEqual([start.cx, start.cy], [298, 323.5]);
  const mid = disk(out + 0.05);
  const end = { cx: 313 + 3 * 36 + 35 / 2, cy: 318 + 51 * 0.33 };
  assert.ok(Math.abs(mid.cx - (298 + end.cx) / 2) < 1e-3 && Math.abs(mid.cy - (323.5 + end.cy) / 2) < 1e-3);
  assert.ok(Math.abs(mid.r - (L.DISCARD_POP.r - 2) * 0.65) < 1e-3, '半路縮到 0.65 倍');
  assert.ok(Math.abs(end.cx - 437) <= 2 && Math.abs(end.cy - 335) <= 1, '落點對上影片');
});

test('你出牌的手牌動畫（量自影片）：拿起、手牌留空位兩邊讓開、牌移到放開處；放開後合攏、摸到的那張插進去', async () => {
  const { buildScene } = await import('../../src/view/scene.js');
  const L = await import('../../src/view/layout.js');
  // 29.169 打紅中，28.89 拿起
  const pick = fr(28.89);
  assert.equal(at(pick - 0.04).ui.handMotion, undefined);
  const lifting = at(pick + 0.03).ui;
  assert.equal(label(lifting.handMotion.lifted), 'C');
  assert.ok(Math.abs(lifting.handMotion.spread - 0.3) < 1e-6);
  assert.equal(lifting.drag.move, 0, '先停在原位上方 0.05 秒');
  const frame = at(pick + 0.11);
  assert.ok(Math.abs(frame.ui.drag.move - 0.6) < 1e-6);
  const hand = frame.observation.seats[0].hand;
  const r = hand.indexOf(frame.ui.handMotion.lifted);
  const xs = L.bottomHandXs(0, hand.length);
  const scene = buildScene(frame);
  const row = scene.items.filter((it) => it.gt?.area === 'hand');
  assert.equal(row.length, hand.length - 1, '拿起的那張留空位');
  assert.equal(row.find((it) => it.gt.index === r - 1).x, xs[r - 1] - 8, '左邊的往左讓 8');
  assert.equal(row.find((it) => it.gt.index === r + 1).x, xs[r + 1] + 9, '右邊的往右讓 9');
  const drawn = scene.items.find((it) => it.gt?.area === 'drawn');
  assert.equal(drawn.x, L.HAND.extraX, '另放的那張不動');
  const drag = scene.items.filter((it) => it.gt?.area === 'drag');
  assert.equal(drag.length, 1);
  // 拖起時牌中心在原位正上方（這次沒寫 liftX）、y 468（劇本的 lift），往放開處 (901.5,396) 直線移；拖著的牌 67.5×120
  const x0 = xs[r] + 32.5;
  assert.ok(Math.abs(drag[0].x + L.HAND_DRAG.tileW / 2 - (x0 + (901.5 - x0) * 0.6)) < 1e-6);
  assert.ok(Math.abs(drag[0].y + L.HAND_DRAG.tileH / 2 - (468 + (396 - 468) * 0.6)) < 1e-6);
  assert.deepEqual([drag[0].w, drag[0].h], [67.5, 120]);
  assert.deepEqual(drag[0].faceAs, { w: L.HAND.tileW, h: L.HAND.tileH, edge: L.HAND.edge }, '圖案照手牌的大小畫');
  // 放開後：打出後第 1 格起到第 7 格，手牌合攏、摸到的三筒在手牌底下往左滑到最左邊（等速）
  const D = fr(29.169);
  const closing = at(D + 0.08);
  const q = (0.08 - 1 / 59.711) / (6 / 59.711);
  assert.ok(Math.abs(closing.ui.handMotion.closing - q) < 1e-6);
  assert.ok(Math.abs(closing.ui.handMotion.insert - q) < 1e-6);
  const closingHand = closing.observation.seats[0].hand;
  const items = buildScene(closing).items.filter((it) => it.gt?.area === 'hand');
  assert.equal(items.length, closingHand.length, '整排都畫（滑進去的那張也畫）');
  const sliding = items[0];
  assert.equal(label(closingHand[sliding.gt.index]), '3p', '滑進去的三筒最先畫（在最底下）');
  const xsClosing = L.bottomHandXs(0, closingHand.length);
  assert.ok(Math.abs(sliding.x - (L.HAND.extraX + (xsClosing[sliding.gt.index] - L.HAND.extraX) * q)) < 1e-6);
  assert.equal(at(D + 0.0).ui.handMotion.insert, 0, '打出那一格還在另放的位置');
  assert.equal(at(D + 0.12).ui.handMotion, undefined);
  const after = buildScene(at(D + 0.14)).items.filter((it) => it.gt?.area === 'hand');
  const xsAfter = L.bottomHandXs(0, after.length);
  assert.ok(after.every((it) => it.x === xsAfter[it.gt.index]), '回到靠右對齊的位置');
});

test('提示列從右邊滑進來：出現那一格已露出左邊 252 px、停一格，之後每格約 149 px 滑到定位；打牌後 0.03 秒起往右滑走（0.12 秒）；滑動時整段一起移', async () => {
  const { buildScene } = await import('../../src/view/scene.js');
  const FRAME = 1 / 59.711;
  // 上家 43.469 打牌，劇本寫影片第 2598 格（43.509）才出現碰的提示：之前手牌照別家回合畫（整排灰、沒有變暗）
  const shown = fr(43.509);
  const early = at(shown - 0.005);
  assert.equal(early.ui.promptOffset, undefined);
  assert.equal(early.observation.request, null);
  // 影片第 2598–2606 格量到的位移：898、898、753、596、454、305、152、4、0
  const px = (/** @type {number} */ n) => at(shown + n * FRAME + 1e-6).ui.promptOffset * 1150;
  assert.ok(Math.abs(px(0) - 898) < 1e-6, '出現那一格位移 898 px');
  assert.ok(Math.abs(px(1) - 898) < 0.1, '停一格');
  [753, 596, 454, 305, 152, 4].forEach((video, k) => assert.ok(Math.abs(px(k + 2) - video) < 10, `第 ${k + 2} 格 ${px(k + 2)}（影片 ${video}）`));
  assert.equal(at(43.64).ui.promptOffset, 0, '第 2606 格到定位');
  const sliding = at(shown + 3 * FRAME);
  const band = buildScene(sliding).items.filter((it) => it.type === 'band' || it.gt?.area === 'actionBar');
  assert.ok(band.length > 3 && band.every((it) => Math.abs(it.shiftX - sliding.ui.promptOffset * 1150) < 1e-6));
  assert.equal(buildScene(sliding).hits.filter((h) => h.target?.kind === 'button').length, 0, '滑動中不能按');
  // 碰完接著要不要聽：換內容，不再滑
  assert.equal(at(44.8).ui.promptOffset, undefined);
});

test('放棄吃（影片 96.44）：取消鈕先按下 7 格、放開後 0.6 格提示列就往右滑，鬧鐘停在當時的秒數、0.012 秒後起 0.19 秒內淡掉、留在桌面正中', async () => {
  const { buildScene } = await import('../../src/view/scene.js');
  const L = await import('../../src/view/layout.js');
  const pass = fr(96.44);
  const shown = at(pass - 0.01).ui;
  assert.equal(shown.promptMode, 'main');
  assert.equal(shown.pressed, 'cancel', '放棄前取消鈕按下');
  assert.equal(at(pass - 8 / 59.711).ui.pressed, undefined, '按下只有 7 格');
  const items = buildScene(at(pass - 0.05)).items;
  const cancel = /** @type {any} */ (items.find((it) => it.gt?.label === '取消'));
  assert.ok(items.some((it) => it.type === 'roundRect' && it.fill === 'rgba(0,0,0,0.4)' && it.x === cancel.x && it.y === cancel.y), '整顆暗到 0.6');
  const a = at(pass + 0.05).ui;
  assert.ok(Math.abs(/** @type {number} */ (a.promptOffset) - (0.05 - 0.6 / 59.711) / 0.12) < 1e-6, '沒有打牌後那 0.03 秒的等待，只晚 0.6 格');
  assert.ok(a.timer && Math.abs(/** @type {number} */ (a.timer.fade) - (0.05 - 0.012) / 0.19) < 1e-6);
  assert.equal(a.timer?.seconds, (shown.turnTimer ?? shown.timer)?.seconds, '停在當時的秒數');
  // 提示列滑完了（0.12 秒），鬧鐘還在桌面正中淡掉
  const late = at(pass + 0.15);
  const clock = /** @type {any} */ (buildScene(late).items.find((it) => it.gt?.type === 'timer'));
  assert.deepEqual([clock.cx, clock.cy], [L.TURN_TIMER.raised.cx, L.TURN_TIMER.raised.cy]);
  assert.ok(clock.alpha > 0 && clock.alpha < 0.5);
  // 還沒淡完，第 5769 格你摸牌、新的鬧鐘就接上（影片 96.615）
  assert.equal(at(fr(96.62) + 0.005).ui.timer?.fade, undefined);
});

test('別家吃碰槓聽喊聲；下家吃完打 5 筒聽牌', () => {
  assert.equal(at(31.0).ui.callout.kind, 'kong');
  assert.equal(at(31.0).ui.callout.seat, 2);
  assert.equal(at(62.0).ui.callout.kind, 'pong');
  assert.equal(at(72.0).ui.callout.kind, 'chow');
  assert.equal(at(74.0).ui.callout.kind, 'ready');
  assert.equal(at(74.0).observation.seats[1].ready.declared, true);
  assert.equal(at(73.0).observation.seats[1].ready.declared, false);
});

test('自摸後依序（時間照影片）：綠光、自摸大字、推倒、過場、結算面板、全開看牌', () => {
  assert.equal(at(97.8).ui.stage, 'winGrab');
  assert.equal(at(98.3).ui.stage, 'winText');
  assert.equal(at(99.4).ui.stage, 'winText');
  assert.equal(at(99.9).ui.stage, 'winPush');
  assert.equal(at(100.4).ui.stage, 'winCutIn');
  assert.equal(at(102.6).ui.stage, 'winCutIn', '白光後贏家人物還在橫幅上');
  const s = at(102.8);
  assert.equal(s.ui.stage, 'settlement');
  assert.deepEqual(s.ui.settlement.result.netDeltas, [2975, -1300, -1100, -1100]);
  assert.equal(at(105.2).ui.stage, 'settlement');
  assert.ok(Math.abs(at(fr(97.72) + 0.28 + 0.8).ui.winSequence.stageAge - 0.8) < 1e-9, '每一段從 0 起算');
  const r = at(105.4);
  assert.equal(r.ui.stage, 'reveal');
  assert.equal(r.observation.phase, 'end');
  assert.equal(r.ui.replay.reward, 3);
});

test('自摸後別家的手牌先蓋著，按下後第 56 格（0.938 秒，影片 98.66）三家一起翻開', () => {
  const win = fr(97.72);
  const before = at(win + 0.93).observation;
  assert.ok(Array.isArray(before.seats[0].hand), '你的手牌照樣看得到');
  for (const seat of [1, 2, 3]) {
    assert.equal(before.seats[seat].hand, null, `座位${seat} 還蓋著`);
    assert.ok(before.seats[seat].concealedCount > 0, '張數不變，照樣畫牌背');
  }
  const after = at(win + 0.95).observation;
  for (const seat of [1, 2, 3]) assert.ok(Array.isArray(after.seats[seat].hand), `座位${seat} 翻開`);
});

test('全開看牌的牌牆：照影片逐張抄錄的剩餘 50 張（下方 1 張、左方 18 墩、上方 7 墩，右方摸完）', () => {
  const wall = at(108.5).ui.revealWall;
  const count = (/** @type {Array<[number|null, number|null]>} */ side) => side.flat().filter((id) => id != null).length;
  assert.deepEqual(wall.map(count), [1, 0, 13, 36]);
  // 牌頭順序：下方剩的那墩 → 左方由下往上 → 上方由左往右，每墩上層先
  const seq = [0, 3, 2].flatMap((seat) => wall[seat].flat().filter((/** @type {number|null} */ id) => id != null)).map(label);
  assert.deepEqual(seq, VIDEO_HAND1.draws.split(' ').slice(23));
  // 只剩一張的兩墩都是下層：牌頭那墩（下方的發）、牌尾那墩（上方最右邊；上下兩塊面板只剩一張時畫在同一排，看起來一樣）
  assert.deepEqual(wall[0].filter((/** @type {any[]} */ p) => p[0] != null || p[1] != null).map((/** @type {any[]} */ p) => p.map((id) => id != null)), [[false, true]]);
  const topStacks = wall[2].filter((/** @type {any[]} */ p) => p[0] != null || p[1] != null);
  assert.deepEqual(topStacks.at(-1).map((/** @type {number|null} */ id) => id != null), [false, true]);
  assert.equal(at(103.0).ui.revealWall, undefined, '結算時還沒有');
});

test('整段時間軸每 0.1 秒都畫得出畫面，剩餘張數跟影片讀數一樣', async () => {
  const { buildScene, groundTruth } = await import('../../src/view/scene.js');
  const readings = new Map(VIDEO_HAND1.counterAt.map(([t, n]) => [Math.round(t * 10), n]));
  for (let k = Math.round(model.start * 10); k <= Math.round(model.end * 10); k++) {
    const frame = at(k / 10);
    const truth = groundTruth(buildScene(frame));
    assert.ok(truth.length > 0, `${k / 10}s 有畫面`);
    if (frame.ui.stage !== 'play') continue;
    const counter = truth.find((x) => x.type === 'counter')?.label;
    assert.equal(counter, String(frame.observation.wall.drawable), `${k / 10}s 畫面上的剩餘張數`);
    if (readings.has(k)) assert.equal(counter, String(readings.get(k)), `${k / 10}s 影片讀數`);
  }
});

test('播放器：照時鐘前進、暫停停住、跳轉立刻重畫、播到結尾自己停', async () => {
  const { ReplayPlayer } = await import('../../src/runtime/taiwan/replay.js');
  let now = 0;
  /** @type {Array<{fn: () => void, at: number}>} */
  let timers = [];
  const clock = {
    now: () => now,
    setTimeout: (/** @type {() => void} */ fn, /** @type {number} */ ms) => { const t = { fn, at: now + ms }; timers.push(t); return t; },
    clearTimeout: (/** @type {any} */ h) => { timers = timers.filter((t) => t !== h); },
  };
  const advance = (/** @type {number} */ ms) => {
    const until = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > until) break;
      timers.shift();
      now = next.at;
      next.fn();
    }
    now = until;
  };
  /** @type {any[]} */
  const shown = [];
  const player = new ReplayPlayer({ model, view: { present: (f) => shown.push(f) }, clock });
  player.seek(43.0);
  assert.equal(shown.at(-1).ui.time, 43.0);
  player.play();
  advance(1500);
  assert.ok(Math.abs(player.time - 44.5) < 0.05, `播了 1.5 秒：${player.time}`);
  assert.equal(shown.at(-1).ui.buttons.pong, true, '畫面跟著到可以碰的那一刻');
  player.pause();
  const paused = player.time;
  advance(2000);
  assert.equal(player.time, paused, '暫停時不動');
  player.setRate(2);
  player.play();
  advance(1000);
  assert.ok(Math.abs(player.time - (paused + 2)) < 0.05, '兩倍速');
  player.seek(model.end - 0.2);
  advance(1000);
  assert.equal(player.playing, false, '播到結尾停下');
  assert.equal(player.time, model.end);
  player.dispose();
  assert.equal(timers.length, 0, '不留計時器');
});
