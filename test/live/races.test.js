// @ts-check
/** 時序：畫面有動畫、會讀錯或讀不到、鈕會晚一點才跳出來。每一條都是錄影或實戰看過、會按錯或漏按的順序。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBrain, toScreen } from '../../src/live/taiwan/brain.js';
import { createController } from '../../src/live/controller.js';
import { MISSING, seen } from '../../src/live/table-state.js';
import { X, fakeTable, lit, readyMemory, runFor, table, tiles } from './helpers.js';

/** @typedef {import('../../src/live/table-state.js').TableState} TableState */
/** @param {Partial<import('../../src/live/decide.js').Brain>} [o] */
const brainOf = (o) => /** @type {import('../../src/live/decide.js').Brain} */ ({ turn: () => null, claim: () => ({ type: 'pass', reason: '測試' }), ...o });
const HAND = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 7s 8s E E', RIVERS = ['1m 9m', 'W N', 'S 1s', 'P F'];
/** 聽 6 條 9 條 */
const TENPAI = tiles(HAND);
const EMPTY = ['', '', '', ''];
/** @param {TableState['screen']} screen @param {string} [buttons] @returns {TableState} */
const off = (screen, buttons = '') => ({ at: 0, screen, buttons: lit(buttons), prompt: MISSING });
/** @param {(at:number) => TableState} look @param {{brain?:any, onClick?:(x:number, at:number) => void, enabled?:boolean, timing?:Partial<import('../../src/live/table-state.js').Timing>, options?:import('../../src/live/controller.js').Options}} [o] */
function play(look, { brain = brainOf(), onClick, enabled, timing, options } = {}) {
  const fake = fakeTable({ look, onClick, enabled });
  Object.assign(fake.adapter.defaults.timing, timing);
  const c = createController({ adapter: fake.adapter, io: fake.io, brain, options });
  return { fake, c, m: c.memory, xs: () => fake.clicks.map((k) => k.x), run: (/** @type {number} */ ms) => runFor(c, fake, ms) };
}

test('換到看不到剩餘張數的新桌：上一局的報聽不能留到新的一局（實戰：連打七張摸到的牌）', async () => {
  // 上一局報聽，摸打到牌河有東西；換桌的空牌桌一閃就過去，新桌整局都看不到剩餘張數
  let now = table({ hand: HAND, wall: 30, rivers: RIVERS });
  const { c, m, run } = play(() => now);
  Object.assign(m, { ready: { tiles: TENPAI, melds: 0 }, wall: 30, rivers: RIVERS.map(tiles) });
  await run(600);
  assert.ok(m.ready);
  now = table({ hand: '1m 4m 7m 1p 4p 7p 1s 4s 7s E S W N P F C', wall: null, rivers: EMPTY });
  await run(1500);
  assert.equal(m.ready, null, `還以為在聽牌：${c.phase}`);
  assert.equal(m.hand, 2);
});

test('牌河被蓋住一下（一張截圖讀到空的）：不是換局', async () => {
  let blank = false;
  const { m, run, fake } = play(() => table({ hand: HAND, wall: null, rivers: blank && fake.now % 1000 < 400 ? EMPTY : RIVERS }));
  Object.assign(m, { ready: { tiles: TENPAI, melds: 0 }, rivers: RIVERS.map(tiles) });
  await run(600);
  blank = true;
  await run(3000);
  assert.ok(m.ready);
});

test('進到結算、大廳：這一局的記憶清掉，下一桌不會沿用', async () => {
  let now = table({ hand: HAND, wall: 12, rivers: RIVERS });
  const { m, run } = play(() => now);
  Object.assign(m, { ready: { tiles: TENPAI, melds: 0 }, coins: 1000 });
  await run(600);
  now = off('matchEnd');
  await run(600);
  assert.deepEqual([m.ready, m.tiles, m.wall, m.coins], [null, null, null, 1000], '寄幣要留著');
  assert.equal(m.hand, 2, '只算一次換局');
});

test('彈窗蓋在牌桌上：不是換局，報聽還在', async () => {
  let now = table({ hand: HAND, wall: 12, rivers: RIVERS });
  const { m, run } = play(() => now);
  Object.assign(m, { ready: { tiles: TENPAI, melds: 0 } });
  await run(600);
  now = off('popup');
  await run(2000);
  assert.ok(m.ready);
});

test('摸到能胡的牌，胡鈕晚一點才跳出來：改按胡，不再把牌打掉', async () => {
  // 摸到 9 條認成 8 條（看不出能胡）；第一下打牌沒生效，700 毫秒後「自摸」亮了
  const { fake, xs, run } = play((at) => table({ hand: HAND, drawn: '8s', wall: 40, ...(at >= 1700 ? { prompt: 'turn', buttons: 'win~' } : {}) }), { brain: brainOf({ turn: () => ({ type: 'discard', tile: '8s', ready: false, fromDrawn: true }) }) });
  await run(2500);
  assert.deepEqual(xs().slice(0, 3), [2000, 2000, X.win]);
  assert.ok(!fake.clicks.some((k) => k.at > 1700 && k.x === 2000), '胡鈕亮著還打牌');
});

test('按胡之後鈕暗掉、牌還沒攤開：不能以為又輪到自己，把胡的那張打掉', async () => {
  let won = Infinity;
  const { xs, run } = play((at) => (at >= won + 2000 ? off('unknown') : table({ hand: HAND, drawn: '9s', wall: 40, ...(at < won ? { prompt: 'turn', buttons: 'win' } : {}) })), { onClick: (x, at) => { if (x === X.win) won = at + 100; }, brain: brainOf({ turn: () => ({ type: 'discard', tile: '9s', ready: false, fromDrawn: true }) }) });
  await run(4000);
  assert.deepEqual(xs(), [X.win]);
});

test('吃被碰走，那家接著打出能胡的牌（剩餘張數沒變）：馬上按胡，不再重按吃', async () => {
  let gone = Infinity;
  const { xs, fake, run } = play((at) => table({ prompt: 'claim', wall: 40, buttons: at >= gone ? 'win pass' : 'chow pass' }), { onClick: (x, at) => { if (x === X.chow) gone = Math.min(gone, at + 300); }, brain: brainOf({ claim: () => ({ type: 'chow', tiles: ['7s', '8s', '9s'], claimed: '9s', choice: { index: 0, of: 1 } }) }) });
  fake.advance(0);
  await run(300);
  await run(700);
  assert.equal(xs()[1], X.win);
  assert.ok(fake.clicks[1].at - gone < 400);
});

test('剩餘張數讀不到：吃沒吃到、又輪到自己（手牌一張沒少），馬上放掉去打牌', async () => {
  let gone = Infinity;
  const { xs, fake, run } = play((at) => (at >= gone + 500 ? table({ hand: HAND, drawn: 'C', wall: null }) : at >= gone ? table({ hand: HAND, wall: null }) : table({ prompt: 'claim', buttons: 'chow pass', wall: null, hand: HAND })), {
    onClick: (x, at) => { if (x === X.chow) gone = at + 200; }, brain: brainOf({ claim: () => ({ type: 'chow', tiles: ['7s', '8s', '9s'], claimed: '9s', choice: { index: 0, of: 1 } }), turn: () => ({ type: 'discard', tile: 'C', ready: false, fromDrawn: true }) }),
  });
  await run(3000);
  assert.deepEqual(xs().slice(0, 3), [X.chow, 2000, 2000]);
  assert.ok(fake.clicks[1].at - gone < 1200, `等了 ${fake.clicks[1].at - gone} 毫秒`);
});

test('自己摸到第四張、按鈕用等吃碰的排法（只有槓亮）：要看手牌，按槓不是按不要', async () => {
  let mine = false;
  const hand = HAND.replace('7s 8s', '1p 1p');
  const { m, xs, run } = play(() => (mine ? table({ hand, drawn: '1p', wall: 42, prompt: 'claim', buttons: 'kong pass' }) : table({ hand, wall: 43 })), { brain: brainOf({ turn: (v, _, banned) => (banned.has('concealedKong') ? null : { type: 'concealedKong', tile: '1p' }) }) });
  await run(600);
  assert.ok(m.tiles);
  mine = true;
  await run(600);
  assert.deepEqual(xs(), [X.kong]);
});

test('只顯示建議：聽牌提示面板開著也要給打牌建議，不能一直想關面板', async () => {
  const { fake, run } = play(() => table({ hand: HAND, drawn: 'C', wall: 40, prompt: 'turn', buttons: 'ready close' }), { enabled: false, brain: brainOf({ turn: () => ({ type: 'discard', tile: 'C', ready: true, fromDrawn: true }) }) });
  await run(1000);
  assert.equal(fake.shown.length, 1);
  assert.match(fake.shown[0], /紅?中/);
});

test('中途改成不點：正在等結果的動作不再重按，報聽也不接著打牌', async () => {
  for (const buttons of ['', 'ready']) {
    const { fake, xs, m, run } = play(() => table({ hand: HAND, drawn: 'C', wall: 40, prompt: buttons ? 'turn' : 'none', buttons }), { brain: brainOf({ turn: () => ({ type: 'discard', tile: 'C', ready: buttons !== '', fromDrawn: true }) }) });
    await run(400);
    const before = xs().length;
    assert.ok(before > 0);
    fake.io.enabled = () => false;
    await run(4000);
    assert.equal(xs().length, before);
    assert.equal(m.pending, null);
  }
});

test('點兩下之間改成不點：第二下不點，牌不會打出去', async () => {
  const { fake, xs, m, run } = play(() => table({ hand: HAND, drawn: 'C', wall: 40 }), { brain: brainOf({ turn: () => ({ type: 'discard', tile: 'C', ready: false, fromDrawn: true }) }) });
  const click = fake.io.click;
  fake.io.click = async (x, y) => { await click(x, y); fake.io.enabled = () => false; };
  await run(2000);
  assert.deepEqual([xs(), m.pending], [[2000], null]);
});

test('畫面凍住：同一個畫面試三輪就不再按，不會一直盲點', async () => {
  const { fake, xs, run } = play(() => table({ hand: HAND, drawn: 'C', wall: 40 }), { brain: brainOf({ turn: () => ({ type: 'discard', tile: 'C', ready: false, fromDrawn: true }) }) });
  await run(60000);
  assert.equal(xs().length, 3 * 3 * 2);
  assert.equal(fake.log.filter((e) => e.t === 'note').length, 1);
});

test('關不掉的彈窗：按五次就放慢，並記一筆', async () => {
  const { fake, xs, run } = play(() => off('popup', 'close'));
  await run(60000);
  assert.ok(xs().length >= 5 && xs().length <= 8, `${xs().length} 次`);
  assert.equal(fake.log.filter((e) => e.t === 'note').length, 1);
});

test('要求停止時截圖一直失敗（視窗關了）：也停得下來', async () => {
  const { fake, c } = play(() => table({ hand: HAND, wall: 40 }));
  let stop = false, tries = 0;
  fake.io.capture = async () => { if (++tries === 5) stop = true; throw new Error('找不到視窗'); };
  await c.run(() => stop);
  assert.ok(tries < 10);
});

test('要求停止之後不再進桌', async () => {
  let pressed = 0;
  const { c } = play(() => off('pick', 'pickTable'), { onClick: () => { pressed++; } });
  let n = 0;
  await c.run(() => ++n > 1);
  assert.equal(pressed, 0);
});

test('紀錄寫不進去（磁碟滿了）：主控不會因此結束', async () => {
  const { fake, c } = play(() => table({ hand: HAND, drawn: 'C', wall: 40 }), { brain: brainOf({ turn: () => { throw new Error('測試'); } }) });
  fake.io.record = () => { throw new Error('ENOSPC'); };
  let n = 0;
  await c.run(() => { if (++n < 20) return false; c.memory.pending = null; fake.io.capture = async () => { throw new Error('結束'); }; return true; });
  assert.ok(n >= 20);
});

test('G12 擋下點擊時要記一筆，看得出是付費鈕擋的', async () => {
  const { fake, run } = play(() => off('popup', 'close'));
  fake.adapter.locate = () => [{ x: X.buy, y: 50 }];
  fake.adapter.read = async () => ({ ...off('popup', 'close buy') });
  await run(1500);
  assert.equal(fake.clicks.length, 0);
  assert.ok(fake.log.some((e) => e.t === 'blocked' && e.policy === 'G12'));
});

test('報聽後摸什麼打什麼：每一張都確認，不改聽牌手', async () => {
  let drawn = 'C', wall = 40;
  const { m, xs, run } = play(() => table({ hand: '', drawn, wall, prompt: 'none' }), { onClick: () => { drawn = ''; } });
  Object.assign(m, readyMemory(HAND));
  await run(1500);
  drawn = 'F';
  wall = 36;
  await run(1500);
  assert.ok(xs().every((x) => x === 2000) && xs().length >= 2, xs().join());
  assert.deepEqual(m.ready?.tiles, TENPAI);
});

const discardOf = (/** @type {string} */ tile, ready = false) => ({ type: 'discard', tile, ready, fromDrawn: true });

test('只有槓亮、摸牌還沒看清楚：等一下，不能當成別人打的按「不要」', async () => {
  let at = Infinity;
  const hand = HAND.replace('7s 8s', '1p 1p');
  const { fake, xs, run } = play((now) => (now < at ? table({ hand, wall: 43 }) : table({ hand, ...(now >= at + 500 ? { drawn: '1p' } : {}), wall: 42, prompt: 'claim', buttons: 'kong pass' })), { brain: brainOf({ turn: (/** @type {any} */ v, /** @type {any} */ _, /** @type {any} */ banned) => (banned.has('concealedKong') ? null : { type: 'concealedKong', tile: '1p' }) }) });
  await run(600);
  at = fake.now;
  await run(1200);
  assert.deepEqual(xs(), [X.kong]);
});

test('看不出聽鈕按下去了沒的排法：按過一次，重新決定時不能再按（會變成取消聽）', async () => {
  // 按聽之後暗槓的鈕晚一點才亮 → 重新決定，電腦還是要報聽
  let heard = Infinity, out = Infinity;
  const { m, xs, run } = play((at) => (at >= out ? table({ hand: HAND, wall: 40 }) : table({ hand: HAND, drawn: 'C', wall: 40, prompt: 'turn', buttons: at >= heard ? 'ready kong pass' : 'ready pass' })), {
    onClick: (x, at) => { if (x === X.ready) heard = Math.min(heard, at + 100); if (x === 2000) out = Math.min(out, at + 500); }, brain: brainOf({ turn: () => discardOf('C', true) }),
  });
  await run(3000);
  assert.deepEqual(xs(), [X.ready, 2000, 2000]);
  assert.deepEqual([m.ready, m.doubt?.tiles], [null, TENPAI], '等自己的「聽」標記');
  assert.equal(m.heard, false);
});

test('打牌沒反應、手牌又變暗讀不全：再按的位置用按的時候的手牌找', async () => {
  let clicked = false;
  const { xs, run } = play(() => table({ hand: clicked ? '7s 8s E E' : HAND, drawn: 'C', wall: 40 }), { onClick: () => { clicked = true; }, brain: brainOf({ turn: () => ({ type: 'discard', tile: '7s', ready: false, fromDrawn: false }) }) });
  await run(1500);
  assert.deepEqual(xs(), [3120, 3120, 3120, 3120], '7 條在第 13 張，不是第 1 張');
});

test('碰了之後畫面被彈窗蓋住：不知道有沒有碰到，舊的手牌不能再用', async () => {
  const hand = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 7s 8s C C', rest = hand.replace(' C C', '').replace('1m ', '');
  /** @type {TableState} */
  let now = table({ hand, wall: 50 });
  let clicked = false;
  const { m, run } = play(() => (clicked && now.screen === 'table' && now.prompt?.value === 'claim' ? off('popup') : now), { onClick: () => { clicked = true; }, brain: brainOf({ claim: () => ({ type: 'pong', tile: 'C' }) }) });
  await run(600);
  assert.equal(m.tiles?.length, 16);
  now = table({ prompt: 'claim', buttons: 'pong pass', wall: 50 });
  await run(1500);
  assert.deepEqual([m.pending, m.tiles], [null, null]);
  // 彈窗關掉時已經被代打掉一張、又輪到自己
  now = table({ hand: rest, drawn: 'W', wall: 46 });
  await run(300);
  assert.deepEqual(m.turn, { tiles: tiles(rest), drawn: 'W' });
});

test('「取消代打」一直按不掉（讀錯、沒反應）：按五次就先照常打牌', async () => {
  const { fake, xs, run } = play(() => table({ hand: HAND, drawn: 'C', wall: 40, buttons: 'cancelAuto' }), { brain: brainOf({ turn: () => discardOf('C') }) });
  await run(6000);
  assert.deepEqual(xs().slice(0, 7), [...Array(5).fill(X.cancelAuto), 2000, 2000]);
  assert.equal(fake.log.filter((e) => e.t === 'note').length, 1);
});

test('只顯示建議：等別人時「取消代打」一直亮著，只建議一次', async () => {
  const { fake, run } = play(() => table({ hand: HAND, wall: 40, buttons: 'cancelAuto' }), { enabled: false });
  await run(5000);
  assert.equal(fake.log.filter((e) => e.t === 'decision').length, 1);
});

test('每場打完都按「再玩一局」：打了很多場也不會被當成按了沒反應', async () => {
  let end = false;
  const { fake, m, xs, run } = play(() => (end ? off('matchEnd', 'again') : table({ hand: HAND, wall: 40 })));
  m.stakes = { base: 100, perTai: 50 };
  for (let i = 0; i < 8; i++) { end = false; await run(4000); end = true; await run(600); }
  assert.equal(xs().length, 8);
  assert.equal(fake.log.filter((e) => e.t === 'note').length, 0);
});

test('按了吃、別家還在想要不要碰：鈕變暗就是按到了，一直等，不能重按、更不能按「不要」（實戰：自己把吃取消掉）', async () => {
  const hand = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 7s 8s E E', rest = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p E';
  const claim = () => ({ type: 'chow', tiles: ['7s', '8s', '9s'], claimed: '9s', choice: { index: 0, of: 1 } });
  let at = Infinity;
  const { m, xs, run } = play((now) => (now >= at + 7000 ? table({ hand: rest, drawn: 'E', wall: 40 }) : table({ prompt: 'claim', wall: 40, buttons: now >= at + 200 ? 'chow! pass' : 'chow pass' })), { onClick: (x, now) => { if (x === X.chow) at = Math.min(at, now); }, brain: brainOf({ claim }) });
  m.tiles = tiles(hand);
  await run(6500);
  assert.deepEqual(xs(), [X.chow]);
  await run(1500);
  assert.equal(m.claim?.kind, 'chow', '等到了：吃成功');
});

test('使用者自己按了吃碰、在等別家：程式不能按「不要」把它取消', async () => {
  const { xs, run } = play(() => table({ prompt: 'claim', wall: 40, buttons: 'pong! pass' }));
  await run(9000);
  assert.deepEqual(xs(), []);
});

test('按了碰、別家胡走了（鈕變暗之後整排不見、沒有拿到牌）：放掉，不卡住', async () => {
  let at = Infinity;
  const hand = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 7s 8s E E';
  const { m, run } = play((now) => (now >= at + 3000 ? table({ hand, wall: 39 }) : table({ prompt: 'claim', wall: 40, buttons: now >= at + 200 ? 'pong! pass' : 'pong pass' })), { onClick: (x, now) => { if (x === X.pong) at = Math.min(at, now); }, brain: brainOf({ claim: () => ({ type: 'pong', tile: 'E' }) }) });
  m.tiles = tiles(hand);
  await run(4500);
  assert.deepEqual([m.pending, m.claim, m.tiles?.length], [null, null, 16]);
});

test('報聽後按了胡、別家也在想：鈕變暗時不能按「不要」把胡取消', async () => {
  let at = Infinity;
  const { m, xs, run } = play((now) => table({ prompt: 'claim', wall: 40, buttons: now >= at + 200 ? 'win! pass' : 'win pass' }), { onClick: (x, now) => { if (x === X.win) at = Math.min(at, now); } });
  Object.assign(m, { ready: { tiles: TENPAI, melds: 0 } });
  await run(15000);
  assert.deepEqual(xs(), [X.win]);
});

test('按了碰、按鈕列閃一下不見才變暗：還是同一次詢問，要記得按過了', async () => {
  let at = Infinity;
  const hand = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 7s 8s E E', rest = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 7s';
  const { fake, m, xs, run } = play((now) => (now >= at + 6000 ? table({ hand: rest, drawn: '8s', wall: 40 }) : now >= at + 100 && now < at + 300 ? table({ hand, wall: 40 }) : table({ prompt: 'claim', wall: 40, buttons: now >= at + 300 ? 'pong! pass' : 'pong pass' })), { onClick: (x, now) => { if (x === X.pong) at = Math.min(at, now); }, brain: brainOf({ claim: () => ({ type: 'pong', tile: 'E' }) }) });
  m.tiles = tiles(hand);
  await run(5500);
  assert.deepEqual([xs(), m.pending?.intent.type, fake.log.filter((e) => e.t === 'confirm').length], [[X.pong], 'pong', 0]);
  await run(1200);
  assert.equal(m.claim?.kind, 'pong');
});

for (const [type, tile, before, after] of /** @type {const} */ ([
  ['concealedKong', '2s', '2m 3m 4m 1p 1p 1p 5p 7p 1s 2s 2s 2s 2s 3s 3s 6s', '2m 3m 4m 1p 1p 1p 5p 7p 1s 3s 3s 6s 7s'],
  ['addedKong', '2s', '2m 3m 4m 1p 1p 1p 5p 7p 1s 2s 3s 3s 6s', '2m 3m 4m 1p 1p 1p 5p 7p 1s 3s 3s 6s 7s'],
])) test(`${type === 'addedKong' ? '加槓' : '暗槓'}成功、剩餘張數讀不到、補牌後聽鈕馬上亮：看手牌就知道槓成了`, async () => {
  let kong = Infinity;
  const { m, fake, run } = play((now) => (now > kong + 500 ? table({ hand: after, drawn: '5s', buttons: 'ready pass', prompt: 'turn' }) : table({ hand: before, drawn: '7s', buttons: 'kong pass', prompt: 'turn' })), {
    onClick: (x, at) => { if (x === X.kong) kong = Math.min(kong, at); }, brain: brainOf({ turn: (/** @type {any} */ v) => (v.hand?.includes('2s') ? { type, tile } : null) }),
  });
  m.tiles = tiles(before);
  if (type === 'addedKong') m.own.known = [['2s', '2s', '2s']];
  await run(1500);
  assert.deepEqual(fake.log.filter((e) => e.t === 'confirm').map((e) => e.ok), [true]);
  assert.deepEqual(m.tiles, tiles(after));
});

test('上一局報聽、換局時沒看到畫面、新桌又讀不到剩餘張數：先看牌河，不能當成還在聽牌亂按', async () => {
  const hand = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 7s 8s C C';
  const { m, xs, run } = play(() => table({ hand, buttons: 'pong pass', prompt: 'claim', last: [1, 'C'], rivers: ['', 'C', '', ''] }), { brain: brainOf({ claim: () => ({ type: 'pong', tile: 'C' }) }) });
  Object.assign(m, { ready: { tiles: TENPAI, melds: 0 }, rivers: [tiles('W S N 9p'), tiles('1p 2p E'), tiles('9m 9m 1s'), tiles('E W 2s')] });
  await run(900);
  assert.equal(m.ready, null);
  assert.deepEqual(xs().slice(0, 1), [X.pong]);
});

test('報聽後摸到能胡的牌、胡鈕慢一點才亮：等鈕，不能把它打掉（模擬對打找到的）', async () => {
  const { m, xs, run } = play((at) => table({ hand: TENPAI.join(' '), drawn: at >= 300 ? '9s' : '', wall: 40, prompt: at >= 300 ? 'turn' : 'none', buttons: at >= 1500 ? 'win pass' : '' }));
  Object.assign(m, { ready: { tiles: TENPAI, melds: 0 } });
  await run(2500);
  assert.equal(xs()[0], X.win);
  assert.ok(!xs().includes(2000));
});

test('報聽後看起來能胡、胡鈕卻一直沒亮（摸牌認錯了）：等三秒就照打，不會超時', async () => {
  const { fake, m, xs, run } = play(() => table({ hand: TENPAI.join(' '), drawn: '9s', wall: 40 }));
  Object.assign(m, { ready: { tiles: TENPAI, melds: 0 } });
  await run(2900);
  assert.deepEqual(xs(), []);
  await run(700);
  assert.equal(xs()[0], 2000);
  assert.ok(fake.clicks[0].at < 4600);
});

test('沒報聽、摸到湊成胡的牌：胡鈕晚亮時先等；鈕認得不太確定時，手牌能證明就按', async () => {
  const late = play((at) => table({ hand: TENPAI.join(' '), drawn: '9s', wall: 40, prompt: 'turn', buttons: at >= 900 ? 'win pass' : '' }), { brain: brainOf({ turn: () => discardOf('9s') }) });
  await late.run(1500);
  assert.equal(late.xs()[0], X.win);
  assert.ok(!late.xs().includes(2000));
  const loose = play(() => table({ hand: TENPAI.join(' '), drawn: '9s', wall: 40, prompt: 'turn', buttons: 'win? pass' }), { brain: brainOf({ turn: () => discardOf('9s') }) });
  await loose.run(600);
  assert.equal(loose.xs()[0], X.win);
});

test('打出去之後很快又輪到自己、新摸的牌還看不清楚：不能當成上次沒按到又按一次', async () => {
  let at = Infinity;
  const { m, xs, run } = play((now) => (now < at ? table({ hand: TENPAI.join(' '), drawn: 'C' }) : table({ hand: TENPAI.join(' '), drawn: now < at + 1600 ? '?' : 'P' })), { onClick: (_, now) => { at = Math.min(at, now + 200); } });
  Object.assign(m, { ready: { tiles: TENPAI, melds: 0 } });
  await run(1700);
  const first = xs().length;
  assert.ok(first <= 2, `按了 ${first} 次`);
  await run(200);
  assert.equal(xs().length, first, '新摸的牌還沒看清楚，不按');
});

// ---- 等結果時被切成代打（G15、C4） ----

const cancels = (/** @type {ReturnType<typeof play>} */ g) => g.fake.clicks.filter((k) => k.x === X.cancelAuto).map((k) => k.at);
/** @param {string} tile @returns {import('../../src/live/table-state.js').Intent} */
const drawnOut = (tile) => ({ type: 'discard', tile, ready: false, fromDrawn: true });
const PONG_E = { type: /** @type {const} */ ('pong'), tile: 'E' };

test('打牌還沒看到結果就跳出「取消代打」、牌還在手上：先按掉，不照舊重按；按掉之後重新決定', async () => {
  let shown = Infinity, gone = Infinity, asked = 0;
  const g = play((at) => table({ hand: HAND, drawn: 'C', wall: 40, buttons: at >= shown && at < gone ? 'cancelAuto' : '' }), {
    onClick: (x, at) => { if (x === X.cancelAuto) gone = Math.min(gone, at + 200); else shown = Math.min(shown, at + 200); },
    brain: brainOf({ turn: () => (asked++ ? { type: 'discard', tile: '1m', ready: false, fromDrawn: false } : drawnOut('C')) }),
  });
  await g.run(4000);
  assert.deepEqual(g.xs().slice(0, 4), [2000, 2000, X.cancelAuto, 3000], '不能再按一次紅中，要重新想過');
  assert.ok(cancels(g)[0] - shown < 500, `等了 ${cancels(g)[0] - shown} 毫秒才按`);
});

test('按了碰、還沒看到結果就跳出「取消代打」：馬上按掉，不等滿八秒', async () => {
  let shown = Infinity, gone = Infinity;
  const g = play((at) => (at < shown ? table({ prompt: 'claim', buttons: 'pong pass', wall: 40 }) : table({ hand: HAND, wall: 40, buttons: at < gone ? 'cancelAuto' : '' })), {
    onClick: (x, at) => { if (x === X.cancelAuto) gone = Math.min(gone, at + 200); else shown = Math.min(shown, at + 200); }, brain: brainOf({ claim: () => PONG_E }),
  });
  g.m.tiles = TENPAI;
  await g.run(4000);
  assert.deepEqual(g.xs(), [X.pong, X.cancelAuto]);
  assert.ok(cancels(g)[0] - shown < 500, `等了 ${cancels(g)[0] - shown} 毫秒才按`);
});

test('等結果時被切成代打、牌其實已經打出去（代打打的是別張）：結果照記，再按掉「取消代打」', async () => {
  // 剛跳出來時手牌被蓋住讀不到，按掉之後才看得到少了哪張
  const after = HAND.replace('1m ', '') + ' C';
  for (const hidden of [false, true]) {
    let out = Infinity, gone = Infinity;
    const g = play((at) => (at < out ? table({ hand: HAND, drawn: 'C', wall: 40 }) : at < gone ? { ...table({ hand: after, wall: 40, buttons: 'cancelAuto' }), ...(hidden ? { hand: MISSING, drawn: MISSING } : {}) } : table({ hand: after, wall: 40 })), {
      onClick: (x, at) => { if (x === X.cancelAuto) gone = Math.min(gone, at + 200); else out = Math.min(out, at + 200); }, brain: brainOf({ turn: () => drawnOut('C') }),
    });
    await g.run(4000);
    assert.deepEqual(g.xs(), [2000, 2000, X.cancelAuto], hidden ? '看不到手牌' : '看得到手牌');
    assert.deepEqual(g.fake.log.filter((e) => e.t === 'confirm').map((e) => e.ok), [true]);
    assert.deepEqual(new Set(g.m.tiles), new Set(tiles(after)));
    assert.ok(cancels(g)[0] - out < 500);
  }
});

test('按了聽、還沒打牌就跳出「取消代打」：先按掉，不接著打牌', async () => {
  let shown = Infinity, gone = Infinity;
  const g = play((at) => table({ hand: HAND, drawn: 'C', wall: 40, prompt: 'turn', buttons: `ready pass${at >= shown && at < gone ? ' cancelAuto' : ''}` }), {
    onClick: (x, at) => { if (x === X.cancelAuto) gone = Math.min(gone, at + 200); if (x === X.ready) shown = Math.min(shown, at + 100); }, brain: brainOf({ turn: () => ({ ...drawnOut('C'), ready: true }) }),
  });
  await g.run(2500);
  assert.deepEqual(g.xs().slice(0, 4), [X.ready, X.cancelAuto, 2000, 2000]);
});

test('按了「不要」、還在問就跳出「取消代打」：不是另一個問題，不能記成按成功；按掉之後再按「不要」', async () => {
  let shown = Infinity, gone = Infinity, out = Infinity;
  const g = play((at) => (at >= out ? table({ hand: HAND, wall: 40 }) : table({ prompt: 'claim', wall: 40, buttons: `pong pass${at >= shown && at < gone ? ' cancelAuto' : ''}` })), {
    onClick: (x, at) => { if (x === X.cancelAuto) gone = Math.min(gone, at + 200); else if (shown === Infinity) shown = at + 100; else out = at + 100; },
  });
  g.m.tiles = TENPAI;
  await g.run(3000);
  assert.deepEqual(g.xs(), [X.pass, X.cancelAuto, X.pass]);
  assert.deepEqual(g.fake.log.filter((e) => e.t === 'confirm').map((e) => e.ok), [false, true]);
});

// ---- 看不清楚的等待都有上限（F3） ----

test('胡鈕亮著、手牌一直讀不全：顏色是自摸專用的，等三秒就按胡，不會等到被代打', async () => {
  const g = play(() => table({ hand: '9p 2s 4s E ?', drawn: '3s', wall: 40, prompt: 'turn', buttons: 'win^ pass' }));
  await g.run(2800);
  assert.deepEqual(g.xs(), [], '先等看清楚');
  await g.run(1000);
  assert.equal(g.xs()[0], X.win);
});

test('胡鈕亮著、手牌一直讀不全、顏色不是自摸的：等三秒就打摸到的那張，不會等到被代打', async () => {
  const g = play(() => table({ hand: '9p 2s 4s E ?', drawn: '3s', wall: 40, prompt: 'turn', buttons: 'win pass' }));
  await g.run(2800);
  assert.deepEqual(g.xs(), []);
  await g.run(1000);
  assert.deepEqual(g.xs().slice(0, 2), [2000, 2000]);
});

test('輪到自己、一直看不到摸到的牌：三秒後打最右邊那格（不知道是哪張）', async () => {
  let out = Infinity;
  const g = play((at) => table({ hand: HAND, wall: 40, ...(at < out ? { prompt: 'turn', buttons: 'ready pass' } : {}) }), { onClick: (x, at) => { out = Math.min(out, at + 500); } });
  await g.run(2800);
  assert.deepEqual(g.xs(), []);
  await g.run(3000);
  assert.deepEqual(g.xs(), [2000, 2000]);
  assert.deepEqual(g.fake.log.filter((e) => e.t === 'confirm').map((e) => e.ok), [true]);
  assert.deepEqual(g.m.tiles, TENPAI);
});

test('打了看不清楚的那張、沒反應，接著看清楚是能胡的牌：沒打出去，重新決定，不能記成打成功', async () => {
  let clicked = Infinity;
  const g = play((at) => table({ hand: HAND, wall: 40, prompt: 'turn', ...(at < clicked + 400 ? { drawn: '?', buttons: 'pass' } : { drawn: '9s', buttons: 'win pass' }) }), { onClick: (x, at) => { clicked = Math.min(clicked, at); } });
  await g.run(4500);
  assert.deepEqual(g.xs().slice(0, 3), [2000, 2000, X.win]);
  assert.ok(!g.fake.log.some((e) => e.t === 'confirm' && e.ok));
});

test('報聽後輪到自己、一直看不到摸到的牌：六秒後打最右邊那格；不是輪到自己就一直等', async () => {
  const mine = play(() => table({ hand: '', wall: 40, prompt: 'turn', buttons: 'pass' })), others = play(() => table({ hand: '', wall: 40, buttons: 'kong?' }));
  Object.assign(mine.m, readyMemory(HAND));
  Object.assign(others.m, readyMemory('2m 3m 1p 2p 3p 4p 5p 6p 7p 8p 9p 7s 7s 7s E E'));
  await mine.run(5500);
  assert.deepEqual(mine.xs(), []);
  await mine.run(1200);
  assert.deepEqual(mine.xs(), [2000, 2000]);
  await others.run(15000);
  assert.deepEqual(others.xs(), []);
});

// ---- 看不出聽鈕按成了沒（G7、C2） ----

/** 按聽、打掉 C 之後，畫面由測試換；聽鈕看不出有沒有按下去 @param {{claim?:any, turn?:any}} [o] */
function declared({ claim = PONG_E, turn = () => ({ type: 'discard', tile: '1m', ready: false, fromDrawn: false }) } = {}) {
  let out = Infinity, /** @type {any} */ now = null, first = true;
  const g = play((at) => now ?? (at >= out ? table({ hand: HAND, wall: 40, badges: [0, 0, 0, 0] }) : table({ hand: HAND, drawn: 'C', wall: 41, prompt: 'turn', buttons: 'ready pass' })), {
    onClick: (x, at) => { if (x === 2000) out = Math.min(out, at + 200); }, brain: brainOf({ claim: () => claim, turn: (/** @type {any[]} */ ...a) => { if (first) { first = false; return { ...drawnOut('C'), ready: true }; } return turn(...a); } }),
  });
  return { ...g, /** 換畫面再看 ms 毫秒，回這段時間按了什麼 @param {Parameters<typeof table>[0]|null} o @param {number} ms */ async show(o, ms) { now = o && table({ badges: [0, 0, 0, 0], ...o }); const n = g.xs().length; await g.run(ms); return g.xs().slice(n); } };
}

test('看不出聽鈕按成了沒、標記還沒出現：不算報聽；這段時間不吃碰、不換張', async () => {
  const g = declared();
  await g.run(1800);
  assert.deepEqual(g.xs(), [X.ready, 2000, 2000]);
  assert.equal(g.m.ready, null, '還沒看到自己頭上的「聽」');
  assert.deepEqual(await g.show({ prompt: 'claim', buttons: 'pong pass', wall: 40, last: [1, 'E'] }, 300), [X.pass], '碰下去就把聽牌拆了');
  await g.show({ hand: HAND, wall: 39 }, 900);
  assert.deepEqual(await g.show({ hand: HAND, drawn: 'P', wall: 37 }, 600), [2000, 2000], '打摸到的，不照電腦說的打一萬');
  await g.show({ hand: HAND, wall: 37 }, 12000);
  assert.equal(g.m.ready, null);
  assert.deepEqual(await g.show({ hand: HAND, drawn: 'F', wall: 33 }, 600), [3000, 3000], '一直沒看到標記：沒報成，照電腦的打');
});

test('看不出聽鈕按成了沒、之後看到自己頭上的「聽」：這時才進入報聽', async () => {
  const g = declared();
  await g.run(1800);
  assert.equal(g.m.ready, null);
  await g.show({ hand: '7s 8s E E', wall: 40, badges: [1, 0, 0, 0] }, 600);
  assert.deepEqual(g.m.ready, { tiles: TENPAI, melds: 0 });
  assert.deepEqual(await g.show({ hand: '8s E E', drawn: 'P', wall: 37, badges: [1, 0, 0, 0] }, 600), [2000, 2000]);
});

test('自己的「聽」標記只認到一次、之後被動作列蓋住看不到：不算報聽，照電腦的打', async () => {
  const told = /** @type {(string|undefined)[]} */ ([]);
  let slid = false;
  const { m, run, xs } = play((at) => {
    if (at < 2000) return table({ hand: HAND, wall: 41, badges: [0, 0, 0, 0] });
    // 動作列滑進來的那一張認錯了，滑到定位後看不到標記
    if (!slid) { slid = true; return table({ hand: HAND, drawn: 'C', wall: 40, badges: [1, 0, 0, 0] }); }
    return { ...table({ hand: HAND, drawn: 'C', wall: 40, prompt: 'turn', buttons: 'ready pass' }), ready: [MISSING, seen(false), seen(false), seen(false)] };
  }, { brain: brainOf({ turn: (view, memory) => { told.push(toScreen(view, memory).marks.badge0); return { type: 'discard', tile: '1m', ready: false, fromDrawn: false }; } }) });
  await run(5000);
  assert.equal(m.ready, null);
  assert.ok(told.length > 0 && told.every((x) => x === undefined), '電腦也不能以為自己報聽了');
  assert.notEqual(xs()[0] ?? 2000, 2000, '沒有報聽，不能只打摸到的那張');
});

test('報聽後中途重開、馬上輪到自己：看到自己的「聽」標記就只打摸到的，不去按鎖住的手牌', async () => {
  // 輪到自己時不讀自己的副露，13 張手牌對不上組數，還不能確定聽哪幾張；但標記已經看到兩次
  let out = Infinity;
  const base = { hand: '8m 9m 3p 4p 5p 5p 6p 7p 4s 4s 6s 6s 6s', wall: 30, badges: [1, 0, 0, 0], rivers: ['5m C 2p 8m 5s C 4p 2s 4s', '4p W 1p 8p 8s 1m F 8s 7p', 'S 3m E 5p 2m E 6s 7s N', 'C 9p S 1m 7s 3s 9p 3s 9s'] };
  const { xs, run } = play((at) => table(at >= out ? base : { ...base, drawn: '9m', prompt: 'turn' }), { brain: createBrain(), onClick: (x, at) => { if (x === 2000) out = Math.min(out, at + 1400); } });
  await run(3000);
  assert.deepEqual([...new Set(xs())], [2000]);
});

test('看不出聽鈕按成了沒、下一巡聽鈕又亮著：上次沒報成，可以再報', async () => {
  const g = declared({ turn: () => ({ type: 'discard', tile: '1m', ready: true, fromDrawn: false }) });
  await g.run(1800);
  await g.show({ hand: HAND, wall: 38 }, 600);
  assert.deepEqual(await g.show({ hand: HAND, drawn: 'P', wall: 37, prompt: 'turn', buttons: 'ready pass' }, 1200), [X.ready, 3000, 3000]);
});

test('看不出聽鈕按成了沒：不暗槓（手牌會變），胡鈕亮了照按胡', async () => {
  const kong = declared({ turn: (/** @type {any} */ v, /** @type {any} */ m, /** @type {any} */ banned) => (banned.has('concealedKong') ? drawnOut(v.drawn) : { type: 'concealedKong', tile: 'E' }) });
  await kong.run(1800);
  await kong.show({ hand: HAND, wall: 38 }, 600);
  assert.deepEqual(await kong.show({ hand: HAND, drawn: 'P', wall: 37, prompt: 'turn', buttons: 'kong pass' }, 600), [2000, 2000]);
  const win = declared();
  await win.run(1800);
  assert.deepEqual(await win.show({ prompt: 'claim', buttons: 'win pong pass', wall: 40, last: [1, '9s'] }, 300), [X.win]);
});

// ---- 暗槓、加槓的依據（C2） ----

test('報聽後暗槓沒按成、摸到的 6 筒連續讀成 7 筒：剩餘張數沒變，聽牌手不能改', async () => {
  const hand = '7m 8m 6p 6p 6p 1s 2s 3s 4s 5s 6s 7s 8s 9s E E';
  let at0 = Infinity;
  const g = play((at) => table({ hand, wall: 50, drawn: at >= at0 + 100 && at < at0 + 600 ? '7p' : '6p', prompt: 'turn', buttons: 'kong pass' }), { onClick: (x, at) => { if (x === X.kong) at0 = Math.min(at0, at); } });
  Object.assign(g.m, readyMemory(hand));
  await g.run(1500);
  assert.equal(g.xs()[0], X.kong);
  assert.deepEqual(g.m.ready, { tiles: tiles(hand), melds: 0 });
  assert.ok(!g.fake.log.some((e) => e.t === 'confirm' && e.ok));
});

test('報聽後暗槓、剩餘張數和手牌都讀不清楚：還沒有副露也要去看自己的副露，看到槓出來那組就算', async () => {
  let kong = Infinity;
  const { fake, c, run } = play((at) => ({ ...(at < kong + 400 ? table({ hand: '', drawn: '6p', prompt: 'turn', buttons: 'kong pass', wall: null }) : table({ hand: '', drawn: '?', wall: null, melds: ['6p back back back', '', '', ''] })), hand: MISSING }),
    { onClick: (x, at) => { if (x === X.kong) kong = Math.min(kong, at); }, brain: brainOf({ turn: (/** @type {any} */ v) => (v.drawn === '6p' ? { type: 'concealedKong', tile: '6p' } : null) }) });
  Object.assign(c.memory, readyMemory('3m 4m 6m 7m 8m 2p 3p 4p 6p 6p 6p 3s 3s 6s 7s 8s'));
  await run(4000);
  assert.deepEqual(fake.log.filter((e) => e.t === 'confirm').map((e) => [e.intent.type, e.ok]), [['concealedKong', true]]);
  assert.deepEqual(c.memory.ready, { tiles: tiles('3m 4m 6m 7m 8m 2p 3p 4p 3s 3s 6s 7s 8s'), melds: 1 });
});

test('報聽後暗槓、自己的副露很晚才讀到：先當作沒做成照樣打牌，之後看到槓出來那組再改聽牌手', async () => {
  const hand = '2p 2p 2p 4p 5p 6p 7p 7p 7p 9p 3s 4s 5s 7s 8s 9s', rest = '4p 5p 6p 7p 7p 7p 9p 3s 4s 5s 7s 8s 9s';
  let kong = Infinity;
  const g = play((at) => ({ ...(at < kong + 300 ? table({ hand: '', drawn: '2p', prompt: 'turn', buttons: 'kong pass', wall: null }) : table({ hand: '', drawn: '?', wall: null, melds: [at < kong + 2500 ? '' : '2p back back back', '', '', ''] })), hand: MISSING }),
    { onClick: (x, at) => { if (x === X.kong) kong = Math.min(kong, at); }, brain: brainOf({ turn: () => null }) });
  Object.assign(g.m, readyMemory(hand));
  await g.run(2500);
  assert.deepEqual([g.fake.log.filter((e) => e.t === 'confirm').map((e) => e.ok), g.m.ready], [[false], { tiles: tiles(hand), melds: 0 }], '還沒看到，不能亂改');
  await g.run(2500);
  assert.deepEqual([g.m.ready, g.m.own.known], [{ tiles: tiles(rest), melds: 1 }, [['2p', 'back', 'back', 'back']]]);
});

test('報聽後自己的副露認錯成四張、聽牌手裡沒有那三張：聽牌手不能改', async () => {
  const g = play(() => table({ hand: HAND, wall: null, melds: ['5p back back back', '', '', ''] }));
  Object.assign(g.m, readyMemory(HAND));
  await g.run(3000);
  assert.deepEqual(g.m.ready, { tiles: TENPAI, melds: 0 });
});

test('暗槓之後剩餘張數、手牌都讀不清楚，只看到摸牌換了：不能記成槓成；舊的手牌也不能再用', async () => {
  const hand = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 7s E E E', rest = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 7s';
  let kong = Infinity, clear = false;
  const g = play((at) => (at < kong + 300 ? table({ hand, drawn: 'E', prompt: 'turn', buttons: 'kong pass' }) : table({ hand: clear ? rest : rest.replace('2p', '?'), drawn: '9s' })), {
    onClick: (x, at) => { if (x === X.kong) kong = Math.min(kong, at); }, brain: brainOf({ turn: (/** @type {any} */ v) => (v.drawn === 'E' ? { type: 'concealedKong', tile: 'E' } : null) }),
  });
  g.m.tiles = tiles(hand);
  await g.run(2500);
  assert.deepEqual([g.m.own.known, g.m.pending, g.m.tiles], [[], null, null]);
  assert.deepEqual(g.fake.log.filter((e) => e.t === 'confirm').map((e) => e.ok), [false]);
  clear = true;
  await g.run(600);
  assert.deepEqual(g.m.own.known, [['E', 'back', 'back', 'back']], '看清楚少了四張才記');
});

// ---- 自己的副露（G9） ----

test('按了碰、手牌還在動：自己的副露讀到剛碰的那組，看一次就算，不拖慢', async () => {
  let at0 = Infinity;
  const g = play((at) => (at < at0 + 300 ? table({ prompt: 'claim', buttons: 'pong pass', wall: null }) : table({ hand: '7s ?', drawn: '?', wall: null, melds: ['E E E', '', '', ''] })), { onClick: (x, at) => { if (x === X.pong) at0 = Math.min(at0, at); }, brain: brainOf({ claim: () => PONG_E }) });
  g.m.tiles = TENPAI;
  await g.run(1200);
  const ok = g.fake.log.find((e) => e.t === 'confirm');
  assert.ok(ok?.ok && ok.at - at0 <= 800, `${ok && ok.at - at0} 毫秒`);
  assert.equal(g.m.claim?.kind, 'pong');
});

test('中途重開、自己的副露才讀到一次就輪到自己：組數跟手牌張數對得上就照看到的，不能當成不知道（槓鈕亮著會亂認成別張）', async () => {
  const hand = '1m 2m 3m 4m 6m 7m 4s 4s 5s 6s', melds = ['7p back back back|6m 6m 6m', '', '', ''];
  /** @type {any[]} */
  const own = [];
  const { c, run } = play((at) => (at < 1200 ? table({ hand, wall: 40, melds }) : table({ hand, drawn: '8s', wall: 39, melds, prompt: 'turn', buttons: 'kong pass' })), { brain: brainOf({ turn: (/** @type {any} */ v) => { own.push(v.own); return { type: 'discard', tile: '8s', ready: false, fromDrawn: true }; } }) });
  await run(1500);
  assert.deepEqual(own[0], [['7p', 'back', 'back', 'back'], ['6m', '6m', '6m']]);
  assert.deepEqual(c.memory.own.known, [], '只拿來看，不記成確認過的');
});

test('中途重開、自己的副露才讀到一次就問要不要碰：組數跟手牌張數對得上，手牌就是讀完整了，照樣能碰', async () => {
  const hand = '1m 2m 3m 4m 6m 7m 4s 4s 5s 6s', melds = ['7p back back back|6m 6m 6m', '', '', ''];
  /** @type {any[]} */
  const got = [];
  // 重開後第一張截圖就輪過自己：沒有記得的手牌，只能看畫面
  const { run } = play((at) => (at < 1100 ? table({ hand, wall: 40, melds }) : table({ hand, wall: 40, melds, prompt: 'claim', buttons: 'pong pass', last: [2, '4s'] })), { brain: brainOf({ claim: (/** @type {any} */ v) => { got.push([v.source, v.whole, v.own.length]); return { type: 'pass', reason: '測試' }; } }) });
  await run(1500);
  assert.deepEqual(got[0], ['screen', true, 2]);
});

test('按了碰、自己的副露認錯一次（跟碰的牌無關）：不能當成碰到', async () => {
  let at0 = Infinity, n = 0;
  const g = play((at) => (at < at0 + 300 ? table({ prompt: 'claim', buttons: 'pong pass', wall: 40 }) : table({ hand: '?', wall: 40, melds: [n++ < 6 ? '5p 5p 5p' : '', '', '', ''] })), { onClick: (x, at) => { if (x === X.pong) at0 = Math.min(at0, at); }, brain: brainOf({ claim: () => PONG_E }) });
  g.m.tiles = TENPAI;
  // 背景每 0.5 秒讀一次：前 6 張截圖只讀得到一次
  n = 3;
  await g.run(3000);
  assert.deepEqual([g.m.claim, g.m.own.known, g.m.tiles], [null, [], TENPAI]);
});

// ---- 決定前讀牌河（A4） ----

test('牌河一直讀失敗也照樣出牌', async () => {
  const g = play(() => table({ hand: HAND, drawn: 'C', wall: 40, rivers: RIVERS }), { brain: brainOf({ turn: () => drawnOut('C') }) }), { read } = g.fake.adapter;
  g.fake.adapter.read = async (im, want) => { if (want.includes('rivers')) throw new Error('牌河壞了'); return read(im, want); };
  g.m.rivers = RIVERS.map(tiles);
  await g.run(600);
  assert.deepEqual(g.xs(), [2000, 2000]);
  assert.deepEqual(g.m.rivers, RIVERS.map(tiles), '用記得的');
  assert.ok(g.fake.log.some((e) => e.t === 'note' && /牌河壞了/.test(e.text)));
});

test('牌河讀太久：不等它，先照記得的出牌；慢慢讀到了再記下來', async () => {
  let done = () => {};
  const slow = new Promise((r) => { done = () => r(undefined); });
  const g = play(() => table({ hand: HAND, drawn: 'C', wall: 40, rivers: RIVERS }), { brain: brainOf({ turn: () => drawnOut('C') }) }), { read } = g.fake.adapter;
  g.fake.adapter.read = async (im, want) => { if (want.includes('rivers')) await slow; return read(im, want); };
  const stuck = Symbol('卡住'), went = await Promise.race([g.run(1200).then(() => 'ok'), new Promise((r) => { setTimeout(() => r(stuck), 2000); })]);
  assert.equal(went, 'ok', '一直等牌河，沒有出牌');
  assert.deepEqual(g.xs(), [2000, 2000]);
  assert.ok(g.fake.clicks[0].at <= 1000 + 150 + 500, `${g.fake.clicks[0].at - 1000} 毫秒才出牌`);
  done();
  await new Promise((r) => { setImmediate(r); });
  assert.deepEqual(g.m.rivers, RIVERS.map(tiles));
});

test('等你要不要吃碰時牌河讀太久：照樣馬上回答', async () => {
  const g = play(() => table({ prompt: 'claim', buttons: 'pong pass', wall: 40, last: [1, 'E'] }), { brain: brainOf({ claim: () => PONG_E }) }), { read } = g.fake.adapter;
  g.fake.adapter.read = async (im, want) => (want.includes('rivers') ? new Promise(() => {}) : read(im, want));
  g.m.tiles = TENPAI;
  const went = await Promise.race([g.run(100).then(() => 'ok'), new Promise((r) => { setTimeout(() => r('卡住'), 2000); })]);
  assert.equal(went, 'ok');
  assert.equal(g.xs()[0], X.pong);
});

test('問要不要碰時看不出是哪張（讀取出錯）：再看幾張截圖，不能馬上按「不要」；一直讀不到也會在時限內回答；能胡的不用等', async () => {
  const ask = (/** @type {string} */ buttons, /** @type {number} */ bad) => {
    let n = 0;
    const g = play(() => table({ prompt: 'claim', buttons, wall: 40, last: [1, 'E'] }), { brain: brainOf({ claim: (/** @type {any} */ v) => (v.state.lastDiscard?.value ? PONG_E : { type: 'pass' }) }) }), { read } = g.fake.adapter;
    g.fake.adapter.read = async (im, want) => { if (want.includes('lastDiscard') && n++ < bad) throw new Error('放大圈壞了'); return read(im, want); };
    g.m.tiles = TENPAI;
    return g;
  };
  const once = ask('pong pass', 2), always = ask('pong pass', Infinity), win = ask('win pong pass', Infinity);
  await once.run(500);
  assert.equal(once.xs()[0], X.pong);
  await always.run(1500);
  assert.equal(always.xs()[0], X.pass);
  assert.equal(always.fake.log.filter((e) => e.t === 'note').length, 1, '同樣的錯只記一次');
  await win.run(100);
  assert.deepEqual(win.xs(), [X.win]);
});

test('桌上別的資料一直讀失敗（不只牌河）：輪到自己照樣出牌', async () => {
  const g = play(() => table({ hand: HAND, drawn: 'C', wall: 40 }), { brain: brainOf({ turn: () => drawnOut('C') }) }), { read } = g.fake.adapter;
  g.fake.adapter.read = async (im, want) => { if (want.includes('lastDiscard')) throw new Error('放大圈壞了'); return read(im, want); };
  await g.run(600);
  assert.deepEqual(g.xs(), [2000, 2000]);
});

// ---- 一局、一將的輸贏紀錄（4.1、L3） ----

const STAKES = /** @type {[number, number]} */ ([100, 50]), NONE = [0, 0, 0, 0];
/** 牌桌：寄幣、底台都讀得到 @param {number} coins @param {Parameters<typeof table>[0]} [o] */
const seat = (coins, o = {}) => table({ hand: HAND, wall: 40, rivers: RIVERS, badges: NONE, stakes: STAKES, coins, ...o });
/** 牌桌外；沒寫寄幣就是這個畫面看不到 @param {TableState['screen']} screen @param {number} [coins] @param {string} [buttons] @returns {TableState} */
const away = (screen, coins, buttons = '') => ({ ...off(screen, buttons), coins: seen(coins) });
/** 假牌桌，畫面由測試換；報聽了沒、寄幣先放好 @param {{ready?:boolean, options?:any}} [o] */
function ledger({ ready = false, options } = {}) {
  let now = seat(1000, { badges: [Number(ready), 0, 0, 0] });
  const g = play(() => now, { options });
  Object.assign(g.m, { coins: 1000, stakes: { base: 100, perTai: 50 }, ...(ready ? { ready: { tiles: TENPAI, melds: 0 } } : { tiles: TENPAI }) });
  const of = (/** @type {string} */ t) => g.fake.log.filter((e) => e.t === t);
  return { ...g, show: async (/** @type {TableState} */ s, /** @type {number} */ ms) => { now = s; await g.run(ms); },
    ends: () => of('handEnd').map((e) => [e.hand, e.coins, e.stakes, e.ready, e.winner]), matches: () => of('matchEnd').map((e) => [e.hand, e.coins, e.stakes, e.ready]), others: () => of('coins').map((e) => e.coins) };
}
/** 新的一局、別的底台 */
const NEW = { hand: '1m 4m 7m 1p 4p 7p 1s 4s 7s E S W N P F C', wall: 64, rivers: EMPTY };

test('只打一桌：最後一局寄幣沒變，結算後返回、關廣告，選桌頁連讀兩次才記，不續桌', async () => {
  const g = ledger({ options: { once: true, stakes: 'max' } });
  Object.assign(g.m, { hand: 6, coins: 388 });
  await g.show(seat(388), 900);
  await g.show(away('unknown'), 900);
  await g.show(away('matchEnd', undefined, 'again bigger back'), 4000);
  await g.show(away('popup', 999, 'close'), 2400);
  await g.show(away('pick', 388, 'pickTable'), 150);
  assert.deepEqual(g.matches(), []);
  await g.show(away('pick', 388, 'pickTable'), 3000);
  await g.show(away('lobby', 600, 'pickTable'), 4000);
  assert.deepEqual(g.xs(), [X.back, X.close]);
  assert.deepEqual(g.matches(), [[6, 388, STAKES, false]]);
  assert.deepEqual(g.ends(), []);
  assert.ok(!g.fake.log.some(e => e.t === 'newHand'));
  assert.ok(!g.fake.log.some(e => e.hand === 7));
});

test('只打一桌：返回後才看到變動，補記原本那局；付費彈窗上的金額不算，也不能按', async () => {
  const g = ledger({ ready: true, options: { once: true, minCoins: 1200 } });
  await g.run(600);
  await g.show(away('matchEnd', undefined, 'again back'), 1500);
  await g.show(away('popup', 9999, 'close buy'), 3000);
  await g.show(away('pick', 700, 'pickTable'), 600);
  assert.deepEqual(g.xs(), []);
  assert.deepEqual(g.ends(), [[1, [1000, 700], STAKES, true, null]]);
  assert.deepEqual(g.matches(), [[1, 700, STAKES, true]]);
});

test('只打一桌：補讀時視窗消失仍會退出', async () => {
  const g = ledger({ options: { once: true } });
  await g.run(600);
  await g.show(away('matchEnd', undefined, 'again'), 600);
  g.fake.io.capture = async () => { throw Error('沒有視窗'); };
  await g.c.run(() => g.fake.now > 30000);
  assert.ok(g.fake.now < 30000);
  assert.deepEqual(g.matches(), [[1, null, STAKES, false]]);
  assert.deepEqual(g.xs(), []);
});

test('只打一桌：兩個一閃而過的讀數中間有空白，不算確認', async () => {
  const g = ledger({ options: { once: true } });
  await g.run(600);
  await g.show(away('matchEnd', undefined, 'again'), 600);
  for (let i = 0; i < 2; i++) {
    await g.show(away('lobby', 700), 150);
    await g.show(away('lobby'), 150);
  }
  await g.show(away('lobby'), 16000);
  assert.deepEqual(g.ends(), []);
  assert.deepEqual(g.matches(), [[1, null, STAKES, false]]);
});

test('只打一桌：略過結算直接回大廳，補記最後一局並自行退出 run', async () => {
  const g = play(at => at < 2200 ? seat(1000) : away('lobby', 700, 'pickTable'), { options: { once: true } });
  await g.c.run(() => g.fake.now > 30000);
  assert.ok(g.fake.now < 5000);
  assert.deepEqual(g.xs(), []);
  assert.deepEqual(g.fake.log.filter(e => e.t === 'handEnd').map(e => e.coins), [[1000, 700]]);
  assert.deepEqual(g.fake.log.filter(e => e.t === 'matchEnd').map(e => e.coins), [700]);
});

test('只打一桌：結算讀不到或只讀到一次，不拿牌桌舊值補，限時退出且不按再玩', async () => {
  const g = play(at => at < 2200 ? seat(1000) : away('matchEnd', at < 2350 ? 1000 : undefined, 'again bigger'), { options: { once: true } });
  await g.c.run(() => g.fake.now > 30000);
  assert.ok(g.fake.now < 30000);
  assert.deepEqual(g.xs(), []);
  assert.deepEqual(g.fake.log.filter(e => e.t === 'matchEnd').map(e => e.coins), [null]);
});

test('只打一桌：開啟時已在上一桌結算頁，不按再玩或玩大局', async () => {
  const g = play(() => away('matchEnd', 1000, 'again bigger back'), { options: { once: true, stakes: 'max' } });
  await g.c.run(() => g.fake.now > 6000);
  assert.ok(g.fake.now < 3000);
  assert.deepEqual(g.xs(), []);
  assert.ok(!g.fake.log.some(e => e.t === 'matchEnd'));
});

test('一將的最後一局：結算頁看到寄幣就記，局次、底台、有沒有報聽都是那一局的；到了下一桌不再記一次', async () => {
  const g = ledger({ ready: true });
  await g.run(600);
  await g.show(away('matchEnd', 700), 900);
  assert.deepEqual(g.ends(), [[1, [1000, 700], STAKES, true, null]]);
  await g.show(seat(700, { ...NEW, stakes: [300, 100] }), 1500);
  assert.equal(g.ends().length, 1);
  assert.deepEqual(g.matches(), [[1, 700, STAKES, true]], '一將也記一筆');
});

test('結算頁看不到寄幣：選桌頁、或下一桌看到時再記，還是記那一局的底台與報聽', async () => {
  for (const pick of [true, false]) {
    const g = ledger({ ready: true });
    await g.run(600);
    await g.show(away('matchEnd'), 900);
    assert.deepEqual([g.ends(), g.matches()], [[], [[1, null, STAKES, true]]], '還不知道剩多少：寫 null');
    if (pick) await g.show(away('pick', 700), 900);
    await g.show(seat(700, { ...NEW, stakes: [300, 100] }), 1500);
    assert.deepEqual(g.ends(), [[1, [1000, 700], STAKES, true, null]], pick ? '選桌頁' : '下一桌');
    assert.equal(g.matches().length, 1);
  }
});

test('寄幣低於下限、停在結算頁：讓它停下來的那一局也要有紀錄，而且只記一次', async () => {
  const g = ledger({ options: { minCoins: 900 } });
  await g.run(600);
  await g.show(away('matchEnd', 700, 'again back'), 9000);
  assert.deepEqual([g.xs(), g.ends(), g.matches()], [[], [[1, [1000, 700], STAKES, false, null]], [[1, 700, STAKES, false]]]);
});

test('結算頁前的畫面先看到新的寄幣、結算頁自己沒有寫：也照那個記', async () => {
  const g = ledger();
  await g.run(600);
  await g.show(away('unknown', 1300), 900);
  await g.show(away('matchEnd'), 900);
  assert.deepEqual([g.ends(), g.matches()], [[[1, [1000, 1300], STAKES, false, 0]], [[1, 1300, STAKES, false]]]);
});

test('一將中間：先看到換局、過幾秒寄幣才變（實戰都是這樣），記在上一局', async () => {
  const g = ledger({ ready: true });
  await g.run(600);
  await g.show(seat(1000, NEW), 3500);
  assert.equal(g.m.hand, 2);
  await g.show(seat(700, NEW), 900);
  assert.deepEqual(g.ends(), [[1, [1000, 700], STAKES, true, null]]);
  // 下一局自己的輸贏照記
  await g.show(seat(700, { ...NEW, wall: 30, rivers: RIVERS }), 30000);
  await g.show(seat(900, { ...NEW, wall: 30, rivers: RIVERS }), 900);
  assert.deepEqual(g.ends()[1], [2, [700, 900], STAKES, false, 0]);
});

test('上一局流局（寄幣沒變）：之後變的是這一局的輸贏；換過桌也一樣，贏了知道是自己', async () => {
  for (const left of [false, true]) {
    const g = ledger({ ready: true });
    await g.run(600);
    if (left) { await g.show(away('matchEnd'), 900); await g.show(away('lobby', 1000), 900); }
    await g.show(seat(1000, NEW), 25000);
    await g.show(seat(1200, NEW), 900);
    assert.deepEqual(g.ends(), [[2, [1000, 1200], STAKES, false, 0]]);
  }
});

test('同一局的寄幣又變了一次：不再記一次輸贏，只記寄幣變了', async () => {
  const g = ledger();
  await g.run(600);
  await g.show(seat(700), 900);
  await g.show(seat(650), 900);
  assert.deepEqual([g.ends(), g.others()], [[[1, [1000, 700], STAKES, false, null]], [[700, 650]]]);
});

test('可能報聽了、還沒看到標記就結束：有沒有報聽寫 null', async () => {
  const g = ledger();
  g.m.doubt = { tiles: TENPAI, melds: 0, at: 1000 };
  await g.run(600);
  await g.show(seat(700), 900);
  assert.deepEqual(g.ends(), [[1, [1000, 700], STAKES, null, null]]);
});

// 複查時用假牌桌重現的（2026-12-24）
const NINES = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 9s';

test('這一輪先等過摸牌、接著暗槓，補進來的牌被動畫蓋住一下：重新算時間，不能馬上打掉（是能胡的牌）', async () => {
  const hand = `${NINES} E E E`, t0 = 1500;
  let kong = Infinity;
  const { xs, run } = play((at) => at < t0 ? table({ hand, wall: 50 }) : at < t0 + 300 ? table({ hand, wall: 49, prompt: 'turn', buttons: 'kong pass' })
    : at < kong + 2400 ? table({ hand, drawn: 'E', wall: 49, prompt: 'turn', buttons: at < kong + 200 ? 'kong pass' : '' })
      : at < kong + 3600 ? table({ hand: NINES, drawn: '?', wall: 48, prompt: 'turn', buttons: 'pass' }) : table({ hand: NINES, drawn: '9s', wall: 48, prompt: 'turn', buttons: 'win^~ pass' }), {
    onClick: (x, at) => { if (x === X.kong) kong = Math.min(kong, at); },
    brain: brainOf({ turn: (v) => (v.drawn === 'E' ? { type: 'concealedKong', tile: 'E' } : { type: 'discard', tile: v.drawn, ready: false, fromDrawn: true }) }),
  });
  await run(6500);
  assert.deepEqual([...new Set(xs())], [X.kong, X.win]);
});

test('答完一張馬上又問下一張、胡鈕慢一點才亮：重新等鈕亮，不能一出現就按「不要」', async () => {
  const t0 = 1500;
  let no = Infinity;
  const { m, fake, run } = play((at) => at < t0 ? table({ hand: HAND, wall: 50 }) : at < t0 + 300 ? table({ prompt: 'claim', wall: 50 })
    : at < no + 1500 ? table({ prompt: 'claim', buttons: at < no + 300 ? 'pong pass' : 'pong! pass', wall: 50, last: [1, 'E'] })
      : at < no + 1800 ? table({ prompt: 'claim', buttons: 'pass', wall: 49 }) : table({ prompt: 'claim', buttons: 'win^ pass', wall: 49, last: [2, '9s'] }), { onClick: (x, at) => { if (x === X.pass) no = Math.min(no, at); } });
  m.tiles = [...TENPAI];
  await run(4500);
  const later = fake.clicks.filter((k) => k.at >= no + 1500).map((k) => k.x);
  assert.equal(later[0], X.win, `第二張：${later}`);
});

test('可能已經報聽、還沒看到標記：打法又想報一次時，不用等聽鈕亮起', async () => {
  let at0 = Infinity;
  const { m, fake, run, xs } = play((at) => (at < at0 ? table({ hand: HAND, wall: 60, badges: [0, 0, 0, 0] }) : table({ hand: HAND, drawn: 'P', wall: 59, badges: [0, 0, 0, 0] })), { brain: brainOf({ turn: () => ({ type: 'discard', tile: 'P', ready: true, fromDrawn: true }) }) });
  Object.assign(m, { tiles: [...TENPAI], doubt: { tiles: [...TENPAI], melds: 0, at: fake.now } });
  await run(600);
  at0 = fake.now;
  await run(1000);
  assert.equal(xs()[0], 2000, `一秒內要打出去：${fake.log.filter((e) => e.t === 'wait').map((e) => /** @type {any} */ (e).reason)}`);
});

test('可能已經報聽、手牌變暗只讀到右邊 13 張（左邊三張剛好一樣）：不能當成自己槓了', async () => {
  const hand = '1m 1m 1m 4m 5m 6m 1p 2p 3p 4p 5p 6p 7s 8s E E', right = hand.split(' ').slice(3).join(' '), badges = [0, 0, 0, 0];
  let now = table({ hand, wall: 60, badges });
  const { m, run, xs, fake } = play(() => now, { brain: brainOf({ turn: () => ({ type: 'discard', tile: '4m', ready: false, fromDrawn: false }), claim: () => ({ type: 'pong', tile: 'E' }) }) });
  Object.assign(m, { tiles: tiles(hand), doubt: { tiles: tiles(hand), melds: 0, at: fake.now } });
  now = table({ hand: right, drawn: 'P', wall: 57, badges });
  await run(600);
  assert.deepEqual([m.own.known, m.doubt != null, xs()[0]], [[], true, 2000], '摸什麼打什麼');
  now = table({ hand: right, wall: 57, badges });
  await run(900);
  now = table({ prompt: 'claim', buttons: 'pong pass', wall: 56, last: [1, 'E'], badges });
  await run(300);
  assert.equal(xs().at(-1), X.pass, '不碰');
  now = table({ hand: right, wall: 55, badges: [1, 0, 0, 0] });
  await run(3000);
  assert.deepEqual([m.ready?.tiles, m.ready?.melds], [tiles(hand), 0]);
});

test('可能已經報聽、使用者自己暗槓（自己的副露也多了一組）：照看到的記', async () => {
  const hand = '1m 1m 1m 4m 5m 6m 1p 2p 3p 4p 5p 6p 7s 8s E E', right = hand.split(' ').slice(3).join(' '), badges = [0, 0, 0, 0];
  const { m, run, fake } = play(() => table({ hand: right, drawn: 'P', wall: 56, badges, melds: ['1m 1m 1m 1m', '', '', ''] }));
  Object.assign(m, { tiles: tiles(hand), turn: { tiles: tiles(hand), drawn: '1m' }, doubt: { tiles: tiles(hand), melds: 0, at: fake.now }, own: { read: [tiles('1m 1m 1m 1m')], known: [] } });
  await run(300);
  assert.equal(m.own.known.length, 1);
});

test('剩餘張數讀錯一次變多、之後被蓋住讀不到：胡鈕亮著照按胡，別的最多晚一秒', async () => {
  for (const [what, o, want] of /** @type {[string, Parameters<typeof table>[0], number][]} */ ([
    ['胡別人的', { prompt: 'claim', buttons: 'win^ pass', last: [1, '9s'] }, X.win],
    ['自摸', { hand: HAND, drawn: '9s', prompt: 'turn', buttons: 'win^~ pass' }, X.win],
    ['摸到沒用的牌', { hand: HAND, drawn: 'P', prompt: 'turn' }, 2000],
  ])) {
    const { m, run, xs } = play((at) => (at < 2000 ? table({ hand: HAND, wall: 40 }) : at < 2140 ? table({ hand: HAND, wall: 46 }) : table({ wall: null, ...o })), { brain: brainOf({ turn: () => ({ type: 'discard', tile: 'P', ready: false, fromDrawn: true }) }) });
    m.tiles = [...TENPAI];
    await run(want === X.win ? 1900 : 2900);
    assert.equal(xs()[0], want, what);
  }
});

test('換局、記得的還是上一局的手牌：胡鈕亮著也只准按胡，不能照舊的手牌按「不要」', async () => {
  const { m, run, xs } = play((at) => (at < 2000 ? table({ hand: HAND, wall: 40 }) : at < 2140 ? table({ hand: HAND, wall: 80 }) : table({ wall: null, prompt: 'claim', buttons: 'win pass', last: [1, 'W'] })));
  m.tiles = [...TENPAI];
  await run(1700);
  assert.ok(!xs().includes(X.pass), String(xs()));
});

test('輪到自己、槓鈕亮著，上家剛打的牌還在放大圈裡、自己剛好能碰那張：照樣決定，不等放大圈收掉', async () => {
  const hand = '2m 3m 4m 5m 6m 7m 1p 2p 3p 9p 9p 9p 7s 8s E E', rivers = ['1m 2m', 'P C', '9p F', 'W N E'];
  const { m, run, xs, fake } = play((at) => (at < 2000 ? table({ hand, wall: 60, rivers }) : table({ hand, drawn: '9p', wall: 59, rivers, prompt: 'turn', buttons: 'kong pass', last: [3, 'E'] })), { brain: createBrain() });
  m.tiles = tiles(hand);
  await run(2500);
  assert.ok(xs().length > 0, `${fake.log.filter((e) => e.t === 'wait').map((e) => /** @type {any} */ (e).reason)}`);
});

test('暗槓沒按到、又被代打打掉摸到的牌，下家摸牌讓剩餘張數變少：不能記成槓成', async () => {
  for (const [what, hand, drawn, tile, ready] of /** @type {[string, string, string, string, boolean][]} */ ([['沒報聽', '1m 2m 5m 6m 7m 2p 3p 5p 2s 2s 2s 2s 3s 7s W W', '6p', '2s', false], ['已經報聽', '1m 2m 3m 4m 5m 6m 7m 8m 9m 9p 9p 9p 7s 8s E E', '9p', '9p', true]])) {
    const badges = [ready ? 1 : 0, 0, 0, 0];
    let kong = Infinity;
    const { m, run, fake } = play((at) => (at < kong + 400 ? table({ hand, drawn, wall: 58, prompt: 'turn', buttons: 'kong pass', badges }) : table({ hand, wall: at < kong + 700 ? 58 : 57, buttons: at < kong + 3000 ? 'cancelAuto' : '', badges })), { onClick: (x, at) => { if (x === X.kong) kong = Math.min(kong, at); }, brain: brainOf({ turn: () => ({ type: 'concealedKong', tile }) }) });
    if (ready) Object.assign(m, readyMemory(hand)); else m.tiles = tiles(hand);
    await run(6000);
    assert.ok(kong < Infinity, what);
    assert.deepEqual([m.own.known, fake.log.filter((e) => e.t === 'confirm' && /** @type {any} */ (e).ok).length], [[], 0], what);
    if (ready) assert.equal(m.ready?.tiles?.length, 16, what);
  }
});

test('摸牌每張截圖認得不一樣（特效閃爍）：自摸的字和顏色都對就直接按；手牌一直閃，看清楚的那張截圖就打', async () => {
  let n = 0;
  const a = play(() => table({ hand: HAND, drawn: n++ % 2 ? '9s' : '?', wall: 40, prompt: 'turn', buttons: 'win^~ pass' }));
  await a.run(1000);
  assert.equal(a.xs()[0], X.win);
  const b = play(() => table({ hand: n++ % 2 ? HAND : HAND.replace('7s', '?'), drawn: 'P', wall: 40, prompt: 'turn', buttons: 'pass' }), { brain: brainOf({ turn: () => ({ type: 'discard', tile: 'P', ready: false, fromDrawn: true }) }) });
  await b.run(5000);
  assert.equal(b.xs()[0], 2000);
});

test('整局都讀不到剩餘張數、也沒看出換局：手上明明是完整的 16 張，卻還記得自己有副露，就是新的一局', async () => {
  const old = ['1m 9m 4p', 'W N 3s', 'S 1s 2p', 'P F 8m'], fresh = ['1m 9m', 'W N', 'S', 'P'], own = 'W W W|2s 2s 2s 2s';
  let now = table({ hand: '2m 3m 4m 5m 6s 7s 7s 7s F F', wall: null, rivers: old, melds: [own, 'C C C', '', ''] });
  const { m, run } = play(() => now, { options: { syncMelds: true } });
  await run(2500);
  assert.deepEqual([m.own.read.length, m.melds[1].length, m.hand], [2, 1, 1]);
  // 牌河只少了一點點：看牌河看不出換局
  now = table({ hand: HAND, drawn: 'P', wall: 56, rivers: fresh, melds: ['', '', '', ''] });
  await run(1500);
  assert.deepEqual([m.own.read, m.own.known, m.melds[1], m.hand, m.wall], [[], [], [], 2, 56]);
});

test('手牌認錯一次變成 16 張：不能當成換局', async () => {
  const own = 'W W W', hand = '2m 3m 4m 5m 6s 7s 7s 7s F F 1p 2p 3p';
  let n = 0;
  const { m, run } = play((at) => table({ hand: at > 3000 && n++ === 0 ? HAND : hand, wall: null, rivers: RIVERS, melds: [own, '', '', ''] }), { options: { syncMelds: true } });
  await run(4000);
  assert.deepEqual([m.own.read.length, m.hand], [1, 1]);
});

test('手上又是完整的 16 張、看出是新的一局：上一局的剩餘張數不能留著（會以為快流局了，該碰的不碰）；之後讀到也不是再換一局', async () => {
  const old = { hand: '2m 3m 4m 5m 6s 7s 7s 7s F F 1p 2p 3p', wall: 9, rivers: ['1m 9m 4p', 'W N 3s', 'S 1s 2p', 'P F 8m'], melds: ['W W W', '', '', ''] };
  const fresh = { hand: HAND, wall: /** @type {number|null} */ (null), rivers: ['1m 9m', 'W N', 'S', 'P'], melds: EMPTY };
  let now = table(old);
  const { m, run, fake } = play(() => now, { options: { syncMelds: true } });
  await run(4000);
  assert.deepEqual([m.own.read.length, m.wall], [1, 9]);
  now = table(fresh);
  await run(1500);
  assert.deepEqual([m.own.read, m.hand, m.wall], [[], 2, null]);
  now = table({ ...fresh, wall: 50 });
  await run(1500);
  assert.deepEqual([m.hand, m.wall, fake.log.filter((e) => e.t === 'newHand').length], [2, 50, 1]);
});

test('剛暗槓完，副露先出現、手牌晚兩秒才收掉：不是換局', async () => {
  const before = '5m 5m 5m 1p 2p 3p 4p 5p 6p 7p 8p 9p 7s 8s E E', after = '1p 2p 3p 4p 5p 6p 7p 8p 9p 7s 8s E E', badges = [0, 0, 0, 0];
  let kong = Infinity;
  const { m, run } = play((at) => (at < 2000 ? table({ hand: before, wall: 41, rivers: RIVERS, melds: EMPTY, badges }) : at < kong + 400 ? table({ hand: before, drawn: '5m', wall: at < kong ? 40 : 39, prompt: 'turn', buttons: 'kong pass', rivers: RIVERS, melds: EMPTY, badges })
    : table({ hand: at < kong + 2400 ? before : after, drawn: at < kong + 2400 ? '' : 'N', wall: 39, rivers: RIVERS, melds: ['5m back back back', '', '', ''], badges })), {
    onClick: (x, at) => { if (x === X.kong) kong = Math.min(kong, at); },
    brain: brainOf({ turn: (v) => (v.drawn === '5m' ? { type: 'concealedKong', tile: '5m' } : { type: 'discard', tile: v.drawn, ready: false, fromDrawn: true }) }), options: { syncMelds: true },
  });
  await run(5000);
  assert.ok(kong < Infinity);
  assert.deepEqual([m.hand, m.own.read.length, m.rivers.map((r) => r.length)], [1, 1, [2, 2, 2, 2]]);
});

test('報聽後摸牌的動畫約 3 秒，每張截圖認得不一樣：等動畫完，不能照中途認錯的打掉（是能胡的牌）', async () => {
  let n = 0;
  const wrong = ['8s', '?', '3p'];
  const { m, run, xs } = play((at) => (at < 2000 ? table({ hand: HAND, wall: 40, badges: [1, 0, 0, 0] }) : at < 5000 ? table({ hand: HAND, drawn: wrong[n++ % 3], wall: 39, badges: [1, 0, 0, 0] })
    : table({ hand: HAND, drawn: '9s', wall: 39, badges: [1, 0, 0, 0], prompt: 'turn', buttons: 'win^~ pass' })));
  Object.assign(m, readyMemory(HAND));
  await run(5000);
  assert.deepEqual([...new Set(xs())], [X.win]);
});

test('想牌時間短的桌，手牌一直閃：3 秒內要打出去', async () => {
  let n = 0;
  const { fake, run } = play((at) => (at < 2000 ? table({ hand: HAND, wall: 41, stakes: [300, 100] }) : table({ hand: n++ % 2 ? HAND : HAND.replace('7s', '?'), drawn: 'P', wall: 40, prompt: 'turn', buttons: 'pass', stakes: [300, 100] })), { brain: brainOf({ turn: () => ({ type: 'discard', tile: 'P', ready: false, fromDrawn: true }) }), timing: { fast: { base: 300, pace: 0.6 } } });
  await run(5000);
  assert.ok(fake.clicks[0]?.at <= 2000 + 2800, `第一下在 ${fake.clicks[0]?.at - 2000}`);
});

test('上一局報聽、整局都讀不到剩餘張數，新的一局馬上讀到：剩餘張數加上記得的牌河比一副牌還多，就是換局了', async () => {
  const long = Array(9).fill('E').join(' '), rivers = [long, long, long, long];
  const { m, run } = play((at) => (at < 4000 ? table({ hand: HAND, wall: null, rivers, badges: [1, 0, 0, 0] }) : at < 7000 ? table({ wall: null }) : table({ hand: '2m 4m 6m 9m 1p 3p 5p 8p 2s 4s 6s 9s S W N F', wall: 59, rivers: EMPTY, badges: [0, 0, 0, 0] })));
  Object.assign(m, readyMemory(HAND), { rivers: rivers.map(tiles) });
  await run(2500);
  assert.ok(m.ready);
  await run(6000);
  assert.deepEqual([m.ready, m.hand, m.wall], [null, 2, 59]);
});

test('程式中途才開始看：第一次讀到剩餘張數，不是換局', async () => {
  const long = Array(5).fill('E').join(' ');
  const { m, run } = play((at) => table({ hand: HAND, wall: at < 2500 ? null : 43, rivers: [long, long, long, long] }));
  await run(3000);
  assert.deepEqual([m.hand, m.wall], [1, 43]);
});

test('可能已經報聽、使用者自己碰了：自己的副露多了一組碰，就是沒有報聽，不用等到時間到', async () => {
  const { m, run, fake } = play((at) => (at < 2000 ? table({ prompt: 'claim', buttons: 'pong pass', wall: 40, last: [1, 'E'], badges: [0, 0, 0, 0] })
    : table({ hand: '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 7s', drawn: at < 3000 ? '8s' : '', wall: 40, ...(at < 3000 ? { prompt: 'turn', buttons: 'pass' } : {}), badges: [0, 0, 0, 0], melds: ['E E E', '', '', ''] })), { enabled: false, options: { syncMelds: true } });
  Object.assign(m, { tiles: [...TENPAI], doubt: { tiles: [...TENPAI], melds: 0, at: fake.now } });
  await run(4000);
  assert.deepEqual([m.doubt, m.ready, m.own.read.length], [null, null, 1]);
});
