#!/usr/bin/env node
// @ts-check
/**
 * 用我們的日麻引擎打牌，把每一步寫成一行一局的 JSON，給 env-check.py 拿 RiichiEnv（Apache-2.0）重打、逐步比對。
 *
 *   node scripts/riichi/env-trace.js [種子] [最多幾秒] [最多幾局] | python scripts/riichi/env-check.py
 *
 * 除了隨機牌山，也排出少見的局面：包牌、國士搶暗槓、天和、九蓮、四槓、四風連打、流局滿貫。
 * 輸出的牌 id 已換成 RiichiEnv 的編號（中、白對調；寶牌與裏寶牌的位置也對調）。
 */
import { pathToFileURL } from 'node:url';
import { RiichiAuditor } from '../../src/core/riichi/auditor.js';
import { Match } from '../../src/core/riichi/match.js';
import { createRules } from '../../src/core/riichi/rules.js';
import { shanten } from '../../src/core/riichi/shape.js';
import { YAOCHU, isYaochu } from '../../src/core/riichi/tiles.js';
import { doraIndex, uraIndex } from '../../src/core/riichi/wall.js';
import { Rng } from '../../src/core/rng.js';
import { countsOfIds, kindOf } from '../../src/core/tiles.js';

const isHonor = (/** @type {number} */ k) => k >= 27;
/** 牌種、牌 id 換成 RiichiEnv 的編號 */
const outKind = (/** @type {number} */ k) => (k === 31 ? 33 : k === 33 ? 31 : k);
const outId = (/** @type {number} */ id) => outKind(kindOf(id)) * 4 + (id % 4);

/** 座位 s（莊家起算第 at 家）的第 n 張配牌在牌牆的位置 */
const dealtAt = (/** @type {number} */ at, /** @type {number} */ n) => (n < 12 ? 16 * (n >> 2) + 4 * at + (n % 4) : 48 + at);

export const SCENES = ['random', 'random', 'random', 'dragons', 'winds', 'orphans', 'sets', 'suit', 'heaven', 'yaochu', 'sameWind', 'robKong', 'manyRon', 'allHonors'];

/** 排牌山，並決定四家的打法 @param {Rng} rng @param {string} scene @param {number} dealer */
export function makeDeal(rng, scene, dealer) {
  const styles = [0, 1, 2, 3].map(() => ['fast', 'fast', 'fast', 'caller', 'random'][rng.int(5)]);
  /** @type {number[]} */
  const order = new Array(136).fill(-1), used = new Set(), star = rng.int(4);
  const take = (/** @type {number} */ k) => { for (const c of rng.shuffle([0, 1, 2, 3])) if (!used.has(k * 4 + c)) { used.add(k * 4 + c); return k * 4 + c; } return -1; };
  const filled = [0, 0, 0, 0];
  const give = (/** @type {number} */ seat, /** @type {number[]} */ kinds) => { for (const k of kinds) { if (filled[seat] >= 13) return; const id = take(k); if (id >= 0) order[dealtAt((seat - dealer + 4) % 4, filled[seat]++)] = id; } };
  const others = [1, 2, 3].map((d) => (star + d) % 4), any = (/** @type {number[]} */ list) => list[rng.int(list.length)];
  const run = () => { const b = 9 * rng.int(3) + rng.int(7); return [b, b + 1, b + 2]; };
  const draws = (/** @type {number} */ from, /** @type {number[]} */ kinds) => { for (const k of kinds) { const id = take(k); let at = 53 + from + rng.int(16); while (order[at] !== -1) at++; if (id >= 0) order[at] = id; } };

  if (scene === 'dragons' || scene === 'winds') {
    const kinds = scene === 'dragons' ? [31, 32, 33] : [27, 28, 29, 30];
    give(star, kinds.flatMap((k) => (rng.int(4) ? [k, k] : [k, k, k])));
    if (rng.int(2)) give(star, [27, 28, 31, 32].filter((k) => !kinds.includes(k)).slice(0, 1).flatMap((k) => [k, k, k])); else give(star, run());
    for (const k of kinds) give(any(others), [k]);
    draws(0, kinds);
    styles[star] = 'caller';
    for (const s of others) styles[s] = rng.int(3) ? 'fling' : 'fast';
  } else if (scene === 'orphans') {
    const miss = rng.int(3) ? any(YAOCHU.slice()) : -1, other = any(others), target = miss >= 0 ? miss : any(YAOCHU.slice());
    give(star, YAOCHU.filter((k) => k !== miss));
    if (miss >= 0) give(star, [any(YAOCHU.filter((k) => k !== miss))]);
    give(other, [target, target, target]);
    if (miss >= 0) draws(0, [target]);
    styles[star] = 'fast';
  } else if (scene === 'sets') {
    for (const s of [star, others[0]]) { const kinds = rng.shuffle(Array.from({ length: 34 }, (_, k) => k)).slice(0, 5); give(s, kinds.flatMap((k, i) => (i < 4 ? [k, k, k] : [k]))); draws(0, kinds.slice(0, 3)); styles[s] = 'konger'; }
    styles[others[1]] = 'konger';
  } else if (scene === 'robKong') {
    // 一家碰完再明槓、摸嶺上、加槓，另一家正好聽那張：槓寶牌何時翻、搶槓、連續槓
    const b = 9 * rng.int(3) + 1 + rng.int(6), honor = 27 + rng.int(7), pair = honor === 33 ? 27 : honor + 1, other = (((b / 9) | 0) + 1) % 3 * 9;
    give(star, [b, b, b, honor, honor, honor, other, other + 4]);
    give(others[0], [b - 1, b + 1, ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((r) => ((other + 9) % 27) + r), pair, pair]);
    for (const s of others) if (s !== others[0]) give(s, [honor, other, other + 4]);
    draws(0, [honor, other]);
    styles[star] = 'saver'; styles[others[0]] = 'fast'; styles[others[1]] = 'fling'; styles[others[2]] = 'fling';
  } else if (scene === 'allHonors') {
    // 包牌（大三元、大四喜）同時是字一色：包牌的人只賠那一部分
    const big = rng.int(2) ? [31, 32, 33] : [27, 28, 29, 30], more = [27, 28, 29, 30, 31, 32, 33].filter((k) => !big.includes(k));
    give(star, [...big.flatMap((k) => [k, k]), ...(big.length === 3 ? [more[0], more[0], more[0], more[1], more[1], more[2], more[2]] : [more[0], more[0], more[1], more[1], more[2]])]);
    for (const k of big) give(others[rng.int(3)], [k]);
    for (const s of others) give(s, Array.from({ length: 13 }, () => 9 * rng.int(3) + 1 + rng.int(7)));
    draws(0, more);
    styles[star] = 'patient';
    for (const s of others) styles[s] = 'fling';
  } else if (scene === 'manyRon') {
    // 兩三家聽同一張，剩下那家抽到就打出去
    const b = 9 * rng.int(3) + 3, low = 9 * (((b / 9) | 0) + 1) % 27, last = (low + 9) % 27;
    others.forEach((s, i) => { give(s, [b - 1, b + 1, last, last + 1, last + 2, low + i, low + i, low + i, low + 3 + i, low + 3 + i, low + 3 + i, 27 + i, 27 + i]); styles[s] = 'fast'; });
    if (rng.int(2)) give(star, [b, b]); else draws(0, [b, b]);
    styles[star] = 'random';
  } else if (scene === 'suit') {
    const b = 9 * rng.int(3);
    give(star, rng.int(2) ? [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8].map((r) => b + r) : Array.from({ length: 13 }, () => b + rng.int(9)));
    styles[star] = 'fast';
  } else if (scene === 'heaven') {
    // 莊家（或閒家第一次摸）就胡：連胡的那張一起排好
    const what = rng.int(4), pair = rng.int(34), b = 9 * rng.int(3);
    const trips = rng.shuffle(Array.from({ length: 34 }, (_, k) => k).filter((k) => k !== pair));
    const kinds = rng.shuffle(what === 0 ? [...YAOCHU, any(YAOCHU.slice())] : what === 1 ? [...trips.slice(0, 4).flatMap((k) => [k, k, k]), pair, pair]
      : what === 2 ? [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, rng.int(9)].map((r) => b + r) : [...run(), ...run(), ...run(), trips[0], trips[0], trips[0], pair, pair]);
    const at = rng.int(3) ? 0 : 1 + rng.int(3), seat = (dealer + at) % 4;
    give(seat, kinds.slice(0, 13));
    const last = take(kinds[13]);
    if (last >= 0) order[52 + at] = last;
    styles[seat] = 'fast';
  } else if (scene === 'yaochu') {
    give(star, rng.shuffle([...YAOCHU, ...YAOCHU]).slice(0, 13));
    for (let s = 0; s < 4; s++) styles[s] = s === star ? 'fling' : 'random';
  } else if (scene === 'sameWind') {
    const w = 27 + rng.int(4);
    for (let s = 0; s < 4; s++) { give(s, [w]); styles[s] = 'wind'; }
  }
  const rest = rng.shuffle(Array.from({ length: 136 }, (_, i) => i).filter((id) => !used.has(id)));
  return { order: order.map((id) => (id < 0 ? /** @type {number} */ (rest.pop()) : id)), styles };
}

/** 四家打法：只求多走到各種規則，不求強 @param {Rng} rng @param {any} hand @param {any} req @param {string} style */
function choose(rng, hand, req, style) {
  const chance = (/** @type {number} */ p) => rng.next() < p, only = (/** @type {string} */ t) => req.options.filter((/** @type {any} */ o) => o.type === t), pick = (/** @type {any[]} */ l) => l[rng.int(l.length)];
  // patient：副露滿三組才胡、有得碰就碰、不立直
  if (style === 'patient' && hand.players[req.seat].melds.length < 3 && req.kind !== 'turn') return only('pong')[0] ?? { type: 'pass' };
  const patient = style === 'patient' && hand.players[req.seat].melds.length < 3, win = patient ? [] : [...only('tsumo'), ...only('ron')];
  if (win.length && chance(0.92)) return win[0];
  if (only('abort').length && chance(0.3)) return only('abort')[0];
  if (req.kind !== 'turn') {
    const call = style === 'caller' || style === 'konger' ? 0.85 : style === 'random' ? 0.4 : 0.1;
    if (style === 'saver' && only('pong').length && kindOf(req.tile) < 27) return only('pong')[0];
    if (only('kong').length && chance(style === 'konger' || style === 'saver' ? 0.9 : 0.4)) return only('kong')[0];
    if (only('pong').length && chance(call)) return only('pong')[0];
    if (style !== 'konger' && only('chow').length && chance(call / 2)) return pick(only('chow'));
    return { type: 'pass' };
  }
  const kongs = [...only('concealedKong'), ...only('addedKong')];
  if (kongs.length && chance(0.8)) return pick(kongs);
  const ready = only('discard').filter((/** @type {any} */ o) => o.ready), declare = !patient && ready.length > 0 && chance(0.85);
  let list = declare ? ready : only('discard').filter((/** @type {any} */ o) => !o.ready);
  if (style === 'random' && !declare) return pick(list);
  if (style === 'wind') { const w = list.filter((/** @type {any} */ o) => kindOf(o.tile) >= 27 && kindOf(o.tile) <= 30); const p = hand.players, first = p.map((/** @type {any} */ x) => x.discards[0]).find(Boolean); const same = first && w.filter((/** @type {any} */ o) => kindOf(o.tile) === kindOf(first.tile)); if (hand.untouched && w.length) { if (same?.length) return pick(same); const n = countsOfIds(p.flatMap((/** @type {any} */ x) => [...new Set(x.hand.map(kindOf))].map((k) => /** @type {number} */ (k) * 4))); return w.slice().sort((/** @type {any} */ a, /** @type {any} */ b) => n[kindOf(b.tile)] - n[kindOf(a.tile)])[0]; } }
  if (style === 'patient') { const y = list.filter((/** @type {any} */ o) => !isHonor(kindOf(o.tile))); if (y.length) return pick(y); }
  if (style === 'fling') { const y = list.filter((/** @type {any} */ o) => isYaochu(kindOf(o.tile))); if (y.length) return pick(y); }
  const me = hand.players[req.seat], c = countsOfIds([...me.hand, ...(me.drawn === null ? [] : [me.drawn])]), need = 4 - me.melds.length, score = new Map();
  for (const o of list) { const k = kindOf(o.tile); if (!score.has(k)) { c[k]--; score.set(k, shanten(c, need)); c[k]++; } }
  const best = Math.min(...score.values());
  list = list.filter((/** @type {any} */ o) => score.get(kindOf(o.tile)) === best);
  return pick(list);
}

const nameOf = (/** @type {any} */ o) => (o.type === 'discard' ? `${o.ready ? 'riichi' : 'discard'} ${outId(o.tile)}` : o.type === 'concealedKong' || o.type === 'addedKong' ? `${o.type} ${outKind(o.kind)}` : o.type === 'chow' ? `chow ${o.base}` : o.type);

/**
 * 打一局並記下來。
 * @param {Match} match @param {Rng} rng @param {string} scene @param {string} id @param {RiichiAuditor} auditor
 */
export function playHand(match, rng, scene, id, auditor) {
  const { order, styles } = makeDeal(rng, scene, match.dealer), hand = match.startHand({ wallOrder: order });
  const wall = order.map(outId);
  for (let n = 0; n < 5; n++) { const a = doraIndex(n), b = uraIndex(n); [wall[a], wall[b]] = [wall[b], wall[a]]; }
  /** @type {any} */
  const out = { id, scene, dealer: match.dealer, wind: match.roundWind, honba: match.honba, deposits: match.deposits, points: match.points, wall, steps: [] };
  while (!hand.result) {
    const asks = hand.pending().map((req) => ({ req, act: choose(rng, hand, req, styles[req.seat]) }));
    /** @type {any} */
    const step = { kind: asks[0].req.kind, dora: hand.doraIndicators.map(outId), asks: asks.map(({ req, act }) => ({ seat: req.seat, can: req.options.map(nameOf).filter((/** @type {string} */ n) => n !== 'pass').sort(), act: nameOf(act) })) };
    out.steps.push(step);
    const melds = hand.players.map((p) => p.melds.length);
    for (const { req, act } of asks) { hand.submit(req.seat, act); auditor.afterStep(hand); }
    // 吃碰用掉哪幾張（赤寶牌要一樣）
    hand.players.forEach((p, s) => { if (p.melds.length > melds[s]) { const m = p.melds[p.melds.length - 1]; step.used = m.tiles.filter((t) => t !== m.claimedTile).map(outId).sort((a, b) => a - b); } });
  }
  const r = hand.result;
  out.result = { reason: r.reason, wins: r.wins.map((w) => ({ seat: w.seat, han: w.score.han, fu: w.score.fu, yakuman: w.score.yakuman, items: w.score.items.map((i) => i.name) })), dora: hand.doraIndicators.map(outId), liable: r.wins.some((w) => w.liable !== null), winType: r.winType };
  match.finishHand();
  auditor.afterHand(match, r);
  out.next = match.over ? { over: true, points: match.points } : { over: false, dealer: match.dealer, wind: match.roundWind, honba: match.honba, deposits: match.deposits, points: match.points };
  return out;
}

/** 一直打，每局呼叫一次 emit @param {{seed?:string, seconds?:number, hands?:number, rules?:object, emit:(hand:any)=>void}} o */
export function trace({ seed = 'env', seconds = 20, hands = Infinity, rules = {}, emit }) {
  const end = Date.now() + seconds * 1000, auditor = new RiichiAuditor();
  for (let m = 0, n = 0; n < hands && Date.now() < end; m++) {
    const rng = new Rng(`${seed}/${m}`), match = new Match({ rules: createRules(rules), seed: `${seed}/${m}`, startingDealer: 0 });
    while (!match.over && n < hands) { emit(playHand(match, rng, SCENES[rng.int(SCENES.length)], `${seed}/${m}#${match.handNumber + 1}`, auditor)); n++; }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  trace({ seed: process.argv[2] ?? 'env', seconds: Number(process.argv[3] ?? 20), hands: Number(process.argv[4] ?? Infinity), emit: (h) => process.stdout.write(`${JSON.stringify(h)}\n`) });
}
