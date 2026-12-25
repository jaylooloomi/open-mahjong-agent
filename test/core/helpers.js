// 測試輔助（檔名不是 *.test.js，不會被當成測試執行）
import { HandEngine, sameAction } from '../../src/core/taiwan/engine.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { Rng } from '../../src/core/rng.js';
import { TILE_COUNT, allocateIds, countsOfIds, kindFromLabel, kindOf, parseKinds } from '../../src/core/tiles.js';
import { shanten } from '../../src/core/analysis.js';

/**
 * 排好牌牆：hands[s] 是座位 s 的 16 張配牌，draws 是開局後依序從前端摸的牌，back 是從尾端補的牌。
 * 其餘位置填一般牌，花牌放到中段，避免干擾腳本。
 */
export function stackWall({ dealer = 0, hands = [], draws = '', back = '' }) {
  const used = new Set();
  const order = new Array(TILE_COUNT).fill(-1);
  for (let seat = 0; seat < 4; seat++) {
    const ids = allocateIds(parseKinds(hands[seat] ?? ''), used);
    if (ids.length > 16) throw new Error(`座位 ${seat} 配牌超過 16 張`);
    const offset = (seat - dealer + 4) % 4;
    const positions = [];
    for (let round = 0; round < 4; round++) for (let j = 0; j < 4; j++) positions.push(round * 16 + offset * 4 + j);
    ids.forEach((id, n) => { order[positions[n]] = id; });
  }
  allocateIds(parseKinds(draws), used).forEach((id, n) => { order[64 + n] = id; });
  allocateIds(parseKinds(back), used).forEach((id, n) => { order[TILE_COUNT - 1 - n] = id; });
  const free = [];
  for (let id = 0; id < TILE_COUNT; id++) if (!used.has(id)) free.push(id);
  const flowers = free.filter((id) => kindOf(id) >= 34);
  const normal = free.filter((id) => kindOf(id) < 34);
  const empty = [];
  for (let i = 0; i < TILE_COUNT; i++) if (order[i] === -1) empty.push(i);
  const middle = [...empty].sort((a, b) => Math.abs(a - 104) - Math.abs(b - 104));
  const flowerSlots = new Set(middle.slice(0, flowers.length));
  for (const i of empty) order[i] = flowerSlots.has(i) ? flowers.pop() : normal.shift();
  return order;
}

export function newHand({ dealer = 0, hands, draws = '', back = '', rules = {}, roundWind = 0, dealerStreak = 0 }) {
  const engine = new HandEngine({
    rules: createRules(rules), dealer, roundWind, dealerStreak,
    wallOrder: stackWall({ dealer, hands, draws, back }),
  });
  engine.start();
  return engine;
}

/** 找出某座位打某種牌的動作 */
export function discardOf(engine, seat, label, ready = false) {
  const kind = kindFromLabel(label);
  const req = engine.pending().find((r) => r.seat === seat && r.kind === 'turn');
  if (!req) throw new Error(`座位 ${seat} 現在不是出牌回合`);
  const option = req.options.find((o) => o.type === 'discard' && kindOf(o.tile) === kind && !!o.ready === ready);
  if (!option) throw new Error(`座位 ${seat} 不能打 ${label}${ready ? '（聽）' : ''}`);
  return option;
}

export function optionsOf(engine, seat) {
  return engine.pending().find((r) => r.seat === seat)?.options ?? [];
}

export function has(engine, seat, action) {
  return optionsOf(engine, seat).some((o) => sameAction(o, action));
}

/** 其他沒有寫在腳本裡的決定一律放棄（輪到出牌時打剛摸的牌）。 */
export function autoplayUntil(engine, predicate, limit = 400) {
  for (let i = 0; i < limit; i++) {
    if (predicate(engine) || engine.phase === 'end') return;
    const req = engine.pending()[0];
    if (!req) return;
    if (req.kind === 'turn') {
      const p = engine.players[req.seat];
      const tile = p.drawn ?? p.hand[p.hand.length - 1];
      const option = req.options.find((o) => o.type === 'discard' && o.tile === tile && !o.ready)
        ?? req.options.find((o) => o.type === 'discard' && !o.ready);
      engine.submit(req.seat, option);
    } else {
      engine.submit(req.seat, { type: 'pass' });
    }
  }
  throw new Error('autoplayUntil 超過步數上限');
}

/** 檢查實體牌守恆與每家張數 */
export function checkInvariants(engine) {
  const ledger = engine.tileLedger();
  if (ledger.length !== TILE_COUNT || new Set(ledger).size !== TILE_COUNT) {
    throw new Error(`牌數不守恆：${ledger.length} 張，${new Set(ledger).size} 種 id`);
  }
  if (engine.phase === 'end') return;
  for (const p of engine.players) {
    const held = p.hand.length + (p.drawn !== null ? 1 : 0) + p.melds.length * 3;
    const expected = engine.phase === 'turn' && engine.turn?.seat === p.seat ? 17 : 16;
    if (held !== expected) throw new Error(`座位 ${p.seat} 有 ${held} 張，應為 ${expected}（${engine.phase}）`);
  }
}

/**
 * 隨機合法動作。傳入 engine 時，出牌會偏向降低向聽數（才會常常胡牌），其餘仍隨機。
 */
export function randomAgent(seed, engine = null) {
  const rng = new Rng(seed);
  return (req) => {
    const { options } = req;
    const win = options.find((o) => o.type === 'tsumo' || o.type === 'ron');
    if (win && rng.int(10) < 8) return win;
    if (req.kind !== 'turn') {
      if (rng.int(10) < 6) return { type: 'pass' };
      return rng.pick(options);
    }
    const kongs = options.filter((o) => o.type === 'concealedKong' || o.type === 'addedKong');
    if (kongs.length && rng.int(10) < 5) return rng.pick(kongs);
    const discards = options.filter((o) => o.type === 'discard');
    const ready = discards.filter((o) => o.ready);
    if (ready.length && rng.int(10) < 3) return rng.pick(ready);
    const plain = discards.filter((o) => !o.ready);
    if (!engine || rng.int(10) < 2) return rng.pick(plain);
    const p = engine.players[req.seat];
    const all = p.drawn !== null ? [...p.hand, p.drawn] : [...p.hand];
    const counts = countsOfIds(all);
    const need = 5 - p.melds.length;
    let best = Infinity;
    let choices = [];
    for (const o of plain) {
      const k = kindOf(o.tile);
      counts[k]--;
      const s = shanten(counts, need);
      counts[k]++;
      if (s < best) { best = s; choices = [o]; } else if (s === best) choices.push(o);
    }
    return rng.pick(choices);
  };
}
