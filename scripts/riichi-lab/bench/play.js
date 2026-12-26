// 打一場。不管桌上有沒有 majiang-ai，牌山（種子 → 每一局的牌）和規則都一樣，所有參賽者才比得起來。
import { Match } from '../../../src/core/riichi/match.js';
import { Rng } from '../../../src/core/rng.js';
import { OURS, makeWall, wallOrderOf } from '../crosscheck.js';
import { playVersus } from '../versus.js';

/** @param {{agents:any[], seed:string, onHand?:Function, onDecide?:(ms:number, seat:number)=>void, onAction?:Function}} o  agents[seat] 是 null 的由 majiang-ai 打 */
export function playMatch({ agents, seed, onHand = null, onDecide = null, onAction = null }) {
  for (const a of agents) a?.reset?.();
  if (agents.includes(null)) return playVersus({ agents, seed, startingDealer: 0, onHand, onDecide, onTheirs: onDecide });
  const match = new Match({ rules: OURS, seed, startingDealer: 0 });
  while (!match.over) {
    const hand = match.startHand({ wallOrder: wallOrderOf(makeWall(new Rng(`${seed}/wall-${match.handNumber + 1}`), null)) });
    while (!hand.result) for (const { seat } of hand.pending()) {
      const req = hand.requestFor(seat);
      if (!req) continue;
      const at = performance.now(), action = agents[seat].decide(match.observe(seat), req, match);
      onDecide?.(performance.now() - at, seat);
      onAction?.(hand, seat, req, action);
      hand.submit(seat, action);
    }
    onHand?.(hand, hand.result, match);
    match.finishHand();
    if (match.handNumber > 200) throw new Error('這一場打不完');
  }
  return match;
}
