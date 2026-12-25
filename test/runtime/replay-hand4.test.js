// @ts-check
/**
 * 劇本重播（影片第四局）：你連莊（狀態列、桌上的莊家標記與玩家資訊面板都標「x1」），牌牆在配牌時才長滿；
 * 倒數走完還沒出手時鬧鐘換成 0 淡掉；按下吃、補槓之後那顆鈕暗著；暗槓七筒之後過 6 格才從牌尾補到牌；
 * 上家的貼圖收起後留下縮小的殘影；你放槍，結算面板只有一列「莊家 3台」，你的戰力往下數到 -9。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPLAY_TIMING } from '../../src/runtime/timing.js';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND4 } from '../../src/core/taiwan/scripts/video-hand4.js';
import { kindOf, labelOf } from '../../src/core/tiles.js';
import { buildScene, groundTruth } from '../../src/view/scene.js';
import { wallStacksShown } from '../../src/view/intro-scenes.js';
import { settlementRows } from '../../src/view/win-scenes.js';
import * as L from '../../src/view/layout.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND4);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));
const label = (/** @type {number} */ id) => labelOf(kindOf(id));
const texts = (/** @type {any} */ frame) => buildScene(frame).items.filter((it) => it.type === 'text').map((it) => /** @type {any} */ (it));

test('暗槓七筒：第 23125 格四張七筒變成副露、剩餘張數 30；第 23131 格才從牌尾補到七萬（29），倒數從這一格算', () => {
  const before = at(23124);
  assert.equal(before.observation.wall.drawable, 31);
  assert.equal(before.observation.seats[0].melds.length, 1, '還只有吃一筒');
  for (const k of [23125, 23128, 23130]) {
    const f = at(k);
    const me = f.observation.seats[0];
    assert.equal(f.observation.wall.drawable, 30, `第 ${k} 格剩餘張數`);
    assert.deepEqual(me.melds.map((/** @type {any} */ m) => `${m.type} ${m.kong ?? ''}`.trim()), ['chow', 'kong concealed']);
    assert.equal(me.drawn, null, '還沒補到牌');
    assert.equal(me.hand.length, 10, '摸進來的四筒併進手牌');
    assert.equal(f.observation.request, null, '還沒輪到出牌');
    assert.equal(f.ui.handIdle, false, `第 ${k} 格手牌維持亮的`);
  }
  // 倒數之前已經走完：新的鬧鐘（3）從槓的那一格晚 2 格照 claimAlarmFadeIn 淡入，補到牌之前就開始
  for (const k of [23125, 23128]) assert.equal(at(k).ui.turnTimer, null, `第 ${k} 格還沒有鬧鐘`);
  const fading = at(23130).ui.turnTimer;
  assert.ok(fading && fading.seconds === 3 && Math.abs(fading.appear - 0.23) < 0.01, '第 23130 格淡入到 0.23');
  const drawn = at(23131);
  assert.equal(drawn.observation.wall.drawable, 29);
  assert.equal(label(drawn.observation.seats[0].drawn), '7m');
  assert.equal(drawn.ui.turnTimer?.seconds, 3);
  assert.equal(at(23191).ui.turnTimer?.seconds, 3, '劇本 clocks：第 23192 格才翻成 2');
  assert.equal(at(23192).ui.turnTimer?.seconds, 2);
  // 槓的大字照樣從槓的那一格起算
  assert.equal(at(23130).ui.callout?.kind, 'concealedKong');
});

test('按下補槓（第 23115 格）到提示列滑出，「補槓」鈕一直暗著；之前倒數已在第 23095 格歸零、鬧鐘淡掉', () => {
  assert.equal(at(23114).ui.pressed, undefined);
  for (const k of [23115, 23120, 23124]) assert.equal(at(k).ui.pressed, 'kong', `第 ${k} 格`);
  const leaving = at(23127).ui;
  assert.equal(leaving.pressed, 'kong', '提示列滑出時也暗著');
  assert.ok(leaving.promptOffset > 0 && leaving.promptOffset < 1);
  assert.equal(leaving.readyStyle, 'lateReady');
  assert.equal(at(23135).ui.promptMode, 'none');
  // 鈕畫成暗的（整顆蓋一層 0.41 的黑）
  const dark = buildScene(at(23118)).items.filter((it) => it.type === 'circle' && it.fill === 'rgba(0,0,0,0.41)');
  assert.equal(dark.length, 1);
  assert.equal(/** @type {any} */ (dark[0]).cx, L.ACTION_BAR.late.x.kong);
});

test('倒數走完還沒出手：鬧鐘換成 0，0.022 秒後起 0.19 秒淡掉，提示列留著（打三萬、吃一筒、暗槓之前）', () => {
  for (const zero of [20380, 20933, 23095]) {
    assert.equal(at(zero - 1).ui.timer?.seconds, 1, `第 ${zero - 1} 格還是 1`);
    const z = at(zero).ui;
    assert.equal(z.timer?.seconds, 0, `第 ${zero} 格歸零`);
    assert.equal(z.timer?.fade, 0);
    assert.equal(z.turnTimer, null);
    assert.notEqual(z.promptMode, 'none', '提示列還在');
    const mid = at(zero + 6).ui.timer;
    assert.ok(mid && mid.seconds === 0 && mid.fade > 0.3 && mid.fade < 0.8, `第 ${zero + 6} 格淡到一半`);
    assert.equal(at(zero + 14).ui.timer, null, '淡完了');
    assert.notEqual(at(zero + 14).ui.promptMode, 'none');
  }
  // 0 也畫出來（只在淡掉的那幾格）
  assert.ok(texts(at(20383)).some((it) => it.text === '0'));
  assert.equal(REPLAY_TIMING.zeroFade, 0.19);
});

test('鬧鐘淡入：每局第一手與可以吃的提示，正中的鬧鐘第 2 格起等速淡入、第 13 格全亮，淡入前手牌上方也沒有倒數；平常摸牌是當格整個出現', () => {
  // 影片逐格量整個鬧鐘（第 19459、20753、22035 格起）：第 2、4、6、9、12 格約 0.08、0.22、0.40、0.65、0.91
  const video = [[2, 0.08], [4, 0.22], [6, 0.4], [9, 0.65], [12, 0.91]];
  for (const prompt of [18768, 19459, 20753, 22035]) {
    for (const k of [prompt, prompt + 1]) {
      assert.equal(at(k).ui.timer, null, `第 ${k} 格還沒有鬧鐘`);
      assert.equal(at(k).ui.turnTimer, null);
    }
    for (const [d, a] of video) {
      const clock = at(prompt + d).ui.timer;
      assert.ok(clock && Math.abs(clock.appear - a) < 0.03, `第 ${prompt + d} 格 ${clock?.appear}（影片 ${a}）`);
    }
    assert.equal(at(prompt + 13).ui.timer.appear, undefined, '第 13 格全亮');
    assert.equal(at(prompt + 13).ui.timer.seconds, 3);
  }
  // 淡入中的鬧鐘整個照不透明度畫
  const items = buildScene(at(19459 + 6)).items.filter((it) => it.type === 'text' && /** @type {any} */ (it).text === '3');
  const shown = at(19459 + 6).ui.timer.appear;
  assert.ok(items.length > 0 && items.every((it) => Math.abs((/** @type {any} */ (it).alpha ?? 1) - shown) < 1e-9));
  // 你摸二筒（321.951）：當格就是整個鬧鐘
  assert.equal(at(19224).ui.timer?.seconds, 3);
  assert.equal(at(19224).ui.timer?.appear, undefined);
});

test('吃一筒：倒數歸零後第 20937 格按下吃（鈕暗下來），第 20958 格吃進來，提示列照吃碰的節奏滑出', () => {
  assert.equal(at(20936).ui.pressed, undefined);
  assert.equal(at(20937).ui.pressed, 'chow');
  assert.equal(at(20957).ui.pressed, 'chow');
  const claimed = at(20959);
  assert.equal(claimed.observation.seats[0].melds[0]?.type, 'chow');
  assert.equal(claimed.ui.pressed, 'chow', '滑出時也暗著');
  const dark = buildScene(at(20940)).items.filter((it) => it.type === 'circle' && it.fill === 'rgba(0,0,0,0.41)');
  assert.equal(/** @type {any} */ (dark[0])?.cx, L.ACTION_BAR.x.chow);
});

test('吃、暗槓之後手牌逐格滑到新位置：吃照預設（一條第 2–7 格走了 7、22、29、43、50、65 px）；暗槓照劇本（四筒第 6、7 格停在 0.86，第 13 格才到位）', () => {
  const xOf = (/** @type {number} */ k, /** @type {string} */ name) =>
    buildScene(at(k)).items.find((it) => it.gt?.area === 'hand' && it.gt.seat === 0 && label(/** @type {any} */ (it).tileId) === name)?.x;
  const moved = (/** @type {number} */ k0, /** @type {number} */ d, /** @type {string} */ name) => /** @type {number} */ (xOf(k0 + d, name)) - /** @type {number} */ (xOf(k0, name));
  // 吃一筒（第 20958 格）：影片逐格追一條
  [0, 0, 7, 22, 29, 43, 50, 65].forEach((px, d) => {
    assert.ok(Math.abs(moved(20958, d, '1s') - px) < 1, `吃之後第 ${d} 格一條走了 ${moved(20958, d, '1s')} px（影片 ${px}）`);
  });
  assert.equal(at(20958 + 6).ui.meldIn?.slide, 0.77);
  assert.equal(at(20958 + 7).ui.meldIn, undefined, '第 7 格到位');
  // 暗槓七筒（第 23125 格）：影片四筒滑了 196 px
  const total = moved(23125, 13, '4p');
  assert.ok(Math.abs(total - 196) < 2, `四筒滑了 ${total} px`);
  [0, 0, 0.18, 0.31, 0.53, 0.64, 0.86, 0.86, 0.89, 0.9, 0.93, 0.95, 0.98, 1].forEach((p, d) => {
    assert.ok(Math.abs(moved(23125, d, '4p') / total - p) < 0.01, `暗槓之後第 ${d} 格走了 ${moved(23125, d, '4p') / total}（影片 ${p}）`);
  });
  assert.equal(at(23125 + 12).ui.meldIn?.slide, 0.98);
  assert.equal(at(23125 + 13).ui.meldIn, undefined, '第 13 格到位');
});

test('你連莊：狀態列「莊 x1」、桌上的莊家標記在你牌河左邊（▼ 朝下）旁邊「X1」', () => {
  const f = at(20000);
  const items = texts(f);
  assert.ok(items.some((it) => it.text === 'x1' && it.y > L.STATUS_BAR.y), '狀態列');
  assert.ok(items.some((it) => it.text === 'X1' && Math.abs(it.x - (184 + 25)) < 0.5 && Math.abs(it.y - (507.5 + 17)) < 0.5), '桌上的標記');
  const marker = groundTruth(buildScene(f)).find((g) => g.type === 'dealer' && g.area === 'table');
  assert.equal(marker?.seat, 0);
  assert.deepEqual(L.DEALER_MARKER.spots[0], { cx: 184, cy: 507.5, arrow: 'down' });
});

test('開場：玩家資訊面板換成這一局的讀數那一格你那一列才標「莊」，門風標籤出現時是「莊 x1」；牌牆配牌時才長滿', () => {
  const deal = VIDEO_HAND4.dealAt;
  const I = VIDEO_HAND4.intro;
  const dealerTags = (/** @type {number} */ t) => groundTruth(buildScene(/** @type {any} */ (model.frameAt(t)))).filter((g) => g.type === 'dealerTag');
  assert.equal(dealerTags(deal + I.panelDealerAt - 0.05).length, 0);
  assert.deepEqual(dealerTags(deal + I.panelDealerAt + 0.05).map((g) => g.seat), [0]);
  assert.ok(texts(/** @type {any} */ (model.frameAt(deal + I.tagsAt + 0.01))).some((it) => it.text === 'x1'), '面板上的「莊 x1」');
  const grown = (/** @type {number} */ rel) => wallStacksShown(/** @type {any} */ (model.frameAt(deal + rel)).ui);
  assert.equal(grown(I.dealRounds[0] + 0.01), 0, '第一輪配牌時牌牆還沒開始長');
  assert.ok(grown(I.dealRounds[2] + 0.01) > 0 && grown(I.dealRounds[2] + 0.01) < 18, '配牌中一邊長一邊發');
  assert.equal(grown(0.01), 18, '第四輪配牌那一格長滿');
});

test('上家的貼圖：你摸牌那一格收起後留下縮小、半透明的殘影，到下一組淡入才不見', () => {
  const ghost = /** @type {any} */ (model.frameAt(376.5)).ui.stickers;
  assert.equal(ghost?.ghost, true);
  const items = buildScene(/** @type {any} */ (model.frameAt(376.5))).items.filter((it) => it.gt?.type === 'sticker');
  assert.equal(items.length, 3);
  for (const it of items) {
    const disk = /** @type {any} */ (it);
    assert.ok(Math.abs(disk.r - 40 * 0.72) < 1e-9, '縮成 0.72 倍');
    assert.ok(Math.abs(disk.alpha - 0.42) < 1e-9, '剩 0.42 的不透明度');
  }
  assert.equal(/** @type {any} */ (model.frameAt(379.5)).ui.stickers?.ghost, undefined);
});

test('你放槍：結算面板只有一列「莊家 3台」；你的戰力 567 從面板出現後第 2 格起往下數，第 30 格起 558（-9）', () => {
  const panel = 23587;
  const result = at(panel + 5).ui.settlement?.result;
  assert.deepEqual(settlementRows(result).rows.map((r) => [r.name, r.tai]), VIDEO_HAND4.expect.settlementItems);
  const rating = (/** @type {number} */ k) => {
    const items = texts(at(k));
    const value = items.find((it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text));
    const delta = items.find((it) => Math.abs(it.y - 542) < 0.5);
    return [value?.text, delta?.text];
  };
  assert.deepEqual(rating(panel), ['567', '0']);
  assert.deepEqual(rating(panel + 1), ['567', '0']);
  assert.deepEqual(rating(panel + 2), ['566', '-1']);
  assert.deepEqual(rating(panel + 7), ['565', '-2']);
  assert.deepEqual(rating(panel + 29), ['559', '-8']);
  assert.deepEqual(rating(panel + 30), ['558', '-9']);
  assert.deepEqual(rating(panel + 100), [String(VIDEO_HAND4.expect.ratingAfter[0]), '-9']);
});

test('你打發飛回牌河照影片一頓一頓地走：第 19611–19616 格走到 0.03、0.31、0.35、0.67、0.71、1，第 19617 格落進牌河', () => {
  const want = [0, 0.03, 0.31, 0.35, 0.67, 0.71, 1];
  want.forEach((p, j) => {
    const pop = at(19610 + j).ui.discardPop;
    assert.ok(pop, `第 ${19610 + j} 格還有放大圈`);
    assert.equal(label(pop.tile), 'F');
    assert.ok(Math.abs(pop.flyOut - p) < 1e-9, `第 ${19610 + j} 格 ${pop.flyOut}`);
  });
  assert.equal(at(19609).ui.discardPop.flyOut, null, '第 19609 格還停在放大圈');
  assert.equal(at(19617).ui.discardPop, null, '第 19617 格落進牌河');
  // 其他出牌照舊 0.1 秒等速：你打東 323.877 起飛
  const east = at(19342).ui.discardPop;
  assert.equal(label(east.tile), 'E');
  assert.ok(Math.abs(east.flyOut - (19342 / FPS - 323.877) / REPLAY_TIMING.popFlyOut) < 1e-4);
});

test('你打一條：放大圈一大一小地飛進來（第 22522–22527 格），飛回牌河只走 4 格、第 22544 格就落進牌河', () => {
  const inWant = [0, 0, 0.22, 0.33, 0.56, 0.67, 0.91, 0.99, 1];
  inWant.forEach((p, j) => {
    const pop = at(22520 + j).ui.discardPop;
    assert.equal(label(pop.tile), '1s');
    assert.ok(Math.abs(pop.flyIn - p) < 1e-9, `第 ${22520 + j} 格 flyIn ${pop.flyIn}`);
  });
  assert.equal(at(22538).ui.discardPop.flyOut, null, '第 22538 格停在放大圈');
  const outWant = [0, 0.23, 0.31, 0.57, 0.67];
  outWant.forEach((p, j) => {
    const pop = at(22539 + j).ui.discardPop;
    assert.ok(Math.abs(pop.flyOut - p) < 1e-9, `第 ${22539 + j} 格 flyOut ${pop.flyOut}`);
  });
  assert.equal(at(22544).ui.discardPop, null, '第 22544 格落進牌河');
  assert.ok(at(22544).ui.pointerAge >= 0, '指標開始跳');
});

test('提示列滑進來：這一局吃與摸牌後的都在第 7 格到位（前三局吃碰 7.03、摸牌後 7.13 格）；383.748 那次第 6 格就到位', () => {
  const px = (/** @type {number} */ k) => at(k).ui.promptOffset * L.WIDTH;
  // 你摸四筒 321.951（第 19224 格）：影片第 4–7 格位移 451、302、146、0
  [[4, 451], [5, 302], [6, 146]].forEach(([d, video]) => assert.ok(Math.abs(px(19224 + d) - video) < 10, `第 ${d} 格 ${px(19224 + d)}（影片 ${video}）`));
  assert.equal(px(19224 + 7), 0, '摸牌後第 7 格到位');
  // 上家打二筒你可以吃 325.886（第 19459 格）：第 6 格 154、第 7 格到位
  assert.ok(Math.abs(px(19459 + 6) - 154) < 10);
  assert.equal(px(19459 + 7), 0, '吃的提示第 7 格到位');
  // 338.279（第 20199 格）第 7 格還差 13 px；383.748（第 22914 格）第 6 格就到位
  assert.ok(Math.abs(px(20199 + 7) - 13) < 3, `338.279 第 7 格 ${px(20199 + 7)}`);
  assert.ok(px(22914 + 5) > 100, '383.748 第 5 格還在滑');
  assert.equal(px(22914 + 6), 0, '383.748 第 6 格到位');
  // 前三局不受影響：沒寫 bandIn 照 REPLAY_TIMING
  assert.equal(VIDEO_HAND4.bandIn, 7);
  assert.ok(Math.abs(REPLAY_TIMING.bandInTurn * FPS - 7.13) < 1e-9);
});

test('倒數走完之後才吃、槓：新回合的鬧鐘從喊的那一格晚 2 格淡入（影片第 4、11、14 格約 0.11、0.75、0.97）；倒數還沒走完就碰是當格整個出現', () => {
  const chow = 20958;
  for (const k of [chow, chow + 1, chow + 3]) assert.equal(at(k).ui.turnTimer, null, `第 ${k} 格還沒有鬧鐘`);
  const video = [[4, 0.11], [5, 0.3], [6, 0.36], [11, 0.75], [12, 0.82], [14, 0.97]];
  for (const [d, a] of video) {
    const clock = at(chow + d).ui.turnTimer;
    assert.ok(clock && clock.seconds === 3 && Math.abs((clock.appear ?? 1) - a) < 0.08, `第 ${d} 格 ${clock?.appear}（影片 ${a}）`);
  }
  assert.equal(at(chow + 15).ui.turnTimer.appear, undefined, '第 15 格全亮');
  // 淡入中的鬧鐘在手牌上方（提示列正在滑出）
  const items = buildScene(at(chow + 6)).items.filter((it) => it.type === 'text' && /** @type {any} */ (it).text === '3');
  assert.ok(items.length > 0 && items.every((it) => Math.abs((/** @type {any} */ (it).alpha ?? 1) - 0.3) < 0.01));
  // 倒數還沒走完就碰（第三局 226.993）照舊當格整個出現：見 replay-hand3.test.js
  assert.ok(Math.abs(REPLAY_TIMING.claimAlarmDelay * FPS - 2) < 1e-9);
});
