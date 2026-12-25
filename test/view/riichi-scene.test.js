// @ts-check
/** 日麻桌的版面：純計算，檢查牌擺對位置、點得到、不該看到的不畫 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBot } from '../../src/ai/riichi/simple.js';
import { buildWall, doraIndex } from '../../src/core/riichi/wall.js';
import { kindOf } from '../../src/core/tiles.js';
import { RiichiTable } from '../../src/runtime/riichi/table.js';
import { HEIGHT, WIDTH, buildScene, hitAt, meldTiles, myTiles, riverSpots, wallSpots } from '../../src/view/riichi/scene.js';
import { Match } from '../../src/core/riichi/match.js';
import { FakeClock } from '../runtime/fake-clock.js';

const wall = (/** @type {number} */ head = 0, tail = 136, dice = [3, 4]) => ({ head, tail, total: 136, breakSeat: 2, breakStack: dice[0] + dice[1] });

test('牌牆：136 張各有自己的位置，每面 17 墩兩層；摸走的不畫，寶牌指示牌翻在上層', () => {
  const all = wallSpots(wall(), 1);
  assert.equal(new Set(all.map((s) => `${s.seat}/${s.u}/${s.top}`)).size, 136);
  for (let seat = 0; seat < 4; seat++) assert.equal(all.filter((s) => s.seat === seat).length, 34);
  assert.ok(all.every((s) => s.u >= -8 && s.u <= 8));
  const later = wallSpots(wall(53, 134), 3);
  assert.equal(later.length, 136 - 53 - 2);
  const open = later.filter((s) => s.open >= 0);
  assert.deepEqual(open.map((s) => s.open).sort(), [0, 1, 2]);
  assert.ok(open.every((s) => s.top));
  assert.equal(doraIndex(2), 126);
});

test('嶺上牌先拿上面那張：拿走一張後剩下的都有東西墊著', () => {
  for (const tail of [136, 135, 134, 133, 132]) for (const head of [0, 1, 52, 53]) {
    const spots = wallSpots(wall(head, tail), 1), low = new Set(spots.filter((s) => !s.top).map((s) => `${s.seat}/${s.u}`));
    assert.ok(spots.filter((s) => s.top).every((s) => low.has(`${s.seat}/${s.u}`)), `head ${head} tail ${tail}`);
  }
});

const d = (/** @type {number} */ tile, o = {}) => ({ tile, claimed: false, readyDeclared: false, fromDrawn: false, ...o });
test('牌河：一排六張、最多三排；被吃碰的拿掉；立直宣言牌橫放，被拿走就換下一張', () => {
  const many = riverSpots(Array.from({ length: 21 }, (_, i) => d(i)));
  assert.equal(new Set(many.map((s) => s.v)).size, 3);
  assert.deepEqual(many.slice(0, 6).map((s) => s.u), [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5]);
  assert.equal(many[6].u, -2.5);
  assert.equal(many[20].u, 5.5, '第三排繼續往右');
  const r = riverSpots([d(1), d(2, { readyDeclared: true, claimed: true }), d(3), d(4)]);
  assert.deepEqual(r.map((s) => [s.tile, s.side]), [[1, false], [3, true], [4, false]]);
  assert.ok(r[2].u - r[1].u > 1, '橫放的比較寬，不會疊到');
});

test('副露：拿來的那張橫放，擺在跟誰拿的那一邊；加槓疊上去；暗槓兩邊蓋著', () => {
  const pong = (/** @type {number} */ fromSeat) => meldTiles({ type: 'pong', kong: null, tiles: [0, 1, 2], claimedTile: 1, fromSeat }, 0).map((t) => t.side);
  assert.deepEqual(pong(3), [true, false, false], '上家在左');
  assert.deepEqual(pong(2), [false, true, false], '對家在中間');
  assert.deepEqual(pong(1), [false, false, true], '下家在右');
  assert.deepEqual(meldTiles({ type: 'kong', kong: 'exposed', tiles: [0, 1, 2, 3], claimedTile: 3, fromSeat: 1 }, 0).map((t) => t.side), [false, false, false, true]);
  const added = meldTiles({ type: 'kong', kong: 'added', tiles: [0, 1, 2, 3], claimedTile: 1, fromSeat: 2 }, 0);
  assert.deepEqual(added.filter((t) => t.stacked).map((t) => t.tile), [3]);
  assert.equal(added.length, 4);
  assert.deepEqual(meldTiles({ type: 'kong', kong: 'concealed', tiles: [0, 1, 2, 3], claimedTile: null, fromSeat: null }, 0).map((t) => t.down), [true, false, false, true]);
});

test('自己四組槓也擺得下：手牌、副露都在畫面內、不重疊', () => {
  const kong = (/** @type {number} */ k) => ({ type: 'kong', kong: 'exposed', tiles: [0, 1, 2, 3].map((i) => k * 4 + i), claimedTile: k * 4, fromSeat: 1 });
  const { hand, melds } = myTiles({ hand: [40], drawn: 44, melds: [kong(1), kong(2), kong(3), kong(4)] });
  assert.ok(Math.min(...melds.map((m) => m.x)) > Math.max(...hand.map((t) => t.x)) + 68);
  assert.ok(melds.every((m) => m.x + m.w <= WIDTH && m.y + m.w <= HEIGHT));
});

/** 走到輪到你 @param {any} script */
async function asked(script) {
  const clock = new FakeClock(), table = new RiichiTable({ clock, bots: [0, 1, 2, 3].map(() => createBot('simple')), options: { timer: false } });
  void table.play({ seed: 'v', startingDealer: 0, wallOrders: [buildWall({ dora: 'N', ...script })] });
  for (let i = 0; i < 400 && !table.ask; i++) { await Promise.resolve(); clock.advance(50); }
  return { table, clock };
}

test('點得到：每張手牌、每個按鈕中間點下去就是它；立直時不能打的標出來', async () => {
  const { table } = await asked({ hands: ['234m 678m 234s 46p 88p'], draws: 'E' });
  const f = table.frame(), s = buildScene(f);
  for (const h of s.hits) assert.deepEqual(hitAt(s.hits, h.x + h.w / 2, h.y + h.h / 2), h.act);
  assert.equal(s.hits.filter((h) => h.act.type === 'tile').length, 14);
  assert.deepEqual(s.hits.filter((h) => h.act.type === 'press').map((h) => h.act.id), ['ready', 'pass']);
  assert.ok(s.hits.every((h) => h.x >= 0 && h.y >= 0 && h.x + h.w <= WIDTH && h.y + h.h <= HEIGHT + 20));
  assert.equal(hitAt(s.hits, 640, 300), null);
  table.press('ready');
  const r = buildScene(table.frame());
  assert.equal(r.hits.filter((h) => h.act.type === 'tile' && h.act.ok).length, 1);
  assert.ok(r.hits.some((h) => h.act.id === 'back'));
  table.stop();
});

test('別家的手牌只畫牌背；看牌時才有牌面', async () => {
  const { table } = await asked({ hands: ['147m 258p 369s ESWN'], draws: 'E' });
  const faces = () => buildScene(table.frame()).boxes.filter((b) => b.print).length;
  assert.equal(faces(), 1, '只有寶牌指示牌');
  table.set({ peek: true });
  assert.equal(faces(), 1 + 39);
  table.stop();
});

test('畫面上的牌跟牌局一致：代打一整場，每一步牌面張數、結算都對得上', async () => {
  const clock = new FakeClock(), table = new RiichiTable({ clock, bots: [0, 1, 2, 3].map(() => createBot('simple')), options: { timer: false, autoPlay: true, speed: 20 }, rules: { rounds: 1 } });
  const seen = new Set(), bad = /** @type {any[]} */ ([]);
  table.onChange = () => {
    const f = table.frame();
    if (!f) return;
    const s = buildScene(f), { obs } = f;
    const open = obs.dora.length + obs.seats.reduce((/** @type {number} */ n, /** @type {any} */ p) => n + p.discards.filter((/** @type {any} */ x) => !x.claimed).length, 0)
      + obs.seats.slice(1).reduce((/** @type {number} */ n, /** @type {any} */ p) => n + p.melds.reduce((/** @type {number} */ a, /** @type {any} */ m) => a + (m.kong === 'concealed' ? 2 : m.tiles.length), 0) + (p.hand?.length ?? 0) + (p.drawn === null ? 0 : 1), 0);
    if (s.boxes.filter((b) => b.print).length !== open) bad.push([s.boxes.filter((b) => b.print).length, open]);
    if (s.boxes.some((b) => b.faces.some((q) => q.pts.some((p) => !p.every(Number.isFinite))))) bad.push('位置不是數字');
    if (f.screen) { seen.add(f.screen.type); assert.deepEqual(s.hits.map((h) => h.act.type), ['next'], '結算時只能按確認'); }
  };
  void table.play({ seed: 'whole' });
  for (let i = 0; i < 40000 && !seen.has('final'); i++) { await Promise.resolve(); clock.advance(20); }
  table.stop();
  assert.deepEqual(bad, []);
  assert.deepEqual([...seen].sort(), ['final', 'scores', 'win']);
});

test('役很多也放得下；役滿、包牌寫得出來', () => {
  const m = new Match({ startingDealer: 0 });
  m.startHand();
  const obs = m.observe(0), items = Array.from({ length: 13 }, (_, i) => ({ name: `役${i}`, tai: 1 }));
  const f = (/** @type {any} */ score, liable = null) => ({ obs, points: m.points, now: 0, ask: null, bank: 0, options: { speed: 1 }, calls: [], flying: null, over: true, doraKinds: [], names: ['你', '下家', '對家', '上家'],
    screen: { type: 'win', winType: 'ron', loser: 1, dora: [0], ura: [], hand: { hand: obs.seats[0].hand, melds: [] }, win: { seat: 0, score, payments: [{ from: 1, amount: 32000 }], points: 32000, liable } } });
  const texts = (/** @type {any} */ x) => buildScene(x).hud.filter((h) => h.type === 'text');
  const many = texts(f({ items, han: 13, fu: 30, yakuman: 0, limit: '累計役滿' })).filter((t) => /^役\d/.test(t.text));
  assert.equal(many.length, 13);
  assert.ok(many.every((t) => t.y < 530 && t.x < 1000));
  const t = texts(f({ items: [{ name: '大三元', tai: 13, yakuman: 1 }], han: 13, fu: 0, yakuman: 1, limit: '役滿' }, /** @type {any} */ (2))).map((x) => x.text).join('|');
  assert.match(t, /役滿/);
  assert.match(t, /對家 包牌/);
  assert.equal(kindOf(0), 0);
});
