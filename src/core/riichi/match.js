// @ts-check
/** 日本麻將一場（東風戰、半莊）：場風、莊家輪替、本場、立直棒、延長、最後順位 */
import { Rng } from '../rng.js';
import { HandEngine, STICK } from './engine.js';
import { createRules } from './rules.js';

export const DEFAULT_NAMES = Object.freeze(['你', '下家', '對家', '上家']);

export class Match {
  /**
   * @param {{rules?:import('./rules.js').RiichiRules, seed?:string|number, names?:string[], startingDealer?:number|null, wallOrders?:number[][], diceOrders?:number[][], drawStep?:boolean,
   *   resume?:{roundWind?:number, roundHand?:number, honba?:number, deposits?:number, handsPlayed?:number, scores?:number[]}}} [o] scores：跟開始點數的差
   */
  constructor({ rules = createRules(), seed = 'riichi', names = [...DEFAULT_NAMES], startingDealer = null, wallOrders = [], diceOrders = [], drawStep = false, resume = undefined } = {}) {
    if (startingDealer !== null && !(Number.isInteger(startingDealer) && startingDealer >= 0 && startingDealer < 4)) throw new RangeError('startingDealer 必須是 0..3');
    this.rules = rules;
    this.seed = String(seed);
    this.names = names.slice(0, 4);
    this.initialDealer = startingDealer ?? new Rng(`${this.seed}/seating`).int(4);
    this.dealer = this.initialDealer;
    this.wallOrders = wallOrders;
    this.diceOrders = diceOrders;
    this.drawStep = drawStep;
    this.roundWind = resume?.roundWind ?? 0;
    this.roundHand = resume?.roundHand ?? 0;
    this.honba = resume?.honba ?? 0;
    this.deposits = resume?.deposits ?? 0;
    this.handNumber = resume?.handsPlayed ?? 0;
    this.handsStarted = 0;
    /** 跟開始點數的差 */
    this.scores = resume?.scores?.slice(0, 4) ?? [0, 0, 0, 0];
    /** @type {any[]} */
    this.history = [];
    this.over = false;
    /** @type {HandEngine|null} */
    this.hand = null;
    this.handFinished = false;
    /** @type {{roundWind:number, roundHand:number, dealer:number, honba:number}|null} 畫面上這一局 */
    this.current = null;
    /** @type {{seat:number, rank:number, points:number, total:number}[]|null} */
    this.placement = null;
  }

  get netScores() { return this.scores; }
  /** 四家現在的點數 */
  get points() { return this.scores.map((s) => this.rules.startingPoints + s); }

  /** @param {{wallOrder?:number[]|null, dice?:number[]|null}} [o] */
  startHand(o = {}) {
    if (this.over) throw new Error('這一場已經結束');
    if (this.hand && !this.handFinished) throw new Error('上一局還沒結算');
    this.handNumber++;
    const n = this.handsStarted++;
    this.handFinished = false;
    this.current = { roundWind: this.roundWind, roundHand: this.roundHand, dealer: this.dealer, honba: this.honba };
    this.hand = new HandEngine({
      rules: this.rules, dealer: this.dealer, roundWind: this.roundWind, honba: this.honba, deposits: this.deposits, points: this.points, seed: `${this.seed}/hand-${this.handNumber}`,
      wallOrder: o.wallOrder ?? this.wallOrders[n] ?? null, dice: o.dice ?? this.diceOrders[n] ?? null, drawStep: this.drawStep,
    });
    this.hand.start();
    return this.hand;
  }

  finishHand() {
    const { hand, rules } = this, result = hand?.result;
    if (!hand || !result) throw new Error('這一局還沒結束');
    if (this.handFinished) throw new Error('這一局已經結算過');
    this.handFinished = true;
    for (let s = 0; s < 4; s++) this.scores[s] += result.deltas[s];
    this.deposits = hand.deposits;
    this.history.push({
      handNumber: this.handNumber, roundWind: this.roundWind, roundHand: this.roundHand, dealer: this.dealer, dealerStreak: this.honba, type: result.type, reason: result.reason, winner: result.winner,
      winners: result.wins.map((w) => w.seat), loser: result.loser, winType: result.winType, tai: result.tai, deltas: result.deltas.slice(), netDeltas: result.deltas.slice(),
    });

    const won = result.type === 'win', exhausted = result.reason === '荒牌流局' || result.reason === '流局滿貫';
    const keeps = won ? result.wins.some((w) => w.seat === this.dealer) : exhausted ? result.tenpai[this.dealer] : true;
    const points = this.points, enough = Math.max(...points) >= rules.targetPoints, extra = this.roundWind >= rules.rounds, last = extra || (this.roundWind === rules.rounds - 1 && this.roundHand === 3);
    this.honba = won && !keeps ? 0 : this.honba + 1;
    if (!keeps) {
      this.dealer = (this.dealer + 1) % 4;
      this.roundHand = (this.roundHand + 1) % 4;
      if (!this.roundHand) this.roundWind++;
    }
    const top = this.ranking()[0];
    // 延長時一炮多響、莊家也在裡面：連莊優先（莊家自己是第一名的話，下面照樣結束）
    const goesOn = rules.multipleRonKeepsDealer && won && keeps && result.wins.length > 1;
    if (rules.bust && points.some((p) => p < 0)) this.over = true;
    else if (extra && enough && !goesOn) this.over = true;                        // 延長：有人到 targetPoints 就結束
    else if (last && keeps) this.over = rules.dealerStop && enough && top === this.dealer && (won || exhausted);
    else if (this.roundWind >= rules.rounds) this.over = !rules.extraRound || enough || this.roundWind > rules.rounds;
    if (this.over) this.settle();
    return result;
  }

  /** 依點數排的座位；同分照起莊的順序 */
  ranking() { return [0, 1, 2, 3].sort((a, b) => this.scores[b] - this.scores[a] || (a - this.initialDealer + 4) % 4 - (b - this.initialDealer + 4) % 4); }

  /** 打完：剩下的立直棒給第一名，算順位點 @private */
  settle() {
    const { rules } = this, order = this.ranking();
    this.scores[order[0]] += this.deposits * STICK;
    this.deposits = 0;
    const oka = ((rules.returnPoints - rules.startingPoints) * 4) / 1000;
    this.placement = order.map((seat, i) => ({ seat, rank: i + 1, points: this.points[seat], total: (this.points[seat] - rules.returnPoints) / 1000 + rules.uma[i] + (i ? 0 : oka) }));
  }

  view() {
    const shown = this.current ?? { roundWind: this.roundWind, roundHand: this.roundHand, dealer: this.dealer, honba: this.honba };
    const live = this.hand && !this.handFinished ? this.hand.liveDeltas() : [0, 0, 0, 0], scores = this.scores.map((s, i) => s + live[i]);
    return {
      names: this.names.slice(), scores, netScores: scores.slice(), startingChips: this.rules.startingPoints, points: scores.map((s) => s + this.rules.startingPoints), handNumber: this.handNumber,
      roundWind: shown.roundWind, roundHand: shown.roundHand, dealer: shown.dealer, dealerStreak: shown.honba, honba: shown.honba,
      deposits: this.hand && !this.handFinished ? this.hand.deposits : this.deposits, base: 0, perTai: 0, roundsTotal: this.rules.rounds, over: this.over, seed: this.seed,
      placement: this.placement?.map((p) => ({ ...p })) ?? null, history: this.history.map((h) => ({ ...h, deltas: h.deltas.slice(), netDeltas: h.netDeltas.slice() })),
    };
  }

  /** @param {number} [viewer] @returns {any} */
  observe(viewer = -1) {
    if (!this.hand) throw new Error('尚未開局');
    const base = this.hand.observe(viewer), match = this.view();
    return { ...base, seats: base.seats.map((s) => ({ ...s, name: this.names[s.seat] ?? `座位${s.seat}`, score: match.scores[s.seat] })), match };
  }
}
