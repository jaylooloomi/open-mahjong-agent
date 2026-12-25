// 日本麻將一場對局：四家座位交給呼叫端提供的 player（例如 majiang-ai 的 AI），
// 用 majiang-core 的 Game 跑到結束，回傳排名與點數。
// 這一層不看畫面、不碰台灣麻將的程式；盲打與否由 player 決定。
import Majiang from '@kobalab/majiang-core';
import { riichiRule } from './rule.js';

export function playRiichiMatch({ players, rule = {}, title = '' }) {
  if (!Array.isArray(players) || players.length !== 4) {
    throw new Error('playRiichiMatch 需要正好 4 個 player');
  }
  let paipu = null;
  const game = new Majiang.Game(players, (log) => { paipu = log; },
                                riichiRule(rule), title);
  game.do_sync();
  if (!paipu) throw new Error('對局沒有結束');
  return {
    rank: paipu.rank,
    point: paipu.point,
    defen: paipu.defen,
    hands: paipu.log.length,
  };
}
