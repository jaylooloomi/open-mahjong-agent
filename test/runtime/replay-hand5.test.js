// @ts-check
/**
 * 劇本重播（影片第五局）：牌局中途按「戰況」打開四家資料面板（倒數、手牌、貼圖在面板底下，出牌放大圈在面板上面）；
 * 你的十次打牌照逐格追到的位置拖；少數幾次別家的圓盤是淡進來的；對家胡、你沒有輸贏；
 * 全開看牌的牌牆照影片逐張抄錄（牌尾那墩只剩一張時是下層，在下家牌牆外側那一欄）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPLAY_TIMING, dragPointAt } from '../../src/runtime/timing.js';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND5 } from '../../src/core/taiwan/scripts/video-hand5.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { kindOf, labelOf } from '../../src/core/tiles.js';
import { buildScene, groundTruth } from '../../src/view/scene.js';
import { settlementRows } from '../../src/view/win-scenes.js';
import * as L from '../../src/view/layout.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND5);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));
const label = (/** @type {number} */ id) => labelOf(kindOf(id));
const texts = (/** @type {any} */ frame) => buildScene(frame).items.filter((it) => it.type === 'text').map((it) => /** @type {any} */ (it));

test('戰況面板：第 24857.2–24871 格淡入（先快後慢），第 25045 格起淡出（先慢後快），之前之後都沒有', () => {
  assert.equal(at(24857).ui.statusPanel, undefined);
  const alphas = [24858, 24861, 24864, 24867, 24870].map((k) => at(k).ui.statusPanel.alpha);
  assert.ok(alphas.every((a, j) => a > 0 && a < 1 && (j === 0 || a > alphas[j - 1])), '一直變亮');
  assert.ok(alphas[2] > 0.5, '先快後慢：過一半時已經過半亮');
  assert.equal(at(24871).ui.statusPanel.alpha, 1);
  assert.equal(at(25040).ui.statusPanel.alpha, 1);
  const out = [25047, 25051, 25055].map((k) => at(k).ui.statusPanel.alpha);
  assert.ok(out[0] > 0.9 && out[0] > out[1] && out[1] > out[2] && out[2] > 0, '先慢後快地淡掉');
  assert.equal(at(25059).ui.statusPanel, undefined);
});

test('戰況面板：四家這一局的讀數、門風標籤（下家東、莊），亮出來的花牌照亮出的順序排在門風標籤下面', () => {
  const gt = groundTruth(buildScene(at(24950)));
  assert.ok(gt.some((g) => g.type === 'statusPanel'));
  assert.deepEqual(gt.filter((g) => g.type === 'infoRow').map((g) => [g.seat, g.label]), [[2, '佳蓉'], [3, '阿哲'], [1, '小瑜'], [0, '阿明']]);
  assert.deepEqual(gt.filter((g) => g.type === 'windTag').map((g) => [g.seat, g.label]), [[2, '門風南'], [3, '門風西'], [1, '門風東'], [0, '門風北']]);
  assert.deepEqual(gt.filter((g) => g.type === 'dealerTag').map((g) => g.seat), [1]);
  const flowers = gt.filter((g) => g.area === 'statusFlower').map((g) => [g.seat, g.label, g.bounds[0], g.bounds[1], g.bounds[2], g.bounds[3]]);
  assert.deepEqual(flowers, [[1, 'f6', 868.5, 382.5, 37, 48], [1, 'f3', 908.5, 382.5, 37, 48], [0, 'f1', 868.5, 532.5, 37, 48]]);
  // 讀數是這一局的（第四局結算後；只看面板上的字）
  const items = buildScene(at(24950)).items;
  const from = items.findIndex((it) => it.gt?.type === 'statusPanel');
  const shown = items.slice(from).filter((it) => it.type === 'text').map((it) => /** @type {any} */ (it).text);
  for (const value of ['440,432', '10,069', '13,416', '24,546', '2,200', '558', '514']) assert.ok(shown.includes(value), value);
});

test('戰況面板蓋住倒數、手牌與左邊的貼圖；別家打出的放大圈畫在面板上面（第 24915 格對家打紅中）', () => {
  const order = (/** @type {number} */ k, /** @type {string} */ type) => buildScene(at(k)).items.findIndex((it) => it.gt?.type === type);
  // 上家摸牌的圓盤、你摸牌的鬧鐘都在面板底下（第 25050 格面板淡出時才看得到鬧鐘）
  for (const k of [24950, 25040]) assert.ok(order(k, 'timer') >= 0 && order(k, 'timer') < order(k, 'statusPanel'), `第 ${k} 格的倒數在面板底下`);
  assert.ok(order(24950, 'sticker') >= 0 && order(24950, 'sticker') < order(24950, 'statusPanel'), '貼圖在面板底下');
  assert.ok(order(24915, 'pop') > order(24915, 'statusPanel'), '放大圈在面板上面');
  // 面板收起之後貼圖照舊畫在放大圈上面（第 25790 格上家打八萬的放大圈、上家的貼圖）
  assert.ok(order(25790, 'pop') >= 0 && order(25790, 'sticker') > order(25790, 'pop'));
  assert.equal(order(25790, 'statusPanel'), -1);
});

test('逐格拖牌：你打一筒，第 24681 格拿起、照逐格追到的位置走，第 24687 格起停在 (510, 365.5)，第 24697 格放大圈從那裡出現', () => {
  const center = (/** @type {number} */ k) => {
    const g = groundTruth(buildScene(at(k))).find((x) => x.area === 'drag');
    return g ? [g.bounds[0] + g.bounds[2] / 2, g.bounds[1] + g.bounds[3] / 2, g.label] : null;
  };
  assert.equal(center(24680), null, '還沒拿起');
  assert.deepEqual(center(24681), [497, 479, '1p']);
  const mid = /** @type {any[]} */ (center(24684));
  assert.ok(Math.abs(mid[0] - 496) < 0.01 && Math.abs(mid[1] - 468.5) < 0.01);
  assert.deepEqual(center(24690), [510, 365.5, '1p']);
  assert.deepEqual(center(24696), [510, 365.5, '1p']);
  assert.equal(center(24697), null);
  const pop = at(24697).ui.discardPop;
  assert.deepEqual([label(pop.tile), pop.from], ['1p', [510, 365.5]]);
  // 放大圈第一格縮成 0.6、圓盤中心比拖著的牌高 0.7（L.DISCARD_POP.dropDy）；圈裡的牌面再偏右下 (0.6, 0.55) × 0.6
  const face = /** @type {any} */ (buildScene(at(24697)).items.find((it) => it.gt?.area === 'claim'));
  assert.equal(face.gt.label, '1p');
  assert.ok(Math.abs(face.x + face.w / 2 - (510 + 0.6 * 0.6)) < 1e-6, String(face.x + face.w / 2));
  assert.ok(Math.abs(face.y + face.h / 2 - (365.5 - 0.7 + 0.55 * 0.6)) < 1e-6, String(face.y + face.h / 2));
  // 兩點之間照直線走，最後一點之後停住
  const path = /** @type {Array<[number, number, number]>} */ ([[1, 0, 0], [2, 10, 20]]);
  assert.deepEqual(dragPointAt(path, 0.5), [0, 0]);
  assert.deepEqual(dragPointAt(path, 1.5), [5, 10]);
  assert.deepEqual(dragPointAt(path, 3), [10, 20]);
});

test('你打南風之後手牌合攏、摸到的西插回去照影片一大一小地走（closePath）：第 25640 格還沒動，第 25646 格到位', () => {
  const motion = (/** @type {number} */ k) => at(k).ui.handMotion;
  assert.equal(motion(25639).closing, 0, '打出那一格');
  assert.equal(motion(25640).closing, 0);
  const got = [25641, 25642, 25643, 25644, 25645].map((k) => [motion(k).closing, motion(k).insert]);
  assert.deepEqual(got, [[0.216, 0.216], [0.338, 0.338], [0.541, 0.541], [0.676, 0.676], [0.878, 0.878]]);
  assert.equal(motion(25646)?.closing ?? 1, 1, '第 7 格到位');
  assert.equal(motion(25647), undefined, '之後不再是動畫');
  // 沒寫 closePath 的照等速：你打一萬（421.53）第 2 格走 1/6
  const k = Math.round(421.53 * FPS);
  assert.ok(Math.abs(at(k + 2).ui.handMotion.closing - 1 / 6) < 0.02);
});

test('別家的圓盤淡進來的三次（timerFades）：上家第 28917 格 0.61 起、下家第 29269 格從 0 起、上家第 29395 格 0.35 起；其他回合當格整個出現', () => {
  const appear = (/** @type {number} */ k) => {
    const t = at(k).ui.turnTimer;
    return t ? t.appear ?? 1 : null;
  };
  assert.ok(Math.abs(/** @type {number} */ (appear(28917)) - 0.61) < 1e-3);
  assert.equal(appear(28930), 1);
  assert.equal(appear(29267), null, '下家摸牌那兩格還沒有圓盤');
  assert.equal(appear(29268), null);
  assert.ok(/** @type {number} */ (appear(29269)) < 0.01);
  assert.equal(appear(29280), 1);
  assert.ok(Math.abs(/** @type {number} */ (appear(29395)) - 0.35) < 1e-3);
  assert.equal(appear(28802), 1, '對家摸牌是當格整個出現');
});

test('別家倒數走完還沒出手：圓盤換成 0 淡掉（影片第 28720 格起：0.93、0.53、0.09，第 28732 格消失）；那家先出手就當格收掉', () => {
  const disc = (/** @type {number} */ k) => at(k).ui.turnTimer;
  assert.deepEqual(disc(28719), { seat: 1, seconds: 1 });
  assert.deepEqual(disc(28720), { seat: 1, seconds: 0, fade: 0 }, '歸零那一格是 0、還沒淡');
  for (const [k, want] of [[28721, 0.93], [28726, 0.53], [28731, 0.09]]) {
    const shown = 1 - disc(k).fade;
    assert.ok(Math.abs(shown - want) < 0.05, `第 ${k} 格不透明度 ${shown.toFixed(2)}（影片 ${want}）`);
  }
  assert.equal(disc(28732), null, '第 28732 格淡完');
  // 上家第 29576 格歸零、淡到一半就打出六筒：第 29584 格收掉（影片同一格）
  assert.equal(disc(29576).seconds, 0);
  assert.ok(disc(29583).fade > 0.5);
  assert.equal(disc(29584), null);
  // 畫出來的是「0」的圓盤，整個乘上不透明度
  const items = buildScene(at(28726)).items.filter((it) => it.gt?.type === 'timer');
  assert.ok(items.length > 0 && items.every((it) => it.gt?.label === '0'));
  const shown = 1 - disc(28726).fade;
  assert.ok(items.some((it) => Math.abs((it.alpha ?? 1) - shown) < 1e-9), '圓盤乘上 1 − fade');
  assert.ok(items.every((it) => (it.alpha ?? 1) <= shown + 1e-9), '沒有哪一塊比圓盤亮');
});

test('吃碰槓的大字收掉時整個字一起淡（上家 463.415 吃：影片第 27731–27740 格），倒數圓盤在字底下慢慢露出來', () => {
  assert.equal(REPLAY_TIMING.calloutSeconds, L.CALLOUT.fadeOut.to, '重播的大字時長＝淡完的時間');
  assert.equal(L.calloutOpacity(0.9), 1);
  assert.equal(L.calloutOpacity(L.CALLOUT.fadeOut.from), 1);
  assert.equal(L.calloutOpacity(L.CALLOUT.fadeOut.to), 0);
  /** 這一格大字那一層的不透明度（沒有分層就是 1） */
  const layer = (/** @type {number} */ k) => {
    const items = buildScene(at(k)).items;
    const text = items.findIndex((it) => it.gt?.type === 'callout');
    assert.ok(text >= 0, `第 ${k} 格有大字`);
    const open = items.findIndex((it) => it.type === 'layer');
    if (open < 0) return 1;
    const close = items.findIndex((it) => it.type === 'layerEnd');
    assert.ok(open < text && text < close, '字（連同外框、橘邊、筆刷）都在同一層裡');
    assert.equal(items.slice(open + 1, close).filter((it) => it.type === 'text').length, 4, '外光、深褐外框、橘邊、字身四層一起淡');
    return /** @type {number} */ (items[open].alpha);
  };
  assert.equal(layer(27725), 1, '第 27725 格還沒開始淡');
  // 影片逐格量（字的每一點跟喊之前那一格的背景比）：第 27732、27734、27736、27738 格 0.91、0.69、0.47、0.26
  for (const [k, want] of [[27732, 0.91], [27734, 0.69], [27736, 0.47], [27738, 0.26]]) {
    const a = layer(k);
    assert.ok(Math.abs(a - want) < 0.08, `第 ${k} 格不透明度 ${a}（影片 ${want}）`);
  }
  assert.equal(at(27741).ui.callout, null, '第 27741 格淡完');
  // 倒數圓盤畫在大字底下（淡的時候透出來）
  const items = buildScene(at(27736)).items;
  const disc = items.findIndex((it) => it.gt?.type === 'timer' || it.gt?.area === 'timer');
  assert.ok(disc >= 0 && disc < items.findIndex((it) => it.type === 'layer'), '圓盤在大字那一層前面畫');
});

test('別家的副露照影片平躺：上家三組在牌架遠端、下家三組從近端排起、對家一組靠右，圖案朝那一家；畫在別家的花底下', () => {
  const items = buildScene(at(29250)).items;
  const melds = (/** @type {number} */ seat) => items.filter((it) => it.gt?.area === 'meld' && it.gt.seat === seat).map((it) => /** @type {any} */ (it));
  // 上家（座位 3）吃一萬、碰南、吃四萬：九張平躺，從遠端 199 排到 319；每張的牌面比以前側躺的小牌大一倍以上
  const left = melds(3);
  assert.deepEqual(left.map((it) => it.gt.label), ['2m', '1m', '3m', 'S', 'S', 'S', '5m', '4m', '6m']);
  assert.ok(Math.abs(Math.min(...left.map((it) => it.y)) - 199.1) < 0.5);
  assert.ok(Math.abs(Math.max(...left.map((it) => it.y + it.h)) - 318.5) < 0.5);
  assert.ok(left.every((it) => it.w > 38 && it.matrix), '平躺的牌貼到斜帶上的四邊形');
  // 下家（座位 1）碰一筒、碰八萬、吃六條：第一組（一筒）在最近
  const right = melds(1);
  const nearest = right.reduce((a, b) => (a.y > b.y ? a : b));
  assert.equal(nearest.gt.label, '1p');
  assert.ok(Math.abs(nearest.y + nearest.h - 493.9) < 0.5);
  assert.ok(Math.abs(Math.min(...right.map((it) => it.y)) - 340.5) < 0.5);
  // 對家（座位 2）碰四筒：727.5–794.5、牌面 192.5 起，圖案倒過來
  const top = melds(2);
  assert.deepEqual(top.map((it) => [Math.round(it.x * 2) / 2, it.y, it.faceTurn]), [[772, 192.5, true], [750, 192.5, true], [727.5, 192.5, true]]);
  // 第一局對家槓紅中（第 2400 格）：第四張疊在中間那張上面，對家的花疊在副露下緣上面
  const hand1 = new ReplayModel(VIDEO_HAND1);
  const kong = buildScene(/** @type {any} */ (hand1.frameAt(2400 / FPS + 1e-6))).items;
  const kongTiles = kong.filter((it) => it.gt?.area === 'meld' && it.gt.seat === 2).map((it) => /** @type {any} */ (it));
  assert.deepEqual(kongTiles.map((it) => [it.gt.label, Math.round(it.x * 2) / 2, it.y]), [['C', 772, 192.5], ['C', 750, 192.5], ['C', 727.5, 192.5], ['C', 750, 180]]);
  const lastMeld = kong.findLastIndex((it) => it.gt?.area === 'meld' && it.gt.seat === 2);
  const firstFlower = kong.findIndex((it) => it.gt?.area === 'flower' && it.gt.seat === 2);
  assert.ok(firstFlower > lastMeld, '對家的花畫在副露上面');
});

test('對家胡：結算面板兩列「聽牌 1台」「莊家 1台」，對家實得 765、下家付 900；你沒有輸贏，戰力還是 558', () => {
  const panel = 30178;
  const result = at(panel + 5).ui.settlement?.result;
  assert.deepEqual(settlementRows(result).rows.map((r) => [r.name, r.tai]), VIDEO_HAND5.expect.settlementItems);
  const shown = texts(at(panel + 120)).map((it) => it.text);
  for (const value of ['+765', '-900', '2台', '558']) assert.ok(shown.includes(value), value);
  assert.equal(at(panel - 1).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(panel).ui.winSequence.stage, 'settlement');
  assert.equal(at(30291).ui.winSequence.stage, 'reveal');
});

test('全開看牌的牌牆：照影片逐張抄錄的 42 張（上方 11 墩、右方 11 墩）；兩頭只剩一張的那墩都是下層', () => {
  const gt = groundTruth(buildScene(at(30400))).filter((g) => g.area === 'revealWall');
  assert.equal(gt.length, 42);
  const row = (/** @type {number} */ seat, /** @type {'x'|'y'} */ axis, /** @type {number} */ value) => gt
    .filter((g) => g.seat === seat && Math.round(g.bounds[axis === 'x' ? 0 : 1]) === value)
    .sort((a, b) => (axis === 'x' ? a.bounds[1] - b.bounds[1] : a.bounds[0] - b.bounds[0]))
    .map((g) => g.label).join(' ');
  // 上方：靠桌心那一排是每墩最上面那張（第一張是牌頭那墩只剩的下層），靠外那一排是被壓著的下層
  assert.equal(row(2, 'y', 138), '5s 6p 8s C 7s f5 5m f2 1p 9p 5s');
  assert.equal(row(2, 'y', 107), '5s C 2m 8p 2s 7m f4 W 9p 3s');
  // 右方：靠桌心那一欄是上層，外側那一欄是下層；牌尾那墩只剩的四條在外側那一欄最下面
  assert.equal(row(1, 'x', 895), '2p 7s 8p 5s C 7m 5p 2s 7m 3m');
  assert.equal(row(1, 'x', 929), '1m E 9m F 7m 2p 1s N P 8p 4s');
  const wall = at(30400).ui.revealWall;
  const singles = wall.flat().filter((/** @type {any[]} */ p) => (p[0] == null) !== (p[1] == null));
  // 依座位排：下家（右方）牌尾那墩的四條、對家（上方）牌頭那墩的五條
  assert.deepEqual(singles.map((/** @type {any[]} */ p) => [p[0], label(p[1])]), [[null, '4s'], [null, '5s']]);
});
