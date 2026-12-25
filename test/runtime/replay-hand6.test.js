// @ts-check
/**
 * 劇本重播（影片第六局）：開場沒有玩家資訊面板、骰盤一出來牌牆就先露 2 墩；你的七次打牌照逐格追到的位置拖，
 * 打東風之前先拿起南風又放回去（putBack）；沒有提示列的摸牌回合鬧鐘也會歸零淡掉、也有淡入的；
 * 下家胡上家、你沒有輸贏；全開看牌的牌牆照影片逐張抄錄（兩頭只剩一張的那墩都是下層）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPLAY_TIMING, arrowBobAt, putBackAt } from '../../src/runtime/timing.js';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { VIDEO_HAND2 } from '../../src/core/taiwan/scripts/video-hand2.js';
import { VIDEO_HAND6 } from '../../src/core/taiwan/scripts/video-hand6.js';
import * as L from '../../src/view/layout.js';
import { scriptSteps } from '../../src/core/taiwan/script.js';
import { kindOf, labelOf } from '../../src/core/tiles.js';
import { buildScene, groundTruth } from '../../src/view/scene.js';
import { settlementRows } from '../../src/view/win-scenes.js';
import { wallStacksShown } from '../../src/view/intro-scenes.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND6);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));
const label = (/** @type {number} */ id) => labelOf(kindOf(id));
const texts = (/** @type {any} */ frame) => buildScene(frame).items.filter((it) => it.type === 'text').map((it) => /** @type {any} */ (it).text);
/** 拖著的那張牌的中心與牌面（沒有拖著就是 null） */
const dragged = (/** @type {number} */ k) => {
  const g = groundTruth(buildScene(at(k))).find((x) => x.area === 'drag');
  return g ? [g.bounds[0] + g.bounds[2] / 2, g.bounds[1] + g.bounds[3] / 2, g.label] : null;
};

test('開場沒有玩家資訊面板：第 30832 格骰盤出現，第 30833 格牌牆先露 2 墩，第 30839 格起每 3 格多 2 墩、第 30860 格長滿；狀態列第 30890 格換成這一局的讀數', () => {
  assert.equal(at(30831).ui.intro.stage, 'empty');
  assert.equal(at(30832).ui.intro.stage, 'dice');
  for (const k of [30820, 30860, 30900, 30940]) {
    const types = new Set(groundTruth(buildScene(at(k))).map((g) => g.type));
    assert.ok(!types.has('infoPanel') && !types.has('infoRow'), `第 ${k} 格沒有玩家資訊面板`);
  }
  const grown = (/** @type {number} */ k) => wallStacksShown(at(k).ui);
  assert.deepEqual([30832, 30833, 30838, 30839, 30842, 30845, 30859, 30860].map(grown), [0, 2, 2, 4, 6, 8, 16, 18]);
  assert.equal(at(30889).ui.intro.status, 'previous');
  assert.equal(at(30890).ui.intro.status, 'current');
});

test('逐格拖牌：你的七次打牌，放大圈都從拖到的最後一點出現（第 34879 格打東風：第 34865 格才拿起，停在 (978, 467)）', () => {
  const mine = scriptSteps(VIDEO_HAND6).filter((s) => s.seat === 0 && s.verb.startsWith('discard'));
  assert.equal(mine.length, 7);
  for (const s of mine) {
    const k = Math.round(s.t * FPS);
    const pop = at(k).ui.discardPop;
    const last = /** @type {number[]} */ (s.motion?.dragPath?.at(-1));
    assert.deepEqual([label(pop.tile), pop.from], [s.arg, last.slice(1)], `第 ${k} 格打${s.arg}`);
    assert.deepEqual(dragged(k - 1), [...last.slice(1), s.arg], `第 ${k - 1} 格還拖著`);
  }
  assert.equal(dragged(34864), null, '南風放回之後、拿起東風之前');
  assert.deepEqual(dragged(34865), [978, 485, 'E']);
  assert.deepEqual(dragged(34869), [978, 467, 'E']);
});

test('打東風之前先拿起南風又放回（putBack）：第 34782 格拿起、牌河的南風跟著標色、手牌張開；第 34833 格放開、標色收掉；第 34839 格回到手牌', () => {
  assert.equal(dragged(34781), null);
  assert.equal(at(34781).ui.handMotion, undefined);
  assert.deepEqual(dragged(34782), [1019.5, 481, 'S']);
  const lifted = at(34782);
  assert.equal(label(lifted.ui.handMotion.lifted), 'S');
  assert.equal(labelOf(lifted.ui.sameKind), 'S', '牌河的南風標色');
  assert.ok(lifted.ui.handMotion.spread < 0.01, '拿起那一格手牌還沒張開');
  assert.equal(at(34790).ui.handMotion.spread, 1, `${REPLAY_TIMING.gapSpread} 秒張開`);
  assert.deepEqual(dragged(34815), [1018, 470.5, 'S']);
  assert.equal(labelOf(at(34832).ui.sameKind), 'S');
  const released = at(34833);
  assert.equal(released.ui.sameKind, undefined, '放開那一格標色收掉（影片第 34833 格）');
  assert.ok(released.ui.handMotion.spread > 0.99);
  assert.deepEqual(dragged(34838), [1019, 584, 'S']);
  assert.ok(Math.abs(at(34838).ui.handMotion.spread - 1 / 6) < 0.01, '放開後 6 格合攏（影片第 34838 格只剩 2 px）');
  assert.equal(dragged(34839), null);
  assert.equal(at(34839).ui.handMotion, undefined);
  // 沒有在拿起又放回的時間裡就不算
  const back = /** @type {any} */ (scriptSteps(VIDEO_HAND6).find((s) => s.arg === 'E')?.motion?.putBack);
  assert.equal(putBackAt(back, 34781 / FPS), null);
  assert.equal(putBackAt(back, 34839 / FPS + 1e-6), null);
  assert.equal(putBackAt(back, 34800 / FPS)?.held, true);
});

test('沒有提示列的摸牌回合鬧鐘也會歸零淡掉：你摸南風（第 33379 格）那手第 33560 格換成 0，第 33566 格剩一半，第 33572 格淡完（影片第 33573 格）', () => {
  assert.equal(at(33559).ui.timer.seconds, 1);
  assert.deepEqual(at(33560).ui.timer, { seat: 0, seconds: 0, fade: 0 });
  // 影片逐格量整個鬧鐘（除以 0 剛出現那格的讀數）：第 33562、33566、33570 格約 0.93、0.63、0.28，第 33573 格淡完；
  // 第四局量到的是歸零後 1–2 格起淡、第 12–13 格消失，這一次在晚的那一頭。照共用的 zeroFade 畫早約 1 格，差不到 0.13
  for (const [k, want] of [[33562, 0.93], [33566, 0.63], [33570, 0.28]]) {
    const shown = 1 - at(k).ui.timer.fade;
    assert.ok(Math.abs(shown - want) < 0.13, `第 ${k} 格 ${shown.toFixed(2)}（影片 ${want}）`);
  }
  assert.equal(at(33572).ui.timer ?? null, null);
  assert.equal(at(33572).ui.turnTimer, null);
  assert.ok(texts(at(33566)).includes('0'));
});

test('鬧鐘淡入（alarmFade）：你摸八條（第 33922 格，沒有提示列）也是等速淡入，跟兩次碰的提示一樣第 2 格起、第 13 格全亮', () => {
  // 影片逐格量整個鬧鐘：第 2、4、6、9、12 格約 0.05、0.25、0.41、0.65、0.89（碰的提示第 31358、32862 格起也一樣）
  const video = [[2, 0.05], [4, 0.25], [6, 0.41], [9, 0.65], [12, 0.89]];
  for (const start of [31358, 32862, 33922]) {
    assert.equal(at(start + 1).ui.timer, null, `第 ${start + 1} 格還沒有鬧鐘`);
    for (const [d, want] of video) {
      const appear = at(start + d).ui.timer?.appear;
      assert.ok(Math.abs(appear - want) < 0.05, `第 ${start + d} 格 ${appear}（影片 ${want}）`);
    }
    assert.equal(at(start + 13).ui.timer.appear, undefined, `第 ${start + 13} 格全亮`);
  }
  // 平常摸牌（你摸七筒，第 34710 格）是當格整個出現
  assert.deepEqual([at(34710).ui.timer?.seconds, at(34710).ui.timer?.appear], [3, undefined]);
});

test('上家第一手的圓盤是淡進來的（timerFades）：第 31077 格 0.32、第 31090 格全亮；其他回合當格整個出現', () => {
  const appear = (/** @type {number} */ k) => {
    const t = at(k).ui.turnTimer;
    return t ? t.appear ?? 1 : null;
  };
  assert.equal(appear(31076), null);
  assert.ok(Math.abs(/** @type {number} */ (appear(31077)) - 0.32) < 1e-3);
  assert.ok(Math.abs(/** @type {number} */ (appear(31083)) - (0.32 + (0.68 * 6) / 13)) < 1e-3, '照直線變亮');
  assert.equal(appear(31090), 1);
  assert.equal(appear(31525), 1, '下家摸南風是當格整個出現');
});

test('別家圓盤的箭頭每秒收放一次、照影片時間走：第 31552 格推到最外（影片黃色從離圓心 54 起），第 31575 格收回 4.3 px（影片 4）', () => {
  /** 下家箭頭底邊離圓心多遠 @param {number} k */
  const base = (k) => {
    const arrow = /** @type {any} */ (buildScene(at(k)).items.find((i) => i.type === 'polygon' && i.dir === 'right'));
    return Math.min(...arrow.points.map((/** @type {number[]} */ p) => p[0])) - L.TURN_TIMER.spots[1].cx;
  };
  assert.equal(at(31552).ui.turnTimer.seat, 1);
  assert.equal(at(31552).ui.arrowBob, 1);
  assert.ok(Math.abs(base(31552) - L.TURN_TIMER.arrow.base) < 1e-9);
  // 影片逐格量黃色：第 31540–31560 格最內緣 54.7、第 31570、31575 格 50.7（收回 4 px）；第 31570 格照這一輪還剩 0.1
  assert.ok(Math.abs(at(31570).ui.arrowBob - 0.098) < 0.01);
  assert.equal(at(31575).ui.arrowBob, 0);
  assert.ok(Math.abs(base(31575) - (L.TURN_TIMER.arrow.base - L.TURN_TIMER.arrow.bob)) < 1e-9);
  // 一輪：.923 起 0.29 秒推出去、停 0.32 秒、0.2 秒收回
  const T = REPLAY_TIMING.arrowBob;
  assert.ok(Math.abs(arrowBobAt(527.923 + T.out / 2) - 0.5) < 1e-9);
  assert.equal(arrowBobAt(527.923 + 0.5), 1);
  assert.ok(Math.abs(arrowBobAt(527.923 + T.out + T.hold + T.back / 2) - 0.5) < 1e-9);
  assert.equal(arrowBobAt(527.923 + 0.9), 0);
  // 第一、二局是另一個房間，從 .181 起
  assert.deepEqual([VIDEO_HAND1.arrowBob, VIDEO_HAND2.arrowBob, VIDEO_HAND6.arrowBob], [0.181, 0.181, undefined]);
  assert.equal(new ReplayModel(VIDEO_HAND1).frameAt(60.181 + 0.5).ui.arrowBob, 1);
});

test('打三筒之前先拿起剛摸到的南風又放回（第二個 putBack）：第 33449 格拿起、第 33478 格放開，第 33485 格回到摸牌的位置；拿著時牌河的南風標色', () => {
  assert.equal(dragged(33448), null);
  assert.deepEqual(dragged(33449), [1107.5, 487.5, 'S']);
  assert.equal(labelOf(at(33449).ui.sameKind), 'S');
  assert.deepEqual(dragged(33460), [1107.5, 461, 'S']);
  assert.deepEqual(dragged(33477), [1096, 493.5, 'S']);
  assert.equal(labelOf(at(33477).ui.sameKind), 'S');
  assert.equal(at(33478).ui.sameKind, undefined, '放開那一格標色收掉');
  assert.deepEqual(dragged(33484), [1108.5, 609.5, 'S']);
  assert.equal(dragged(33485), null);
  assert.equal(at(33485).ui.handMotion, undefined);
});

test('對家的牌河一排放 12 張：第 8 張（八萬，588.752 打出）還在第一排 x 469（影片 589.5 秒）', () => {
  const k = Math.round(589.5 * FPS);
  const tops = groundTruth(buildScene(at(k))).filter((g) => g.area === 'river' && g.seat === 2);
  assert.deepEqual(tops.map((g) => g.label), ['N', 'F', 'N', 'F', '9s', '8p', '1s', '8m']);
  assert.deepEqual(tops.map((g) => [g.bounds[0], g.bounds[1]]), [721, 685, 649, 613, 577, 541, 505, 469].map((x) => [x, 237]));
});

test('對家打一條（第 34537 格）的放大圈照影片逐格飛（inPath）：奇數格比等速慢半格，第 34542 格 0.67、第 34544 格到位', () => {
  assert.ok(!at(34536).ui.discardPop, '打出前一格沒有放大圈');
  const flights = [34537, 34538, 34539, 34540, 34541, 34542, 34543, 34544].map((k) => at(k).ui.discardPop);
  assert.ok(flights.every((p) => p.seat === 2 && label(p.tile) === '1s'));
  assert.deepEqual(flights.map((p) => p.flyIn), [0, 0, 0.08, 0.33, 0.42, 0.67, 0.75, 1]);
});

test('下家胡：結算面板只有一列「聽牌 1台」（莊家對家沒參與這筆付款），下家實得 595、上家付 700；你沒有輸贏，戰力還是 558', () => {
  const result = at(35590).ui.settlement?.result;
  assert.deepEqual(settlementRows(result).rows.map((r) => [r.name, r.tai]), VIDEO_HAND6.expect.settlementItems);
  const shown = texts(at(35680));
  for (const value of ['+595', '-700', '1台', '558', '9,764', '23,846', '14,181']) assert.ok(shown.includes(value), value);
  assert.equal(at(35343).ui.winSequence ?? null, null);
  assert.deepEqual([35344, 35394, 35395, 35434, 35435, 35584, 35585, 35685, 35686].map((k) => at(k).ui.winSequence.stage),
    ['winShow', 'winShow', 'winPush', 'winPush', 'winCutIn', 'winCutIn', 'settlement', 'settlement', 'reveal']);
});

test('全開看牌的牌牆：照影片逐張抄錄的 48 張（上方 11 墩、右方 14 墩）；兩頭只剩一張的那墩都是下層', () => {
  const gt = groundTruth(buildScene(at(35827))).filter((g) => g.area === 'revealWall');
  assert.equal(gt.length, 48);
  const row = (/** @type {number} */ seat, /** @type {'x'|'y'} */ axis, /** @type {number} */ value) => gt
    .filter((g) => g.seat === seat && Math.round(g.bounds[axis === 'x' ? 0 : 1]) === value)
    .sort((a, b) => (axis === 'x' ? a.bounds[1] - b.bounds[1] : a.bounds[0] - b.bounds[0]))
    .map((g) => g.label).join(' ');
  // 上方：靠桌心那一排是每墩最上面那張（第一張是牌頭那墩只剩的下層），靠外那一排是被壓著的下層
  assert.equal(row(2, 'y', 138), '1m 8p 9p 3p 7p 1p 9s 6s 9p 3p 2p');
  assert.equal(row(2, 'y', 107), '5m 7m E 6m N 9m 1m 2m 8m W');
  // 右方：靠桌心那一欄是上層，外側那一欄是下層；牌尾那墩只剩的二條在外側那一欄最下面
  assert.equal(row(1, 'x', 895), '9p E 6m f7 9p 9m 6s 6p 8s 3s 5m 2s 4p');
  assert.equal(row(1, 'x', 929), '1p 2m 5s 5p f5 1p 5m f8 7p 8s 5p 3m E 2s');
  const wall = at(35827).ui.revealWall;
  const singles = wall.flat().filter((/** @type {any[]} */ p) => (p[0] == null) !== (p[1] == null));
  // 依座位排：下家（右方）牌尾那墩的二條、對家（上方）牌頭那墩的一萬
  assert.deepEqual(singles.map((/** @type {any[]} */ p) => [p[0], label(p[1])]), [[null, '2s'], [null, '1m']]);
});

test('收尾：第 36066 格起桌面淡成下一局的空桌，第 36079 格淡完', () => {
  assert.equal(at(36065).ui.clear, undefined);
  const mid = at(36070).ui.clear;
  assert.ok(mid > 0.2 && mid < 0.6);
  assert.equal(at(36079).ui.clear, 1);
});
