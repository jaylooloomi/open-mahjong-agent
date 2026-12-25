// @ts-check
/**
 * 自摸之後的畫面（第一局 97.7–110.8 秒）：每一段畫出來的東西、位置與數字都對得上影片。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { buildScene, groundTruth } from '../../src/view/scene.js';
import { REVEAL_LAYOUT, WIN_ROW, revealGoldKinds, rowSlots, settlementRows } from '../../src/view/win-scenes.js';
import { VIDEO_HAND2 } from '../../src/core/taiwan/scripts/video-hand2.js';
import { kindOf, labelOf } from '../../src/core/tiles.js';

const model = new ReplayModel(VIDEO_HAND1);
const truthAt = (/** @type {number} */ t) => groundTruth(buildScene(model.frameAt(t)));
/** @param {number} t @param {string} area */
const tilesIn = (t, area) => truthAt(t).filter((g) => g.type === 'tile' && g.area === area);

test('排列：副露（槓疊一張在中間）→ 手牌 → 隔開的胡牌', () => {
  const slots = rowSlots({ melds: [{ tiles: [1, 2, 3, 4] }], concealed: [10, 11], win: 20 }, { pitch: 10, gap: 5, winGap: 7 });
  assert.deepEqual(slots.map((s) => [s.id, s.at, s.raised]), [[1, 0, false], [2, 10, false], [3, 20, false], [4, 10, true], [10, 35, false], [11, 45, false], [20, 62, false]]);
});

test('結算台數照影片：白板、自摸、花牌、莊家各 1 台，總台數 4', () => {
  const result = /** @type {any} */ (model.frameAt(103.5).ui.settlement).result;
  const { rows, total } = settlementRows(result);
  assert.deepEqual(rows.map((r) => [r.name, r.tai]), VIDEO_HAND1.expect.settlementItems);
  assert.equal(total, VIDEO_HAND1.expect.totalTai);
});

test('自摸大字（影片逐格）：直排 → 第 5872 格起橫排 → 第 5880 格起「自摸！」；第 5891 格起你的手牌換成整排（白 35、六萬 229、胡的 4 條 1000）', () => {
  const at = (/** @type {number} */ k) => truthAt(k / 59.711);
  assert.equal(at(5871).find((g) => g.type === 'winText')?.index, 0);
  assert.equal(at(5872).find((g) => g.type === 'winText')?.index, 1);
  assert.equal(at(5879).find((g) => g.type === 'winText')?.index, 1);
  assert.equal(at(5880).find((g) => g.type === 'winText')?.index, 2);
  assert.equal(tilesIn(5890 / 59.711, 'winRow').length, 0, '還是原本的手牌');
  assert.equal(tilesIn(5891 / 59.711, 'winRow').length, 17, '換成整排');
  const row = tilesIn(98.8, 'winRow');
  assert.equal(row.length, 17);
  assert.deepEqual(row.map((g) => g.bounds[0]), [35, 92, 149, ...Array.from({ length: 13 }, (_, i) => 229 + 57 * i), 1000]);
  assert.deepEqual(row.map((g) => g.label).join(' '), 'P P P 6m 6m 1p 2p 3p 6p 7p 8p 5s 6s N N N 4s');
  assert.ok(row.every((g) => g.bounds[1] === WIN_ROW.y && g.bounds[3] === WIN_ROW.h));
  // 拿起來的那張
  const lifted = tilesIn(98.8, 'win');
  assert.deepEqual(lifted.map((g) => [g.label, g.bounds]), [['4s', [541, 541, 66, 93]]]);
});

test('按下自摸：綠光繞一圈 → 0.251 秒換成「自摸」印章（0.888 秒消失）；拳頭捏著牌往下，0.345 秒牌才放到桌上', () => {
  const win = 5835 / 59.711; // 影片第 5835 格按下自摸
  const glow = (/** @type {number} */ age) => truthAt(win + age).filter((g) => g.type === 'winGlow').map((g) => g.label);
  assert.deepEqual(glow(0.1), ['swirl']);
  assert.deepEqual(glow(0.27), ['stamp']);
  assert.deepEqual(glow(0.8), ['stamp']);
  assert.deepEqual(glow(0.9), []);
  assert.equal(tilesIn(win + 0.27, 'win').length, 0, '還捏在手上');
  assert.equal(tilesIn(win + 0.36, 'win').length, 1, '放到桌上了');
});

test('推倒：17 張躺平；過場：橫幅、名字緞帶、金色自摸、整排一高一低', () => {
  assert.equal(truthAt(99.9).find((g) => g.type === 'pushRow')?.label, '17');
  const cut = truthAt(100.8);
  assert.deepEqual(cut.find((g) => g.type === 'banner')?.bounds, [0, 308, 1150, 164]);
  assert.equal(cut.find((g) => g.type === 'ribbon')?.label, '阿明');
  assert.ok(cut.some((g) => g.type === 'cutInText' && g.label === '自摸'));
  const row = cut.filter((g) => g.type === 'tile' && g.area === 'cutInRow');
  assert.deepEqual(row.map((g) => g.bounds[0]), [22, 85, 148, ...Array.from({ length: 13 }, (_, i) => 227 + 63 * i), 1065]);
  // 影片 100.6–102.75 秒整排不動：副露頂緣 570，手牌一張高一張低
  const tops = truthAt(101.5).filter((g) => g.type === 'tile' && g.area === 'cutInRow').map((g) => g.bounds[1]);
  assert.deepEqual(tops, [570, 570, 570, 579, 570, 582, 576, 582, 576, 582, 576, 582, 579, 570, 582, 576, 582]);
  assert.deepEqual(truthAt(102.7).filter((g) => g.type === 'tile' && g.area === 'cutInRow').map((g) => g.bounds[1]), tops);
});

test('按下自摸後頂列只剩訊號、場次、剩餘牌數；整排牌出現後「聽」標記收起', () => {
  const buttons = (/** @type {number} */ t) => truthAt(t).filter((g) => g.type === 'button' && g.area === 'topBar').map((g) => g.label);
  assert.deepEqual(buttons(97.0), ['代打', '戰況', '設定']);
  assert.deepEqual(buttons(97.9), []);
  assert.ok(truthAt(97.9).some((g) => g.type === 'counter'));
  const ready = (/** @type {number} */ t) => truthAt(t).filter((g) => g.area === 'readyBadge').length;
  assert.ok(ready(98.3) > 0, '大字剛出來時還在');
  assert.equal(ready(98.8), 0);
});

test('過場 101.25–101.35 白光一閃，101.5 秒起贏家人物出現在緞帶上方，一直到 102.75 結算', () => {
  assert.ok(!truthAt(100.8).some((g) => g.type === 'flash' || g.type === 'winnerArt'));
  assert.ok(truthAt(101.3).some((g) => g.type === 'flash'));
  assert.ok(!truthAt(101.4).some((g) => g.type === 'winnerArt' || g.type === 'flash'));
  // 金色「自摸」縮回橫幅中間：兩字中心 613、721（字級 104）
  const glyph = truthAt(100.8).find((g) => g.type === 'cutInText');
  assert.ok(glyph && Math.abs(glyph.bounds[0] + glyph.bounds[2] / 2 - 613) < 1 && glyph.bounds[3] === 104);
  const art = truthAt(102.0).find((g) => g.type === 'winnerArt');
  assert.equal(art?.label, '阿明');
  assert.ok(!truthAt(102.0).some((g) => g.type === 'flash'));
  assert.ok(truthAt(102.7).some((g) => g.type === 'banner'));
  assert.ok(!truthAt(102.8).some((g) => g.type === 'banner'));
});

test('結算動畫：戰力 507 往上數（影片逐格讀：第 6134 格「0」、6136「+0」、6150「519、+12」、6167 起「537、+30」）；輸家的幣先在胸前，103.5 秒已往左飛向你', () => {
  const texts = (/** @type {number} */ t) => buildScene(model.frameAt(t)).items.filter((i) => i.type === 'text').map((i) => i.text);
  const at = (/** @type {number} */ k) => texts(k / 59.711);
  assert.ok(at(6134).includes('507') && at(6134).includes('0'));
  assert.ok(at(6136).includes('+0'));
  assert.ok(at(6150).includes('519') && at(6150).includes('+12'));
  assert.ok(at(6167).includes('537') && at(6167).includes('+30'));
  assert.ok(at(6200).includes('537') && at(6200).includes('+30'));
  /** @param {number} t */
  const offsets = (t) => {
    const truth = truthAt(t);
    const cards = truth.filter((g) => g.type === 'card');
    return truth.filter((g) => g.type === 'coinFly').map((c) => {
      const card = /** @type {any} */ (cards.find((k) => k.seat === c.seat));
      return { seat: c.seat, dx: c.bounds[0] + c.bounds[2] / 2 - (card.bounds[0] + card.bounds[2] / 2), y: c.bounds[1] + c.bounds[3] / 2 };
    });
  };
  const chest = offsets(103.0);
  assert.deepEqual(chest.map((c) => c.seat).sort(), [1, 2, 3]);
  assert.ok(chest.every((c) => Math.abs(c.dx) < 1 && Math.abs(c.y - 278) < 1), '在胸前');
  assert.ok(offsets(103.5).every((c) => c.dx < -20 && c.y > 240 && c.y < 280), '往左飛');
  assert.equal(truthAt(104.2).filter((g) => g.type === 'coinFly').length, 0, '飛完了');
});

test('結算面板的數字：四家的幣與輸贏、你的戰力、牌局獎勵', () => {
  const s = truthAt(103.5);
  // 你、上家、對家、下家
  const seats = [0, 3, 2, 1];
  assert.deepEqual(s.filter((g) => g.type === 'coins').map((g) => g.seat), seats);
  assert.deepEqual(s.filter((g) => g.type === 'coins').map((g) => g.label), seats.map((x) => VIDEO_HAND1.expect.coinsAfter[x].toLocaleString('en-US')));
  assert.deepEqual(s.filter((g) => g.type === 'delta').map((g) => g.label), ['+2,975', '-1,100', '-1,100', '-1,300']);
  assert.equal(s.find((g) => g.type === 'badge' && g.area === 'settlement')?.label, '自摸');
  assert.equal(s.find((g) => g.type === 'reward')?.label, '3');
  const texts = buildScene(model.frameAt(103.5)).items.filter((i) => i.type === 'text').map((i) => i.text);
  assert.ok(texts.includes('537') && texts.includes('+30'), '戰力 507 → 537');
});

test('全開看牌：四家亮牌、花牌、剩下的牌牆、牌河移到桌心，位置照影片 108.5 秒', () => {
  const t = truthAt(108.5);
  const hands = [0, 1, 2, 3].map((seat) => t.filter((g) => g.area === 'revealHand' && g.seat === seat));
  assert.deepEqual(hands.map((h) => h.length), [17, 16, 17, 16]);
  // 你：最下面一排，白 204.7 起，胡的 4 條隔開在 723
  assert.equal(hands[0][0].bounds[0], 204.7);
  assert.equal(hands[0].at(-1)?.label, '4s');
  assert.ok(Math.abs(/** @type {number} */ (hands[0].at(-1)?.bounds[0]) - 723.3) < 0.5);
  // 對家：最上面一排，中中中（第四張疊在中間）後接手牌
  assert.deepEqual(hands[2].slice(0, 4).map((g) => [g.label, g.bounds[0], g.bounds[1]]), [['C', 413, 18], ['C', 445, 18], ['C', 477, 18], ['C', 445, 3]]);
  assert.equal(hands[2][4].bounds[0], 512);
  // 下家：右邊一欄由下往上，南南南、1 2 3 筒，然後 3 萬到 8 條
  assert.deepEqual(hands[1].map((g) => g.label).join(' '), 'S S S 1p 2p 3p 3m 4m 4m 5m 5m 6m 7m 8m 8s 8s');
  assert.equal(hands[1][0].bounds[1] + hands[1][0].bounds[3], REVEAL_LAYOUT.right.bottom);
  // 上家：左邊一欄由上往下
  assert.equal(hands[3][0].bounds[1], 99);
  // 花牌
  const flowers = (/** @type {number} */ seat) => t.filter((g) => g.area === 'revealFlower' && g.seat === seat).map((g) => [g.label, g.bounds[0], g.bounds[1]]);
  // 花牌間距 27、沒有牌背色的厚邊；上家的花轉向他（字頭朝右）
  assert.deepEqual(flowers(0), [['f5', 202, 606], ['f7', 229, 606]]);
  assert.deepEqual(flowers(2), [['f1', 795.5, 72.5], ['f6', 822.5, 72.5]]);
  assert.deepEqual(flowers(3), [['f2', 79, 117.5], ['f3', 79, 144.5]]);
  const leftFlower = buildScene(model.frameAt(108.5)).items.find((it) => it.gt?.area === 'revealFlower' && it.gt?.seat === 3);
  assert.equal(leftFlower.rotation, Math.PI / 2);
  assert.equal(leftFlower.edge, 0);
  // 剩下的牌牆 50 張：下方的發（只剩下層）在外側那一列的最左邊；上方外側那一列（下層）6 張、靠桌心那一列（上層）7 張
  const wall = t.filter((g) => g.area === 'revealWall');
  assert.equal(wall.length, 50);
  const bottom = wall.filter((g) => g.seat === 0);
  assert.deepEqual(bottom.map((g) => [g.label, g.bounds[0], g.bounds[1]]), [['F', 363, 527]]);
  assert.equal(wall.filter((g) => g.seat === 2 && g.bounds[1] === 107).length, 6);
  assert.equal(wall.filter((g) => g.seat === 2 && g.bounds[1] === 138).length, 7);
  // 牌河：對家第一張 (721,180)、上家 (308,265)、下家 (807,265)、你 (398,391)
  const river = (/** @type {number} */ seat) => t.filter((g) => g.area === 'revealRiver' && g.seat === seat);
  assert.deepEqual(river(2)[0].bounds.slice(0, 2), [721, 180]);
  assert.deepEqual(river(3)[0].bounds.slice(0, 2), [308, 265]);
  assert.deepEqual(river(1)[0].bounds.slice(0, 2), [807, 265]);
  assert.deepEqual(river(0).map((g) => g.bounds.slice(0, 2)), [[398, 391], [435, 391], [472, 391]]);
  // 莊家標記（下家坐莊）、你的自摸金章
  assert.deepEqual(t.find((g) => g.type === 'dealer' && g.area === 'reveal')?.bounds, [998, 399, 30, 31]);
  const badge = t.find((g) => g.type === 'winBadge');
  assert.ok(badge && Math.abs(badge.bounds[0] + badge.bounds[2] / 2 - 813) < 1.5);
});

test('全開看牌：你自摸四條，聽的四、七條在你手牌以外的 7 張都是金底（影片 105.5 秒起）；別家胡的局（第二局）沒有', () => {
  const frame = model.frameAt(108.5);
  assert.deepEqual([...revealGoldKinds(/** @type {any} */ (frame.observation.result), 0)].map(labelOf), ['4s', '7s']);
  const gold = buildScene(frame).items.filter((it) => it.gold).map((it) => `${labelOf(kindOf(/** @type {number} */ (it.tileId)))} ${it.gt?.area} ${it.gt?.seat}`).sort();
  assert.deepEqual(gold, [
    '4s revealHand 3', '4s revealRiver 0', '4s revealWall 3',
    '7s revealHand 2', '7s revealRiver 2', '7s revealRiver 3', '7s revealWall 3',
  ]);
  const second = new ReplayModel(VIDEO_HAND2);
  const end = second.frameAt(196);
  assert.ok(end.ui.revealWall, '第二局 196 秒在全開看牌');
  assert.equal(buildScene(end).items.filter((it) => it.gold).length, 0);
});
