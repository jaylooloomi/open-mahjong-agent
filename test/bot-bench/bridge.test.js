// 外部機器人橋接：中性資料、公平性、動作對回、退路與統計。不需要下載外部專案。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playDeal } from '../../scripts/deal-lab.js';
import { externalAgent, newStats } from '../../scripts/bot-bench/external-agent.mjs';
import { buildPayload, discardOrder, fallbackAction, safeAfterReady, toOurAction } from '../../scripts/bot-bench/payload.mjs';
import { playDealAsync } from '../../scripts/bot-bench/play.mjs';
import { clusterMean } from '../../scripts/bot-bench/eval.mjs';
import { createBot } from '../../src/ai/taiwan/bots.js';
import { HandEngine } from '../../src/core/taiwan/engine.js';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { kindOf } from '../../src/core/tiles.js';

const RULES = createRules({ rounds: 1 });
const DEALS = [];
{
  const match = new Match({ rules: RULES, seed: 'bot-bench-test' });
  const bots = [0, 1, 2, 3].map((s) => createBot('standard', { seed: `bot-${s}` }));
  while (!match.over && DEALS.length < 12) {
    const e = match.startHand();
    const deal = { t: 'deal', lib: 'test', id: DEALS.length, dealer: e.dealer, roundWind: e.roundWind, dealerStreak: e.dealerStreak, dice: e.dice.slice(), wall: e.wall.tiles.slice() };
    DEALS.push(deal);
    while (e.phase !== 'end') {
      const reqs = e.pending();
      const acts = reqs.map((r) => bots[r.seat].decide({ ...e.observe(r.seat), match: { roundWind: deal.roundWind, seed: 'test', handNumber: deal.id, dealer: deal.dealer, dealerStreak: deal.dealerStreak } }, r));
      reqs.forEach((r, i) => e.submit(r.seat, acts[i]));
    }
    match.finishHand();
  }
}

/** 打完所有牌局，每個決定都呼叫 visit(obs, req, deal) */
async function visitAll(visit) {
  for (const deal of DEALS) {
    const agents = [0, 1, 2, 3].map((s) => {
      const bot = createBot(['standard', 'fast', 'aggressive', 'cautious'][s], { seed: `bot-${s}` });
      return { decide: (obs, req) => { const a = bot.decide(obs, req); visit(obs, req, deal, a); return a; } };
    });
    await playDealAsync(deal, agents);
  }
}

test('playDealAsync 跟 deal-lab 的 playDeal 結果完全一樣', async () => {
  for (const deal of DEALS) {
    const make = () => ['standard', 'fast', 'fast', 'aggressive'].map((k, s) => createBot(k, { seed: `bot-${s}` }));
    const a = playDeal(deal, make());
    const b = await playDealAsync(deal, make().map((x) => ({ decide: async (o, r) => x.decide(o, r) })));
    assert.deepEqual(b, a);
  }
});

test('中性資料逐項對得上公開畫面', async () => {
  let decisions = 0; const kinds = new Set();
  await visitAll((obs, req) => {
    decisions++; kinds.add(req.kind);
    const p = buildPayload(obs, req);
    assert.equal(p.viewer, req.seat);
    assert.equal(p.remaining, obs.wall.remaining);
    assert.equal(p.drawable, obs.wall.drawable);
    assert.equal(p.reserve, obs.wall.reserve);
    for (const s of obs.seats) {
      const q = p.players[s.seat];
      assert.equal(q.wind, s.wind);
      assert.deepEqual(q.flowers, s.flowers.map(kindOf));
      assert.ok(q.flowers.every((k) => k >= 34 && k < 42));
      assert.equal(q.declared, !!s.ready.declared);
      assert.deepEqual(q.river, s.discards.filter((d) => !d.claimed).map((d) => kindOf(d.tile)));
      assert.equal(q.melds.length, s.melds.length);
      q.melds.forEach((m, i) => {
        const hidden = s.melds[i].kong === 'concealed' && s.seat !== req.seat;
        if (hidden) assert.equal(m.tiles, null);
        else assert.deepEqual(m.tiles, s.melds[i].tiles.map(kindOf).sort((a, b) => a - b));
      });
      if (s.seat !== req.seat) assert.equal(q.hand, null);
    }
    const mine = p.players[req.seat];
    assert.equal(mine.hand.reduce((a, b) => a + b, 0) + 3 * mine.melds.length, req.kind === 'turn' ? 17 : 16);
    if (req.kind !== 'turn') { assert.equal(p.lastDiscard, kindOf(req.tile)); assert.equal(p.discardPlayer, req.fromSeat); }
  });
  assert.ok(decisions > 200 && kinds.has('turn') && kinds.has('claim'));
});

test('出牌順序跟引擎實際發生的一致，宣告後沒人胡的牌才算安全', async () => {
  for (const deal of DEALS) {
    const actual = [];
    const engine = new HandEngine({ rules: RULES, dealer: deal.dealer, roundWind: deal.roundWind, dealerStreak: deal.dealerStreak, wallOrder: deal.wall, dice: deal.dice, seed: 'x' }).start();
    const bots = [0, 1, 2, 3].map((s) => createBot('fast', { seed: `bot-${s}` }));
    while (engine.phase !== 'end') {
      const reqs = engine.pending();
      const acts = reqs.map((r) => {
        const obs = { ...engine.observe(r.seat), match: { roundWind: deal.roundWind, seed: 'x', handNumber: deal.id, dealer: deal.dealer, dealerStreak: deal.dealerStreak } };
        assert.deepEqual(discardOrder(obs).map((d) => [d.seat, d.kind]), actual);
        return bots[r.seat].decide(obs, r);
      });
      reqs.forEach((r, i) => { if (acts[i].type === 'discard') actual.push([r.seat, kindOf(acts[i].tile)]); engine.submit(r.seat, acts[i]); });
    }
  }
  const d = (seat, kind, ready = false) => ({ seat, kind, ready, fromDrawn: false, claimed: false });
  assert.deepEqual(safeAfterReady([d(0, 1), d(1, 2, true), d(2, 9), d(3, 5), d(0, 9), d(1, 7)]), [[], [5, 9], [], []]);
});

test('公平性：換掉對手暗手、摸牌與暗槓的牌，送出去的內容一字不差', async () => {
  let checked = 0;
  await visitAll((obs, req) => {
    const fake = structuredClone(obs);
    for (const s of fake.seats) {
      if (s.seat === req.seat) continue;
      s.hand = [135, 134, 133]; s.drawn = 1; s.waits = [3]; s.handCount = 99;
      for (const m of s.melds) if (m.kong === 'concealed') m.tiles = [0, 1, 2, 3];
    }
    fake.wall = { ...fake.wall, tiles: [1, 2, 3], next: 7 };
    assert.equal(JSON.stringify(buildPayload(fake, req)), JSON.stringify(buildPayload(obs, req)));
    checked++;
  });
  assert.ok(checked > 200);
});

const OPTIONS = {
  turn: [{ type: 'tsumo' }, { type: 'concealedKong', kind: 3 }, { type: 'discard', tile: 20 }, { type: 'discard', tile: 20, ready: true }, { type: 'discard', tile: 40 }],
  claim: [{ type: 'ron' }, { type: 'pong' }, { type: 'kong' }, { type: 'chow', base: 4 }, { type: 'pass' }],
};

test('外部動作對回我們的合法選項', () => {
  const turn = { options: OPTIONS.turn };
  const claim = { options: OPTIONS.claim };
  assert.equal(toOurAction({ t: 'win' }, turn), OPTIONS.turn[0]);
  assert.equal(toOurAction({ t: 'selfkong', k: 3 }, turn), OPTIONS.turn[1]);
  assert.equal(toOurAction({ t: 'discard', k: 5 }, turn), OPTIONS.turn[2]);
  assert.equal(toOurAction({ t: 'discard', k: 5, ready: true }, turn), OPTIONS.turn[3]);
  assert.equal(toOurAction({ t: 'discard', k: 10, ready: true }, turn), null);
  assert.equal(toOurAction({ t: 'win' }, claim), OPTIONS.claim[0]);
  assert.equal(toOurAction({ t: 'pung' }, claim), OPTIONS.claim[1]);
  assert.equal(toOurAction({ t: 'kong' }, claim), OPTIONS.claim[2]);
  assert.equal(toOurAction({ t: 'chow', base: 4 }, claim), OPTIONS.claim[3]);
  assert.equal(toOurAction({ t: 'chow', base: 3 }, claim), null);
  assert.equal(toOurAction({ t: 'pass' }, claim), OPTIONS.claim[4]);
  assert.equal(toOurAction(null, claim), null);
});

test('退路：能胡就胡；自己的回合打剛摸的牌；吃碰就過', () => {
  const obs = (drawn) => ({ seats: [{ drawn }] });
  assert.equal(fallbackAction({ seat: 0, options: OPTIONS.turn }, obs(40)), OPTIONS.turn[0]);
  assert.equal(fallbackAction({ seat: 0, options: OPTIONS.turn.slice(1) }, obs(40)), OPTIONS.turn[4]);
  assert.equal(fallbackAction({ seat: 0, options: OPTIONS.turn.slice(1) }, obs(null)), OPTIONS.turn[2]);
  assert.equal(fallbackAction({ seat: 0, options: OPTIONS.claim.slice(1) }, obs(null)), OPTIONS.claim[4]);
});

test('不合法與出錯分開計，牌局照樣打完', async () => {
  const stats = newStats();
  let n = 0;
  const proc = { call: async () => (n++ % 2 ? { t: 'discard', k: 33, ready: true, ms: 2 } : { error: 'boom', ms: 1 }) };
  const agents = [externalAgent(proc, stats, { key: 'k', bot: 'x' }), ...['fast', 'fast', 'fast'].map((k, i) => createBot(k, { seed: `bot-${i + 1}` }))];
  const r = await playDealAsync(DEALS[0], agents);
  assert.equal(r.deltas.reduce((a, b) => a + b, 0), 0);
  assert.ok(stats.decisions > 5);
  assert.equal(stats.errors, Math.ceil(stats.decisions / 2));
  assert.ok(stats.illegal > 0 && stats.illegal <= Math.floor(stats.decisions / 2));
  assert.equal(stats.ms.length, stats.decisions);
});

test('誤差以副為單位：同一副牌的四局完全相同時，不會假裝有四倍資料', () => {
  const once = clusterMean([[0, 10], [1, -10], [2, 4]]);
  const four = clusterMean([0, 1, 2, 3].flatMap(() => [[0, 10], [1, -10], [2, 4]]));
  assert.ok(Math.abs(once.se - four.se) < 1e-9);
  assert.equal(four.n, 12);
});
