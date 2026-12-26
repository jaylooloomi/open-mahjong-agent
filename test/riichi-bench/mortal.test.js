// @ts-nocheck
/** Mortal 的轉接。沒有裝（scripts/riichi-lab/bench/setup/mortal.sh）就跳過 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { EXT, createAgent, entrant } from '../../scripts/riichi-lab/bench/entrants.js';
import { paiOf, possibleActions } from '../../scripts/riichi-lab/bench/mjai.js';
import { playMatch } from '../../scripts/riichi-lab/bench/play.js';
import { OURS } from '../../scripts/riichi-lab/crosscheck.js';
import { HandEngine } from '../../src/core/riichi/engine.js';
import { buildWall } from '../../src/core/riichi/wall.js';
import { createBot } from '../../src/ai/riichi/bots.js';

const skip = ['s42-inference.pth', 'mortal/libriichi.so', 'venv/bin/python'].every((f) => existsSync(join(EXT, 'mortal', f))) ? false : '沒有裝 Mortal';
let bot = null;
const mortal = () => (bot ??= createAgent(entrant('mortal')));
after(() => bot?.close());

const CLEAN = { illegal: 0, timeout: 0, crash: 0, error: 0, fill: {} };
const handOf = (script) => new HandEngine({ rules: OURS, dealer: 0, wallOrder: buildWall(script), dice: [1, 1] }).start();
/** 新的一場，輪到 seat 時問一次 */
const ask = (hand, seat) => { const b = mortal(); b.reset(); return b.decide(null, hand.requestFor(seat), { hand, current: { roundHand: 0 } }); };
const cut = (hand, label) => { const { seat } = hand.turn; hand.submit(seat, hand.turnOptions.find((o) => o.type === 'discard' && paiOf(o.tile) === label && !o.ready)); };

test('自摸就和、榮和就和', { skip }, () => {
  const mine = handOf({ hands: ['234m567p3456788s', '', '', ''], draws: '8s' });
  assert.equal(ask(mine, 0).type, 'tsumo');
  const theirs = handOf({ hands: ['19m19p18sESWNCFP', '234m567p3456788s', '', ''], draws: '9m' });
  cut(theirs, '8s');
  assert.equal(ask(theirs, 1).type, 'ron');
  assert.deepEqual(mortal().faults, CLEAN);
});

test('立直：兩段式，宣言牌合法', { skip }, () => {
  const hand = handOf({ hands: ['234m567p345s6788s', '', '', ''], draws: 'E' }), a = ask(hand, 0);
  assert.equal(a.type, 'discard');
  assert.equal(a.ready, true);
  assert.equal(paiOf(a.tile), 'E');
  assert.deepEqual(mortal().faults, CLEAN);
});

test('打滿整場：吃碰槓、立直、赤五、字牌、和牌、流局都沒出錯；同一個種子重跑一樣；看不到的牌換掉也一樣', { skip }, () => {
  const seen = new Set(), run = (hide) => {
    const steps = [], me = mortal();
    const wrap = { reset: () => me.reset(), decide(obs, req, match) {
      const { hand } = match;
      for (const o of possibleActions(hand, req)) seen.add(`可以 ${o.type}`);
      if (hide) {
        const known = new Set(hand.players.flatMap((p) => [...p.melds.flatMap((m) => m.tiles), ...p.discards.map((d) => d.tile), ...(p.seat === req.seat ? [...p.hand, p.drawn] : [])]).concat(hand.doraIndicators));
        const hidden = Array.from({ length: 136 }, (_, i) => i).filter((id) => !known.has(id)), swap = new Map(hidden.map((id, i) => [id, hidden[(i + 11) % hidden.length]])), to = (id) => swap.get(id) ?? id;
        // 只在問的這一瞬間換掉，問完換回來（Feed 靠同一個 hand 物件認局）
        const old = { tiles: hand.wall.tiles, hands: hand.players.map((p) => [p.hand, p.drawn]) };
        hand.wall.tiles = old.tiles.map(to);
        for (const p of hand.players) if (p.seat !== req.seat) { p.hand = p.hand.map(to); p.drawn = p.drawn === null ? null : to(p.drawn); }
        try { return note(me.decide(obs, req, match)); } finally { hand.wall.tiles = old.tiles; hand.players.forEach((p, i) => { [p.hand, p.drawn] = old.hands[i]; }); }
      }
      return note(me.decide(obs, req, match));
    } };
    const note = (a) => {
      seen.add(a.type); if (a.ready) seen.add('立直');
      if (a.tile !== undefined && a.type === 'discard') seen.add(paiOf(a.tile));
      steps.push(`${a.type} ${a.tile ?? ''} ${a.base ?? ''} ${a.kind ?? ''} ${a.tiles ?? ''} ${a.ready ?? ''}`);
      return a;
    };
    for (let i = 0; i < 2; i++) playMatch({ agents: [wrap, ...[1, 2, 3].map((s) => createBot(s === 1 ? 'random' : 'basic', { seed: `m${s}` }))], seed: `mortal/${i}`, onHand: (h, r) => { seen.add(r.type); steps.push(`${r.deltas}`); } });
    return steps;
  };
  const a = run(false), b = run(false), c = run(true);
  assert.ok(a.length > 200);
  assert.deepEqual(b, a);
  assert.deepEqual(c, a);
  for (const k of ['discard', 'pass', 'pong', 'chow', 'ron', '立直', 'P', 'F', 'C', '可以 daiminkan']) assert.ok(seen.has(k), `${k}：${[...seen]}`);
  assert.deepEqual(mortal().faults, CLEAN);
});
