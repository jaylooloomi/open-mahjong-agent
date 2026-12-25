// @ts-check
/** 聽牌紀錄：第一次聽牌記一筆，一局打完時記得有沒有聽過，之後才統計得出來 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { lineOf } from '../../src/live/describe.js';
import { createMemory, lastPlayed, newHand, newTenpai } from '../../src/live/memory.js';
import { report, tally } from '../../scripts/live-stats.js';

const tiles = (/** @type {string} */ s) => s.split(' ');
/** 聽五條、八條 */
const READY = tiles('1m 2m 3m 7m 8m 9m 2p 3p 4p 6s 7s E E E 9s 9s'), FAR = tiles('1m 4m 7m 1p 4p 7p 1s 4s 7s E S W N P F C');
const memoryOf = (/** @type {object} */ o) => Object.assign(createMemory(), { wall: 40 }, o);

test('第一次聽牌：記下聽哪些、副露幾組、剩幾張；同一局只記一次', () => {
  const m = memoryOf({ tiles: READY });
  assert.deepEqual(newTenpai(m), { waits: ['5s', '8s'], ready: false, melds: 0, wall: 40 });
  assert.equal(newTenpai(m), null);
  m.tiles = FAR;
  assert.equal(lastPlayed(m)?.tenpai, true, '之後拆掉也算聽過');
  newHand(m);
  assert.deepEqual([m.tenpai, m.last?.tenpai], [false, true]);
});

test('有副露一樣看得出聽牌；要的牌自己用完四張就不算', () => {
  const own = [tiles('E E E'), tiles('C C C')], m = memoryOf({ tiles: tiles('1m 2m 3m 7m 8m 9m 2p 3p 4p 9s'), own: { read: own, known: own } });
  assert.deepEqual(newTenpai(m), { waits: ['9s'], ready: false, melds: 2, wall: 40 });
  const four = [['9s', 'back', 'back', 'back'], tiles('C C C')];
  assert.equal(newTenpai(memoryOf({ tiles: tiles('1m 2m 3m 7m 8m 9m 2p 3p 7s 8s').slice(0, 9).concat('9s'), own: { read: four, known: four } })), null);
});

test('沒聽牌、手牌看不清楚都不記；最後的手牌不確定時不說沒聽過', () => {
  const far = memoryOf({ tiles: FAR });
  assert.equal(newTenpai(far), null);
  assert.equal(lastPlayed(far)?.tenpai, false);
  const blur = memoryOf({ tiles: ['?', ...READY.slice(1)] });
  assert.equal(newTenpai(blur), null);
  assert.equal(lastPlayed(blur)?.tenpai, null);
  assert.equal(lastPlayed(memoryOf({ tiles: FAR, turn: { tiles: FAR, drawn: '1m' } }))?.tenpai, null, '還不知道打了哪張');
  assert.equal(newTenpai(memoryOf({ tiles: READY, wallOld: 3 })), null, '結算面板還蓋著：是上一局的牌');
});

test('報聽了但不知道手牌：算聽過，聽什麼寫 null；聽鈕按了還沒看到標記先不算報聽', () => {
  assert.deepEqual(newTenpai(memoryOf({ ready: { tiles: null, melds: 1 } })), { waits: null, ready: true, melds: 1, wall: 40 });
  const doubt = memoryOf({ ready: { tiles: null, melds: 1, doubt: 5 } });
  assert.equal(newTenpai(doubt), null);
  assert.equal(lastPlayed(doubt)?.tenpai, null, '還沒確認');
  assert.equal(newTenpai(memoryOf({ ready: { tiles: READY, melds: 0, doubt: 5 } }))?.ready, false);
});

test('紀錄轉成中文', () => {
  const e = { t: 'tenpai', at: 0, hand: 1 };
  assert.equal(lineOf({ ...e, waits: ['5s', '8s'], ready: false, melds: 0, wall: 40 }), '聽牌，聽 五條、八條　剩 40 張');
  assert.equal(lineOf({ ...e, waits: null, ready: true, melds: 0, wall: null }), '聽牌，聽什麼看不出來');
});

test('統計：只算有記聽牌的局，看不出來的另外列，胡和自摸分開', () => {
  const press = (/** @type {string} */ prompt) => [{ t: 'decision', intent: { type: 'win' }, state: { prompt } }, { t: 'confirm', intent: { type: 'win' }, ok: true }];
  const over = (/** @type {boolean|null|undefined} */ tenpai, ready = false) => ({ t: 'newHand', last: { ready, tenpai } });
  const n = tally([
    { t: 'newHand' }, ...press('claim'), { t: 'newHand' }, // 舊紀錄：沒有 last
    { t: 'tenpai', wall: 40 }, ...press('turn'), over(true, true), { t: 'handEnd', coins: [1000, 1300], tenpai: true },
    { t: 'tenpai', wall: 20 }, ...press('claim'), over(true), over(false), over(null),
    { t: 'tenpai', wall: 30 }, { t: 'matchEnd', ready: false, tenpai: true },
  ]);
  assert.deepEqual(n, { hands: 5, unknown: 1, tenpai: 3, ready: 1, win: 2, selfDraw: 1, coins: 300, walls: [40, 20, 30] });
  assert.match(report(n), /聽牌　3 局（75\.0％，約 1\.3 局一次）/);
  assert.match(report(tally([])), /還沒有記到/);
});
