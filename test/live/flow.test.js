// @ts-check
/** 整套流程：假牌桌照劇本換畫面，真的主控自己看、自己按。每段都檢查按了什麼、順序，以及記憶是不是看到結果才改。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createController } from '../../src/live/controller.js';
import { seen } from '../../src/live/table-state.js';
import { fakeTable, lit, runFor, table, tiles } from './helpers.js';

/** @typedef {import('../../src/live/table-state.js').TableState} TableState */
/** @typedef {import('../../src/live/table-state.js').Intent} Intent */
/** @typedef {import('../../src/live/view.js').View} View */
/** @typedef {import('../../src/live/decide.js').Brain} Brain */
/** real：真正的手牌（讀錯的畫面才要寫），看實際上點到哪張 @typedef {TableState & {real?:string[]}} Scene */
/** [在哪個畫面, 按了什麼, ...[幾毫秒後, 換成哪個畫面]]；沒寫後面的就是按了沒反應 @typedef {[string, string, ...[number, string][]]} Step */

/** 電腦打法固定，要做什麼由測試決定 @param {Partial<Brain>} o */
const brainOf = (o) => /** @type {Brain} */ ({ turn: () => null, claim: () => ({ type: 'pass', reason: '測試' }), ...o });
/** @param {string} tile @param {boolean} [ready] @returns {Intent} */
const play = (tile, ready = false) => ({ type: 'discard', tile, ready, fromDrawn: false });
/** 不在牌桌上的畫面 @param {TableState['screen']} screen @param {string} [buttons] @param {Partial<TableState>} [more] @returns {Scene} */
const off = (screen, buttons = '', more = {}) => ({ at: 0, screen, buttons: lit(buttons), prompt: seen('none'), ...more });
/** 記憶裡只有確認過才能改的部分 @param {import('../../src/live/memory.js').Memory} m */
const kept = (m) => JSON.stringify([m.tiles, m.own.known, m.claim && [m.claim.kind, m.claim.claimed, m.claim.tiles], m.ready && [m.ready.tiles, m.ready.melds]]);

/**
 * 照劇本演的牌桌。手牌點一下是選起來、同一張再點一下才打出去。
 * @param {Record<string, Scene>} scenes @param {string} first @param {Step[]} [steps] @param {{brain?:Brain, enabled?:boolean}} [o] 沒給 brain 就用真的電腦打法
 */
function stage(scenes, first, steps = [], { brain, enabled = true } = {}) {
  let scene = first, picked = -1;
  /** @type {{at:number, scene:string}[]} */
  let plan = [];
  const left = [...steps];
  /** 依序按了什麼 @type {string[]} */
  const pressed = [];
  /** 記憶在哪個畫面改的 @type {string[]} */
  const changes = [];
  const nameAt = (/** @type {number} */ x) => {
    const s = scenes[scene], button = s.buttons?.find((b) => b.x === x), choice = s.choices?.value?.findIndex((c) => c.x === x) ?? -1;
    if (button) return button.action;
    if (choice >= 0) return `第 ${choice + 1} 種`;
    const tile = x === 2000 ? s.drawn?.value : (s.real ?? s.hand?.value ?? [])[(x - 3000) / 10], again = picked === x;
    picked = again ? -1 : x;
    return tile ? `${again ? '打' : '選'} ${tile}` : `空的 ${x}`;
  };
  const fake = fakeTable({
    enabled,
    look: (at) => { while (plan.length && at >= plan[0].at) { scene = /** @type {{scene:string}} */ (plan.shift()).scene; picked = -1; } return scenes[scene]; },
    onClick: (x, at) => {
      const name = nameAt(x), i = left.findIndex(([on, what]) => on === scene && what === name);
      pressed.push(name);
      if (i >= 0) plan.push(...left.splice(i, 1)[0].slice(2).map((p) => ({ at: at + Number(p[0]), scene: String(p[1]) })));
    },
  });
  // 跟真的轉接層一樣：選擇框的數目對不上就回 null
  fake.adapter.locate = (intent, s) => (intent.type === 'chow' && s.choices?.value?.length && s.choices.value.length !== intent.choice.of ? null : fake.locate(intent, s));
  const c = createController({ adapter: fake.adapter, io: fake.io, brain });
  let last = kept(c.memory);
  return {
    fake, c, memory: c.memory, pressed, changes,
    /** 換畫面（別人的動作、時間到），再看 ms 毫秒 @param {string} name @param {number} [ms] */
    async go(name, ms = 600) { scene = name; plan = []; picked = -1; await this.run(ms); },
    async run(/** @type {number} */ ms) {
      const end = fake.now + ms;
      while (fake.now < end) {
        await runFor(c, fake, 1);
        const now = kept(c.memory);
        if (now !== last) { last = now; changes.push(scene); }
      }
    },
    /** 確認的結果 */
    get confirms() { return fake.log.filter((e) => e.t === 'confirm').map((e) => `${e.intent.type} ${e.ok}`); },
    /** 某個鈕每次是什麼時候按的 @param {string} name */
    times: (name) => fake.clicks.filter((_, i) => pressed[i] === name).map((k) => k.at),
  };
}

/** 牌桌上其他的資訊，真的電腦打法會看 */
const REST = { wall: 50, coins: 2000, rivers: ['9m N', 'W 1s', 'E 9p', 'S C'], flowers: ['', '', '', ''], badges: [0, 0, 0, 0], roundWind: 0, seatWind: 1, dealer: /** @type {[number, number]} */ ([3, 0]), stakes: /** @type {[number, number]} */ ([100, 50]) };
/** @param {Parameters<typeof table>[0]} o @param {string} [real] @returns {Scene} */
const on = (o, real) => ({ ...table({ ...REST, ...o }), ...(real ? { real: tiles(real) } : {}) });
/** 手牌哪幾種亮著 @param {string} hand @param {string} which */
const lights = (hand, which) => tiles(hand).map((t) => (tiles(which).includes(t) ? '1' : '0')).join('');

/** 碰紅中：碰完剩 14 張，九條是孤張 */
const PONG = '1m 2m 3m 5m 6m 2p 3p 4p 7p 8p 3s 4s 5s 9s C C', AFTER = '1m 2m 3m 5m 6m 2p 3p 4p 7p 8p 3s 4s 5s';
/** 五條有三種吃法 */
const CHOW = '1m 2m 3m 7m 8m 9m 2p 3p 4p 2s 3s 4s 6s 7s W N';
/** 聽二、五條 */
const TENPAI = '1m 2m 3m 7m 8m 9m 2p 3p 4p 6p 7p 8p 3s 4s 9s 9s';
const MELD = ['C C C', '', '', ''];
const ASK_PONG = on({ prompt: 'claim', buttons: 'pong pass', last: [1, 'C'], litTiles: lights(PONG, 'C') });
const ASK_CHOW = on({ prompt: 'claim', buttons: 'chow pass', last: [3, '5s'], litTiles: lights(CHOW, '3s 4s 6s 7s') });
/** @param {number} index @param {number} of @returns {Intent} */
const chow = (index, of) => ({ type: 'chow', tiles: [['3s', '4s', '5s'], ['4s', '5s', '6s'], ['5s', '6s', '7s']][index], claimed: '5s', choice: { index, of } });

// ---- 吃碰槓 ----

test('碰 → 看到碰好了 → 打牌：鈕消失但牌還沒動不算，記憶在看到結果的畫面才改', async () => {
  const s = stage({
    等: on({ hand: PONG }), 問碰: ASK_PONG, 鈕不見: on({ hand: PONG }),
    碰好了: on({ hand: AFTER, drawn: '9s', melds: MELD }), 打完: on({ hand: AFTER.replace('5m ', '').concat(' 9s'), melds: MELD }),
  }, '等', [['問碰', 'pong', [200, '鈕不見'], [900, '碰好了']], ['碰好了', '打 5m', [200, '打完']]], { brain: brainOf({ claim: () => ({ type: 'pong', tile: 'C' }), turn: () => play('5m') }) });
  await s.run(600);
  await s.go('問碰', 3000);
  assert.deepEqual(s.pressed, ['pong', '選 5m', '打 5m']);
  assert.deepEqual(s.changes, ['等', '碰好了', '打完']);
  assert.deepEqual(s.confirms, ['pong true', 'discard true']);
  assert.deepEqual(s.memory.own.known, [['C', 'C', 'C']]);
  assert.deepEqual(s.memory.tiles, tiles('1m 2m 3m 6m 2p 3p 4p 7p 8p 3s 4s 5s 9s'));
  assert.equal(s.memory.claim, null, '打完就不是剛碰完');
});

test('真的電腦：碰紅中，碰完牌還在動、手牌讀不全也照樣打出孤張', async () => {
  const s = stage({
    等: on({ hand: PONG }), 問碰: ASK_PONG, 牌在動: on({ hand: '4s 5s', drawn: '9s' }, AFTER), 打完: on({ hand: AFTER, melds: MELD }),
  }, '等', [['問碰', 'pong', [300, '牌在動']], ['牌在動', '打 9s', [200, '打完']]]);
  await s.run(600);
  await s.go('問碰', 3000);
  assert.deepEqual(s.pressed, ['pong', '選 9s', '打 9s']);
  assert.deepEqual(s.changes, ['等', '牌在動', '打完']);
  assert.deepEqual(s.memory.tiles, tiles(AFTER));
});

test('真的電腦：碰完打一張，下一巡摸到第四張紅中就加槓，碰變成槓', async () => {
  const river = ['9m N 9s', 'W 1s', 'E 9p', 'S'], kong = ['C C C C', '', '', ''];
  const s = stage({
    等: on({ hand: PONG }), 問碰: ASK_PONG, 碰好了: on({ hand: AFTER, drawn: '9s', melds: MELD, rivers: ['9m N', 'W 1s', 'E 9p', 'S'] }), 打完: on({ hand: AFTER, melds: MELD, rivers: river }),
    摸紅中: on({ hand: AFTER, drawn: 'C', melds: MELD, rivers: river, wall: 46, prompt: 'turn', buttons: 'kong pass' }), 補牌: on({ hand: AFTER, drawn: 'N', melds: kong, rivers: river, wall: 45 }), 又打完: on({ hand: AFTER, melds: kong, rivers: [`${river[0]} N`, ...river.slice(1)], wall: 45 }),
  }, '等', [['問碰', 'pong', [300, '碰好了']], ['碰好了', '打 9s', [200, '打完']], ['摸紅中', 'kong', [500, '補牌']], ['補牌', '打 N', [200, '又打完']]]);
  await s.run(600);
  await s.go('問碰', 2000);
  await s.go('摸紅中', 3000);
  assert.deepEqual(s.pressed, ['pong', '選 9s', '打 9s', 'kong', '選 N', '打 N']);
  assert.deepEqual(s.changes, ['等', '碰好了', '打完', '補牌'], '補進來的北風打掉之後，手牌還是一樣');
  assert.deepEqual(s.memory.own.known, [['C', 'C', 'C', 'C']]);
  assert.deepEqual(s.memory.tiles, tiles(AFTER));
});

test('剛打完就被問要不要碰：用打完之後的手牌判斷', async () => {
  const hand = '2m 3m 5m 6m 2p 3p 4p 7p 8p 3s 4s 5s W W W C', rest = '2m 3m 5m 6m 2p 3p 4p 7p 8p 3s 4s 5s W W C C';
  /** @type {any} */
  let got = null;
  const s = stage({
    輪到我: on({ hand, drawn: 'C' }), 馬上被問: on({ prompt: 'claim', buttons: 'pong pass', last: [1, 'C'], hand: '?' }), 等: on({ hand: rest }),
  }, '輪到我', [['輪到我', '打 W', [200, '馬上被問']], ['馬上被問', 'pass', [200, '等']]], { brain: brainOf({ turn: () => play('W'), claim: (v) => { got = v.hand; return { type: 'pass' }; } }) });
  await s.run(2000);
  assert.deepEqual(s.pressed, ['選 W', '打 W', 'pass']);
  assert.deepEqual(got, tiles(rest));
  assert.deepEqual(s.changes, ['馬上被問'], '沒讀到手牌也知道打出去了');
});

test('明槓：補牌時手牌還在動、讀不全，也要算槓成功，不能拿槓之前的手牌去打', async () => {
  const hand = '1m 1m 1m 5m 6m 2p 3p 4p 7p 8p 3s 4s 5s 9s W W', rest = '5m 6m 2p 3p 4p 7p 8p 3s 4s 5s 9s W W', melds = ['1m 1m 1m 1m', '', '', ''];
  const s = stage({
    等: on({ hand }), 問槓: on({ prompt: 'claim', buttons: 'pong kong pass', last: [1, '1m'], litTiles: lights(hand, '1m') }),
    牌在動: on({ hand: rest.replace('6m', '?').replace('9s', '?'), drawn: 'N', wall: 49 }, rest), 補好了: on({ hand: rest, drawn: 'N', wall: 49, melds }),
    打完: on({ hand: rest.replace(' W', '').concat(' N'), wall: 49, melds }),
  }, '等', [['問槓', 'kong', [300, '牌在動'], [1200, '補好了']], ['補好了', '打 W', [200, '打完']]], { brain: brainOf({ claim: () => ({ type: 'kong', tile: '1m' }), turn: () => play('W') }) });
  await s.run(600);
  await s.go('問槓', 4000);
  assert.deepEqual(s.pressed, ['kong', '選 W', '打 W']);
  assert.deepEqual(s.confirms, ['kong true', 'discard true']);
  assert.deepEqual(s.memory.own.known, [['1m', '1m', '1m', '1m']]);
});

test('吃有兩種吃法：選擇框慢慢才跳出來也不重按，框出來點選好的那一種', async () => {
  const hand = '1m 2m 3m 7m 8m 9m 2p 3p 4p 5p 5p 3s 4s 6s W N', rest = '1m 2m 3m 7m 8m 9m 2p 3p 4p 5p 5p 3s W', melds = ['4s 5s 6s', '', '', ''];
  const s = stage({
    等: on({ hand }), 問吃: ASK_CHOW, 選框: on({ prompt: 'claim', buttons: 'pass', choices: [1500, 1600] }), 吃好了: on({ hand: rest, drawn: 'N', melds }), 打完: on({ hand: rest, melds }),
  }, '等', [['問吃', 'chow', [1200, '選框']], ['選框', '第 2 種', [300, '吃好了']], ['吃好了', '打 N', [200, '打完']]], { brain: brainOf({ claim: () => chow(1, 2), turn: () => play('N') }) });
  await s.run(600);
  await s.go('問吃', 4000);
  assert.deepEqual(s.pressed, ['chow', '第 2 種', '選 N', '打 N']);
  assert.deepEqual(s.changes, ['等', '吃好了', '打完']);
  assert.deepEqual(s.memory.own.known, [['4s', '5s', '6s']]);
  assert.deepEqual(s.memory.tiles, tiles(rest));
});

test('真的電腦：五條有三種吃法，選留下二三四條的那一種', async () => {
  const rest = '1m 2m 3m 7m 8m 9m 2p 3p 4p 2s 3s 4s W', melds = ['5s 6s 7s', '', '', ''];
  const s = stage({
    等: on({ hand: CHOW }), 問吃: ASK_CHOW, 選框: on({ prompt: 'claim', buttons: 'pass', choices: [1500, 1600, 1700] }), 吃好了: on({ hand: rest, drawn: 'N', melds }),
  }, '等', [['問吃', 'chow', [300, '選框']], ['選框', '第 3 種', [300, '吃好了']]]);
  await s.run(600);
  await s.go('問吃', 1500);
  assert.deepEqual(s.pressed.slice(0, 2), ['chow', '第 3 種']);
  assert.match(s.pressed[2], /^選 [WN]$/, '打掉沒用的字牌');
  assert.deepEqual(s.memory.own.known, [['5s', '6s', '7s']]);
});

test('選擇框的數目跟想的不一樣：不亂選，按取消，記憶不變', async () => {
  const s = stage({ 等: on({ hand: CHOW }), 問吃: ASK_CHOW, 選框: on({ prompt: 'claim', buttons: 'pass', choices: [1500, 1600, 1700] }) }, '等', [['問吃', 'chow', [300, '選框']], ['選框', 'pass', [300, '等']]], { brain: brainOf({ claim: () => chow(1, 2) }) });
  await s.run(600);
  await s.go('問吃', 9000);
  assert.deepEqual(s.pressed, ['chow', 'pass']);
  assert.deepEqual(s.changes, ['等']);
});

test('吃被別人碰走：不改記憶，也不再按', async () => {
  const s = stage({ 等: on({ hand: CHOW }), 問吃: ASK_CHOW, 被碰走: on({ hand: CHOW }), 下一家摸牌: on({ hand: CHOW, wall: 49 }) }, '等', [['問吃', 'chow', [300, '被碰走'], [2000, '下一家摸牌']]], { brain: brainOf({ claim: () => chow(0, 1) }) });
  await s.run(600);
  await s.go('問吃', 4000);
  assert.deepEqual(s.pressed, ['chow']);
  assert.deepEqual(s.changes, ['等']);
  assert.deepEqual(s.memory.tiles, tiles(CHOW));
  assert.deepEqual([s.memory.claim, s.memory.own.known, s.memory.pending], [null, [], null]);
  assert.deepEqual(s.confirms, ['chow false']);
});

test('吃被碰走、那家馬上又打一張來問（鈕不同）：不能拿新的詢問當成吃還沒反應', async () => {
  const s = stage({ 等: on({ hand: PONG }), 問吃: ASK_CHOW, 問碰: ASK_PONG, 碰好了: on({ hand: AFTER, drawn: '9s', melds: MELD }) }, '等', [['問吃', 'chow', [300, '問碰']], ['問碰', 'pong', [300, '碰好了']]], {
    brain: brainOf({ claim: (v) => (v.state.lastDiscard?.value && v.state.lastDiscard.value.tile === '5s' ? chow(0, 1) : { type: 'pong', tile: 'C' }) }),
  });
  await s.run(600);
  await s.go('問吃', 4000);
  assert.deepEqual(s.pressed.slice(0, 2), ['chow', 'pong']);
  assert.deepEqual(s.changes, ['等', '碰好了']);
  assert.deepEqual(s.memory.own.known, [['C', 'C', 'C']], '沒吃到的那組不能記進去');
});

test('吃被碰走後，下一次詢問的鈕剛好一樣：那是新的一張牌，要馬上回答', async () => {
  const s = stage({
    等: on({ hand: CHOW }), 問吃: ASK_CHOW, 被碰走: on({ hand: CHOW }), 上家摸牌: on({ hand: CHOW, wall: 49 }),
    又問吃: on({ prompt: 'claim', buttons: 'chow pass', wall: 49, last: [3, '1p'], litTiles: lights(CHOW, '2p 3p') }),
  }, '等', [['問吃', 'chow', [300, '被碰走'], [1500, '上家摸牌']]], { brain: brainOf({ claim: (v) => (v.state.lastDiscard?.value && v.state.lastDiscard.value.tile === '5s' ? chow(0, 1) : { type: 'pass' }) }) });
  await s.run(600);
  await s.go('問吃', 3000);
  const asked = s.fake.now;
  await s.go('又問吃', 1000);
  assert.deepEqual(s.pressed.slice(0, 2), ['chow', 'pass'], `${s.fake.now - asked} 毫秒了還沒回答`);
});

test('按了吃、馬上跳出彈窗，關掉才發現沒吃到：沒看到結果就不能改記憶', async () => {
  const s = stage({ 等: on({ hand: CHOW }), 問吃: ASK_CHOW, 彈窗: off('popup', 'close'), 沒吃到: on({ hand: CHOW, wall: 49 }) }, '等', [['問吃', 'chow', [300, '彈窗']], ['彈窗', 'close', [300, '沒吃到']]], { brain: brainOf({ claim: () => chow(0, 1) }) });
  await s.run(600);
  await s.go('問吃', 5000);
  assert.deepEqual(s.pressed, ['chow', 'close']);
  assert.deepEqual([s.memory.claim, s.memory.own.known], [null, []]);
  assert.deepEqual(s.memory.tiles, tiles(CHOW));
});

test('暗槓 → 補牌 → 打牌：看到補牌才記下暗槓，之後知道自己有一組副露', async () => {
  const hand = `${AFTER} E E E`, melds = ['E back back back', '', '', ''];
  /** @type {string[][][]} */
  const own = [];
  const s = stage({
    輪到我: on({ hand, drawn: 'E', prompt: 'turn', buttons: 'kong pass' }), 還沒補牌: on({ hand: AFTER }), 補牌: on({ hand: AFTER, drawn: '9s', wall: 49 }), 打完: on({ hand: AFTER, wall: 49, melds }),
  }, '輪到我', [['輪到我', 'kong', [200, '還沒補牌'], [800, '補牌']], ['補牌', '打 9s', [200, '打完']]], {
    brain: brainOf({ turn: (v) => { own.push(v.own); return v.drawn === 'E' ? { type: 'concealedKong', tile: 'E' } : play('9s'); } }),
  });
  await s.run(4000);
  assert.deepEqual(s.pressed, ['kong', '選 9s', '打 9s']);
  assert.deepEqual(s.changes, ['補牌'], '槓完剩哪些牌算得出來，打掉補進來的那張之後還是一樣');
  assert.deepEqual(own, [[], [['E', 'back', 'back', 'back']]]);
  assert.deepEqual(s.memory.tiles, tiles(AFTER));
});

// ---- 報聽 ----

test('真的電腦：報聽 → 之後摸什麼打什麼 → 自摸', async () => {
  const badges = [1, 0, 0, 0], dim = '? 8p 3s 4s';
  const s = stage({
    摸西: on({ hand: TENPAI, drawn: 'W', prompt: 'turn', buttons: 'ready pass' }), 聽按下去: on({ hand: TENPAI, drawn: 'W', prompt: 'turn', buttons: 'ready* pass' }), 打完: on({ hand: TENPAI, badges }),
    摸九筒: on({ hand: dim, drawn: '9p', wall: 46, badges }), 又打完: on({ hand: dim, wall: 46, badges }), 摸五條: on({ hand: dim, drawn: '5s', wall: 42, badges, prompt: 'turn', buttons: 'win pass' }), 胡了: on({ wall: 42, coins: 2600, badges }),
  }, '摸西', [['摸西', 'ready', [200, '聽按下去']], ['聽按下去', '打 W', [200, '打完']], ['摸九筒', '打 9p', [200, '又打完']], ['摸五條', 'win', [400, '胡了']]]);
  await s.run(2000);
  assert.deepEqual(s.pressed, ['ready', '選 W', '打 W']);
  await s.go('摸九筒', 1500);
  await s.go('摸五條', 2000);
  assert.deepEqual(s.pressed.slice(3), ['選 9p', '打 9p', 'win']);
  assert.deepEqual(s.changes, ['打完'], '打出去了才算報聽，之後手牌鎖住');
  assert.deepEqual(s.memory.ready, { tiles: tiles(TENPAI), melds: 0 });
  const end = s.fake.log.find((e) => e.t === 'handEnd');
  assert.deepEqual([end?.coins, end?.ready, end?.tenpai, end?.winner], [[2000, 2600], true, true, 0]);
  assert.equal(s.fake.log.filter((e) => e.t === 'tenpai').length, 1, '一局只記一次聽牌');
});

test('聽鈕怎麼按都沒反應：牌照打，但不算報聽', async () => {
  const s = stage({ 摸西: on({ hand: TENPAI, drawn: 'W', prompt: 'turn', buttons: 'ready pass' }), 打完: on({ hand: TENPAI }) }, '摸西', [['摸西', '打 W', [200, '打完']]], { brain: brainOf({ turn: () => play('W', true) }) });
  // 改成 pressed: false：這種排法看得出聽鈕按下去了沒
  s.fake.adapter.read = ((read) => async (/** @type {any} */ im, /** @type {any} */ want) => { const r = await read(im, want); for (const b of r.buttons ?? []) if (b.action === 'ready') b.pressed = false; return r; })(s.fake.adapter.read);
  await s.run(6500);
  assert.deepEqual(s.pressed, ['ready', 'ready', 'ready', '選 W', '打 W']);
  assert.ok(s.times('ready')[1] - s.times('ready')[0] >= 1400, '鈕變得慢：太早再按就變成取消聽');
  assert.equal(s.memory.ready, null);
  assert.deepEqual(s.memory.tiles, tiles(TENPAI));
});

test('報聽後暗槓：看到補牌才改聽牌手，之後照樣摸什麼打什麼', async () => {
  const hand = '1m 2m 3m 7m 8m 9m 2p 3p 4p 3s 4s 9s 9s E E E', rest = '1m 2m 3m 7m 8m 9m 2p 3p 4p 3s 4s 9s 9s', badges = [1, 0, 0, 0];
  const s = stage({
    摸東: on({ hand, drawn: 'E', prompt: 'turn', buttons: 'kong pass', badges }), 還沒補牌: on({ hand: rest, badges }), 補牌: on({ hand: rest, drawn: '9p', wall: 49, badges }), 打完: on({ hand: rest, wall: 49, badges }),
  }, '摸東', [['摸東', 'kong', [200, '還沒補牌'], [800, '補牌']], ['補牌', '打 9p', [200, '打完']]]);
  s.memory.ready = { tiles: tiles(hand), melds: 0 };
  await s.run(150);
  s.changes.length = 0;
  await s.run(4000);
  assert.deepEqual(s.pressed, ['kong', '選 9p', '打 9p']);
  assert.deepEqual(s.changes, ['補牌']);
  assert.deepEqual(s.memory.ready, { tiles: tiles(rest), melds: 1 });
});

/** 報聽了，別人打出胡牌張；按胡後胡鈕先暗掉、按鈕列還留著 */
const RON = { 等: on({ hand: TENPAI, badges: [1, 0, 0, 0] }), 問胡: on({ prompt: 'claim', buttons: 'win pass', last: [2, '5s'], badges: [1, 0, 0, 0] }), 胡鈕暗了: on({ prompt: 'claim', buttons: 'pass', badges: [1, 0, 0, 0] }) };

test('報聽後別人打出胡牌張：按胡；按鈕列還留著，3 秒內不能按「不要」', async () => {
  const s = stage(RON, '等', [['問胡', 'win', [300, '胡鈕暗了']]]);
  s.memory.ready = { tiles: tiles(TENPAI), melds: 0 };
  await s.run(600);
  await s.go('問胡', 2900);
  assert.deepEqual(s.pressed, ['win']);
  await s.run(2000);
  assert.equal(s.pressed[1], 'pass', '3 秒後還在問，才按不要');
  assert.ok(s.times('pass')[0] - s.times('win')[0] >= 3000);
});

test('按胡沒反應、重按才成功：3 秒要從最後一次按胡算起', async () => {
  const s = stage(RON, '等', [['問胡', 'win'], ['問胡', 'win'], ['問胡', 'win', [200, '胡鈕暗了']]]);
  s.memory.ready = { tiles: tiles(TENPAI), melds: 0 };
  await s.run(600);
  await s.go('問胡', 8000);
  const wins = s.times('win'), pass = s.times('pass')[0];
  assert.equal(wins.length, 3);
  assert.ok(pass - wins[2] >= 3000, `最後一次按胡之後 ${pass - wins[2]} 毫秒就按了不要`);
});

test('按了胡、跳出彈窗：看不到胡成了沒，不能記成按成功；關掉後胡鈕還亮著就再按，跳出慶祝畫面才算', async () => {
  const s = stage({ ...RON, 彈窗: off('popup', 'close'), 慶祝: off('unknown') }, '等', [['問胡', 'win', [300, '彈窗']], ['彈窗', 'close', [300, '問胡']], ['問胡', 'win', [300, '慶祝']]]);
  s.memory.ready = { tiles: tiles(TENPAI), melds: 0 };
  await s.run(600);
  await s.go('問胡', 8000);
  assert.deepEqual(s.pressed, ['win', 'close', 'win']);
  assert.deepEqual(s.confirms, ['win false', 'win true']);
});

test('按了「不要」、跳出彈窗或認不得的畫面：看不到結果，不能記成按成功', async () => {
  for (const screen of /** @type {const} */ (['popup', 'unknown'])) {
    const s = stage({ 等: on({ hand: PONG }), 問碰: ASK_PONG, 蓋住: off(screen) }, '等', [['問碰', 'pass', [100, '蓋住']]], { brain: brainOf({}) });
    await s.run(600);
    await s.go('問碰', 3000);
    assert.deepEqual([s.pressed, s.confirms], [['pass'], ['pass false']], screen);
  }
});

// ---- 不要 ----

test('按完「不要」緊接著另一個詢問（鈕不同）：不能再按一次「不要」，要看新的', async () => {
  const s = stage({
    等: on({ hand: TENPAI }), 問碰: on({ prompt: 'claim', buttons: 'pong pass', last: [1, '9s'], litTiles: lights(TENPAI, '9s') }), 問胡: on({ prompt: 'claim', buttons: 'win pass', last: [3, '5s'] }), 胡了: on({}),
  }, '等', [['問碰', 'pass', [200, '問胡']], ['問胡', 'win', [300, '胡了']]], { brain: brainOf({}) });
  await s.run(600);
  await s.go('問碰', 3000);
  assert.deepEqual(s.pressed, ['pass', 'win']);
  assert.ok(s.times('win')[0] - s.times('pass')[0] < 700, '新的詢問馬上回答');
  assert.deepEqual(s.changes, ['等']);
});

test('按完「不要」緊接著鈕一樣、但有人摸過牌的詢問：也是新的一次', async () => {
  const ask = { prompt: /** @type {const} */ ('claim'), buttons: 'pong pass' };
  const s = stage({ 等: on({ hand: PONG }), 問碰: on({ ...ask, last: [1, 'C'] }), 又問碰: on({ ...ask, wall: 49, last: [2, 'C'] }), 碰好了: on({ hand: AFTER, drawn: '9s', wall: 49, melds: MELD }) }, '等', [['問碰', 'pass', [200, '又問碰']], ['又問碰', 'pong', [300, '碰好了']]], {
    brain: brainOf({ claim: (v) => (v.state.lastDiscard?.value && v.state.lastDiscard.value.seat === 2 ? { type: 'pong', tile: 'C' } : { type: 'pass' }) }),
  });
  await s.run(600);
  await s.go('問碰', 1200);
  assert.deepEqual(s.pressed, ['pass', 'pong']);
  assert.deepEqual(s.changes, ['等', '碰好了']);
});

test('「不要」真的沒按到：隔 0.7 秒以上再按一次', async () => {
  const s = stage({ 等: on({ hand: PONG }), 問碰: ASK_PONG }, '等', [['問碰', 'pass'], ['問碰', 'pass', [200, '等']]], { brain: brainOf({}) });
  await s.run(600);
  await s.go('問碰', 3000);
  assert.deepEqual(s.pressed, ['pass', 'pass']);
  assert.ok(s.times('pass')[1] - s.times('pass')[0] >= 700);
  assert.deepEqual(s.changes, ['等']);
});

// ---- 中途啟動、換局 ----

test('程式中途啟動，第一張畫面就在問要不要碰：讀畫面上的手牌來決定', async () => {
  const s = stage({ 問碰: { ...ASK_PONG, hand: seen(tiles(PONG)), drawn: seen('') }, 碰好了: on({ hand: AFTER, drawn: '9s', melds: MELD }), 打完: on({ hand: AFTER, melds: MELD }) }, '問碰', [['問碰', 'pong', [300, '碰好了']], ['碰好了', '打 9s', [200, '打完']]]);
  await s.run(3000);
  assert.deepEqual(s.pressed, ['pong', '選 9s', '打 9s']);
  assert.deepEqual(s.changes, ['碰好了', '打完']);
  assert.deepEqual(s.memory.tiles, tiles(AFTER));
});

/** 詢問時牌會變暗，手牌讀不全 @param {string} hand @returns {Scene} */
const dimAsk = (hand) => ({ ...ASK_PONG, hand: seen(tiles(hand)), drawn: seen('') });

test('中途啟動、第一個詢問手牌讀不清楚：不吃不碰，之後看清楚了才記下手牌', async () => {
  const s = stage({ 問碰: dimAsk(PONG.replace('5m', '?')), 等: on({ hand: PONG }) }, '問碰', [['問碰', 'pass', [300, '等']]]);
  await s.run(2000);
  assert.deepEqual(s.pressed, ['pass']);
  assert.deepEqual(s.changes, ['等']);
  assert.deepEqual(s.memory.tiles, tiles(PONG));
});

test('中途啟動、同一個詢問手牌讀得跳來跳去：還是同一次詢問，不能馬上又按一次「不要」', async () => {
  const s = stage({ 問碰: dimAsk(PONG.replace('5m', '?')), 還在問: dimAsk(PONG.replace('8p', '?')), 等: on({ hand: PONG }) }, '問碰', [['問碰', 'pass', [100, '還在問'], [600, '等']]]);
  await s.run(2000);
  assert.deepEqual(s.pressed, ['pass']);
});

/** 上一局快打完；新的一局第一個畫面就在問 */
const NEXT = { 上一局: on({ hand: CHOW, wall: 12, rivers: ['1m 2m 3m 4m 5m', '1p 2p 3p 4p 5p', '1s 2s 3s 4s 5s', 'E S W N'] }), 新局問碰: on({ prompt: 'claim', buttons: 'pong pass', wall: 63, hand: PONG, rivers: ['', 'C', '', ''], last: [1, 'C'], litTiles: lights(PONG, 'C') }) };

test('換局：不能拿上一局的手牌、副露回答新局的詢問', async () => {
  /** @type {View[]} */
  const views = [];
  const s = stage(NEXT, '上一局', [], { brain: brainOf({ claim: (v) => { views.push(v); return { type: 'pong', tile: 'C' }; } }) });
  await s.run(600);
  assert.deepEqual(s.memory.tiles, tiles(CHOW));
  s.memory.own.known.push(['E', 'E', 'E']);
  await s.go('新局問碰', 450);
  assert.deepEqual(views.map((v) => v.hand), [tiles(PONG)]);
  assert.deepEqual(s.pressed, ['pong']);
  assert.deepEqual([s.memory.hand, s.memory.tiles, s.memory.own.known], [2, null, []]);
});

test('真的電腦：上一局碰過、打過，換局後用新的牌打', async () => {
  const last = { wall: 12, melds: MELD, rivers: ['1m 2m 3m 4m 5m', '1p 2p 3p 4p 5p', '1s 2s 3s 4s 5s', 'E S W N'] }, next = { wall: 63, rivers: ['', '', '', ''] };
  const s = stage({
    上一局: on({ ...last, hand: AFTER, drawn: 'E' }), 上一局打完: on({ ...last, hand: AFTER }), 新局: on({ ...next, hand: TENPAI, drawn: 'W', prompt: 'turn', buttons: 'ready pass' }), 聽按下去: on({ ...next, hand: TENPAI, drawn: 'W', prompt: 'turn', buttons: 'ready* pass' }), 打完: on({ ...next, hand: TENPAI, badges: [1, 0, 0, 0] }),
  }, '上一局', [['上一局', '打 E', [200, '上一局打完']], ['新局', 'ready', [200, '聽按下去']], ['聽按下去', '打 W', [200, '打完']]]);
  await s.run(2000);
  await s.go('新局', 3000);
  assert.deepEqual(s.pressed, ['選 E', '打 E', 'ready', '選 W', '打 W']);
  assert.deepEqual([s.memory.hand, s.memory.own.known, s.memory.melds[1]], [2, [], []]);
  assert.deepEqual(s.memory.ready, { tiles: tiles(TENPAI), melds: 0 });
});

test('換局：上一局報聽了，新局的詢問不能當成還在聽牌', async () => {
  const s = stage(NEXT, '上一局', [], { brain: brainOf({ claim: () => ({ type: 'pong', tile: 'C' }) }) });
  s.memory.ready = { tiles: tiles(CHOW), melds: 0 };
  await s.run(600);
  await s.go('新局問碰', 450);
  assert.deepEqual(s.pressed, ['pong']);
  assert.equal(s.memory.ready, null);
});

test('換局：上一局報聽了，新局輪到自己要重新想，不能摸什麼打什麼', async () => {
  const s = stage({ ...NEXT, 新局輪到我: on({ hand: PONG, drawn: 'W', wall: 63, rivers: ['', '', '', ''] }), 打完: on({ hand: PONG.replace('9s', 'W'), wall: 63, rivers: ['9s', '', '', ''] }) }, '上一局', [['新局輪到我', '打 9s', [200, '打完']]], { brain: brainOf({ turn: () => play('9s') }) });
  s.memory.ready = { tiles: tiles(CHOW), melds: 0 };
  await s.run(600);
  await s.go('新局輪到我', 2000);
  assert.deepEqual(s.pressed, ['選 9s', '打 9s']);
  assert.equal(s.memory.ready, null);
});

// ---- 牌桌外 ----

const STAKES = seen({ base: 100, perTai: 50 }), HIGH = seen({ base: 1000, perTai: 500 });

test('一將結束：底台對就按「再玩一局」，沒反應隔 3 秒再按，上桌後照常打', async () => {
  const s = stage({ 結算: off('matchEnd', 'again', { stakes: STAKES }), 配桌: off('unknown'), 輪到我: on({ hand: PONG, drawn: 'W' }), 打完: on({ hand: PONG }) }, '結算', [['結算', 'again'], ['結算', 'again', [500, '配桌'], [3000, '輪到我']], ['輪到我', '打 W', [200, '打完']]], { brain: brainOf({ turn: () => play('W') }) });
  await s.run(10000);
  assert.deepEqual(s.pressed, ['again', 'again', '選 W', '打 W']);
  assert.ok(s.times('again')[1] - s.times('again')[0] >= 3000);
  assert.deepEqual(s.changes, ['打完']);
});

test('一將結束：底台不對就不按「再玩一局」；結算畫面看不到底台，用這桌記得的', async () => {
  for (const [stakes, more, pressed] of /** @type {const} */ ([[[100, 50], { stakes: HIGH }, []], [[1000, 500], {}, []], [[100, 50], {}, ['again']]])) {
    const s = stage({ 等: on({ hand: PONG, stakes: [...stakes] }), 結算: off('matchEnd', 'again', more), 配桌: off('unknown') }, '等', [['結算', 'again', [300, '配桌']]], { brain: brainOf({}) });
    await s.run(600);
    await s.go('結算', 8000);
    assert.deepEqual(s.pressed, [...pressed], `這桌 ${stakes}，結算畫面 ${JSON.stringify(more)}`);
    assert.equal(s.fake.log.filter((e) => e.t === 'wait' && /1000底500台/.test(e.reason)).length, pressed.length ? 0 : 1, '說明原因，只記一次');
  }
});

test('彈窗：按關閉、不碰旁邊的付費鈕；關掉後用記得的手牌繼續', async () => {
  const buy = { ...lit('buy')[0], x: 1000, size: { w: 200, h: 80 } };
  /** @type {any} */
  let hand = null;
  const s = stage({ 等: on({ hand: PONG }), 彈窗: off('popup', '', { buttons: [buy, ...lit('close')] }), 問碰: ASK_PONG }, '等', [['彈窗', 'close', [300, '問碰']], ['問碰', 'pass', [200, '等']]], { brain: brainOf({ claim: (v) => { hand = v.hand; return { type: 'pass' }; } }) });
  await s.run(600);
  await s.go('彈窗', 4000);
  assert.deepEqual(s.pressed, ['close', 'pass']);
  assert.deepEqual(hand, tiles(PONG));
  assert.deepEqual(s.changes, ['等']);
});

test('彈窗：關閉的位置落在付費鈕範圍裡，就不點', async () => {
  const s = stage({ 彈窗: off('popup', '', { buttons: [...lit('close'), { ...lit('buy')[0], x: 830, size: { w: 200, h: 80 } }] }) }, '彈窗');
  await s.run(8000);
  assert.deepEqual(s.pressed, []);
  assert.ok(s.fake.log.some((e) => e.t === 'missing'));
});

test('牌桌上的提示面板：先關掉再打牌，關不掉也不一直按', async () => {
  const s = stage({ 輪到我: on({ hand: PONG, drawn: 'W', buttons: 'close' }), 打完: on({ hand: PONG, buttons: 'close' }) }, '輪到我', [['輪到我', '打 W', [200, '打完']]], { brain: brainOf({ turn: () => play('W') }) });
  await s.run(8000);
  assert.deepEqual(s.pressed, ['close', '選 W', '打 W']);
  assert.deepEqual(s.changes, ['打完']);
});

test('大廳 → 選桌（只選設定的底台）→ 上桌', async () => {
  const row = { ...lit('pickTable')[0], x: 950, stakes: { base: 100, perTai: 50 } };
  const s = stage({ 大廳: off('lobby', 'pickTable'), 選桌: off('pick', '', { buttons: [row] }), 等: on({ hand: PONG }) }, '大廳', [['大廳', 'pickTable', [800, '選桌']], ['選桌', 'pickTable', [1500, '等']]]);
  await s.run(12000);
  assert.deepEqual(s.fake.clicks.map((k) => k.x), [900, 950]);
  assert.ok(s.fake.clicks[1].at - s.fake.clicks[0].at >= 3000);
  assert.deepEqual(s.changes, ['等']);
  assert.deepEqual(s.memory.tiles, tiles(PONG));
});

test('選桌頁找不到設定的底台：不點', async () => {
  for (const buttons of [[], [{ ...lit('pickTable')[0], stakes: { base: 1000, perTai: 500 } }], lit('pickTable')]) {
    const s = stage({ 選桌: off('pick', '', { buttons }) }, '選桌');
    await s.run(8000);
    assert.deepEqual(s.pressed, []);
    assert.ok(s.fake.log.some((e) => e.t === 'wait' && /100底50台/.test(e.reason)));
  }
});

test('認不得的畫面：不點，一分鐘只存一次截圖，記憶留著', async () => {
  const s = stage({ 等: on({ hand: PONG }), 不認得: off('unknown', 'again close pickTable') }, '等');
  /** @type {string[]} */
  const shots = [];
  s.fake.io.snapshot = (name) => { shots.push(name); };
  await s.run(600);
  await s.go('不認得', 50000);
  assert.deepEqual([s.pressed, shots], [[], ['unknown']]);
  await s.go('等');
  assert.deepEqual(s.changes, ['等']);
});

// ---- 出狀況 ----

test('打牌後截圖連續失敗：每 2 秒再試，恢復後看到結果才改記憶，不重打', async () => {
  const s = stage({ 輪到我: on({ hand: PONG, drawn: 'W' }), 打完: on({ hand: PONG }) }, '輪到我', [['輪到我', '打 W', [200, '打完']]], { brain: brainOf({ turn: () => play('W') }) });
  await s.run(300);
  assert.deepEqual(s.pressed, ['選 W', '打 W']);
  const { capture } = s.fake.io, from = s.fake.now;
  let bad = 4;
  s.fake.io.capture = async () => { if (bad-- > 0) throw new Error('視窗縮小'); return capture(); };
  assert.equal(s.memory.tiles, null);
  await s.run(1);
  assert.ok(s.fake.now - from >= 8000);
  assert.deepEqual(s.memory.tiles, tiles(PONG));
  await s.run(2000);
  assert.deepEqual(s.pressed, ['選 W', '打 W']);
  assert.deepEqual(s.fake.log.filter((e) => e.t === 'note').map((e) => e.text.slice(0, 4)), ['截圖失敗', '視窗恢復'], '失敗、恢復各記一筆');
});

test('被切成代打：先按「取消代打」，沒反應隔 0.7 秒再按，取消後自己打', async () => {
  const s = stage({ 代打中: on({ hand: PONG, drawn: 'W', prompt: 'turn', buttons: 'ready pass cancelAuto' }), 輪到我: on({ hand: PONG, drawn: 'W' }), 打完: on({ hand: PONG }) }, '代打中', [['代打中', 'cancelAuto'], ['代打中', 'cancelAuto', [200, '輪到我']], ['輪到我', '打 W', [200, '打完']]], { brain: brainOf({ turn: () => play('W') }) });
  await s.run(5000);
  assert.deepEqual(s.pressed, ['cancelAuto', 'cancelAuto', '選 W', '打 W']);
  assert.ok(s.times('cancelAuto')[1] - s.times('cancelAuto')[0] >= 700);
  assert.deepEqual(s.changes, ['打完']);
});

test('等別人時被切成代打：也要取消；系統代打掉的牌要記得', async () => {
  const after = PONG.replace('9s', 'W');
  const s = stage({
    等: on({ hand: PONG }), 代打中: on({ hand: PONG, drawn: 'W', wall: 49, buttons: 'cancelAuto' }), 代打掉九條: on({ hand: after, wall: 49, buttons: 'cancelAuto' }), 取消了: on({ hand: after, wall: 49 }),
  }, '等', [['代打掉九條', 'cancelAuto', [200, '取消了']]], { brain: brainOf({ turn: () => play('W') }) });
  await s.run(600);
  await s.go('代打中', 150);
  await s.go('代打掉九條', 2000);
  assert.deepEqual(s.pressed, ['cancelAuto']);
  assert.deepEqual(s.changes, ['等', '代打掉九條']);
  assert.deepEqual(s.memory.tiles, tiles(after));
});

// ---- 只顯示建議 ----

test('只顯示建議：建議打一萬、使用者打九條，記憶跟著真的打掉的', async () => {
  const after = PONG.replace('9s', 'W');
  const s = stage({ 等: on({ hand: PONG }), 輪到我: on({ hand: PONG, drawn: 'W' }), 打完: on({ hand: after, wall: 49 }) }, '等', [], { enabled: false, brain: brainOf({ turn: () => play('1m') }) });
  await s.run(600);
  await s.go('輪到我', 3000);
  await s.go('打完');
  assert.deepEqual(s.fake.shown, ['建議 打 一萬']);
  assert.equal(s.fake.clicks.length, 0);
  assert.deepEqual(s.changes, ['等', '打完']);
  assert.deepEqual(s.memory.tiles, tiles(after));
});

test('只顯示建議：建議不要、使用者自己碰了，知道是碰，打完後手牌也對', async () => {
  /** @type {any[]} */
  const seenBy = [];
  const s = stage({ 等: on({ hand: PONG }), 問碰: ASK_PONG, 碰好了: on({ hand: AFTER, drawn: '9s' }), 打完: on({ hand: AFTER, melds: MELD }) }, '等', [], { enabled: false, brain: brainOf({ turn: (v, m) => { seenBy.push([v.own, m.claim?.kind, m.claim?.claimed]); return play('9s'); } }) });
  await s.run(600);
  await s.go('問碰', 1500);
  await s.go('碰好了', 1500);
  await s.go('打完');
  assert.deepEqual(s.fake.shown, ['建議 不要', '建議 打 九條']);
  assert.equal(s.fake.clicks.length, 0);
  assert.deepEqual(seenBy, [[[['C', 'C', 'C']], 'pong', 'C']], '副露還沒讀到時用記得的');
  assert.deepEqual(s.changes, ['等', '碰好了', '打完']);
  assert.deepEqual(s.memory.tiles, tiles(AFTER));
});

test('只顯示建議：使用者自己選吃法吃了，照手上少掉的兩張知道吃了哪一種', async () => {
  const s = stage({ 等: on({ hand: CHOW }), 問吃: ASK_CHOW, 吃好了: on({ hand: '1m 2m 3m 7m 8m 9m 2p 3p 4p 2s 3s 7s W', drawn: 'N' }) }, '等', [], { enabled: false, brain: brainOf({ turn: () => play('N') }) });
  await s.run(600);
  await s.go('問吃');
  await s.go('吃好了');
  assert.equal(s.fake.clicks.length, 0);
  assert.deepEqual(s.memory.own.known, [['4s', '5s', '6s']]);
  assert.deepEqual([s.memory.claim?.kind, s.memory.claim?.claimed], ['chow', '5s']);
});

test('只顯示建議：下一次詢問的鈕剛好一樣，也要再給建議，並記得這次問的是哪張', async () => {
  const hand = '1m 2m 3m 5m 6m 2p 3p 4p 7p 8p 3s 4s 9s 9s C C', ask = { prompt: /** @type {const} */ ('claim'), buttons: 'pong pass' };
  const s = stage({ 等: on({ hand }), 問九條: on({ ...ask, last: [1, '9s'], litTiles: lights(hand, '9s') }), 問紅中: on({ ...ask, wall: 49, last: [2, 'C'], litTiles: lights(hand, 'C') }), 碰好了: on({ hand: hand.replace(' 9s C C', ''), drawn: '9s', wall: 49 }) }, '等', [], { enabled: false, brain: brainOf({ turn: () => play('9s') }) });
  for (const name of ['等', '問九條', '等', '問紅中', '碰好了']) await s.go(name);
  assert.equal(s.fake.clicks.length, 0);
  assert.deepEqual(s.fake.shown, ['建議 不要', '建議 不要', '建議 打 九條']);
  assert.deepEqual([s.memory.claim?.kind, s.memory.claim?.claimed], ['pong', 'C']);
});

test('只顯示建議：使用者自己報聽，看到頭上的「聽」就進入報聽；之後建議摸打、自摸', async () => {
  const badges = [1, 0, 0, 0], dim = '? 8p 3s 4s';
  const s = stage({
    摸西: on({ hand: TENPAI, drawn: 'W', prompt: 'turn', buttons: 'ready pass' }), 打完: on({ hand: TENPAI }), 報聽了: on({ hand: TENPAI, badges }),
    摸九筒: on({ hand: dim, drawn: '9p', wall: 46, badges }), 又打完: on({ hand: dim, wall: 46, badges }), 摸五條: on({ hand: dim, drawn: '5s', wall: 42, badges, prompt: 'turn', buttons: 'win pass' }),
  }, '摸西', [], { enabled: false });
  await s.run(1500);
  await s.go('打完');
  assert.equal(s.memory.ready, null, '還沒看到標記');
  for (const name of ['報聽了', '摸九筒', '又打完', '摸五條']) await s.go(name);
  assert.deepEqual(s.memory.ready, { tiles: tiles(TENPAI), melds: 0 });
  assert.deepEqual(s.fake.shown, ['建議 聽 西', '建議 打 九筒', '建議 自摸']);
  assert.equal(s.fake.clicks.length, 0);
});

// ---- run(stop) ----

/** 太久還不停就讓測試失敗，不要卡死 @param {() => boolean} stop */
const limited = (stop) => { let n = 0; return () => { assert.ok(n++ < 400, 'run() 一直不停'); return stop(); }; };
const TURN = { 輪到我: on({ hand: PONG, drawn: 'W' }), 打完: on({ hand: PONG, wall: 49 }) };

test('run：叫停時輪到自己、牌還沒打出去就先打完；沒事時馬上停', async () => {
  const s = stage(TURN, '輪到我', [['輪到我', '打 W', [500, '打完']]], { brain: brainOf({ turn: () => play('W') }) });
  await s.c.run(limited(() => s.fake.clicks.length > 0 || s.c.phase === 'myTurn'));
  assert.deepEqual(s.pressed, ['選 W', '打 W']);
  assert.deepEqual([s.memory.pending, s.memory.tiles, s.c.phase], [null, tiles(PONG), 'waiting'], '看到打出去了才停');
  const { length } = s.fake.asked;
  await s.c.run(limited(() => true));
  assert.equal(s.fake.asked.length, length, '本來就沒事：不再看畫面');
});

test('run：讀取一直丟例外也不結束，同樣的錯只記一次；恢復後接著確認剛才打的牌', async () => {
  const s = stage(TURN, '輪到我', [['輪到我', '打 W', [500, '打完']]], { brain: brainOf({ turn: () => play('W') }) }), { read } = s.fake.adapter;
  let bad = 0;
  s.fake.adapter.read = async (im, want) => {
    if (s.fake.clicks.length === 2 && bad < 10) { bad++; throw new Error('讀取失敗'); }
    return read(im, want);
  };
  await s.c.run(limited(() => bad >= 10));
  assert.equal(bad, 10);
  assert.equal(s.fake.log.filter((e) => e.t === 'error').length, 1);
  assert.deepEqual(s.pressed, ['選 W', '打 W'], '出錯時沒有亂按，恢復後也不重打');
  assert.deepEqual([s.memory.pending, s.memory.tiles], [null, tiles(PONG)]);
});
