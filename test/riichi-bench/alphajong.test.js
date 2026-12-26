// @ts-nocheck
/** AlphaJong 的轉接：假牌桌、動作轉換；有裝 AlphaJong 時再實際問它（沒裝就跳過） */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBot } from '../../src/ai/riichi/bots.js';
import { OPS, Table, answer, nameOf, tileOf } from '../../scripts/riichi-lab/bench/adapters/alphajong/table.js';
import { EXT, entrant } from '../../scripts/riichi-lab/bench/entrants.js';
import { Feed, possibleActions } from '../../scripts/riichi-lab/bench/mjai.js';
import { playMatch } from '../../scripts/riichi-lab/bench/play.js';

const dir = join(EXT, 'alphajong'), skip = existsSync(join(dir, 'src/main.js')) ? false : '沒有裝 AlphaJong';
const MAIN = fileURLToPath(new URL('../../scripts/riichi-lab/bench/adapters/alphajong/main.js', import.meta.url));

/** '123m0p1z' → mjai 牌名（0 是赤五，字牌照雀魂：1～7z 東南西北白發中） */
const pais = (text) => [...text.matchAll(/(\d+)([mpsz])/g)].flatMap(([, n, t]) => [...n].map((d) => (t === 'z' ? 'ESWNPFC'[d - 1] : d === '0' ? `5${t}r` : d + t)));
const start = (id, hand, o = {}) => [{ type: 'start_game', id }, { type: 'start_kyoku', bakaze: 'E', kyoku: 1, honba: 0, kyotaku: 0, oya: 0, scores: [25000, 25000, 25000, 25000], dora_marker: '1p', tehais: [0, 1, 2, 3].map((s) => (s === id ? pais(hand) : new Array(13).fill('?'))), ...o }];
const table = (id, hand, events = []) => { const got = [], t = new Table(id, (a) => got.push(a)); for (const e of start(id, hand).slice(1).concat(events)) t.on(e); return { t, got, me: t.desk.players[0] }; };
const hand = (p) => p.hand.map((h) => String(h.val)).join(' ');
const river = (p) => [...p.container_qipai.pais, p.container_qipai.last_pai].filter(Boolean).map((x) => String(x.val)).join(' ');
const cuts = (actor, hand14) => { const all = pais(hand14); return [...new Set(all.slice(0, -1))].map((pai) => ({ type: 'dahai', actor, pai, tsumogiri: false })).concat({ type: 'dahai', actor, pai: all.at(-1), tsumogiri: true }); };

/** 每一組是一場：事件，最後問一次 @returns {any[]} 每次的回答 */
function ask(...games) {
  const lines = games.flatMap(({ events, can, more = [] }) => [...events, { type: 'request_action', seq: 1, possible_actions: can }, ...more]);
  const r = spawnSync(process.execPath, [MAIN, dir], { input: `${lines.map((x) => JSON.stringify(x)).join('\n')}\n`, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout.trim().split('\n').map((x) => JSON.parse(x));
  for (const x of out) assert.notEqual(x.type, 'error', x.message);
  return out;
}

test('牌名：赤五是 0；字牌是東南西北白發中（和引擎、mjai 的順序不同）', () => {
  assert.deepEqual(['E', 'S', 'W', 'N', 'P', 'F', 'C', '5mr', '5m', '9s'].map(nameOf), ['1z', '2z', '3z', '4z', '5z', '6z', '7z', '0m', '5m', '9s']);
  assert.deepEqual(['5pr', '5m', '5s', 'C'].map((x) => { const { index, type, dora } = tileOf(x); return [index, type, dora]; }), [[5, 0, true], [5, 1, false], [5, 2, false], [7, 3, false]]);
  assert.throws(() => nameOf('?'), RangeError);
});

test('自己：萬筒索字排好，剛摸的放最後；手切摸切拿對張；赤五不會和普通五搞混', () => {
  const { t, me } = table(0, '505m19p19s1234567z'.replace('4567', '456'), [{ type: 'tsumo', actor: 0, pai: '5m' }]);
  assert.equal(hand(me), '0m 5m 5m 1p 9p 1s 9s 1z 2z 3z 4z 5z 6z 5m');
  assert.equal(t.desk.left_tile_count, 69);
  t.on({ type: 'dahai', actor: 0, pai: '5m', tsumogiri: true });
  assert.equal(hand(me), '0m 5m 5m 1p 9p 1s 9s 1z 2z 3z 4z 5z 6z');
  t.on({ type: 'tsumo', actor: 0, pai: '9m' });
  t.on({ type: 'dahai', actor: 0, pai: '5mr', tsumogiri: false });
  assert.equal(hand(me), '5m 5m 9m 1p 9p 1s 9s 1z 2z 3z 4z 5z 6z');
  assert.equal(river(me), '5m 0m');
});

test('座位、吃碰槓、立直：來源對、被叫走的牌離開牌河、張數對、看不到別家的牌', () => {
  const cut = (actor, pai, tsumogiri = false) => ({ type: 'dahai', actor, pai, tsumogiri }), draw = (actor) => ({ type: 'tsumo', actor, pai: '?' });
  // 自己是座位 2；座位 0 在對面
  const { t } = table(2, '123456789m1234p', [draw(0), cut(0, 'C'), { type: 'pon', actor: 3, target: 0, pai: 'C', consumed: ['C', 'C'] }, cut(3, '5sr'), draw(0), { type: 'reach', actor: 0 }, cut(0, '9s', true)]);
  const [, shimo, toimen, kami] = t.desk.players;
  assert.deepEqual([shimo.seat, toimen.seat, kami.seat], [3, 0, 1]);
  assert.deepEqual(shimo.container_ming.mings.map((m) => [m.pais.map(String), m.from]), [[['7z', '7z', '7z'], [3, 3, 0]]]);
  assert.equal(river(toimen), '9s');
  assert.deepEqual([shimo.hand.length, toimen.hand.length, kami.hand.length], [10, 13, 13]);
  assert.ok([shimo, toimen, kami].every((p) => p.hand.every((h) => h.val === undefined)));
  assert.ok(toimen.container_qipai.last_is_liqi && !toimen.liqibang._activeInHierarchy);
  t.on({ type: 'reach_accepted', actor: 0 });
  assert.deepEqual([toimen.score, toimen.liqibang._activeInHierarchy], [24000, true]);
  for (const e of [draw(3), { type: 'kakan', actor: 3, pai: 'C', consumed: ['C', 'C', 'C'] }, draw(3), cut(3, '1s', true), { type: 'dora', dora_marker: '5pr' }, draw(1), { type: 'ankan', actor: 1, consumed: ['E', 'E', 'E', 'E'] }, draw(1), cut(1, '1p')]) t.on(e);
  assert.deepEqual(shimo.container_ming.mings[0].from, [3, 3, 0, 3]);
  assert.deepEqual([shimo.hand.length, kami.hand.length, kami.container_ming.mings[0].from.join()], [10, 10, '1,1,1,1']);
  assert.deepEqual(t.desk.dora.map((x) => [x.index, x.type, x.dora]), [[1, 0, false], [5, 0, true]]);
  // 自己碰：手上少兩張
  t.on({ type: 'pon', actor: 2, target: 1, pai: '1p', consumed: ['1p', '1p'].slice(0, 1) });
  assert.equal(hand(t.desk.players[0]), '1m 2m 3m 4m 5m 6m 7m 8m 9m 2p 3p 4p');
  // 下一局全部重設
  t.on(start(2, '123456789m1234p')[1]);
  assert.deepEqual(t.desk.players.map((p) => [p.hand.length, river(p), p.container_ming.mings.length, p.liqibang._activeInHierarchy]), new Array(4).fill([13, '', 0, false]));
});

test('手切換掉舊的一張、摸切手牌不變（AlphaJong 靠這個判斷安全牌）', () => {
  const { t } = table(0, '123456789m1234p'), p = t.desk.players[1], play = (tsumogiri) => { for (const h of p.hand) h.old = true; t.on({ type: 'tsumo', actor: 1, pai: '?' }); t.on({ type: 'dahai', actor: 1, pai: '9s', tsumogiri }); return p.hand.some((h) => !h.old); };
  assert.deepEqual([play(true), play(false), play(true)], [false, true, false]);
});

test('選項：胡牌排第一；食替不能打；赤五的吃法分開；立直列出宣言牌', () => {
  const { t, me } = table(0, '340567m1234567p'.slice(0, -1), [{ type: 'tsumo', actor: 0, pai: '9s' }]);
  t.offer([{ type: 'dahai', actor: 0, pai: '3m', tsumogiri: false }, { type: 'dahai', actor: 0, pai: '9s', tsumogiri: true }, { type: 'hora', actor: 0, target: 0, pai: '9s' }, { type: 'reach', actor: 0, candidates: [{ pai: '5mr', tsumogiri: false }, { pai: '9s', tsumogiri: true }] }]);
  assert.deepEqual(t.desk.oplist, [{ type: OPS.zimo, combination: [] }, { type: OPS.dapai, combination: [] }, { type: OPS.liqi, combination: ['0m', '9s'] }]);
  assert.deepEqual(me.hand.filter((h) => h.valid).map((h) => String(h.val)), ['3m', '9s']);
  t.withdraw();
  const chi = [['5mr', '6m'], ['5m', '6m']].map((consumed) => ({ type: 'chi', actor: 0, target: 3, pai: '4m', consumed }));
  t.offer([...chi, { type: 'none' }]);
  assert.deepEqual(t.desk.oplist, [{ type: OPS.eat, combination: ['0m|6m', '5m|6m'] }]);
});

test('動作 → 回答：每一種都對得到，對不到就丟出錯誤', () => {
  const can = [{ type: 'dahai', actor: 1, pai: '5m', tsumogiri: false }, { type: 'dahai', actor: 1, pai: '5m', tsumogiri: true }, { type: 'dahai', actor: 1, pai: '5mr', tsumogiri: false }, { type: 'reach', actor: 1, candidates: [{ pai: '5mr', tsumogiri: false }] }, { type: 'ankan', actor: 1, consumed: ['P', 'P', 'P', 'P'] }, { type: 'ryukyoku', actor: 1, reason: 'kyushukyuhai' }];
  assert.deepEqual(answer({ kind: 'dahai', tile: tileOf('5m'), tsumogiri: true }, can), [can[1]]);
  assert.deepEqual(answer({ kind: 'dahai', tile: tileOf('5mr'), tsumogiri: false }, can), [can[2]]);
  assert.deepEqual(answer({ kind: 'reach', name: '0m', tsumogiri: false }, can), [{ type: 'reach', actor: 1 }, { type: 'dahai', actor: 1, pai: '5mr', tsumogiri: false }]);
  assert.deepEqual(answer({ kind: 'call', type: OPS.an_gang, index: 0 }, can), [can[4]]);
  assert.deepEqual(answer({ kind: 'call', type: OPS.jiuzhongjiupai, index: 0 }, can), [can[5]]);
  for (const bad of [{ kind: 'none' }, { kind: 'call', type: OPS.peng, index: 0 }, { kind: 'reach', name: '9s' }, { kind: 'dahai', tile: tileOf('E'), tsumogiri: false }]) assert.throws(() => answer(bad, can));
});

test('登記檔和 setup 腳本是同一個 commit', async () => {
  const { readFile } = await import('node:fs/promises'), sh = await readFile(new URL('../../scripts/riichi-lab/bench/setup/alphajong.sh', import.meta.url), 'utf8');
  const e = entrant('alphajong');
  assert.match(sh, new RegExp(`^sha=${e.version}$`, 'm'));
  assert.equal(e.license, 'GPL-3.0');
});

test('實際問它：立直、立直後摸切、自摸、榮和、碰役牌、九種九牌、赤五', { skip }, () => {
  const mine = (text) => { const all = pais(text), { length } = all; return { hand: all.slice(0, length - 1), last: all[length - 1] }; };
  const turn = (text, extra = [], id = 0) => { const { hand: h, last } = mine(text), events = start(id, '', {}); events[1].tehais[id] = h; return { events: [...events, { type: 'tsumo', actor: id, pai: last }], can: [...cuts(id, text), ...extra] }; };
  const called = (text, pai, extra) => ({ events: [...start(1, text, { dora_marker: '4p' }), { type: 'tsumo', actor: 0, pai: '?' }, { type: 'dahai', actor: 0, pai, tsumogiri: false }], can: [...extra, { type: 'none' }] });
  const reach = turn('234m340678p5678s1z', [{ type: 'reach', actor: 0, candidates: [{ pai: 'E', tsumogiri: true }] }]);
  const cut = { type: 'dahai', actor: 0, pai: 'E', tsumogiri: true }, only = { type: 'dahai', actor: 0, pai: '9s', tsumogiri: true };
  reach.more = [{ type: 'reach', actor: 0 }, { type: 'request_action', seq: 2, possible_actions: [cut] }, cut, { type: 'reach_accepted', actor: 0 }, { type: 'tsumo', actor: 0, pai: '9s' }, { type: 'request_action', seq: 3, possible_actions: [only] }];
  const zimo = { type: 'hora', actor: 0, target: 0, pai: '5s' }, ron = { type: 'hora', actor: 1, target: 0, pai: '5s' }, pon = { type: 'pon', actor: 1, target: 0, pai: 'P', consumed: ['P', 'P'] };
  const out = ask(reach, turn('234m340678p678s55s', [zimo]), called('234m340678p6785s', '5s', [ron]), called('234m067p34s99s155z', 'P', [pon]), turn('1589m258p37s1234z9p', [{ type: 'ryukyoku', actor: 0, reason: 'kyushukyuhai' }]), turn('123m055p456789s17z'));
  const brief = out.map((x) => [x.type, x.pai ?? '', x.fill ?? '']);
  assert.deepEqual(brief.slice(0, 6), [['reach', '', ''], ['dahai', 'E', ''], ['dahai', '9s', '立直後自動摸切'], ['hora', '5s', ''], ['hora', '5s', ''], ['pon', 'P', '']]);
  assert.equal(brief[6][0], 'ryukyoku');
  assert.ok(['E', 'C'].includes(brief[7][1]), JSON.stringify(brief[7]));
});

test('看不到的牌全部換掉，決定不變；同樣的輸入再跑一次，結果一樣', { skip }, () => {
  const games = [], bots = [0, 1, 2, 3].map(() => createBot('basic')), STOP = new Error('夠了');
  let n = 0;
  const watch = { decide(obs, req, match) {
    if (++n % 5 === 0) {
      const { hand: h } = match, seat = 1;
      const shown = new Set(h.players.flatMap((p) => [...p.melds.flatMap((m) => m.tiles), ...p.discards.map((d) => d.tile), ...(p.seat === seat ? [...p.hand, p.drawn] : [])]).concat(h.doraIndicators));
      const hidden = Array.from({ length: 136 }, (_, i) => i).filter((id) => !shown.has(id)), swap = new Map(hidden.map((id, i) => [id, hidden[(i + 7) % hidden.length]])), to = (id) => swap.get(id) ?? id;
      const fake = Object.assign(Object.create(Object.getPrototypeOf(h)), h, {
        seed: '別的種子', wall: { ...h.wall, tiles: h.wall.tiles.map(to) }, players: h.players.map((p) => (p.seat === seat ? p : { ...p, hand: p.hand.map(to), drawn: p.drawn === null ? null : to(p.drawn) })),
        events: h.events.map((e) => (e.seat === seat ? e : e.type === 'deal' ? { ...e, data: { tiles: e.data.tiles.map(to), order: e.data.order.map(to) } } : e.type === 'draw' ? { ...e, tile: to(e.tile) } : e)),
      });
      for (const x of [h, fake, h]) games.push({ events: new Feed(seat).take({ hand: x, current: match.current }), can: possibleActions(x, req) });
      if (games.length >= 12) throw STOP;
    }
    return bots[1].decide(obs, req, match);
  } };
  assert.throws(() => playMatch({ agents: [bots[0], watch, bots[2], bots[3]], seed: '換牌' }), STOP);
  const out = ask(...games);
  assert.equal(out.length, 12);
  for (let i = 0; i < 12; i += 3) { assert.deepEqual(out[i + 1], out[i], '換掉看不到的牌'); assert.deepEqual(out[i + 2], out[i], '重跑'); }
});
