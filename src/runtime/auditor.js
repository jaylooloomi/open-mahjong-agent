// @ts-check
/**
 * 不變量稽核（模擬時可注入，確認邏輯沒有漏牌或算錯錢）。
 */
import { TILE_COUNT } from '../core/tiles.js';

export class InvariantAuditor {
  constructor() {
    this.steps = 0;
    this.hands = 0;
  }

  /** @param {import('../core/taiwan/engine.js').HandEngine} hand */
  afterStep(hand) {
    this.steps++;
    const ledger = hand.tileLedger();
    if (ledger.length !== TILE_COUNT || new Set(ledger).size !== TILE_COUNT) {
      throw new Error(`牌數不守恆：${ledger.length} 張，${new Set(ledger).size} 種 id（${hand.seed}）`);
    }
    if (hand.phase === 'end') return;
    for (const p of hand.players) {
      const held = p.hand.length + (p.drawn !== null ? 1 : 0) + p.melds.length * 3;
      const expected = hand.phase === 'turn' && hand.turn?.seat === p.seat ? 17 : 16;
      if (held !== expected) throw new Error(`座位 ${p.seat} 有 ${held} 張，應為 ${expected}（${hand.seed}，${hand.phase}）`);
    }
  }

  /**
   * @param {import('../core/taiwan/match.js').Match} _match
   * @param {import('../core/contracts.js').HandResult} result
   */
  afterHand(_match, result) {
    this.hands++;
    const sum = result.deltas.reduce((a, b) => a + b, 0);
    if (sum !== 0) throw new Error(`輸贏總和不為 0：${result.deltas.join(', ')}`);
    if (result.type === 'win') {
      const paid = result.payments.reduce((a, p) => a + p.amount, 0);
      if (result.deltas[/** @type {number} */ (result.winner)] !== paid) throw new Error('贏家收到的錢與付款明細不符');
    }
  }
}
