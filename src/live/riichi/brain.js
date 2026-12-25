// @ts-check
/** 日本麻將：把記憶與這張畫面交給電腦打法（不看牌模式），回傳它想做什麼。不碰座標，也不做保護（保護在 policies/）。 */
import { createBot } from '../../ai/riichi/bots.js';
import { chowBoxes, claimRequest, swapKinds, turnRequest } from '../../assist/riichi/legal.js';
import { RiichiTracker, labelOfId } from '../../assist/riichi/tracker.js';
import { createRules } from '../../core/riichi/rules.js';
import { TILE_COUNT } from '../../core/riichi/tiles.js';
import { DEAD_WALL } from '../../core/riichi/wall.js';
import { LABELS } from '../../core/tiles.js';
import { kindOfLabel, litButton, sorted, SURE } from '../table-state.js';

/** @typedef {import('../view.js').View} View */
/** @typedef {import('../memory.js').Memory} Memory */
/** @typedef {import('../table-state.js').Intent} Intent */

/** 一局最多能摸幾張；多留 4 張給被吃碰走、還沒更新的牌河 */
export const mostDraws = TILE_COUNT - 4 * 13 - DEAD_WALL + 4;

/** 別人打出來的是哪張 @param {View} view @returns {{tile:string, from:number}|null} */
export function claimedTile({ state }) {
  const last = state.lastDiscard?.value;
  return last && last.floating && last.seat !== 0 && last.tile !== '?' ? { tile: last.tile, from: last.seat } : null;
}

/** 亮著的鈕 @param {View['state']} state @param {readonly ('win'|'ready'|'kong'|'abort'|'pong'|'chow')[]} names @param {ReadonlySet<string>} [banned] */
const lights = (state, names, banned = new Set()) => Object.fromEntries(names.map((a) => [a, !banned.has(a) && litButton(state, a, SURE) != null]));

/**
 * @param {{bot?: {decide:(obs:any, req:any) => any}, rules?: import('../../core/riichi/rules.js').RiichiRules}} [o] bot：用哪一種打法（沒寫就是標準打法）
 */
export function createBrain({ rules = createRules(), bot = createBot('standard', { rules }) } = {}) {
  const tracker = new RiichiTracker();
  /** 記的是第幾局 */
  let hand = -1;

  /** @param {View} view @param {Memory} memory @param {{hand:string[], drawn:string|null}} tiles */
  function look({ state: s }, memory, { hand: mine, drawn }) {
    if (memory.hand !== hand) { hand = memory.hand; tracker.reset(); }
    const last = s.lastDiscard?.value;
    tracker.update({
      hand: mine, drawn, melds: s.melds?.map((m) => m?.value), rivers: s.rivers?.map((r) => r?.value), side: s.riverSide, ready: s.ready?.map((r) => r.value), ...(last == null ? {} : { last: last ? last.seat : null }),
      dora: s.dora?.value, points: s.points?.value, honba: s.honba?.value, deposits: s.deposits?.value, wall: memory.wall, roundWind: memory.roundWind, roundHand: s.roundHand?.value, seatWind: memory.seatWind,
    });
  }

  return {
    tracker,

    /** 畫面停下來了：記下整張牌桌 @param {View} view @param {Memory} memory */
    watch(view, memory) { look(view, memory, { hand: view.hand ?? [], drawn: view.drawn || null }); },

    /** 輪到自己（含吃碰後）：打哪張、要不要立直或槓 @param {View} view @param {Memory} memory @param {ReadonlySet<string>} banned 這次不能做的動作 @returns {Intent|null} */
    turn(view, memory, banned) {
      const { claim } = memory, all = view.hand ?? [];
      // 吃碰後沒有摸牌：最右邊那張也是原本的手牌
      look(view, memory, claim ? { hand: view.drawn ? sorted([...all, view.drawn]) : all, drawn: null } : { hand: all, drawn: view.drawn || null });
      const dim = new Set((view.state.banned?.value ?? []).map(kindOfLabel));
      if (claim) for (const k of claim.kind === 'pong' ? [kindOfLabel(claim.claimed)] : swapKinds(kindOfLabel(claim.claimed), Math.min(...claim.tiles.map(kindOfLabel)))) dim.add(k);
      const lit = lights(view.state, claim ? [] : ['win', 'ready', 'kong', 'abort'], banned), req = turnRequest(tracker.observation(), lit, dim);
      req.options = req.options.filter((o) => !banned.has(o.type));
      if (!req.options.length) return null;
      const a = bot.decide({ ...tracker.observation(), request: req }, req);
      if (a.type === 'discard') { const tile = labelOfId(a.tile); return { type: 'discard', tile, ready: a.ready === true, fromDrawn: tile === view.drawn }; }
      if (a.type === 'concealedKong' || a.type === 'addedKong') return { type: a.type, tile: LABELS[a.kind] };
      return a.type === 'tsumo' ? { type: 'win' } : a.type === 'abort' ? { type: 'abort' } : null;
    },

    /** 別人打出一張，要不要吃碰槓 @param {View} view @param {Memory} memory @returns {Intent} */
    claim(view, memory) {
      const got = view.whole ? claimedTile(view) : null;
      if (!got) return { type: 'pass', reason: '看不出是哪張' };
      const { tile, from } = got;
      look(view, memory, { hand: view.hand ?? [], drawn: null });
      const obs = tracker.observation(), last = obs.lastDiscard;
      if (last?.seat !== from || labelOfId(last.tile) !== tile) return { type: 'pass', reason: `${tile} 跟牌河對不起來` };
      const req = claimRequest(obs, from, last.tile, lights(view.state, ['pong', 'kong', 'chow']));
      if (req.options.length === 1) return { type: 'pass', reason: `${tile} 不合規則` };
      const a = bot.decide({ ...obs, request: req }, req);
      if (a.type === 'pong' || a.type === 'kong') return { type: a.type, tile };
      if (a.type === 'chow') {
        const boxes = chowBoxes(req.options, last.tile, obs.seats[0].hand), index = Math.max(0, boxes.findIndex((b) => b.base === a.base && (!a.tiles || b.tiles.every((id) => a.tiles.includes(id)))));
        return { type: 'chow', tiles: sorted([tile, ...boxes[index].tiles.map(labelOfId)]), claimed: tile, choice: { index, of: boxes.length } };
      }
      return { type: 'pass', reason: tile };
    },
  };
}
/** @typedef {ReturnType<typeof createBrain>} Brain */
