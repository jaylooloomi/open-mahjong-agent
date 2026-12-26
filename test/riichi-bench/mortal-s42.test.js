// @ts-nocheck
/** Mortal-S42 的轉接。需要真的模型的測試，沒裝就跳過（安裝：scripts/riichi-lab/bench/setup/mortal-s42.sh） */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBot } from '../../src/ai/riichi/bots.js';
import { answer, arrange } from '../../scripts/riichi-lab/bench/adapters/mortal-s42/adapter.js';
import { EXT, createAgent, entrant } from '../../scripts/riichi-lab/bench/entrants.js';
import { playMatch } from '../../scripts/riichi-lab/bench/play.js';

const skip = existsSync(join(EXT, 'mortal-s42/serve.py')) && process.platform === 'linux' ? false : '沒有安裝 Mortal-S42';
const CLEAN = { illegal: 0, timeout: 0, crash: 0, error: 0 };
const clean = (bot) => { const { fill, ...f } = bot.faults; assert.deepEqual(f, CLEAN); return fill; };

test('事件順序：打牌後翻的寶牌移到前面；最後的 reach_accepted 等回答完再送', () => {
  const E = (...types) => types.map((type) => ({ type })), names = (r) => [r.before.map((e) => e.type), r.ask?.type, r.after.map((e) => e.type)];
  assert.deepEqual(names(arrange(E('tsumo', 'dahai', 'dora'))), [['tsumo', 'dora'], 'dahai', []]);
  assert.deepEqual(names(arrange(E('dahai', 'dora', 'dora'))), [['dora', 'dora'], 'dahai', []]);
  assert.deepEqual(names(arrange(E('dahai', 'dora', 'tsumo'))), [['dora', 'dahai'], 'tsumo', []]);
  assert.deepEqual(names(arrange(E('ankan', 'dora', 'tsumo'))), [['ankan', 'dora'], 'tsumo', []]);
  assert.deepEqual(names(arrange(E('reach', 'dahai', 'reach_accepted'))), [['reach'], 'dahai', ['reach_accepted']]);
  assert.deepEqual(names(arrange([])), [[], undefined, []]);
});

test('沒有回答：能不要就不要並標 fill，不能就回報錯誤', () => {
  assert.equal(answer(null, [{ type: 'pon' }, { type: 'none' }]).type, 'none');
  assert.ok(answer(null, [{ type: 'none' }]).fill);
  assert.equal(answer(null, [{ type: 'dahai' }]).type, 'error');
  assert.deepEqual(answer({ type: 'none', meta: { q_values: [] } }, []), { type: 'none' });
});

test('打幾場：每一種動作都走得到、沒有任何錯誤；同樣的種子再打一次完全一樣', { skip }, async () => {
  const bot = createAgent(entrant('mortal-s42')), seen = new Set();
  const run = (i) => {
    const steps = [], foes = [0, 1, 2].map(() => createBot('basic'));
    playMatch({ agents: [bot, ...foes], seed: `s42-${i}`, onAction: (hand, seat, req, a) => { if (seat === 0) { steps.push(JSON.stringify(a)); seen.add(a.ready ? 'ready' : a.type); if (a.type === 'discard' && [16, 52, 88].includes(a.tile)) seen.add('赤五'); if (a.type === 'discard' && a.tile >= 124) seen.add('中發白'); } }, onHand: (hand, r) => seen.add(`結束:${r.type}`) });
    return steps.join('\n');
  };
  const first = run(0);
  for (let i = 1; i < 12; i++) run(i);
  assert.equal(run(0), first);
  clean(bot);
  await bot.close();
  for (const x of ['discard', 'ready', 'chow', 'pong', 'ron', 'tsumo', 'pass', '赤五', '中發白']) assert.ok(seen.has(x), `${x}：${[...seen]}`);
});

test('看不到的牌全部換掉（而且每次都從這一局開頭重放），決定不變', { skip }, async () => {
  const real = createAgent(entrant('mortal-s42')), other = createAgent(entrant('mortal-s42'));
  let checked = 0;
  const me = { reset() { real.reset(); }, decide(obs, req, match) {
    const { hand } = match, { seat } = req;
    const shown = new Set(hand.players.flatMap((p) => [...p.melds.flatMap((m) => m.tiles), ...p.discards.map((d) => d.tile), ...(p.seat === seat ? [...p.hand, p.drawn] : [])]).concat(hand.doraIndicators));
    const hidden = Array.from({ length: 136 }, (_, i) => i).filter((id) => !shown.has(id)), swap = new Map(hidden.map((id, i) => [id, hidden[(i + 7) % hidden.length]])), to = (id) => swap.get(id) ?? id;
    const fake = Object.assign(Object.create(Object.getPrototypeOf(hand)), hand, {
      seed: '別的種子', wall: { ...hand.wall, tiles: hand.wall.tiles.map(to) },
      players: hand.players.map((p) => (p.seat === seat ? p : { ...p, hand: p.hand.map(to), drawn: p.drawn === null ? null : to(p.drawn) })),
      events: hand.events.map((e) => (e.type === 'handStart' ? { ...e, data: { ...e.data, seed: 'x' } } : e.seat === seat ? e : e.type === 'deal' ? { ...e, data: { tiles: e.data.tiles.map(to), order: e.data.order.map(to) } } : e.type === 'draw' ? { ...e, tile: to(e.tile) } : e)),
    });
    other.reset();
    const a = real.decide(obs, req, match), b = other.decide(null, req, { hand: fake, current: match.current });
    assert.deepEqual(b, a);
    checked++;
    return a;
  } };
  playMatch({ agents: [me, createBot('basic'), createBot('basic'), createBot('basic')], seed: 's42-看不到' });
  clean(real); clean(other);
  await Promise.all([real.close(), other.close()]);
  assert.ok(checked > 60, `${checked}`);
});
