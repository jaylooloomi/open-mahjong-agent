// @ts-check
/** 主控的狀態：跨截圖的記憶、補手牌、現在是什麼情況、按完確認、交給電腦打法的牌面。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blindThreats } from '../../src/ai/taiwan/bots.js';
import { LABELS, kindOf } from '../../src/core/tiles.js';
import { claimedTile, createBrain, neutralFlowers, toScreen } from '../../src/live/taiwan/brain.js';
import { commit, verdict } from '../../src/live/confirm.js';
import { createController } from '../../src/live/controller.js';
import { missingOne, newHand, observe, seeMelds, settle, syncReady, wholeHand } from '../../src/live/memory.js';
import { phaseOf } from '../../src/live/phase.js';
import { MISSING, kindOfLabel, seen, sorted } from '../../src/live/table-state.js';
import { ownMelds, viewKey, viewOf } from '../../src/live/view.js';
import { fakeTable, groups, lit, memoryOf, readyMemory, runFor, table, tiles, view } from './helpers.js';

/** @typedef {import('../../src/live/memory.js').Memory} Memory */
/** @typedef {import('../../src/live/memory.js').Pending} Pending */
/** @typedef {import('../../src/live/table-state.js').Intent} Intent */
/** @typedef {import('../../src/live/table-state.js').TableState} TableState */

const HAND = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 9s C C 5s 5s';
/** 拿掉幾張 @param {string} hand @param {string} gone */
const less = (hand, gone) => { const out = tiles(hand); for (const t of tiles(gone)) out.splice(out.indexOf(t), 1); return out.join(' '); };
/** 不在牌桌 @param {TableState['screen']} screen @returns {TableState} */
const off = (screen) => ({ ...table(), screen });
/** 依序看幾張截圖，回傳記下的事 @param {Memory} m @param {...Parameters<typeof table>[0]} shots */
const watch = (m, ...shots) => shots.flatMap((o) => observe(m, table(o), 0));

// ── memory：一張截圖一張截圖累積 ──

test('寄幣：連續兩次讀到同一個新數字才算，變了就記這局輸贏', () => {
  const m = memoryOf();
  assert.deepEqual(watch(m, { coins: 2538 }, { coins: 2538, stakes: [100, 50] }), [], '第一次知道有多少，不是輸贏');
  assert.equal(m.coins, 2538);
  assert.deepEqual(watch(m, { coins: 238 }, { coins: 2538 }, { coins: 238 }, { coins: 2238 }), [], '轉場讀錯、沒有連續兩次一樣');
  assert.equal(m.coins, 2538);
  const [lose] = watch(m, { coins: 2238 });
  assert.deepEqual([lose.t, lose.coins, lose.stakes, lose.winner], ['handEnd', [2538, 2238], [100, 50], null], '看不出誰贏就不寫');
  assert.equal(watch(m, { coins: 2838 }, { coins: 2838 })[0].winner, 0);
});

test('剩餘張數：讀不到沿用；一下子少很多多半是讀錯，連續兩次才信', () => {
  const m = memoryOf();
  watch(m, { wall: 50 }, { wall: null }, {});
  assert.equal(m.wall, 50);
  watch(m, { wall: 5 });
  assert.equal(m.wall, 50, '50 讀成 5');
  watch(m, { wall: 49 }, { wall: 4 });
  assert.equal(m.wall, 49);
  watch(m, { wall: 4 });
  assert.equal(m.wall, 4, '中間漏看很久，真的少了');
});

test('換局：剩餘張數連續兩次變多才算，讀錯一次不算', () => {
  const m = memoryOf({ wall: 40, tiles: tiles(HAND) });
  assert.deepEqual(watch(m, { wall: 64 }, { wall: 40 }, { wall: 64 }, { wall: 39 }), []);
  assert.deepEqual([m.hand, m.wall, m.tiles], [1, 39, tiles(HAND)]);
  assert.deepEqual(watch(m, { wall: 64 }, { wall: 62 }).map((e) => e.t), ['newHand']);
  assert.deepEqual([m.hand, m.wall, m.tiles], [2, 62, null]);
});

test('換局：上一局的手牌、副露、牌河、聽牌手都清掉；底台、寄幣、風、莊家留著，連幾要重讀', () => {
  const own = groups('C C C');
  const m = memoryOf({
    hand: 3, tiles: ['3p'], turn: { tiles: ['3p'], drawn: 'E' }, own: { read: own, known: own }, melds: [[], own, [], []], meldsOnce: [[], own, [], []], rivers: [['1m'], [], [], []], flowers: [['f1'], [], [], []],
    badges: [true, false, true, false], ready: { tiles: ['3p'], melds: 5 }, claim: { kind: 'pong', claimed: 'C', tiles: own[0], rest: null, at: 0, confirmed: true }, asked: { tile: 'C', tiles: ['C', 'C'] },
    wall: 3, waits: { G5: 1 }, winAt: 5, stakes: { base: 100, perTai: 50 }, coins: 2000, coinsOnce: 2000, roundWind: 1, seatWind: 2, dealer: { seat: 1, streak: 2, sure: true },
  });
  newHand(m);
  assert.deepEqual(m, memoryOf({ hand: 4, stakes: { base: 100, perTai: 50 }, coins: 2000, coinsOnce: 2000, roundWind: 1, seatWind: 2, dealer: { seat: 1, streak: null, sure: true }, last: { hand: 3, stakes: { base: 100, perTai: 50 }, ready: true, tenpai: true, paid: false } }));
});

test('牌河：被蓋住變短的那家沿用上次的，別家照樣更新', () => {
  const m = memoryOf({ wall: 50 });
  watch(m, { wall: 50, rivers: ['1m 2m 3m', 'E', 'S', '9p 8p'] }, { wall: 49, rivers: ['1m', 'E W', '', '9p 8p 7p'] });
  assert.deepEqual(m.rivers, [tiles('1m 2m 3m'), tiles('E W'), ['S'], tiles('9p 8p 7p')]);
});

test('牌河：被放大圈蓋住的格子用之前看到的補，沒看過的才是不明', () => {
  const m = memoryOf({ wall: 50, rivers: [[], [], [], tiles('S S W')] });
  observe(m, table({ wall: 49, rivers: ['', '', '', '? ? W ? 3s'] }), 0);
  assert.deepEqual(m.rivers[3], tiles('S S W ? 3s'));
});

test('花：被蓋住一次讀成比較少，沿用上次的；連續兩次都少才信', () => {
  const m = memoryOf({ wall: 50 }), see = (/** @type {string} */ f) => { observe(m, table({ wall: 50, flowers: ['', '', '', f] }), 0); return m.flowers[3].length; };
  assert.deepEqual([see('? ?'), see(''), see('? ?'), see('?'), see('?'), see('? ? ?')], [2, 2, 2, 2, 1, 3]);
});

test('牌河：有一家讀不到，別家讀到的還是要更新', () => {
  const m = memoryOf({ wall: 50, rivers: [['1m'], ['E'], ['S'], ['9p']] });
  observe(m, { ...table({ wall: 49 }), rivers: [seen(tiles('1m')), seen(tiles('E W')), MISSING, seen(tiles('9p 8p'))] }, 0);
  assert.deepEqual(m.rivers, [['1m'], tiles('E W'), ['S'], tiles('9p 8p')]);
});

test('牌河少了一半以上：剩餘張數沒變多就只是被蓋住；讀不到剩餘張數才當作換局', () => {
  const rivers = ['1m 2m 3m', 'E W', 'S N', '9p 8p'], covered = ['1m', '', '', '9p'];
  const same = memoryOf({ wall: 50, tiles: tiles(HAND) });
  assert.deepEqual(watch(same, { wall: 50, rivers }, { wall: 48 }, { rivers: covered }), []);
  assert.deepEqual([same.rivers[0], same.tiles], [tiles('1m 2m 3m'), tiles(HAND)]);
  const next = memoryOf({ wall: 50, tiles: tiles(HAND) });
  assert.deepEqual(watch(next, { wall: 50, rivers }, { wall: null, rivers: covered }).map((e) => e.t), ['newHand']);
  assert.deepEqual([next.rivers, next.tiles], [covered.map(tiles), null]);
});

test('換局時結算面板還蓋著、剩餘張數看不到：清掉後又看到上一局的牌河，看到剩餘張數變多要再清一次', () => {
  const rivers = ['1m 2m 3m 4m', 'E W S', 'S N 5p', '9p 8p 1s'], m = memoryOf({ wall: 3, tiles: tiles(HAND) });
  const events = watch(m, { wall: 3, rivers }, { wall: null, rivers: ['', '', '', ''] }, { wall: null, rivers, badges: [0, 1, 0, 0] });
  assert.deepEqual([events.map((e) => e.t), m.hand, m.wall], [['newHand'], 2, null]);
  assert.deepEqual(m.rivers[0], tiles('1m 2m 3m 4m'), '又看到上一局的牌河');
  assert.deepEqual(watch(m, { wall: 60, badges: [0, 0, 0, 0] }, { wall: 60, badges: [0, 0, 0, 0] }), [], '同一次換局只記一筆');
  assert.deepEqual([m.hand, m.wall, m.rivers, m.badges], [2, 60, [[], [], [], []], [false, false, false, false]]);
  watch(m, { wall: 59, rivers: ['', 'E', '', ''] }, { wall: 58, rivers: ['', 'E', 'S', ''] });
  assert.deepEqual([m.hand, m.rivers], [2, [[], ['E'], ['S'], []]], '之後照常');
});

test('「沒有」和「讀不到」分開：讀不到沿用上次，沒有就是沒有', () => {
  const m = memoryOf({ flowers: [['f1'], ['?'], [], []], badges: [false, true, false, false], roundWind: 1, seatWind: 2, stakes: { base: 100, perTai: 50 }, own: { read: groups('C C C'), known: [] } });
  const before = structuredClone(m);
  observe(m, { ...table({}), flowers: [MISSING, MISSING, MISSING, MISSING], ready: [MISSING, MISSING, MISSING, MISSING], roundWind: MISSING, seatWind: MISSING, stakes: MISSING, dealer: MISSING, coins: MISSING, hand: MISSING, drawn: MISSING, melds: [MISSING, MISSING, undefined, MISSING] }, 0);
  assert.deepEqual(m, before);
  watch(m, { badges: [0, 0, 1, 0], roundWind: 0, melds: ['', null, null, null] });
  assert.deepEqual([m.badges, m.roundWind, m.own.read], [[false, false, true, false], 0, []]);
});

test('不在牌桌上：只記底台與寄幣，牌面都不看', () => {
  const m = memoryOf({ wall: 50, tiles: tiles(HAND) });
  observe(m, { ...table({ stakes: [100, 50], wall: 3, coins: 1, hand: '1m', rivers: ['', '', '', ''] }), screen: 'matchEnd' }, 0);
  assert.deepEqual(m, memoryOf({ wall: 50, tiles: tiles(HAND), stakes: { base: 100, perTai: 50 }, purseOnce: 1, away: true }));
});

test('寄幣：在結算頁、大廳也讀，連續兩次一樣才算；離開過牌桌之後的第一次變化不當成贏', () => {
  const m = memoryOf({ coins: 1000 }), at = (/** @type {TableState['screen']} */ screen, /** @type {number} */ coins) => observe(m, { ...table({ coins }), screen }, 0);
  at('matchEnd', 800);
  assert.equal(m.purse, null);
  at('matchEnd', 800);
  assert.deepEqual([m.purse, m.coins], [800, 1000]);
  at('lobby', 5800);
  at('lobby', 5800);
  assert.equal(m.purse, 5800, '領了獎勵');
  const [end] = watch(m, { coins: 5800 }, { coins: 5800 });
  assert.deepEqual([end.coins, end.winner], [[1000, 5800], null]);
  assert.equal(watch(m, { coins: 6000 }, { coins: 6000 })[0].winner, 0, '之後在牌桌上變多才是贏');
});

test('莊家：看過莊家標記之後，門風推出來的不能蓋掉它', () => {
  const m = memoryOf(), dealer = (/** @type {number} */ seat, /** @type {number|null} */ streak, /** @type {number} */ score) => observe(m, { ...table({}), dealer: seen({ seat, streak }, score) }, 0);
  dealer(2, null, 0.5);
  assert.equal(m.dealer?.seat, 2, '還沒看過標記：先用推的');
  dealer(1, 3, 1);
  dealer(2, null, 0.5);
  assert.deepEqual([m.dealer?.seat, m.dealer?.streak], [1, 3]);
});

test('別家副露：連續兩次讀到才算；之後被蓋住也不會不見', () => {
  const m = memoryOf(), a = '1m 2m 3m', b = 'E E E';
  const right = (/** @type {(string|null)[]} */ ...reads) => { watch(m, ...reads.map((r) => ({ melds: [null, r, null, null] }))); return m.melds[1]; };
  assert.deepEqual(right(a, b), [], '每次都不一樣，都不算');
  assert.deepEqual(right(a, `${a}|${b}`), groups(a));
  assert.deepEqual(right('', b, null, ''), groups(a), '只增不減；沒有連續讀到的也不加');
  assert.deepEqual(right(b, b), groups(`${a}|${b}`));
});

test('別家副露：碰變成槓就換掉；之後又只看到三張，也不會多出一組碰', () => {
  const m = memoryOf(), left = (/** @type {string[]} */ ...reads) => { for (const r of reads) seeMelds(m, 3, groups(r), 0); return m.melds[3]; };
  assert.deepEqual(left('C C C', 'C C C'), groups('C C C'));
  assert.deepEqual(left('C C C C'), groups('C C C'), '槓也要連續兩次');
  assert.deepEqual(left('C C C C'), groups('C C C C'));
  assert.deepEqual(left('C C C', 'C C C'), groups('C C C C'), '同一種牌只有四張，不可能又槓又碰');
});

test('自己打了哪張：摸牌消失後看手牌少了哪張，不管想打的是哪張', () => {
  const m = memoryOf({ tiles: tiles(HAND), asked: { tile: 'N', tiles: tiles(HAND) } });
  watch(m, { hand: HAND, drawn: 'E' });
  assert.deepEqual([m.turn?.drawn, m.tiles], ['E', tiles(HAND)], '還沒打出去，記得的手牌不變');
  watch(m, { hand: `${less(HAND, '9s')} E` });
  assert.deepEqual([m.tiles, m.turn, m.asked], [tiles('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 5s 5s E C C'), null, null]);
});

test('等別人時手牌會變暗：認錯一次不採用；記得的手牌是完整的，要一直都讀成別的才採用', () => {
  const old = tiles(HAND), dim = less(HAND, '9s') + ' 8s', m = memoryOf({ tiles: old });
  watch(m, { hand: dim }, { hand: HAND }, { hand: dim });
  assert.deepEqual(new Set(m.tiles), new Set(old));
  const look = (/** @type {number} */ at, /** @type {any} */ o) => observe(m, { ...table(o), at }, at);
  look(99000, { hand: HAND });
  for (const at of [100000, 100500, 101000]) look(at, { hand: dim });
  assert.deepEqual(new Set(m.tiles), new Set(old), '才讀錯一下子');
  look(103000, { hand: dim });
  assert.ok(m.tiles?.includes('8s'), '一直都是這樣：之前記錯了');
});

test('按鈕列剛跳出來時手牌連續讀錯兩次（7筒看成 6筒）：沿用打完牌的手牌，7筒照樣碰得到', () => {
  const hand = '2m 7m 8m 9m 1p 1p 7p 7p 9p 2s 3s 5s 6s 6s 7s 7s', wrong = hand.replace('7p', '6p'), m = memoryOf({ tiles: tiles(hand) });
  watch(m, { hand: wrong }, { hand: wrong });
  assert.deepEqual(m.tiles, tiles(hand));
  assert.deepEqual(view({ prompt: 'claim', buttons: 'pong pass', hand: wrong }, m).hand, tiles(hand));
  // 讀錯、詢問、又讀錯：中間隔了很久也不算一直都這樣
  const n = memoryOf({ tiles: tiles(hand) }), look = (/** @type {number} */ at, /** @type {any} */ o) => observe(n, { ...table(o), at }, at);
  look(0, { hand: wrong }); look(100, { hand: wrong, prompt: 'claim', buttons: 'pong pass' }); look(5000, { hand: wrong }); look(5100, { hand: wrong });
  assert.deepEqual(n.tiles, tiles(hand));
});

test('自己回合看清楚的 17 張裡沒有那張牌：等別人時不管讀錯多久都不採用（實戰：7 筒一直看成 6 筒，聽 9 萬卻以為沒聽）', () => {
  const hand = '9m 9m 1p 1p 3p 4p 5p 7p 8p 9p 1s 2s 3s 4s 5s 6s', wrong = hand.replace('7p', '6p'), m = memoryOf();
  const look = (/** @type {number} */ at, /** @type {any} */ o) => observe(m, { ...table(o), at }, at);
  look(0, { hand, drawn: '9p' });
  look(1000, { hand });
  assert.deepEqual(m.tiles, tiles(hand), '打掉 9 筒');
  for (let at = 1500; at < 20000; at += 500) look(at, { hand: wrong });
  assert.deepEqual(m.tiles, tiles(hand));
  // 真的打出去的是別張（使用者自己按）：每一張都在那 17 張裡，看久一點就採用
  const other = `${less(hand, '9m')} 9p`;
  for (const at of [20000, 21000, 22000]) look(at, { hand: other });
  assert.deepEqual(m.tiles, sorted(tiles(other)));
});

test('等別人時只讀到右邊 13 張：沒有吃碰過，不會少 3 張', () => {
  const m = memoryOf({ tiles: tiles(HAND) }), hand = tiles(HAND).slice(3).join(' ');
  watch(m, { hand }, { hand }, { hand });
  assert.equal(m.tiles?.length, 16);
});

test('手牌讀不全、等吃碰（牌會變暗）、報聽後：都不改記得的手牌', () => {
  const m = memoryOf({ tiles: tiles(HAND) }), other = less(HAND, '9s') + ' 8s';
  for (const o of [{ hand: other.replace('1m', '?') }, { hand: '5s 5s' }, { hand: '5s 5s', drawn: '2m' }, { hand: other, drawn: '?' }, { hand: other, prompt: /** @type {const} */ ('claim') }]) watch(m, o, o, o);
  assert.deepEqual([m.tiles, m.waiting], [tiles(HAND), null]);
  // 看到摸牌但讀不全：只記著「輪到過自己」，吃碰照樣用記得的手牌，但不能拿來當聽牌手
  assert.deepEqual(m.turn, { tiles: [], drawn: '2m' });
  assert.equal(view({ prompt: 'claim', buttons: 'pong pass' }, m).source, 'memory');
  for (let i = 0; i < 3; i++) sync(m, { badges: ON, hand: '5s 5s' });
  assert.equal(m.ready, null);
  const r = readyMemory(HAND);
  watch(r, { hand: other }, { hand: other }, { hand: other, drawn: 'E' });
  assert.deepEqual([r.tiles, r.turn], [null, null]);
});

test('使用者自己按碰、吃：問過之後手牌少了兩張，就知道是剛吃碰', () => {
  const ask = (/** @type {string} */ tile) => memoryOf({ tiles: tiles(HAND), asked: { tile, tiles: tiles(HAND) } });
  const pong = ask('C'), rest = less(HAND, 'C C 5s');
  watch(pong, { hand: rest, drawn: '5s' });
  assert.deepEqual([pong.claim?.kind, pong.claim?.claimed, pong.own.known, pong.tiles], ['pong', 'C', groups('C C C'), null]);
  watch(pong, { hand: rest, drawn: '5s' });
  assert.equal(pong.own.known.length, 1, '同一次只記一組');
  watch(pong, { hand: `${less(rest, '9s')} 5s` });
  assert.deepEqual([pong.claim, pong.tiles?.length], [null, 13], '打出去之後就不是剛吃碰了');
  const chow = ask('3p');
  watch(chow, { hand: less(HAND, '1p 2p 5s'), drawn: '5s' });
  assert.deepEqual([chow.claim?.kind, chow.claim?.tiles], ['chow', tiles('1p 2p 3p')]);
});

test('不是吃碰的不要猜：沒問過、少的兩張湊不成一組、槓（補了一張）', () => {
  const cases = /** @type {[string|null, string, string][]} */ ([[null, less(HAND, 'C C 5s'), '5s'], ['3p', less(HAND, '1p 9s 5s'), '5s'], ['1p', less(HAND, '9m 2p 5s'), '5s'], ['C', less(HAND, 'C 5s 5s'), '7p']]);
  for (const [tile, hand, drawn] of cases) {
    const m = memoryOf({ tiles: tiles(HAND), asked: tile ? { tile, tiles: tiles(HAND) } : null });
    watch(m, { hand, drawn });
    assert.deepEqual([m.claim, m.own.known], [null, []], `問 ${tile}`);
  }
});

test('使用者自己碰，當時看不出問的是哪張：少了一對就是碰；少了兩張不同的只知道舊的手牌不能用', () => {
  const ask = () => memoryOf({ tiles: tiles(HAND), asked: { tile: null, tiles: tiles(HAND) } });
  const pong = ask();
  watch(pong, { hand: less(HAND, 'C C 5s'), drawn: '5s' });
  assert.deepEqual([pong.claim?.kind, pong.own.known], ['pong', groups('C C C')]);
  assert.deepEqual(pong.claim?.rest, tiles('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 5s 5s 9s'), '牌還在動、讀不全時用這個補');
  const chow = ask();
  watch(chow, { hand: less(HAND, '1p 2p 5s'), drawn: '5s' });
  assert.deepEqual([chow.claim, chow.own.known, chow.tiles], [null, [], null]);
});

test('使用者自己槓：手牌少了四張（暗槓）或三張（明槓）一樣的，記下那一組，舊的手牌不能再用', () => {
  const hand = `${less(HAND, '9s')} C`, rest = less(hand, 'C C C');
  const mine = memoryOf({ tiles: tiles(hand) });
  watch(mine, { hand, drawn: 'C', wall: 40 }, { hand: rest, drawn: '3p', wall: 39 });
  assert.deepEqual([mine.own.known, mine.tiles, mine.turn], [[['C', 'back', 'back', 'back']], null, { tiles: tiles(rest), drawn: '3p' }]);
  assert.deepEqual(viewOf(table({ hand: rest, drawn: '3p' }), mine, 0).hand, tiles(rest), '不能用槓之前的 16 張蓋掉');
  for (const o of [{ tiles: tiles(hand) }, { asked: { tile: 'C', tiles: tiles(hand) } }]) {
    const open = memoryOf(o);
    watch(open, { hand: rest, drawn: '3p' }, { hand: rest, drawn: '3p' });
    assert.deepEqual([open.own.known, open.tiles], [groups('C C C C'), null]);
  }
});

test('手牌變暗只讀到右邊一截，張數剛好也像完整的：不採用', () => {
  const right = tiles(HAND).slice(3).join(' '), m = memoryOf({ tiles: tiles(HAND) });
  watch(m, { hand: HAND, drawn: '3p' }, { hand: right, drawn: '3p' });
  assert.deepEqual(m.turn, { tiles: tiles(HAND), drawn: '3p' }, '同一輪又讀了一次');
  watch(m, { hand: right }, { hand: right }, { hand: right });
  assert.deepEqual([m.turn?.tiles.length, m.tiles?.length], [16, 16], '打完之後');
  // 報聽後手牌變暗：13 張剛好也像「有一組副露」
  const ready = memoryOf({ turn: { tiles: tiles(HAND), drawn: '3p' } });
  for (let i = 0; i < 3; i++) sync(ready, { badges: ON, hand: right });
  assert.equal(ready.ready, null);
  sync(ready, { badges: ON, hand: `${less(HAND, '9s')} 3p` });
  assert.deepEqual([ready.ready?.tiles?.length, ready.ready?.melds], [16, 0]);
});

test('使用者自己打牌、馬上又問吃碰：摸牌前記的手牌已經過期，不能拿來判斷', () => {
  const m = memoryOf({ tiles: tiles(HAND) }), now = `${less(HAND, 'C')} E`;
  watch(m, { hand: HAND, drawn: 'E' });
  const s = table({ hand: now, prompt: 'claim', buttons: 'pong pass' });
  observe(m, s, 0);
  assert.deepEqual(viewOf(s, m, 0).hand, tiles(now), '中已經打掉一張，不能再碰');
});

test('settle：確定手牌之後，摸牌、剛吃碰、問過的都結束', () => {
  const m = memoryOf({ turn: { tiles: [], drawn: 'E' }, waiting: ['1m'], asked: { tile: 'C', tiles: [] }, claim: { kind: 'pong', claimed: 'C', tiles: [], rest: null, at: 0, confirmed: true } });
  settle(m, tiles('C 1s 1m 1p E'));
  assert.deepEqual([m.tiles, m.turn, m.waiting, m.asked, m.claim], [tiles('1m 1p 1s E C'), null, null, null, null]);
});

test('missingOne：剛好少一張才算；多換了一張、認不出來都不算', () => {
  assert.equal(missingOne(tiles('1m 1m E'), tiles('E 1m')), '1m');
  assert.equal(missingOne(tiles('1m 1m E'), tiles('1m')), null);
  assert.equal(missingOne(tiles('1m 2m E'), tiles('1m 3m')), null);
  assert.equal(missingOne(tiles('1m ? E'), tiles('1m E')), null);
});

/** 看一張截圖並對一下「聽」標記 @param {Memory} m @param {Parameters<typeof table>[0]} o @param {number} [now] */
const sync = (m, o, now = 0) => { const s = table(o); observe(m, s, now); return syncReady(m, viewOf(s, m, now), now, 12000); };
const ON = [1, 0, 0, 0], OFF = [0, 0, 0, 0];

test('使用者自己碰、手上本來就有三張：第三張剛好在最右邊（摸牌的位置），是碰、不是明槓', () => {
  const m = memoryOf({ tiles: tiles(less(HAND, '2p') + ' C'), asked: { tile: 'C', tiles: tiles(less(HAND, '2p') + ' C') } });
  observe(m, table({ hand: less(HAND, '2p C C'), drawn: 'C' }), 0);
  assert.deepEqual([m.claim?.kind, m.claim?.claimed, m.own.known], ['pong', 'C', groups('C C C')]);
});

test('使用者自己按了聽：連續兩次看到自己的「聽」標記才進入報聽狀態', () => {
  const m = memoryOf({ tiles: tiles(HAND) });
  for (const badges of [ON, OFF, ON]) assert.equal(sync(m, { badges }), null, '只看到一次不算');
  assert.ok(sync(m, { badges: ON }));
  assert.deepEqual(m.ready, { tiles: tiles('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 5s 5s 9s C C'), melds: 0 });
});

test('報聽標記：不記得手牌就看畫面；一直讀不清楚就不管手牌', () => {
  const shown = memoryOf({ own: { read: groups('E E E'), known: [] } }), hand = less(HAND, '1p 2p 9s');
  sync(shown, { badges: ON, hand });
  sync(shown, { badges: ON, hand });
  assert.deepEqual([shown.ready?.tiles?.length, shown.ready?.melds], [13, 1]);
  const dark = memoryOf({ own: { read: [], known: groups('E E E') } });
  for (let i = 0; i < 9; i++) assert.equal(sync(dark, { badges: ON, hand: '? 5s 5s' }), null);
  sync(dark, { badges: ON, hand: '? 5s 5s' });
  assert.deepEqual(dark.ready, { tiles: null, melds: 1 });
});

test('使用者自己報聽、還不知道打了哪張：不能把摸牌前的手牌當成聽牌手', () => {
  const m = memoryOf({ tiles: tiles(HAND) });
  watch(m, { hand: HAND, drawn: '3p' });
  // 打掉 9 條報聽，手牌馬上變暗、讀不全
  for (let i = 0; i < 3; i++) sync(m, { badges: ON, hand: '5s C C' });
  assert.ok(!m.ready?.tiles?.includes('9s'), `聽牌手記成 ${m.ready?.tiles?.join(' ')}`);
});

test('看不出聽鈕按成了沒：出現標記就確定，太久沒出現就取消；正在等結果時不動', () => {
  const doubt = () => memoryOf({ ready: { tiles: tiles(HAND), melds: 0, doubt: 1000 } });
  const yes = doubt();
  assert.equal(sync(yes, { badges: OFF }, 12000), null, '還在等');
  sync(yes, { badges: ON }, 12500);
  assert.equal(sync(yes, { badges: OFF }, 60000), null);
  assert.deepEqual(yes.ready, { tiles: tiles(HAND), melds: 0 }, '確定過就不再懷疑');
  const no = doubt();
  assert.ok(sync(no, { badges: OFF }, 13000));
  assert.equal(no.ready, null);
  const busy = memoryOf({ tiles: tiles(HAND), pending: pend({ type: 'win' }), badgeUp: 5 });
  assert.equal(sync(busy, { badges: ON }), null);
  assert.equal(busy.ready, null);
});

test('看不出聽鈕按成了沒（還不算報聽）：看到標記才進入報聽；太久沒看到、聽鈕又亮了、自己吃碰了，就是沒報成', () => {
  const doubt = () => memoryOf({ tiles: tiles(HAND), doubt: { tiles: tiles(HAND), melds: 0, at: 1000 } });
  const yes = doubt();
  assert.equal(sync(yes, { badges: OFF }, 12000), null, '還在等');
  assert.ok(sync(yes, { badges: ON }, 12500));
  assert.deepEqual([yes.ready, yes.doubt], [{ tiles: tiles(HAND), melds: 0 }, null]);
  const late = doubt(), again = doubt(), pong = doubt();
  assert.ok(sync(late, { badges: OFF }, 13000));
  assert.ok(sync(again, { hand: HAND, drawn: 'E', prompt: 'turn', buttons: 'ready pass' }, 5000));
  commit(pong, pend(PONG), table(), 3000);
  for (const m of [late, again, pong]) assert.deepEqual([m.ready, m.doubt], [null, null]);
});

// ── view：補手牌 ──

test('手牌從哪來：平常看畫面', () => {
  const v = view({ hand: HAND, drawn: 'E' }, memoryOf({ tiles: tiles(less(HAND, '9s') + ' 8s') }));
  assert.deepEqual([v.source, v.hand, v.drawn, v.melds, v.whole], ['screen', tiles(HAND), 'E', 0, true]);
  const none = view({});
  assert.deepEqual([none.hand, none.melds, none.whole], [null, null, false], '讀不到不是沒有牌');
  assert.equal(view({ hand: HAND.replace('C C', 'C ?') }).whole, false);
  assert.deepEqual([view({ hand: less(HAND, 'C C') }).melds, view({ hand: less(HAND, 'C C') }).whole], [1, true], '吃碰後 14 張，最右邊那張不在摸牌的位置');
});

test('手牌從哪來：等吃碰時用記得的；摸牌了但手牌讀不全，也用記得的', () => {
  const m = memoryOf({ tiles: tiles(HAND) });
  const claim = view({ hand: '1m ? ?', drawn: '5s', prompt: 'claim' }, m);
  assert.deepEqual([claim.source, claim.hand, claim.drawn, claim.whole], ['memory', tiles(HAND), '', true]);
  const turn = view({ hand: '9p 2s 2s', drawn: '2m' }, m);
  assert.deepEqual([turn.source, turn.hand, turn.drawn, turn.whole], ['memory', tiles(HAND), '2m', true]);
  assert.deepEqual(turn.state.hand?.value, tiles(HAND), '找位置也照補好的');
});

test('手牌從哪來：剛吃碰、牌還在動，用吃碰前的扣掉兩張', () => {
  const rest = tiles(less(HAND, 'C C')), m = memoryOf({ claim: { kind: 'pong', claimed: 'C', tiles: tiles('C C C'), rest, at: 1000, confirmed: true } });
  const v = view({ hand: '9s 5s', drawn: '5s' }, m, 2000);
  assert.deepEqual([v.source, [...v.hand ?? [], v.drawn], v.melds, v.whole], ['rest', rest, 1, true]);
  const read = view({ hand: less(HAND, 'C C 9s'), drawn: '9s' }, m, 2000);
  assert.deepEqual([read.source, read.drawn], ['screen', '9s'], '讀得全就看畫面');
  assert.equal(view({ hand: '9s 5s', drawn: '5s' }, m, 60000).source, 'screen', '太久了，不再推算');
});

// 手牌是從右邊往左讀的，左邊讀不到就只剩右邊一截；張數剛好差 3 的倍數時，看起來也像讀完整
test('剛吃碰、手牌只讀到右邊一截（剛好少 3 張）：也是讀不全，要用推算的', () => {
  const rest = tiles(less(HAND, 'C C')), m = memoryOf({ claim: { kind: 'pong', claimed: 'C', tiles: tiles('C C C'), rest, at: 1000, confirmed: true } });
  const v = view({ hand: rest.slice(3, 13).join(' '), drawn: rest[13] }, m, 2000);
  assert.deepEqual([...v.hand ?? [], v.drawn], rest);
});

test('輪到自己、手牌只讀到右邊一截（剛好少 3 張）：用記得的', () => {
  const v = view({ hand: tiles(HAND).slice(3).join(' '), drawn: '3p' }, memoryOf({ tiles: tiles(HAND) }));
  assert.deepEqual([v.hand, v.melds], [tiles(HAND), 0]);
});

test('等吃碰時不可能有 14 張：是讀不全，不能說手牌完整', () => {
  assert.equal(view({ hand: tiles(HAND).slice(2).join(' '), prompt: 'claim' }).whole, false);
});

test('手牌從哪來：報聽後用聽牌手；不知道聽牌手才看畫面', () => {
  const m = readyMemory(less(HAND, 'C C 9s'), 'C C C');
  const v = view({ hand: '9p 2s', drawn: '3p' }, m);
  assert.deepEqual([v.source, v.hand, v.drawn, v.melds, v.whole], ['ready', m.ready?.tiles, '3p', 1, true]);
  const blind = view({ hand: '9p 2s', drawn: '3p' }, memoryOf({ ready: { tiles: null, melds: 1 } }));
  assert.deepEqual([blind.source, blind.melds, blind.whole], ['screen', 1, false]);
});

test('自己的副露：讀不全的用記得的補，還是不夠就留問號', () => {
  const own = (/** @type {string} */ read, /** @type {string} */ known, /** @type {number} */ n) => ownMelds({ read: groups(read), known: groups(known) }, n).map((g) => g.join(' ')).join('|');
  const a = '1m 2m 3m', b = 'C C C', c = '5s 5s 5s';
  assert.equal(own(`${a}|${b}`, '', 0), '', '新的一局還沒有副露');
  assert.equal(own(`${a}|${b}`, c, 2), `${a}|${b}`, '讀得全就看畫面');
  assert.equal(own(`${a}|C ? C`, `${a}|${b}`, 2), `${a}|${b}`);
  assert.equal(own(a, b, 2), `${a}|${b}`, '剛碰的那組還沒讀到');
  assert.equal(own('back back back back', 'E back back back', 1), 'E back back back', '自己的暗槓只看得到牌背');
  assert.equal(own('', '', 1), '? ? ?');
});

test('自己的副露：讀到的跟記得的是同一組碰，不能算成兩組', () => {
  assert.deepEqual(ownMelds({ read: groups('C C C'), known: groups('C C C') }, 2), groups('C C C|? ? ?'));
});

test('畫面一不一樣：只比會影響判斷的', () => {
  const o = { hand: HAND, drawn: 'E', prompt: /** @type {const} */ ('turn'), buttons: 'ready' }, key = viewKey(view(o));
  assert.equal(viewKey(view({ ...o, wall: 40, coins: 1, badges: ON, at: 9 })), key);
  const dark = view(o);
  dark.state.buttons?.push({ action: 'kong', lit: false, x: 1, y: 1, score: 1 });
  assert.equal(viewKey(dark), key, '暗的鈕不算');
  for (const d of [{ drawn: 'S' }, { hand: less(HAND, '9s') }, { buttons: 'ready*' }, { buttons: 'ready kong' }, { buttons: 'ready?' }, { prompt: /** @type {const} */ ('none') }]) assert.notEqual(viewKey(view({ ...o, ...d })), key, JSON.stringify(d));
});

// ── phase ──

test('現在是什麼情況', () => {
  const claimed = memoryOf({ claim: { kind: 'pong', claimed: 'C', tiles: tiles('C C C'), rest: null, at: 0, confirmed: true } }), ready = readyMemory(HAND);
  const is = (/** @type {Parameters<typeof table>[0]} */ o, /** @type {Memory} */ m = memoryOf()) => phaseOf(view(o, m), m);
  for (const screen of /** @type {const} */ (['lobby', 'pick', 'matchEnd', 'popup', 'unknown'])) assert.equal(phaseOf(viewOf(off(screen), ready, 0), ready), screen);
  assert.equal(is({ hand: HAND }), 'waiting');
  assert.equal(is({ prompt: 'claim' }, memoryOf({ tiles: tiles(HAND) })), 'claim');
  assert.equal(is({ hand: HAND, drawn: 'E' }), 'myTurn');
  assert.equal(is({ hand: '5s', drawn: '?' }), 'myTurn', '看不出摸到什麼，還是輪到自己');
  assert.equal(is({ hand: HAND, prompt: 'turn' }), 'myTurn', '按鈕先出現');
  assert.equal(is({ hand: less(HAND, 'C C 5s'), drawn: '5s' }, claimed), 'afterClaim');
  assert.equal(is({ hand: less(HAND, 'C C') }, claimed), 'afterClaim', '最右邊那張還沒移到摸牌的位置');
  assert.equal(is({ hand: less(HAND, 'C C') }), 'waiting', '沒有吃碰過，14 張是讀錯');
  assert.equal(is({}), 'handEnd');
});

test('現在是什麼情況：報聽之後只有等或動作兩種', () => {
  const ready = readyMemory(HAND), is = (/** @type {Parameters<typeof table>[0]} */ o) => phaseOf(view(o, ready), ready);
  assert.equal(is({}), 'waiting');
  assert.equal(is({ drawn: 'E', hand: '5s' }), 'ready');
  assert.equal(is({ prompt: 'claim', buttons: 'win pass' }), 'ready');
  assert.equal(is({ buttons: 'kong?' }), 'ready', '槓鈕不在固定位置也算');
});

test('現在是什麼情況：按鈕用等吃碰的排法、卻有摸牌又只有槓亮：是自己摸到第四張', () => {
  const o = { hand: HAND, drawn: 'C', prompt: /** @type {const} */ ('claim') }, is = (/** @type {Parameters<typeof table>[0]} */ x) => { const v = view(x); return [phaseOf(v, memoryOf()), v.prompt]; };
  assert.deepEqual(is({ ...o, buttons: 'kong pass' }), ['myTurn', 'turn']);
  assert.deepEqual(is({ ...o, buttons: 'kong pong pass' }), ['claim', 'claim'], '別人打的能槓就一定也能碰');
  assert.deepEqual(is({ ...o, drawn: '', buttons: 'kong pass' }), ['claim', 'claim'], '還沒看到摸牌：不能猜');
});

// ── confirm：按完看結果 ──

/** 按了、等結果：0 秒按的 @param {Intent} intent @param {Partial<Pending['before']>} [before] @param {Partial<Pending>} [o] @returns {Pending} */
function pend(intent, before = {}, o = {}) {
  return { intent, step: 'main', tries: 0, at: 0, since: 0, seen: 0, key: 'k', before: { hand: tiles(HAND), drawn: '', wall: 50, own: 0, ...before }, ...o };
}
/** 跟主控一樣：先記進記憶，再看結果 @param {Pending} p @param {Parameters<typeof table>[0]|TableState} o @param {{m?:Memory, now?:number, key?:string}} [at] */
function result(p, o, { m = memoryOf({ wall: 50 }), now = 700, key } = {}) {
  const s = 'screen' in o ? o : table({ wall: 50, ...o });
  observe(m, s, now);
  return verdict(p, s, m, { now, retry: 700, choiceWait: 2000, key });
}
/** @param {string} tile @param {boolean} [ready] @returns {Intent} */
const discard = (tile, ready = false) => ({ type: 'discard', tile, ready, fromDrawn: false });
/** @param {number} [of] @returns {Intent} */
const chow = (of = 1) => ({ type: 'chow', tiles: tiles('1p 2p 3p'), claimed: '3p', choice: { index: 0, of } });
/** @type {Intent} */
const PONG = { type: 'pong', tile: 'C' };

test('打牌：摸牌消失、手牌讀得全就是打出去了；還在就等、再按', () => {
  const p = () => pend(discard('9s'), { drawn: 'E' });
  assert.equal(result(p(), { hand: HAND, drawn: 'E' }, { now: 100 }), 'wait');
  assert.equal(result(p(), { hand: HAND, drawn: 'E' }), 'again');
  assert.equal(result(p(), { hand: HAND, drawn: 'E', prompt: 'turn', buttons: 'ready*' }), 'again');
  assert.equal(result(p(), { hand: `${less(HAND, '9s')} E` }, { now: 100 }), 'ok');
  assert.equal(result(p(), { prompt: 'claim', buttons: 'pong pass' }, { now: 100 }), 'ok', '別人已經在出牌');
  assert.equal(result(p(), { hand: `${less(HAND, '9s')} E`, drawn: 'S', wall: 46 }), 'ok', '中間漏看，又輪到自己了');
  assert.equal(result(p(), {}), 'wait', '沒讀到摸牌不等於摸牌消失');
});

test('打牌：畫面閃一下（手牌讀不全）要連續兩次才算', () => {
  const p = pend(discard('9s'), { drawn: 'E' });
  assert.equal(result(p, { hand: '1m ?' }), 'wait');
  assert.equal(result(p, { hand: '1m ?' }), 'ok');
});

test('吃碰後打牌：最右邊那張本來就不在摸牌的位置，手牌真的少一張才算', () => {
  const hand = less(HAND, 'C C'), p = pend(discard('9s'), { hand: tiles(hand) });
  assert.equal(result(p, { hand }), 'again');
  assert.equal(result(p, { hand: less(hand, '9s') }), 'ok');
});

test('吃碰後打牌：手牌是推算的（最右邊當成摸牌），畫面上 14 張都還在就是沒打出去', () => {
  const all = less(HAND, 'C C'), p = pend(discard('9s'), { hand: tiles(less(all, '5s')), drawn: '5s' });
  assert.deepEqual([result(p, { hand: all }, { now: 100 }), result(p, { hand: all }, { now: 250 }), result(p, { hand: all })], ['wait', 'wait', 'again']);
});

test('打牌：摸牌還在手上，就算按鈕列被認成等吃碰的排法，也不算打出去', () => {
  assert.notEqual(result(pend(discard('9s', true), { drawn: 'E' }, { pressed: 'maybe' }), { hand: HAND, drawn: 'E', prompt: 'claim', buttons: 'pass' }, { now: 100 }), 'ok');
});

test('打牌：動畫比較慢，再按一次要等久一點', () => {
  const at = (/** @type {number} */ now) => { const s = table({ hand: HAND, drawn: 'E', wall: 50 }), m = memoryOf({ wall: 50 }); return verdict(pend(discard('9s'), { drawn: 'E' }), s, m, { now, retry: 700, discard: 1800, choiceWait: 2000 }); };
  assert.deepEqual([at(700), at(1799), at(1800)], ['wait', 'wait', 'again']);
  // 打出去的牌在自己面前放大：摸牌的位置看不清楚，跟打牌動畫一樣久才算沒做成（12/24 00:20 打西）
  const pop = (/** @type {number} */ now) => { const s = table({ hand: HAND, drawn: '?', wall: 50 }); return verdict(pend(discard('E'), { drawn: 'E' }), s, memoryOf({ wall: 50 }), { now, retry: 700, discard: 1800, choiceWait: 2000 }); };
  assert.deepEqual([pop(1551), pop(2400), pop(2600)], ['wait', 'wait', 'lost']);
  const pong = verdict(pend(PONG), table({ prompt: 'claim', buttons: 'pong pass', wall: 50 }), memoryOf({ wall: 50 }), { now: 700, retry: 700, discard: 1800, choiceWait: 2000 });
  assert.equal(pong, 'again', '吃碰照舊');
});

test('打牌：手牌剛好少那一張，看一次就算；只讀到一截要連續兩次', () => {
  const p = () => pend(discard('9s'), { drawn: 'E' }), cut = pend(discard('9s'), { drawn: 'E' }), right = tiles(HAND).slice(3).join(' ');
  assert.equal(result(p(), { hand: `${less(HAND, '9s')} E` }, { now: 100 }), 'ok');
  assert.deepEqual([result(cut, { hand: right }, { now: 100 }), result(cut, { hand: right }, { now: 250 })], ['wait', 'ok']);
});

test('報聽：聽鈕變成按下去才算；看不出來就等一下、繼續打牌', () => {
  const step = (/** @type {Partial<import('../../src/live/table-state.js').Button>|null} */ b, /** @type {number} */ now) => result(pend(discard('9s', true), { drawn: 'E' }, { step: 'ready' }), { ...table({ hand: HAND, drawn: 'E', prompt: 'turn' }), buttons: b ? [{ ...lit('ready')[0], ...b }] : [] }, { now });
  assert.equal(step({ pressed: true }, 0), 'ok');
  assert.equal(step({ pressed: false }, 100), 'wait');
  assert.equal(step({ pressed: false }, 700), 'wait', '鈕變得慢，太早再按就取消了');
  assert.equal(step({ pressed: false }, 1400), 'again');
  assert.equal(step({}, 100), 'wait');
  assert.equal(step({}, 400), 'ok');
  assert.equal(step(null, 100), 'wait');
  assert.equal(step(null, 400), 'ok');
});

test('吃碰：手牌少兩張、或輪到自己而沒有人摸過牌，就是成功了', () => {
  for (const [intent, hand] of /** @type {[Intent, string][]} */ ([[PONG, less(HAND, 'C C')], [chow(), less(HAND, '1p 2p')]])) {
    assert.equal(result(pend(intent), { prompt: 'claim', buttons: 'chow pong pass' }, { now: 100 }), 'wait');
    assert.equal(result(pend(intent), { prompt: 'claim', buttons: 'chow pong pass' }), 'again');
    assert.equal(result(pend(intent), { hand }), 'ok');
    assert.equal(result(pend(intent), { hand: less(hand, '5s'), drawn: '5s' }), 'ok');
    assert.equal(result(pend(intent), { hand: '5s', drawn: '5s' }), 'ok', '牌還在動，讀不全');
    assert.equal(result(pend(intent), { hand: '? 5s' }), 'wait');
    assert.equal(result(pend(intent), {}, { m: memoryOf({ wall: 50, own: { read: groups('C C C'), known: [] } }) }), 'ok', '自己的副露多一組');
  }
});

test('吃碰：被別人搶走（有人摸牌、手牌沒變少）或一直沒結果，就是沒做成', () => {
  assert.equal(result(pend(PONG), { hand: HAND, wall: 49 }), 'lost');
  assert.equal(result(pend(PONG), { hand: HAND, wall: 50 }, { now: 7000 }), 'wait');
  assert.equal(result(pend(PONG), { hand: HAND, wall: 50 }, { now: 8000 }), 'lost');
  assert.equal(result(pend(PONG), { prompt: 'claim', buttons: 'pong pass', wall: 48 }), 'lost', '已經是下一次詢問');
});

test('吃碰：詢問消失過、又問了同樣的鈕：是下一張牌，不能再按（剩餘張數讀不到時只能這樣看）', () => {
  const p = pend(PONG, { wall: null }), ask = { prompt: /** @type {const} */ ('claim'), buttons: 'pong pass', wall: null }, m = () => memoryOf();
  assert.equal(result(p, ask, { now: 100, m: m() }), 'wait');
  assert.equal(result(p, { wall: null }, { now: 300, m: m() }), 'wait');
  assert.equal(result(p, ask, { now: 500, m: m() }), 'wait', '按完閃一下不算');
  assert.equal(result(p, ask, { now: 900, m: m() }), 'lost');
});

test('明槓：剩餘張數先變少、按鈕列還沒收掉，是正在補牌，不是沒槓到', () => {
  const p = pend({ type: 'kong', tile: 'C' }, { hand: tiles(`${less(HAND, '9s')} C`) }), ask = { prompt: /** @type {const} */ ('claim'), buttons: 'kong pong pass', wall: 49 };
  assert.equal(result(p, ask, { now: 300 }), 'wait');
  assert.equal(result(p, ask, { now: 1400 }), 'lost', '一直還在問：是下一次詢問');
});

test('吃碰：手牌只讀到右邊 14 張、要用掉的那兩張還在手上，不是碰成功', () => {
  const right = tiles(HAND).slice(2).join(' ');
  assert.equal(result(pend(PONG), { hand: right }), 'wait');
});

test('吃碰：自己的副露之前少讀一組，後來讀到了，不是這次碰成功', async () => {
  const hand = less(HAND, '1p 2p 9s'), first = '1p 2p 3p';
  let asking = false, clicked = false;
  const fake = fakeTable({
    look: () => (clicked ? table({ hand, wall: 50, melds: [first, null, null, null] }) : asking ? table({ prompt: 'claim', buttons: 'pong pass', wall: 50 }) : table({ hand, wall: 50, melds: ['', null, null, null] })),
    onClick: () => { clicked = true; },
  });
  const c = createController({ adapter: fake.adapter, io: fake.io, brain: { turn: () => null, claim: () => PONG } });
  await runFor(c, fake, 600);
  asking = true;
  await runFor(c, fake, 2000);
  assert.deepEqual([clicked, c.memory.claim, c.memory.own.known], [true, null, []], '別人碰走了，不能記成自己碰到');
});

test('吃：有好幾種吃法，等選擇框跳出來再選', () => {
  const claim = { prompt: /** @type {const} */ ('claim'), buttons: 'pass' };
  assert.equal(result(pend(chow(3)), claim, { now: 1900 }), 'wait', '框還沒出來，不能再按一次吃');
  assert.equal(result(pend(chow(3)), { ...claim, choices: [100, 200] }), 'wait', '數目不對');
  assert.equal(result(pend(chow(3)), { ...claim, choices: [100, 200, 300] }, { now: 100 }), 'choose');
  assert.equal(result(pend(chow(3)), claim, { now: 2000 }), 'again');
  assert.equal(result(pend(chow(3), {}, { step: 'choice' }), { ...claim, choices: [100, 200, 300] }), 'again', '選了沒反應就再選');
});

test('明槓：手牌少三張，或少兩張（已經補牌）', () => {
  const hand = `${less(HAND, '9s')} C`, p = () => pend({ type: 'kong', tile: 'C' }, { hand: tiles(hand) }), rest = less(hand, 'C C C');
  assert.equal(result(p(), { hand: rest }), 'ok');
  assert.equal(result(p(), { hand: rest, drawn: 'E', wall: 49 }), 'ok');
  assert.equal(result(p(), { hand, wall: 49 }), 'lost');
});

test('明槓：補牌會讓剩餘張數少一張，手牌一時讀不全不能當成被搶走', () => {
  const p = pend({ type: 'kong', tile: 'C' }, { hand: tiles(`${less(HAND, '9s')} C`) });
  assert.notEqual(result(p, { hand: '5s 5s', drawn: 'E', wall: 49 }), 'lost', '自己補到牌了，一定是槓成功');
});

test('暗槓、加槓：補了一張或副露多了就是成功；鈕還亮著就再按', () => {
  for (const type of /** @type {const} */ (['concealedKong', 'addedKong'])) {
    const p = (own = 0) => pend({ type, tile: 'C' }, { drawn: 'C', own }), still = { hand: HAND, drawn: 'C', prompt: /** @type {const} */ ('turn'), buttons: 'kong' };
    assert.equal(result(p(), still, { now: 100 }), 'wait');
    assert.equal(result(p(), still), 'again');
    assert.equal(result(p(), { drawn: 'E', hand: '5s', wall: 49 }), 'ok');
    assert.equal(result(p(1), { hand: HAND }, { m: memoryOf({ wall: 50, own: { read: groups('C C C C'), known: [] } }) }), 'ok', '碰變成槓，組數一樣');
    assert.equal(result(p(), { hand: HAND, drawn: 'C' }, { now: 3000 }), 'wait');
    assert.equal(result(p(), { hand: HAND, drawn: 'C' }, { now: 4000 }), 'lost');
  }
});

test('不要：按鈕列消失、有人摸牌、換了一個問題都算；一樣的問題還在才再按', () => {
  const p = pend({ type: 'pass' }), claim = { prompt: /** @type {const} */ ('claim'), buttons: 'pong pass' };
  assert.equal(result(p, claim, { now: 100, key: 'k' }), 'wait');
  assert.equal(result(p, claim, { key: 'k' }), 'again');
  assert.equal(result(p, claim, { key: '另一題' }), 'ok', '再按會把新的機會按掉');
  assert.equal(result(p, { ...claim, wall: 49 }, { key: 'k' }), 'ok');
  assert.equal(result(p, { hand: HAND }, { now: 100 }), 'ok');
});

test('胡：胡鈕還亮著就再按；離開牌桌就是打完了', () => {
  const p = pend({ type: 'win' });
  assert.equal(result(p, { prompt: 'claim', buttons: 'win pass' }, { now: 100 }), 'wait');
  assert.equal(result(p, { prompt: 'claim', buttons: 'win pass' }), 'again');
  assert.equal(result(p, {}), 'ok');
  assert.equal(result(p, off('matchEnd'), { now: 100 }), 'wait');
  assert.equal(result(p, off('matchEnd')), 'ok');
});

test('彈窗蓋住牌桌：看不到打出去、碰到了沒，不能當成功', () => {
  for (const p of [pend(discard('9s', true), { drawn: 'E' }, { pressed: true }), pend(PONG)]) assert.notEqual(result(p, off('popup'), { now: 1000 }), 'ok', p.intent.type);
});

test('離開牌桌看不到結果：胡、不要也不能當成功；例外是胡完的慶祝畫面（認不得的畫面）、已經打完了', () => {
  const at = (/** @type {'win'|'pass'} */ type, /** @type {TableState['screen']} */ screen) => result(pend({ type }), off(screen), { now: 1000 });
  assert.deepEqual([at('win', 'popup'), at('pass', 'popup'), at('pass', 'unknown')], ['lost', 'lost', 'lost']);
  assert.equal(at('win', 'unknown'), 'ok', '胡牌的慶祝畫面就是認不得的畫面');
  for (const type of /** @type {const} */ (['win', 'pass'])) assert.equal(at(type, 'matchEnd'), 'ok', '結算了，不會再問');
});

test('剩餘張數讀錯一次（50 讀成 5）：牌都沒動，不能當成打出去、槓到或被搶走', () => {
  const wall = 5;
  assert.deepEqual([
    result(pend(discard('9s'), { drawn: 'E' }), { hand: HAND, drawn: 'E', wall }),
    result(pend({ type: 'concealedKong', tile: 'C' }, { drawn: 'C' }), { hand: HAND, drawn: 'C', prompt: 'turn', buttons: 'kong', wall }),
    result(pend(PONG), { hand: '5s', wall }),
  ], ['again', 'again', 'wait']);
});

// ── commit：確認了才改記憶 ──

test('還沒確認：看幾張截圖都不改手牌、副露、聽牌手', () => {
  const m = memoryOf({ wall: 50, tiles: tiles(HAND), pending: pend(PONG) }), claim = { prompt: /** @type {const} */ ('claim'), buttons: 'pong pass' };
  for (const now of [100, 700, 1400]) result(/** @type {Pending} */ (m.pending), claim, { m, now });
  assert.deepEqual([m.tiles, m.own, m.claim, m.ready], [tiles(HAND), { read: [], known: [] }, null, null]);
});

test('打牌成功：以畫面剩下的手牌為準；看不到才當作打了想打的那張', () => {
  const p = pend(discard('9s'), { drawn: 'E' }), seenM = memoryOf(), blind = memoryOf();
  commit(seenM, p, table({ hand: HAND }), 0);
  assert.deepEqual(new Set(seenM.tiles), new Set(tiles(HAND)), '其實打掉的是東');
  commit(blind, p, table({ prompt: 'claim' }), 0);
  assert.ok(blind.tiles?.includes('E') && !blind.tiles.includes('9s'));
  const ready = readyMemory(HAND);
  commit(ready, pend(discard('E'), { drawn: 'E' }), table({ hand: HAND }), 0);
  assert.deepEqual([ready.ready?.tiles, ready.tiles], [tiles(HAND), null], '報聽後摸打，聽牌手不變');
});

test('打牌成功：手牌本來就沒讀全，不能把殘缺的記成手牌', () => {
  const m = memoryOf();
  commit(m, pend({ ...discard('E'), fromDrawn: true }, { hand: tiles('5s 5s 9s C C'), drawn: 'E' }), table({ hand: '5s 5s 9s C C' }), 0);
  assert.ok(m.tiles == null || wholeHand(m.tiles), `記成 ${m.tiles?.join(' ')}`);
});

test('報聽成功：聽鈕真的按成了才進入報聽狀態；看不出來就先存疑', () => {
  const after = (/** @type {Pending['pressed']} */ pressed) => { const m = memoryOf(); commit(m, pend(discard('9s', true), { drawn: 'E' }, { pressed }), table({ hand: `${less(HAND, '9s')} E` }), 5000); return m; };
  assert.deepEqual([after(false).ready, after(undefined).ready], [null, null]);
  assert.deepEqual([after(true).ready?.tiles, after(true).ready?.melds], [after(false).tiles, 0]);
  assert.deepEqual([after('maybe').ready, after('maybe').doubt], [null, { tiles: after(false).tiles, melds: 0, at: 5000 }], '看到自己頭上的「聽」標記才算報聽');
  assert.ok(Number(after(true).ready?.doubt) > 5000, '看到按下去了：還是要等自己的「聽」標記，只是多等一會兒');
});

test('吃、碰、明槓成功：記下那組副露與剩下的手牌', () => {
  const run = (/** @type {Intent} */ intent, before = {}) => { const m = memoryOf({ tiles: tiles(HAND), asked: { tile: 'C', tiles: tiles(HAND) } }); commit(m, pend(intent, before), table(), 3000); return m; };
  const pong = run(PONG);
  assert.deepEqual(pong.claim, { kind: 'pong', claimed: 'C', tiles: tiles('C C C'), rest: tiles('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 5s 5s 9s'), at: 3000, confirmed: true });
  assert.deepEqual([pong.own.known, pong.tiles, pong.asked], [groups('C C C'), null, null]);
  const eat = run(chow());
  assert.deepEqual([eat.claim?.claimed, eat.claim?.rest?.join(' '), eat.own.known], ['3p', '1m 2m 3m 4m 5m 6m 7m 8m 9m 5s 5s 9s C C', groups('1p 2p 3p')]);
  const kong = run({ type: 'kong', tile: 'C' });
  assert.deepEqual([kong.claim, kong.own.known, kong.tiles], [null, groups('C C C C'), null]);
});

test('暗槓、加槓成功：聽牌手跟著改；加槓是把碰的那組變成四張', () => {
  const free = memoryOf({ tiles: tiles(HAND), own: { read: [], known: groups('C C C|E E E') } });
  commit(free, pend({ type: 'addedKong', tile: 'E' }), table(), 0);
  assert.deepEqual([free.own.known, free.tiles], [groups('C C C|E E E E'), null]);
  commit(free, pend({ type: 'concealedKong', tile: '5s' }), table(), 0);
  assert.deepEqual(free.own.known[2], tiles('5s back back back'));
  const hand = less(HAND, 'C C 9s'), ready = readyMemory(`${hand} 9p 9p 9p`);
  commit(ready, pend({ type: 'concealedKong', tile: '9p' }), table(), 0);
  assert.deepEqual(ready.ready, { tiles: tiles(hand), melds: 1 });
  const added = readyMemory(hand, 'E E E');
  added.own.known = groups('E E E');
  commit(added, pend({ type: 'addedKong', tile: 'E' }), table(), 0);
  assert.deepEqual([added.ready, added.own.known], [{ tiles: tiles(hand), melds: 1 }, groups('E E E E')]);
});

test('不要、胡：不改手牌', () => {
  for (const type of /** @type {const} */ (['pass', 'win'])) {
    const m = memoryOf({ tiles: tiles(HAND) });
    commit(m, pend({ type }), table(), 0);
    assert.deepEqual(m, memoryOf({ tiles: tiles(HAND) }));
  }
});

// ── brain：交給電腦打法的牌面 ──

/** 等吃碰的畫面：哪些牌亮著、放大圈是誰的哪張、有多像
 * @param {{hand?:string, on?:string, buttons:string, last?:[number, string]|null, score?:number, floating?:boolean}} o */
function asking({ hand = '1m 2m 4m 5m 5m 6m 7p 7p 1s 2s 3s 7s 8s 9s C C', on = '', buttons, last = null, score = 1, floating = true }) {
  const m = memoryOf({ tiles: tiles(hand), wall: 40 }), left = tiles(on);
  const lights = tiles(hand).map((t) => { const i = left.indexOf(t); if (i >= 0) left.splice(i, 1); return i >= 0 ? '1' : '0'; }).join('').padStart(16, '1');
  const s = table({ prompt: 'claim', buttons: `${buttons} pass`, litTiles: lights });
  s.lastDiscard = last ? seen({ seat: last[0], tile: last[1], floating }, score) : seen(/** @type {const} */ (false));
  return { v: viewOf(s, m, 0), m };
}
const claimed = (/** @type {Parameters<typeof asking>[0]} */ o) => claimedTile(asking(o).v);

test('別人打哪張：亮的牌只有一種可能就用推的', () => {
  assert.deepEqual(claimed({ buttons: 'chow', on: '1m 2m' }), { tile: '3m', from: 3 }, '一二萬 → 三萬');
  assert.deepEqual(claimed({ buttons: 'chow', on: '8s 9s' }), { tile: '7s', from: 3 }, '八九條 → 七條');
  assert.deepEqual(claimed({ buttons: 'chow', on: '7s 9s' }), { tile: '8s', from: 3 }, '差一格 → 中間');
  assert.equal(claimed({ buttons: 'pong', on: '7p 7p' })?.tile, '7p', '碰：亮的那一對');
  assert.deepEqual(claimed({ hand: '1m 2m 7p 7p', buttons: 'chow', on: '1m 2m' }), { tile: '3m', from: 3 }, '有副露時亮不亮要靠右對齊');
});

test('別人打哪張：亮的牌有兩種可能，要跟上家的放大圈對得上', () => {
  const two = { hand: '1m 2m 4m 5m 7p 7p 1s 2s 3s 7s', buttons: 'chow', on: '4m 5m' };
  assert.deepEqual(claimed({ ...two, last: [3, '6m'], score: 0.5, floating: false }), { tile: '6m', from: 3 }, '不夠像，但對得上');
  assert.equal(claimed({ ...two, last: [3, '9s'], score: 0.5, floating: false }), null);
  assert.equal(claimed(two), null, '沒有放大圈就不猜');
  assert.equal(claimed({ ...two, last: [3, '?'], floating: false }), null, '看不清楚是哪張也不猜');
});

test('別人打哪張：放大圈不夠像、又跟亮的牌對不上，不能用', () => {
  assert.equal(claimed({ hand: '1m 2m 4m 5m 7p 7p 1s 2s 3s 7s', buttons: 'chow', on: '4m 5m', last: [3, '9s'], score: 0.91 }), null, '四五萬亮著，不可能是九條');
});

test('別人打哪張：吃、碰都亮著，一定是上家打的', () => {
  assert.deepEqual(claimed({ buttons: 'chow pong', on: '4m 5m 5m 6m' }), { tile: '5m', from: 3 });
});

test('別人打哪張：亮的牌看不出來才看放大圈；自己打的、認不出的不算', () => {
  assert.deepEqual(claimed({ buttons: 'pong', last: [2, '7p'] }), { tile: '7p', from: 2 });
  assert.deepEqual(claimed({ buttons: 'chow', last: [3, '3m'], score: 0.95, floating: false }), { tile: '3m', from: 3 });
  assert.equal(claimed({ buttons: 'chow', last: [3, '3m'], score: 0.5, floating: false }), null);
  assert.equal(claimed({ buttons: 'pong', last: [0, '7p'] }), null);
  assert.equal(claimed({ buttons: 'pong', last: [2, '?'] }), null);
});

test('看不清的花：換成跟那家門風無關、也沒出現過的，張數不變', () => {
  assert.deepEqual(neutralFlowers([['?', 'f3'], ['?'], [], []], 0), [['f2', 'f3'], ['f1'], [], []]);
  const many = neutralFlowers([['?', '?'], ['?', '?'], ['?', '?'], ['?']], 2), all = many.flat();
  assert.equal(new Set(all).size, all.length);
  many.forEach((fs, seat) => { const w = (seat + 2) % 4; assert.ok(!fs.includes(`f${w + 1}`) && !fs.includes(`f${w + 5}`), `座位 ${seat}`); });
});

test('看不清的花：門風不一定跟著莊家轉，讀得到門風就以門風為準', () => {
  // 自己東風、下家做莊：下家是南風，不能給他夏、蘭
  const s = toScreen(view({}), memoryOf({ seatWind: 0, dealer: { seat: 1, streak: 0, sure: true }, flowers: [[], ['?'], [], []] }));
  assert.equal(s.flowers[1].length, 1);
  assert.ok(!['f2', 'f6'].includes(s.flowers[1][0]), `給了下家 ${s.flowers[1][0]}，會多算門風花的台`);
});

test('交給打法的標記：知道多少寫多少', () => {
  const m = memoryOf({ wall: 33, stakes: { base: 100, perTai: 50 }, roundWind: 1, seatWind: 3, dealer: { seat: 2, streak: 0, sure: true }, badges: [false, false, true, false], melds: [[], groups('C C C'), [], []] });
  const o = { hand: HAND, drawn: 'E', buttons: 'ready kong? win', last: /** @type {[number, string]} */ ([2, '3p']) };
  const s = toScreen(view(o, m), m, { buttons: true });
  assert.deepEqual(s.marks, { counter: '33', 'rules.base': '100', 'rules.perTai': '50', 'round.wind': '南', 'seat.wind': '北', dealer2: '莊', streak2: '·', badge2: '聽', 'btn.ready': '聽', 'btn.win': '胡' }, '不太確定的槓鈕不告訴它');
  assert.deepEqual([s.hand, s.drawn, s.melds[1], s.pop], [tiles(HAND), 'E', groups('C C C'), { position: 2, label: '3p' }]);
  assert.ok(!Object.keys(toScreen(view(o, m), m).marks).some((k) => k.startsWith('btn')), '不是自己的回合不寫鈕');
  const few = toScreen(view({}), memoryOf({ seatWind: 1 }));
  assert.deepEqual(few.marks, { counter: '50', 'seat.wind': '南', dealer3: '莊' }, '沒看過莊家標記：用門風推，不知道連幾就不寫');
});

const TENPAI = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 5p 5p 7s 8s';
/** @param {Parameters<typeof table>[0]} o @param {Partial<Memory>} [memory] @param {string[]} [banned] */
const turn = (o, memory = {}, banned = []) => { const m = memoryOf({ wall: 40, ...memory }); return createBrain().turn(view({ prompt: 'turn', ...o }, m), m, new Set(banned)); };

test('輪到自己：打掉孤張報聽、湊成就自摸、鈕亮著才槓', () => {
  assert.deepEqual(turn({ hand: TENPAI, drawn: 'E', buttons: 'ready' }), { type: 'discard', tile: 'E', ready: true, fromDrawn: true });
  assert.deepEqual(turn({ hand: less(TENPAI, '8s') + ' W', drawn: '8s', buttons: 'ready' }), { type: 'discard', tile: 'W', ready: true, fromDrawn: false });
  assert.deepEqual(turn({ hand: TENPAI, drawn: '9s', buttons: 'win' }), { type: 'win' });
  assert.notEqual(turn({ hand: TENPAI, drawn: '9s', buttons: 'win' }, {}, ['win'])?.type, 'win', '被保護規則擋下的不再提');
  const kong = { hand: less(TENPAI, '1p 2p 3p') + ' C C C', drawn: 'C' };
  assert.deepEqual(turn({ ...kong, buttons: 'kong' }), { type: 'concealedKong', tile: 'C' });
  assert.equal(turn(kong)?.type, 'discard');
  assert.equal(turn({ ...kong, buttons: 'kong' }, {}, ['concealedKong'])?.type, 'discard');
});

test('聽的牌剩 4 張以下先不報聽（readyMin 5），之後能換成聽更多張；剩 5 張以上照報', () => {
  const ask = (/** @type {string} */ hand, /** @type {string} */ drawn, /** @type {number|undefined} */ readyMin, /** @type {Partial<Memory>} */ memory = {}) => { const m = memoryOf({ wall: 40, ...memory }); return createBrain({ readyMin }).turn(view({ prompt: 'turn', hand, drawn, buttons: 'ready' }, m), m, new Set()); };
  const four = less(TENPAI, '7s') + ' 6s'; // 聽 7s，剩 4 張
  assert.deepEqual(ask(four, 'E', undefined), { type: 'discard', tile: 'E', ready: true, fromDrawn: true }, '沒設定：照電腦打法，4 張就報');
  assert.deepEqual(ask(four, 'E', 5), { type: 'discard', tile: 'E', ready: false, fromDrawn: true });
  assert.deepEqual(ask(TENPAI, 'E', 5), { type: 'discard', tile: 'E', ready: true, fromDrawn: true }, '聽 6s、9s，剩 8 張');
  // 聽兩種但外面已經看得到 4 張：剩 4 張，也不報
  assert.deepEqual(ask(TENPAI, 'E', 5, { rivers: [[], tiles('6s 9s 6s'), tiles('9s'), []] }), { type: 'discard', tile: 'E', ready: false, fromDrawn: true });
  // 沒報聽，下一巡摸到 5s：打 8s 就從只聽 7s 轉成聽 4s、7s，這時才報
  assert.deepEqual(ask(four, '5s', 5), { type: 'discard', tile: '8s', ready: true, fromDrawn: false });
});

test('摸不到聽牌了就不吃碰（foldDraws 1）：實戰剩 7 張、兩家報聽，還差兩張卻吃 2 條', () => {
  const claim = (/** @type {number|undefined} */ foldDraws, /** @type {number} */ wall) => {
    const m = memoryOf({ wall, tiles: tiles('1m 5m 6m 7m 8m 9m 1p 3p 8p 1s 1s 3s 4s'), own: { read: groups('9p 9p 9p'), known: [] } });
    return createBrain({ foldDraws }).claim(view({ prompt: 'claim', buttons: 'chow pass', last: [3, '2s'] }, m), m).type;
  };
  assert.deepEqual([claim(undefined, 7), claim(1, 7), claim(1, 40)], ['chow', 'pass', 'chow']);
});

test('吃碰後：不能打剛吃進來的那張，也不能打同一搭的另一頭', () => {
  const claim = /** @type {const} */ ({ kind: 'chow', claimed: '3p', rest: null, at: 0, confirmed: true }), own = { read: groups('3p 4p 5p'), known: [] };
  for (const drawn of ['3p', '6p']) {
    const o = { hand: less(TENPAI, '1p 2p 3p'), drawn };
    assert.equal(/** @type {any} */ (turn(o, { own })).tile, drawn, '平常會打這張');
    const got = /** @type {any} */ (turn(o, { own, claim: { ...claim, tiles: tiles('3p 4p 5p') } }));
    assert.equal(got.type, 'discard');
    assert.notEqual(got.tile, drawn);
  }
});

test('吃碰後：沒有摸牌，最右邊那張也是原本的手牌（中、發一樣好，沙盒的後端打中）', () => {
  const o = { hand: '2m 2m 7m 9m 1p 2p 3p 3p 8p 1s 3s 5s C', drawn: 'F' }, own = { read: groups('9p 9p 9p'), known: [] };
  const table = { own, wall: 53, roundWind: 0, dealer: { seat: 1, streak: 1, sure: true }, rivers: ['N', 'S N', 'N', 'S'].map(tiles) };
  assert.deepEqual(turn(o, table), { type: 'discard', tile: 'F', ready: false, fromDrawn: true }, '真的是摸進來的：先打摸到的');
  const claim = /** @type {const} */ ({ kind: 'pong', claimed: '9p', tiles: tiles('9p 9p 9p'), rest: null, at: 0, confirmed: true });
  assert.deepEqual(turn(o, { ...table, claim }), { type: 'discard', tile: 'C', ready: false, fromDrawn: false });
  // 打的剛好是最右邊那張：還是要點最右邊的位置
  assert.deepEqual(turn({ ...o, hand: o.hand.replace(' C', ' 5s') }, { ...table, claim }), { type: 'discard', tile: 'F', ready: false, fromDrawn: true });
});

test('別人打牌：碰完、吃完就聽牌的要拿；鈕沒亮、看不出是哪張就不要', () => {
  const claim = (/** @type {Parameters<typeof asking>[0]} */ o) => { const { v, m } = asking({ hand: HAND, ...o }); return createBrain().claim(v, m); };
  assert.deepEqual(claim({ buttons: 'pong', on: 'C C', last: [2, 'C'] }), PONG);
  assert.deepEqual(claim({ buttons: 'chow', on: '1p 2p', last: [3, '3p'] }), chow());
  assert.equal(claim({ buttons: 'pong', last: [3, '3p'] }).type, 'pass', '吃鈕沒亮');
  assert.equal(claim({ buttons: 'pong', last: [2, '7p'] }).type, 'pass', '手上沒有，碰不了');
  assert.equal(claim({ buttons: 'pong' }).type, 'pass');
  assert.equal(claim({ hand: less(HAND, '1m'), buttons: 'pong', on: 'C C' }).type, 'pass', '手牌少讀一張');
});

test('吃：好幾種吃法時說明是第幾種', () => {
  const { v, m } = asking({ hand: '1m 2m 3m 4m 5m 6m 7m 8m 9m 1s 3s 4s 6s 7s W W', buttons: 'chow', on: '3s 4s 6s 7s', last: [3, '5s'] }), a = createBrain().claim(v, m);
  assert.ok(a.type === 'chow');
  assert.deepEqual([a.claimed, a.choice.of, ['3s 4s 5s', '4s 5s 6s', '5s 6s 7s'][a.choice.index]], ['5s', 3, a.tiles.join(' ')]);
});

test('等吃碰：輪過自己、那次沒讀全，現在畫面讀得完整就用畫面的；讀不全才用記得的', () => {
  const m = memoryOf({ tiles: tiles(HAND), turn: { tiles: [], drawn: 'E' } }), now = `${less(HAND, 'C')} E`, ask = { prompt: /** @type {const} */ ('claim'), buttons: 'pong pass' };
  assert.deepEqual([view({ ...ask, hand: now }, m).source, view({ ...ask, hand: now }, m).hand], ['screen', tiles(now)]);
  assert.equal(view({ ...ask, hand: '? 5s' }, m).source, 'memory');
});

test('等吃碰：只能看畫面時，張數要跟自己的副露組數對得上，不然當作沒讀全', () => {
  const ask = { prompt: /** @type {const} */ ('claim'), buttons: 'pong pass' }, right = tiles(HAND).slice(3).join(' ');
  assert.equal(view({ ...ask, hand: right }).whole, false, '沒有副露卻只有 13 張');
  assert.equal(view({ ...ask, hand: right }, memoryOf({ own: { read: groups('E E E'), known: [] } })).whole, true);
  assert.equal(view({ ...ask, hand: HAND }).whole, true);
});

test('輪到自己：畫面比記得的少一組，自己的副露也讀到多一組，就是使用者自己吃碰槓了，用畫面的', () => {
  const rest = less(HAND, '1p 2p 9s'), o = { hand: rest, drawn: 'E' };
  assert.equal(view(o, memoryOf({ tiles: tiles(HAND) })).source, 'memory', '只是沒讀全');
  assert.equal(view(o, memoryOf({ tiles: tiles(HAND), own: { read: groups('E E E'), known: [] } })).source, 'screen');
  const turn = memoryOf({ turn: { tiles: tiles(HAND), drawn: 'E' } });
  assert.deepEqual([view({ hand: '5s 5s', drawn: 'E' }, turn).source, view({ hand: '5s 5s', drawn: 'E' }, turn).hand], ['memory', tiles(HAND)], '這一輪剛才讀全過');
  assert.equal(view({ hand: '5s 5s', drawn: 'W' }, turn).source, 'screen', '已經是下一輪');
});

test('中途重開、已經報聽：自己的副露才讀到一次，跟手牌張數對得上就認得出來，不用多等一次', () => {
  const m = memoryOf(), hand = '4m 5m 6m 7m 8m 9m 1p 2p 3p 7s 8s E E', v = () => viewOf(table({ hand }), m, 0);
  m.badges = [true, false, false, false];
  seeMelds(m, 0, [tiles('C C C')], 0);
  for (let i = 0; i < 2; i++) syncReady(m, v(), i, 12000);
  assert.deepEqual(m.ready, { tiles: tiles(hand), melds: 1 });
});

test('中途重開、手牌剛好只讀到右邊 13 張又看到「聽」標記：跟自己副露的組數對不上，不能當成聽牌手', () => {
  const m = memoryOf(), hand = '4m 5m 6m 7m 8m 9m 1p 2p 3p 7s 8s E E';
  for (const drawn of ['9p', '9p']) observe(m, table({ hand, drawn }), 0);
  const v = () => viewOf(table({ hand, drawn: '9p', ready: '0' }), m, 0);
  m.badges[0] = true;
  for (let i = 0; i < 9; i++) syncReady(m, v(), i, 12000);
  assert.equal(m.ready, null);
  syncReady(m, v(), 10, 12000);
  assert.equal(m.ready?.tiles, null, '一直對不上：只知道報聽了，不管手牌');
});

test('牌河中間被鬧鐘蓋住、整排被動作列蓋住：把記得的補給電腦，不能只給前半段', () => {
  // 沙盒 cmp1-6 第 1 局實際讀到的：鬧鐘蓋住自己的第 9、10 張
  const rivers = ['9m 5m 5m 2p 1s 7m 1m 8m 2m 6p 5p W 9m', 'C 5s 6s N', 'W E C P', 'E 8s W N'], hand = '2m 2m 3m 7m 9m 3p 4p 1s 5s 7s 8s 8s 9s';
  const m = memoryOf({ wall: 20, rivers: rivers.map(tiles) });
  // 電腦這邊是空的（剛接手，或中途清空過）
  const told = (/** @type {string} */ mine) => { const brain = createBrain({ watch: true }); brain.watch(view({ hand, melds: ['C C C', '', '', ''], rivers: [mine, ...rivers.slice(1)] }, m), m); return brain.advisor.tracker.observation().seats[0].discards.map((d) => LABELS[kindOf(d.tile)]).join(' '); };
  assert.equal(told('9m 5m 5m 2p 1s 7m 1m 8m ? ? 5p W 9m'), rivers[0], '鬧鐘蓋住中間兩格');
  assert.equal(told(rivers[0]), rivers[0]);
  // 最後一張可能剛被拿走，看不到就不能說有
  assert.equal(told(''), rivers[0].slice(0, -3), '動作列蓋住整排');
  assert.equal(told('9m 5m 5m 2p 1s 7m 1m 8m ? ? 5p W'), rivers[0].slice(0, -3), '最後一張剛被拿走');
});

test('上家牌河最後一張被鬧鐘蓋住、又打出新的一張：不能把蓋住的那張改寫成新的', () => {
  // 沙盒 cmp1-4 第 2 局實際讀到的：三萬被蓋住、八萬在放大圈裡，電腦少算一張三萬才去碰
  const rivers = ['W 1s 9p', '5s W 9m', 'N 2m 4m', 'W 9s P 2s N 3m 3m'], hand = '2m 3m 6m 7m 8m 8m 8m 3p 3p 4p 5p 6s 7s 7s 8s 9s', m = memoryOf({ wall: 22, rivers: rivers.map(tiles) });
  const brain = createBrain({ watch: true }), left = () => brain.advisor.tracker.observation().seats[3].discards.filter((d) => !d.claimed).map((d) => LABELS[kindOf(d.tile)]).join(' ');
  const look = (/** @type {string} */ r, /** @type {number} */ cut, /** @type {any} */ o = {}) => { const v = view({ hand, melds: ['', '', '', ''], rivers: [...rivers.slice(0, 3), r], ...o }, m); v.state.riverCut = [0, 0, 0, cut]; brain.watch(v, m); return left(); };
  assert.equal(look(rivers[3], 0), rivers[3]);
  assert.equal(look('W 9s P 2s N 3m', 3, { last: [3, '8m'] }), `${rivers[3]} 8m`, '蓋住的還在，新的接在後面');
  assert.equal(look(rivers[3], 0), rivers[3], '新的那張被拿走了');
});

test('自己的牌河有幾格永遠看不到（鬧鐘固定蓋住第 9、10 格）：用自己打過的補；中間有被拿走的、分不出來就不補', () => {
  const mine = '1s 2s 3s 4s 5s 6s 7s 8s 9s E S'.split(' ');
  const told = (/** @type {string} */ river, /** @type {string[]} */ thrown, /** @type {any} */ o = {}) => toScreen(view(o), memoryOf({ rivers: [tiles(river), [], [], []], thrown, ...o.memory })).rivers[0].join(' ');
  assert.equal(told('1s 2s 3s 4s 5s 6s 7s 8s ? ? S', mine), mine.join(' '));
  assert.equal(told('1s 2s 4s 5s 6s 7s 8s 9s ? ? W', [...mine, 'W']), '1s 2s 4s 5s 6s 7s 8s 9s E S W', '前面的 3 條被拿走了');
  assert.equal(told('1s 2s ? 5s', ['1s', '2s', '3s', '4s', '5s']), '1s 2s ? 5s', '3 條、4 條不知道是哪張被拿走');
  assert.equal(told('1s 9p ? 5s', ['1s', '2s', '3s', '5s']), '1s 9p ? 5s', '對不起來（中途接手、代打過）就照畫面');
  // 最後面被蓋住、還沒讀到的也補上；看得清楚卻沒有的，是被拿走了
  const eight = mine.slice(0, 8).join(' ');
  const covered = (/** @type {number} */ cut, /** @type {any} */ memory = {}) => { const v = view({ rivers: [eight, '', '', ''] }); v.state.riverCut = [cut, 0, 0, 0]; return toScreen(v, memoryOf({ rivers: [tiles(eight), [], [], []], thrown: mine.slice(0, 10), ...memory })).rivers[0].join(' '); };
  assert.equal(covered(2), mine.slice(0, 10).join(' '));
  assert.equal(covered(0), eight);
  assert.equal(covered(2, { melds: [[], [tiles('E E E')], [], []] }), `${eight} 9s`, '東被下家碰走了');
  assert.equal(told(eight, mine.slice(0, 9)), `${eight} 9s`, '問吃碰時整排蓋住，沒有讀');
});

test('整張牌桌都看的網站：上家第一張剛好一直被圈蓋住、電腦還沒記到，新打的不能排到它前面', () => {
  const brain = createBrain({ watch: true }), m = memoryOf({ rivers: [[], [], [], ['N']] }), v = view({ hand: HAND, rivers: ['', '', '', ''], melds: ['', '', '', ''], last: [3, 'C'], wall: 50 }, m);
  v.state.riverCut = [0, 0, 0, 2];
  brain.watch(v, m);
  assert.deepEqual(brain.advisor.tracker.discards[3].map((d) => LABELS[d.kind]), ['N', 'C']);
});

test('自己打過、但可能被別家拿走的那張：先佔一格，不能晚一點才補回來（會被當成別人報聽之後才打、沒被胡的安全牌）', () => {
  const eight = '9s E S W N C F 1s', all = [...tiles(eight), '5p', '9m', 'P'], melds = [[], groups('4p 5p 6p'), [], []];
  const told = (/** @type {string} */ row, /** @type {number} */ n, /** @type {number} */ cut) => { const v = view({ rivers: [row, '', '', ''] }); v.state.riverCut = [cut, 0, 0, 0]; return toScreen(v, memoryOf({ rivers: [tiles(row), [], [], []], thrown: all.slice(0, n), melds })).rivers[0].join(' '); };
  assert.deepEqual([told(eight, 9, 2), told(eight, 10, 2), told(`${eight} ? ? P`, 11, 0)], [eight, `${eight} ? 9m`, `${eight} ? 9m P`]);
  // 整條走一次：上家在自己打出 5 筒之後報聽
  const brain = createBrain(), rivers = [['1p 9s E S', 'W N P 1s', 'F C 1m 2m'], ['1p 9s E S W', 'W N P 1s F', 'F C 1m 2m E'], ['1p 9s E S W N', 'W N P 1s F C', 'F C 1m 2m E S']];
  rivers.forEach((others, i) => {
    const row = i < 2 ? eight : `${eight} ? ? P`, o = { wall: 13 - 4 * i, rivers: [row, ...others] };
    const m = memoryOf({ thrown: all.slice(0, 9 + i), wall: o.wall, rivers: o.rivers.map(tiles), melds, badges: [false, false, false, true], dealer: { seat: 1, streak: 0, sure: true } });
    const v = view({ ...o, hand: '3m 4m 6m 7m 2p 3p 5p 8p 9p 2s 3s 4s 5s 6s 7s 8s', drawn: ['E', 'S', '7p'][i], badges: [0, 0, 0, 1], prompt: 'none' }, m);
    v.state.riverCut = [i < 2 ? 2 : 0, 0, 0, 0];
    brain.turn(v, m, new Set());
  });
  const { tracker, bot } = brain.advisor, safe = blindThreats(tracker.observation(), 0, /** @type {any} */ (bot).memory).find((x) => x.seat === 3)?.safe;
  assert.deepEqual([safe?.has(kindOfLabel('5p')), safe?.has(kindOfLabel('9m'))], [false, true]);
});

test('加槓的那張不算打出去：四張都在自己的槓裡，牌河不會有', () => {
  const river = tiles('9m N 9s E W S F 1p'), own = groups('C C C C'), v = view({ hand: '1m 2m 3m 4m 5m 6m 7p 8p 9p 5s 5s 6s 7s', rivers: [river.join(' '), '', '', ''] }, memoryOf({ own: { read: own, known: own } }));
  v.state.riverCut = [2, 0, 0, 0];
  assert.deepEqual(toScreen(v, memoryOf({ rivers: [river, [], [], []], thrown: [...river, 'C', 'P'], own: { read: own, known: own } })).rivers[0], [...river, 'P']);
});

test('自己連續碰兩次（第二次記憶沒看出來）：上一次的限制收回時，不能把電腦自己看到的這次也收回', () => {
  const six = '2p 3p 4p|6m 6m 6m', brain = createBrain(), rivers = ['W N C', 'S 1p 9s', 'E 2m', '9s F'], m = memoryOf({ own: { read: groups(six), known: groups(six) }, rivers: rivers.map(tiles) }), none = new Set();
  m.claim = { kind: 'pong', claimed: '6m', tiles: tiles('6m 6m 6m'), rest: null, at: 0, confirmed: true };
  brain.turn(view({ hand: '5m 5m 7m 8m 8m 2p 3p 6p 8p 8p', drawn: '8p', prompt: 'turn', melds: [six, '', '', ''], rivers }, m), m, none);
  m.claim = null;
  const next = ['W N C 6p', ...rivers.slice(1)], o = { hand: '5m 5m 7m 8m 8m 2p 3p 8p 8p 8p', melds: [six, '', '', ''], rivers: next };
  m.rivers = next.map(tiles);
  const ask = view({ ...o, last: [2, '8p'], prompt: 'claim', buttons: 'pong kong pass' }, m);
  brain.see(ask.state);
  brain.claim(ask, m);
  m.own.read = groups(`${six}|8p 8p 8p`);
  const got = brain.turn(view({ ...o, hand: '5m 5m 7m 8m 8m 2p 3p', drawn: '8p', prompt: 'turn', melds: [`${six}|8p 8p 8p`, '', '', ''] }, m), m, none);
  assert.equal(brain.advisor.tracker.myClaim?.claimed, kindOfLabel('8p'));
  assert.notEqual(got?.tile, '8p');
});

test('自己明槓之後補進來的牌又能暗槓：明槓不是碰，沒有「不能槓」的限制', () => {
  const rivers = ['W N 9s', 'S 1p 8p', 'E 2m', '9s F'], hand = '9m 9m 9m 1s 1s 1s 5m 6m 7m 2p 3p 4p 6s 7s E E', rest = '1s 1s 1s 5m 6m 7m 2p 3p 4p 6s 7s E E';
  for (const grown of [false, true]) {
    const brain = createBrain(), m = memoryOf({ wall: 50, tiles: tiles(hand), rivers: rivers.map(tiles) });
    const ask = view({ hand, prompt: 'claim', buttons: 'pong kong pass', last: [2, '9m'], rivers, wall: 50 }, m);
    brain.see(ask.state);
    brain.claim(ask, m);
    const mine = (/** @type {string} */ meld) => { m.own.read = groups(meld); return view({ hand: rest, drawn: '1s', prompt: 'turn', buttons: 'kong pass', rivers, melds: [meld, '', '', ''], wall: 49 }, m); };
    // 第四張晚一張截圖才疊上去：先看成碰
    if (grown) brain.turn(mine('9m 9m 9m'), m, new Set());
    assert.deepEqual(brain.turn(mine('9m 9m 9m 9m'), m, new Set()), { type: 'concealedKong', tile: '1s' }, grown ? '先看成碰' : '一次看到四張');
  }
});

test('自己打出去的牌：確認打出、或看到手牌少了一張都記下來；報聽後也記；換局清掉', () => {
  const m = memoryOf(), hand = tiles(HAND), at = (/** @type {any} */ intent, drawn = 'C', now = 0) => commit(m, /** @type {any} */ ({ intent, step: 'main', before: { hand, drawn, wall: 40, own: 0 } }), table({ hand: '1m' }), now);
  at({ type: 'discard', tile: 'C', ready: false, fromDrawn: true });
  assert.deepEqual(m.thrown, ['C']);
  m.ready = { tiles: hand, melds: 0 };
  at({ type: 'discard', tile: 'P', ready: false, fromDrawn: true }, 'P');
  assert.deepEqual(m.thrown, ['C', 'P']);
  newHand(m);
  assert.deepEqual(m.thrown, []);
  // 使用者自己打的
  observe(m, table({ hand: HAND, drawn: 'F' }), 0);
  observe(m, table({ hand: HAND, drawn: '' }), 100);
  assert.deepEqual(m.thrown, ['F']);
});

test('吃完打過牌了（自己的牌河看不到變長）：不能一直以為剛吃碰，之後摸到同一張可以打', () => {
  const eight = 'E S W N C F 9m 1s', rest = ['9m 1s', '9m 1s', '9m 1s'], thirteen = '1m 2m 3m 4m 5m 6m 7p 8p 9p 5s 5s 6s 7s', brain = createBrain(), m = memoryOf(), none = new Set();
  const turn = (/** @type {any} */ o) => brain.turn(view({ rivers: [eight, ...rest], dealer: [1, 0], ...o }, m), m, /** @type {any} */ (none));
  turn({ hand: '1m 2m 3m 4m 5m 6m 7p 8p 9p 4p 5p 5s 5s 6s 7s P', drawn: 'E', prompt: 'turn', wall: 40 });
  Object.assign(m, { claim: { kind: 'chow', claimed: '3p', tiles: tiles('3p 4p 5p'), rest: tiles(`${thirteen} P`), at: 0, confirmed: true }, own: { read: groups('3p 4p 5p'), known: groups('3p 4p 5p') } });
  turn({ hand: thirteen, drawn: 'P', melds: ['3p 4p 5p', '', '', ''], wall: 38 });
  m.claim = null;
  for (let k = 0; k < 2; k++) assert.equal(turn({ hand: thirteen, drawn: '3p', prompt: 'turn', buttons: 'ready pass', melds: ['3p 4p 5p', '', '', ''], wall: 34 - 4 * k })?.tile, '3p', `第 ${k + 1} 輪`);
});

test('每張截圖都看牌桌：「碰」的大字、放大圈、按鈕蓋住的副露與牌河，不能當成沒有', () => {
  // 沙盒 cmp1-1 第 2 局實際讀到的
  const rivers = ['N C C 8s 8p', 'S N C 1m', 'N 9s 1m 1m 8s', 'S 9s 3m C 7s'], melds = ['9p 9p 9p|2p 4p 3p', '', 'E E E|W W W|P P P', '6p 5p 7p|F F F'], hand = '2m 2m 3m 7m 9m 3p 4p 1s 5s 7s';
  const brain = createBrain({ watch: true }), m = memoryOf({ wall: 37, rivers: rivers.map(tiles), melds: melds.map(groups), own: { read: groups(melds[0]), known: [] } });
  const look = (/** @type {any} */ o) => { brain.watch(view({ hand, ...o }, m), m); return brain.advisor.tracker.observation().seats.map((s) => [s.discards.filter((d) => !d.claimed).map((d) => LABELS[kindOf(d.tile)]).join(' '), s.melds.length]); };
  const all = rivers.map((r, i) => [r, groups(melds[i]).length]);
  assert.deepEqual(look({ rivers, melds }), all);
  assert.deepEqual(look({ rivers: [...rivers.slice(0, 3), ''], melds }), all, '「碰」蓋住上家的整排牌河');
  assert.deepEqual(look({ rivers: ['', ...rivers.slice(1, 3), '? ? 3m C 7s'], melds: [melds[0], '', melds[2], '6p 5p 7p'] }), all, '按鈕列蓋住自己的牌河，放大圈蓋住上家的一組副露');
  assert.deepEqual(look({ rivers: rivers.map((r) => r.split(' ').slice(0, 2).join(' ')), melds: melds.map((g) => g.split('|')[0]) }), all, '四家都蓋住一部分：不能當成換局');
  // 真的被拿走只會少最後一張：照畫面，才知道是誰拿走的
  const taken = look({ rivers: [...rivers.slice(0, 3), 'S 9s 3m C'], melds: [melds[0], '7s 7s 7s', ...melds.slice(2)] });
  assert.deepEqual([taken[3], taken[1]], [['S 9s 3m C', 2], ['S N C 1m', 1]]);
  assert.equal(brain.advisor.tracker.observation().seats[1].melds[0].fromSeat, 3);
});

test('同一局裡莊家沒變、連莊的數字這次看不清楚：留著記得的；換了莊家或換局才忘掉', () => {
  const m = memoryOf(), dealer = (/** @type {number} */ seat, /** @type {number|null} */ streak) => { observe(m, { ...table({}), dealer: seen({ seat, streak }) }, 0); return m.dealer?.streak; };
  assert.equal(dealer(1, 2), 2);
  assert.equal(dealer(1, null), 2, '看不清楚不是沒有連莊');
  assert.equal(dealer(1, 3), 3);
  assert.equal(dealer(2, null), null, '換人做莊：不知道連幾');
});
