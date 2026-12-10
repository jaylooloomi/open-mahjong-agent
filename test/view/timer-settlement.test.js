// @ts-check
/** 倒數圓盤不蓋牌河；結算面板的莊家台與付款說明。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFixture } from '../../src/view/fixtures.js';
import * as L from '../../src/view/layout.js';
import { buildScene, groundTruth, settlementSummary } from '../../src/view/scene.js';

/**
 * 圓與矩形是否相交
 * @param {number} cx @param {number} cy @param {number} r
 * @param {number} x @param {number} y @param {number} w @param {number} h
 */
function circleHitsRect(cx, cy, r, x, y, w, h) {
  const nx = Math.max(x, Math.min(cx, x + w));
  const ny = Math.max(y, Math.min(cy, y + h));
  return (nx - cx) ** 2 + (ny - cy) ** 2 < r * r;
}

/** 倒數在畫面上的圓心（取金框的真值框中心，取到小數兩位） @param {ReturnType<typeof groundTruth>} truth */
function timerCenter(truth) {
  const t = truth.find((g) => g.type === 'timer');
  if (!t) return null;
  const [x, y, w, h] = t.bounds;
  return [x + w / 2, y + h / 2].map((v) => Math.round(v * 100) / 100);
}

test('倒數照參考影片：別家是紅底金框圓盤在那家牌河前、有指向那家的箭頭；你是鬧鐘，有提示列時移到正中', () => {
  const base = buildFixture('turn');
  /** @param {number} seat @param {string} [promptMode] */
  const at = (seat, promptMode = 'none') => buildScene({ ...base, ui: { ...base.ui, promptMode, turnTimer: { seat, seconds: 4 } } });
  const spots = L.TURN_TIMER.spots;
  for (const [seat, position, dir] of /** @type {const} */ ([[1, 1, 'right'], [2, 2, 'up'], [3, 3, 'left']])) {
    const scene = at(seat);
    assert.deepEqual(timerCenter(groundTruth(scene)), [spots[position].cx, spots[position].cy], `座位 ${seat}`);
    assert.ok(scene.items.some((i) => i.type === 'polygon' && i.dir === dir && i.radius?.length === 3), `座位 ${seat} 圓角箭頭朝 ${dir}`);
    assert.ok(scene.items.some((i) => i.type === 'text' && i.text === '4' && i.color === '#ffffff'));
  }
  const mine = at(0);
  assert.deepEqual(timerCenter(groundTruth(mine)), [spots[0].cx, spots[0].cy]);
  assert.ok(mine.items.some((i) => i.type === 'polygon'), '鬧鐘右上的小閃電');
  assert.deepEqual(timerCenter(groundTruth(at(0, 'main'))), [L.TURN_TIMER.raised.cx, L.TURN_TIMER.raised.cy]);
  // 數到 0 就消失
  assert.equal(timerCenter(groundTruth(buildScene({ ...base, ui: { ...base.ui, turnTimer: { seat: 1, seconds: 0 } } }))), null);
  // 一般牌局（只有你的倒數）也用同一套樣子
  assert.deepEqual(timerCenter(groundTruth(buildScene({ ...base, ui: { ...base.ui, promptMode: 'none', timer: { seat: 0, seconds: 7 } } }))), [spots[0].cx, spots[0].cy]);
});

const match = /** @type {import('../../src/core/contracts.js').MatchView} */ (/** @type {unknown} */ ({ names: ['甲', '乙', '丙', '丁'], base: 500, perTai: 200 }));
/** @param {Partial<import('../../src/core/contracts.js').HandResult>} r */
const result = (r) => /** @type {import('../../src/core/contracts.js').HandResult} */ ({
  type: 'win', winType: 'tsumo', loser: null, tile: 0, items: [{ name: '自摸', tai: 1 }, { name: '紅中', tai: 1 }], tai: 2,
  dealerTai: 1, payments: [], deltas: [0, 0, 0, 0], revealed: [], winner: 0, ...r,
});

test('莊家自摸：三筆都含莊家台，明細列出莊家與連拉，合計包含', () => {
  const s = settlementSummary(result({ winner: 0, dealerTai: 3, payments: [1, 2, 3].map((from) => ({ from, to: 0, tai: 5, amount: 1500 })) }), match);
  assert.deepEqual(s.rows.slice(-2), [{ name: '莊家', tai: 1 }, { name: '連1拉1', tai: 2 }]);
  assert.equal(s.total, 5);
  assert.equal(s.payLine, '三家各付 500＋5台×200＝1,500');
});

test('閒家自摸：只有莊家那筆多付，明細不列莊家，付款說明寫出差額', () => {
  const s = settlementSummary(result({
    winner: 1,
    payments: [{ from: 0, to: 1, tai: 3, amount: 1100 }, { from: 2, to: 1, tai: 2, amount: 900 }, { from: 3, to: 1, tai: 2, amount: 900 }],
  }), match);
  assert.equal(s.rows.some((x) => x.name === '莊家'), false);
  assert.equal(s.total, 2);
  assert.equal(s.payLine, '莊家付 1,100（多 1 台莊家台），閒家各付 900');
});

test('莊家放槍：那一筆含莊家台；閒家互相放槍：不提莊家', () => {
  const dealerLoses = settlementSummary(result({ winType: 'ron', winner: 2, loser: 0, payments: [{ from: 0, to: 2, tai: 3, amount: 1100 }] }), match);
  assert.deepEqual(dealerLoses.rows.at(-1), { name: '莊家', tai: 1 });
  assert.equal(dealerLoses.total, 3);
  assert.equal(dealerLoses.payLine, '甲支付 500＋3台×200＝1,100');

  const nonDealer = settlementSummary(result({ winType: 'ron', winner: 2, loser: 3, payments: [{ from: 3, to: 2, tai: 2, amount: 900 }] }), match);
  assert.equal(nonDealer.total, 2);
  assert.equal(nonDealer.rows.some((x) => x.name === '莊家'), false);
  assert.equal(nonDealer.payLine, '丁支付 500＋2台×200＝900');
});

test('胡牌的結算面板照參考影片：紅底面板、你的大卡、上家對家下家、贏家資訊與台數（含莊家台）', () => {
  const scene = buildScene(buildFixture('settlement'));
  const truth = groundTruth(scene);
  const panel = truth.find((g) => g.type === 'panel' && g.area === 'settlement');
  assert.deepEqual(panel?.bounds, [15, 100, 1120, 578]);
  assert.deepEqual(truth.filter((g) => g.type === 'cardHeader').map((g) => g.label), ['上家', '對家', '下家']);
  assert.deepEqual(truth.filter((g) => g.type === 'card').map((g) => g.bounds), [[82, 113, 223, 295], [388, 157, 185, 248], [646, 157, 185, 248], [905, 157, 185, 248]]);
  // 閒家自摸：計分項目照影片的順序，加上莊家 1 台；總台數是明細加總
  assert.deepEqual(truth.filter((g) => g.type === 'taiItem').map((g) => g.label), ['自摸 1', '花牌 1', '莊家 1', '紅中 1']);
  assert.equal(truth.find((g) => g.type === 'taiTotal')?.label, '4');
  // 面板上的字都在面板裡
  for (const g of truth.filter((x) => ['coins', 'delta', 'taiItem', 'taiTotal', 'cardHeader'].includes(x.type))) {
    const [x, y, w, h] = g.bounds;
    assert.ok(x >= 15 && y >= 100 && x + w <= 1135 && y + h <= 678, `${g.type} ${g.label} 超出面板`);
  }
  // 一般牌局：點面板進下一局，右下角是「下一局」
  assert.ok(scene.hits.some((h) => h.target.kind === 'settlementNext'));
  assert.ok(truth.some((g) => g.type === 'button' && g.label === '下一局'));
  // 流局維持原本的面板
  assert.equal(groundTruth(buildScene(buildFixture('settlementDraw'))).some((g) => g.type === 'panel' && g.area === 'settlement'), false);
});

test('可以吃碰時，可取的那張牌放大在出牌那家旁邊（對家打出就在上方中央）；其他時候不顯示', () => {
  const claim = groundTruth(buildScene(buildFixture('claim')));
  const spot = claim.filter((t) => t.area === 'claim');
  assert.equal(spot.length, 1);
  assert.equal(spot[0].label, 'E');
  assert.equal(spot[0].seat, 2);
  const [x, y, w, h] = spot[0].bounds;
  // 牌在黑色圓盤裡偏右下 (0.6, 0.55)（影片 19 次出牌量的牌面四邊）
  const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 0.02;
  assert.ok(near(x + w / 2, L.CLAIM_SPOTLIGHT.cx + L.DISCARD_POP.tileDx) && near(y + h / 2, L.CLAIM_SPOTLIGHT.cy + L.DISCARD_POP.tileDy), `${x + w / 2},${y + h / 2}`);
  for (const name of ['turn', 'ready', 'longRivers', 'settlement']) {
    assert.equal(groundTruth(buildScene(buildFixture(name))).filter((t) => t.area === 'claim').length, 0, name);
  }
  // 重播：剛打出的牌放大在出牌那家旁邊（上家 → 左邊）
  const base = buildFixture('turn');
  const left = base.observation.seats[3].discards.at(-1)?.tile ?? base.observation.seats[0].hand?.[0];
  const pop = groundTruth(buildScene({ ...base, ui: { ...base.ui, discardPop: { seat: 3, tile: /** @type {number} */ (left), age: 0.1 } } }));
  const p = pop.find((t) => t.type === 'pop');
  assert.ok(p);
  const [px, py, pw, ph] = p.bounds;
  assert.deepEqual([px + pw / 2, py + ph / 2], [L.DISCARD_POP.spots[3].cx, L.DISCARD_POP.spots[3].cy]);
});

test('一般牌局的結算面板：左上三個看牌鈕都可以按，全開看牌的「返回」回結算面板', () => {
  const base = buildFixture('settlement');
  const scene = buildScene(base);
  const views = scene.hits.filter((h) => h.target.kind === 'settlementView').map((h) => h.target.view);
  assert.deepEqual(views, ['list', 'table', 'reveal']);
  const buttons = groundTruth(scene).filter((g) => g.type === 'button' && g.area === 'settlement');
  assert.deepEqual(buttons.map((g) => [g.label, g.enabled]), [['清單看牌', true], ['牌桌看牌', true], ['全開看牌', true]]);
  // 按了全開看牌：不畫結算面板、畫全開看牌，左上的「返回」可以按
  const peek = buildScene({ ...base, ui: { ...base.ui, settlement: null, winSequence: { kind: 'tsumo', age: 9, stage: 'reveal', stageAge: 1 }, revealBack: true } });
  const truth = groundTruth(peek);
  assert.equal(truth.some((g) => g.type === 'panel' && g.area === 'settlement'), false);
  assert.ok(truth.some((g) => g.type === 'button' && g.label === '返回' && g.enabled === true));
  assert.ok(peek.hits.some((h) => h.target.kind === 'settlementView' && h.target.view === 'list'));
  // 自動播的全開看牌（結算之後）：返回不能按
  const auto = buildScene({ ...base, ui: { ...base.ui, settlement: null, winSequence: { kind: 'tsumo', age: 9, stage: 'reveal', stageAge: 1 } } });
  assert.equal(auto.hits.some((h) => h.target.kind === 'settlementView'), false);
});

test('結算面板與全開看牌蓋住頂列：左上點下去是看牌切換、返回，不會按到代打', async () => {
  const { hitTest } = await import('../../src/view/hit-test.js');
  const base = buildFixture('settlement');
  const list = buildScene({ ...base, ui: { ...base.ui, winSequence: { kind: 'tsumo', age: 8, stage: 'settlement', stageAge: 1 } } });
  assert.deepEqual(hitTest(list, 60, 31), { kind: 'settlementView', view: 'list' });
  const peek = buildScene({ ...base, ui: { ...base.ui, settlement: null, winSequence: { kind: 'tsumo', age: 9, stage: 'reveal', stageAge: 1 }, revealBack: true } });
  assert.deepEqual(hitTest(peek, 36, 32), { kind: 'settlementView', view: 'list' });
  assert.equal(list.hits.some((h) => h.target.kind === 'top'), false);
});

test('牌桌看牌：不畫結算面板、不變暗，你的整排還在，左上「返回」回結算面板', async () => {
  const { hitTest } = await import('../../src/view/hit-test.js');
  const base = buildFixture('settlement');
  const scene = buildScene({ ...base, ui: { ...base.ui, settlement: null, winSequence: { kind: 'tsumo', age: 9, stage: 'table', stageAge: 1 } } });
  const truth = groundTruth(scene);
  assert.equal(truth.some((g) => g.type === 'panel' && g.area === 'settlement'), false);
  assert.ok(truth.some((g) => g.type === 'button' && g.label === '返回' && g.area === 'table' && g.enabled));
  assert.deepEqual(hitTest(scene, 36, 32), { kind: 'settlementView', view: 'list' });
  assert.equal(scene.hits.some((h) => h.target.kind === 'top'), false);
  assert.equal(truth.filter((g) => g.area === 'winRow').length, 17, '你的整排還在');
  assert.ok(truth.filter((g) => g.area === 'river').length > 0);
});
