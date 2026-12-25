// @ts-check
/** 網站規則（sites/<網站>/rules.js）真的影響合法動作與底台；還有不確定的項目（null）就不准自動點擊。 */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { claimRequest, turnRequest } from '../../src/assist/taiwan/legal.js';
import { Tracker } from '../../src/assist/taiwan/tracker.js';
import { HandEngine } from '../../src/core/taiwan/engine.js';
import { Rng } from '../../src/core/rng.js';
import { DEFAULT_RULES, createRules } from '../../src/core/taiwan/rules.js';
import { TILE_COUNT, kindOf } from '../../src/core/tiles.js';
import { createBrain } from '../../src/live/taiwan/brain.js';
import { createController } from '../../src/live/controller.js';
import { clickBan, rulesOf, unsureRules } from '../../src/live/site-rules.js';
import { randomAgent, stackWall } from '../core/helpers.js';
import { X, fakeTable, groups, memoryOf, runFor, table, tiles, view } from './helpers.js';

/** @typedef {import('../../src/core/contracts.js').Observation} Observation */

const SITES = readdirSync(new URL('../../sites/', import.meta.url), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
/** @type {Map<string, any>} 每個網站的 rules.js */
const modules = new Map(await Promise.all(SITES.map(async (site) => /** @type {const} */ ([site, await import(`../../sites/${site}/rules.js`)]))));

test('每個網站的規則都通過 createRules()：名稱沒打錯、數值在範圍內，也沒有不確定的項目', () => {
  assert.ok(SITES.includes('godcome') && SITES.includes('sandbox'));
  for (const [site, { rules }] of modules) {
    assert.deepEqual(unsureRules(rules), [], site);
    assert.deepEqual(rulesOf(rules), createRules(rules), site);
  }
});

test('現有網站的規則跟以前寫死的一樣（只差抽成）：接上之後打法不變', () => {
  for (const [site, { rules }] of modules) assert.deepEqual({ ...rulesOf(rules), feePercent: 0 }, { ...DEFAULT_RULES }, site);
  assert.equal(rulesOf(modules.get('godcome').rules).feePercent, 15);
});

test('不確定的項目（null）：每一層都要找到，並說出是哪幾項；有的話不准自動點擊', () => {
  const site = (/** @type {any} */ rules, autoClick = true) => /** @type {any} */ ({ rules, defaults: { autoClick } });
  assert.equal(clickBan(site({ base: 100 })), null);
  assert.deepEqual(unsureRules({ base: null, perTai: 50 }), ['base']);
  assert.deepEqual(unsureRules(/** @type {any} */ ({ base: 100, tai: { eightFlowers: null, ready: 1, dealer: undefined }, flowerWins: null })), ['tai.eightFlowers', 'tai.dealer', 'flowerWins']);
  assert.match(String(clickBan(site({ base: 100, tai: { eightFlowers: null } }))), /tai\.eightFlowers/);
  assert.match(String(clickBan(site({ base: null, tai: { eightFlowers: null } }))), /base、tai\.eightFlowers/);
  assert.match(String(clickBan(site({ tai: null }))), /tai/);
  assert.notEqual(clickBan(site({}, false)), null, '網站自己設定不自動點');
  // 還能給建議：不確定的先用預設值
  assert.deepEqual(rulesOf(/** @type {any} */ ({ base: null, perTai: 20, tai: { eightFlowers: null, ready: 2 } })), createRules({ perTai: 20, tai: { ready: 2 } }));
});

test('規則項目的名稱打錯：啟動時就說，不會默默忽略', () => {
  const fake = fakeTable({ look: () => table({}) });
  fake.adapter.rules = /** @type {any} */ ({ base: 100, forbidKongFromUper: false });
  assert.throws(() => createController({ adapter: fake.adapter, io: fake.io }), /forbidKongFromUper/);
});

/** 吃碰後的輪次：引擎記在 turn 裡，看畫面是從副露推的 @param {any} engine @param {Observation} obs */
function claimOf(engine, obs) {
  const { afterClaim } = engine.turn;
  if (!afterClaim) return null;
  const m = /** @type {any} */ (obs.seats[0].melds.at(-1));
  return { kind: afterClaim, claimed: kindOf(m.claimedTile), base: Math.min(...m.tiles.map(kindOf)) };
}
/** 單數局：手上一堆刻子、上家有第四張（吃碰、明槓都遇得到）；雙數局：洗牌 @param {number} g */
const order = (g) => (g % 2 ? stackWall({ dealer: g % 4, hands: ['111m 111p 222s 333s CC PP', '', '', '1m 1p 2s 3s'] }) : new Rng(`rules/${g}`).shuffle(Array.from({ length: TILE_COUNT }, (_, i) => i)));
const sortedOptions = (/** @type {any} */ req) => (req?.options ?? []).map((/** @type {any} */ o) => JSON.stringify(Object.entries(o).sort())).sort();

/** 畫面上看不出「過水」，跟引擎比的時候先關掉 */
const SEEN = { passedWinRule: false, passedPongRule: false, ownDiscardClaimRule: false };
for (const [name, rules] of /** @type {[string, any][]} */ ([
  ['預設', {}], ['剩 20 張以下不能吃碰', { endgameClaimLimit: 20 }], ['剩幾張都能吃碰', { endgameClaimLimit: 0 }], ['可以明槓上家的牌', { forbidKongFromUpper: false }],
  ['吃碰後可以開槓', { forbidKongAfterClaim: false }], ['吃碰後打哪張都行', { forbidSwapCalling: false }], ['不能報聽', { allowReady: false }],
])) {
  test(`合法動作跟引擎算的一樣：${name}`, () => {
    const full = createRules({ ...SEEN, ...rules });
    let turns = 0, claims = 0, differs = 0;
    // 最後幾張才用得到的規則要打比較多局才遇得到
    for (let g = 0; g < 40 || (g < 600 && !differs && name !== '預設'); g++) {
      const engine = new HandEngine({ rules: full, dealer: g % 4, roundWind: 0, dealerStreak: 0, wallOrder: order(g), seed: `rules/${name}/${g}`, drawStep: true }).start();
      const agent = randomAgent(`${name}/${g}`, engine);
      let asked = -1;
      for (let step = 0; engine.phase !== 'end' && step < 600; step++) {
        const req = engine.pending()[0];
        // 引擎沒問：這張不能吃碰槓胡，看畫面算的也要一樣
        if (req.kind === 'draw') {
          const obs = /** @type {Observation} */ (engine.observe(0)), last = obs.lastDiscard;
          if (last && last.seat !== 0 && last.tile !== asked) {
            assert.equal(claimRequest(obs, last.seat, last.tile, { rules: full }), null);
            if (claimRequest(obs, last.seat, last.tile)) differs++;
          }
          engine.submit(req.seat, { type: 'draw' });
          continue;
        }
        if (req.seat === 0 && (req.kind === 'turn' || req.kind === 'claim')) {
          const obs = /** @type {Observation} */ (engine.observe(0));
          const [mine, plain] = [{ rules: full }, {}].map((o) => (req.kind === 'turn' ? turnRequest(obs, /** @type {any} */ (claimOf(engine, obs)), o) : claimRequest(obs, /** @type {number} */ (req.fromSeat), /** @type {number} */ (req.tile), o)));
          assert.deepEqual(sortedOptions(mine), sortedOptions(req));
          if (JSON.stringify(sortedOptions(plain)) !== JSON.stringify(sortedOptions(req))) differs++;
          if (req.kind === 'turn') turns++; else { claims++; asked = /** @type {number} */ (req.tile); }
        }
        engine.submit(req.seat, agent(req));
      }
    }
    assert.ok(turns > 100 && claims > 20, `${turns} ${claims}`);
    if (name === '預設') assert.equal(differs, 0); else assert.ok(differs > 0, '這條規則一次都沒用到，等於沒測');
  });
}

test('底台、留牌、圈數：還沒從畫面讀到之前用網站的規則', () => {
  const o = new Tracker({ rules: createRules({ base: 300, perTai: 100, reserveTiles: 14, rounds: 1 }) }).observation();
  assert.deepEqual([o.match.base, o.match.perTai, o.wall.reserve, o.wall.remaining - o.wall.drawable, o.match.roundsTotal], [300, 100, 14, 14, 1]);
  const d = new Tracker().observation();
  assert.deepEqual([d.match.base, d.match.perTai, d.wall.reserve, d.match.roundsTotal], [100, 50, 16, 4]);
  assert.deepEqual(createBrain({ rules: createRules({ base: 300, perTai: 100 }) }).advisor.tracker.stakes, { base: 300, perTai: 100 });
});

test('剛碰完、手上有四張一樣：網站准的才槓', () => {
  const claim = /** @type {const} */ ({ kind: 'pong', claimed: 'C', tiles: tiles('C C C'), rest: null, at: 0, confirmed: true });
  const ask = (/** @type {any} */ rules) => {
    const m = memoryOf({ wall: 40, own: { read: groups('C C C'), known: [] }, claim });
    return createBrain({ rules: createRules(rules) }).turn(view({ prompt: 'turn', hand: '1m 2m 3m 4m 5m 6m 5p 5p 7s 8s F F F', drawn: 'F', buttons: 'kong' }, m), m, new Set());
  };
  assert.equal(ask({})?.type, 'discard');
  assert.deepEqual(ask({ forbidKongAfterClaim: false }), { type: 'concealedKong', tile: 'F' });
});

/** 別人打紅中，手上兩張；剩 wall 張 @param {any} rules @param {number} wall */
async function askPong(rules, wall) {
  let done = false;
  const fake = fakeTable({
    look: () => (done ? table({ hand: '2m 3m 4m 5p 6p 7p 2s 3s 4s 6s 7s 8s 9p', wall }) : table({ hand: '2m 3m 4m 5p 6p 7p 2s 3s 4s 6s 7s 8s 9p 9p C C', prompt: 'claim', buttons: 'pong pass', last: [2, 'C'], wall, rivers: ['', '', '', ''], flowers: ['', '', '', ''], seatWind: 0, roundWind: 0, dealer: [0, 0] })),
    onClick: () => { done = true; },
  });
  fake.adapter.rules = rules;
  await runFor(createController({ adapter: fake.adapter, io: fake.io }), fake, 1500);
  return fake.clicks[0]?.x;
}
test('整條主控都照網站的規則：最後幾張不能吃碰的網站，不會去按碰', async () => {
  assert.equal(await askPong({ base: 100, perTai: 50 }, 8), X.pong);
  assert.equal(await askPong({ base: 100, perTai: 50, endgameClaimLimit: 10 }, 8), X.pass);
});
