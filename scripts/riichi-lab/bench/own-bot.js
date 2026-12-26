// 自己的打法包成外部程序：用來證明走 mjai 介面和直接呼叫的結果完全一樣。
//   node scripts/riichi-lab/bench/own-bot.js basic
import { createBot } from '../../../src/ai/riichi/bots.js';
import { serve } from './client.js';
import { paiOf, paiOfKind } from './mjai.js';
import { TableView } from './table-view.js';

const view = new TableView(), bot = createBot(process.argv[2] ?? 'basic');
let cut = null;

serve({
  onEvent: (e) => view.on(e),
  onRequest(possible) {
    if (cut) { const c = cut; cut = null; return c; }
    const me = view.players[view.id], kind = possible.some((a) => a.type === 'dahai') ? 'turn' : 'claim', of = (type) => possible.find((a) => a.type === type);
    const from = view.last?.seat, req = { kind, seat: view.id, options: view.options(possible), tile: kind === 'turn' ? null : view.last?.tile, fromSeat: kind === 'turn' ? null : from };
    const a = bot.decide(view.obs(), req);
    switch (a.type) {
      case 'tsumo': case 'ron': return of('hora');
      case 'abort': return of('ryukyoku');
      case 'concealedKong': return possible.find((x) => x.type === 'ankan' && x.consumed.some((p) => p === paiOfKind(a.kind)));
      case 'addedKong': return possible.find((x) => x.type === 'kakan' && x.pai.replace('r', '') === paiOfKind(a.kind));
      case 'pong': return of('pon');
      case 'kong': return of('daiminkan');
      case 'chow': return possible.find((x) => x.type === 'chi' && (a.tiles ? a.tiles.map(paiOf).sort().join() === x.consumed.slice().sort().join() : false));
      case 'discard': {
        const out = { type: 'dahai', actor: view.id, pai: paiOf(a.tile), tsumogiri: a.tile === me.drawn };
        if (!a.ready) return out;
        cut = out;
        return { type: 'reach', actor: view.id };
      }
      default: return { type: 'none' };
    }
  },
});
