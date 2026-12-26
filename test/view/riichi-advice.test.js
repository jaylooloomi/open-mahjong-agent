// @ts-check
/** 打牌建議：文字、箭頭指的位置，和牌桌怎麼給建議 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EDGES } from '../../sites/riichisandbox/layout.js';
import { BOT_KINDS, BOT_STYLE_NAMES, createBot } from '../../src/ai/riichi/bots.js';
import { buildWall } from '../../src/core/riichi/wall.js';
import { RiichiTable } from '../../src/runtime/riichi/table.js';
import { adviceView, nameOfKind, nameOfTile } from '../../src/view/riichi/advice.js';
import { buildScene, tipOf } from '../../src/view/riichi/scene.js';
import { FakeClock } from '../runtime/fake-clock.js';

/** 走到輪到你 @param {any} script @param {any} [options] */
async function asked(script, options = { advice: true }) {
  const clock = new FakeClock(), table = new RiichiTable({ clock, bots: ['standard', 'simple', 'simple', 'simple'].map((k) => createBot(k)), options: { timer: false, ...options } });
  void table.play({ seed: 'v', startingDealer: 0, wallOrders: [buildWall({ dora: 'N', ...script })] });
  for (let i = 0; i < 400 && !table.ask; i++) { await Promise.resolve(); clock.advance(50); }
  return table;
}
const tips = (/** @type {any} */ table) => buildScene(table.frame()).hud.filter((h) => h.type === 'tip');
const READY = { hands: ['234m 678m 234s 46p 88p'], draws: 'E' }, PLAIN = { hands: ['147m 258p 3691123s'], draws: '9m' };

test('牌名', () => {
  assert.deepEqual([0, 9, 26, 27, 31, 33].map(nameOfKind), ['一萬', '一筒', '九索', '東', '中', '白']);
  assert.deepEqual([nameOfTile(16), nameOfTile(17)], ['赤五萬', '五萬']);
});

test('可以選的對手都建立得出來', () => {
  for (const kind of Object.keys(BOT_STYLE_NAMES)) assert.ok(BOT_KINDS.includes(kind) && createBot(kind), kind);
});

test('預設不給建議；打開才有，同一手只算一次', async () => {
  const table = await asked(PLAIN, {});
  assert.equal(table.frame().advice, null);
  assert.deepEqual(tips(table), []);
  let n = 0;
  const bot = /** @type {any} */ (table.bots[0]), advise = bot.advise.bind(bot);
  bot.advise = (/** @type {any} */ obs, /** @type {any} */ req) => { n++; assert.ok(obs.seats.slice(1).every((/** @type {any} */ p) => p.hand === null), '只給看得到的'); return advise(obs, req); };
  table.set({ advice: true, peek: true });
  const a = table.frame().advice;
  assert.equal(table.frame().advice, a);
  assert.equal(n, 1);
  table.stop();
});

test('箭頭在建議要打的那張正上方；打出去就沒有了', async () => {
  const table = await asked(PLAIN), { action } = table.frame().advice, scene = buildScene(table.frame());
  const hit = /** @type {any} */ (scene.hits.find((h) => h.act.type === 'tile' && h.act.tile === action.tile)), [tip, ...more] = tips(table);
  assert.equal(more.length, 0);
  assert.ok(tip.x > hit.x && tip.x < hit.x + hit.w && tip.y < hit.y + 16, '在牌的上緣之上');
  assert.ok(table.discard(action.tile));
  assert.equal(table.frame().advice, null);
  assert.deepEqual(tips(table), []);
  table.stop();
});

test('建議立直：先指立直鈕，按了再指要打的牌', async () => {
  const table = await asked(READY), a = table.frame().advice;
  assert.equal(a.action.ready, true);
  assert.match(adviceView(a).title, /^立直，打 東$/);
  const button = /** @type {any} */ (buildScene(table.frame()).hits.find((h) => h.act.id === 'ready')), [first] = tips(table);
  assert.ok(first.x > button.x && first.x < button.x + button.w && first.y <= button.y);
  table.press('ready');
  const tile = /** @type {any} */ (buildScene(table.frame()).hits.find((h) => h.act.tile === a.action.tile)), [second] = tips(table);
  assert.ok(second.x > tile.x && second.x < tile.x + tile.w);
  table.stop();
});

test('建議對應到按鈕和吃法', () => {
  const main = { mode: 'main', variants: [] }, chow = (/** @type {number[]} */ tiles) => ({ type: 'chow', base: 2, tiles });
  assert.deepEqual(['pong', 'chow', 'ron', 'tsumo', 'pass', 'abort'].map((type) => tipOf({ type }, main)?.button), ['pong', 'chow', 'ron', 'tsumo', 'pass', 'abort']);
  assert.deepEqual(['kong', 'concealedKong', 'addedKong'].map((type) => tipOf({ type, kind: 3 }, main)?.button), ['kong', 'kong', 'kong']);
  const pick = { mode: 'variants', variants: [{ action: chow([8, 16]) }, { action: chow([8, 17]) }] };
  assert.deepEqual(tipOf(chow([17, 8]), pick), { variant: 1 });
  assert.equal(tipOf({ type: 'pass' }, pick), null);
  assert.equal(tipOf({ type: 'pass' }, null), null);
});

test('建議欄：最好的在最上面；聽幾張、放槍率寫得出來；吃碰列出跳過', () => {
  const row = { tile: 17, kind: 4, score: 1234.4, rate: 0.0812, shanten: 0, kinds: [0, 27], count: 5, riichi: false }, action = { type: 'discard', tile: 17 };
  const v = adviceView({ action, riichi: true, rows: [row, { ...row, tile: 108, kind: 27, rate: 0, shanten: 2, count: 20 }], calls: [], stay: null });
  assert.deepEqual([v.title, v.note], ['打 五萬', '有人立直：放槍率 8.1%']);
  assert.deepEqual(v.rows.map((r) => [r.name, r.suit, r.score, r.rate, r.risky, r.shape, r.best]), [['五萬', 'm', '1234', '8.1%', true, '聽 5 張', true], ['東', 'z', '1234', '安全', false, '2 向聽・20 張', false]]);
  assert.equal(v.rows[0].detail, '聽一萬、東');
  const pong = { type: 'pong', kind: 31 }, call = { action: pong, score: 900, discard: 108, shanten: 1 };
  assert.deepEqual([adviceView({ action: pong, riichi: false, rows: [], calls: [call], stay: 300 })].map((x) => [x.title, x.rows.map((r) => r.name)]), [['碰 中，再打 東', ['碰 中', '跳過']]]);
  assert.deepEqual(adviceView({ action: { type: 'pass' }, riichi: false, rows: [], calls: [call], stay: 850 }).rows.map((r) => [r.name, r.best]), [['跳過', true], ['碰 中', false]]);
  assert.equal(adviceView({ action: { type: 'tsumo' }, riichi: false, rows: [], calls: [], stay: null }).title, '自摸');
});

test('建議欄的底色跟牌桌上緣分得開（亮的、結算變暗的都是），看畫面打牌才找得到牌桌的右邊', () => {
  const html = readFileSync(new URL('../../riichi.dev.html', import.meta.url), 'utf8'), [, hex] = /** @type {RegExpExecArray} */ (/#advice \{[^}]*background: #([0-9a-f]{6})/.exec(html));
  assert.doesNotMatch(html, /#advice(\.past)? \{[^}]*opacity/, '整欄變淡，底色也會跟著變');
  const color = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (const e of EDGES) assert.ok(color.some((v, i) => Math.abs(v - e.top[i]) > 8), `${color} 太像 ${e.top}`);
});
