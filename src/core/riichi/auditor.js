// @ts-check
/** 不變量稽核：牌不會多也不會少、點數加起來永遠不變 */
import { STICK } from './engine.js';
import { TILE_COUNT } from './tiles.js';

export class RiichiAuditor {
  constructor() { this.steps = 0; this.hands = 0; }

  /** @param {any} hand */
  afterStep(hand) {
    this.steps++;
    const ledger = hand.tileLedger();
    if (ledger.length !== TILE_COUNT || new Set(ledger).size !== TILE_COUNT) throw new Error(`牌數不守恆：${ledger.length} 張（${hand.seed}）`);
    if (hand.phase === 'end') return;
    for (const p of hand.players) {
      const held = p.hand.length + (p.drawn !== null ? 1 : 0) + p.melds.length * 3, want = hand.phase === 'turn' && hand.turn?.seat === p.seat ? 14 : 13;
      if (held !== want && hand.phase !== 'robKong') throw new Error(`座位 ${p.seat} 有 ${held} 張，應為 ${want}（${hand.seed}，${hand.phase}）`);
    }
  }

  /** @param {any} match @param {any} result */
  afterHand(match, result) {
    this.hands++;
    const total = match.points.reduce((/** @type {number} */ a, /** @type {number} */ b) => a + b, 0) + match.deposits * STICK;
    if (total !== match.rules.startingPoints * 4) throw new Error(`點數不守恆：合計 ${total}（${match.seed}，第 ${match.handNumber} 局 ${result.reason ?? result.winType}）`);
  }
}
