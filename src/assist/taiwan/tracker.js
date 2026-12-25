// @ts-check
/**
 * 把一張張辨識出來的畫面（ScreenState）串成一局牌：誰打了什麼（含後來被吃碰拿走的）、誰宣告聽牌、
 * 剩幾張、誰坐莊，最後組成跟引擎一樣格式的 Observation，交給電腦打法判斷。
 *
 * 只看畫面，所以只知道畫面看得到的：別家暗手不知道；摸切手切目前看不出來（一律當手切）。
 * 畫面位置 0 下（你）1 右 2 上 3 左；你的座位固定當作 0，所以座位 = 畫面位置。
 */
import { EMPTY, HIDDEN } from '../recognize.js';
import { LABELS } from '../../core/tiles.js';
import { DEFAULT_RULES } from '../../core/taiwan/rules.js';

/** @typedef {import('../recognize.js').ScreenState} ScreenState */
/** @typedef {import('../../core/contracts.js').Observation} Observation */

const kindOfLabel = (/** @type {string} */ l) => LABELS.indexOf(l);
/** 看不出是哪張的捨牌在 Observation 裡的 id：不是 34 種牌裡的任何一種（算張數、找安全牌都不會算到） */
const NO_KIND = 136;

/**
 * @typedef {Object} SeenDiscard
 * @property {number} kind        -1：有牌、但看不出是哪張
 * @property {boolean} claimed
 * @property {boolean} readyDeclared
 */

export class Tracker {
  /** @param {{rules?: import('../../core/taiwan/rules.js').Rules}} [o] */
  constructor({ rules = DEFAULT_RULES } = {}) {
    this.rules = rules;
    this.handNumber = 0;
    /** 圈風（0 東～3 北，狀態列第一個字；跨局保留） */
    this.roundWind = 0;
    /** @type {number|null} */
    this.seatWind = null;
    /** 底、台（畫面左下「100底50台」讀到才有；沒有就用規則寫的） @type {{base:number, perTai:number}} */
    this.stakes = { base: rules.base, perTai: rules.perTai };
    /** 連莊數：換局後莊家標記還在同一家就加 1，換莊歸 0（從中途開始看時第一局當 0） */
    this.dealerStreak = 0;
    /** @type {number|null} 上一局的莊家 */
    this.prevDealer = null;
    this.dealerKnown = false;
    this.reset();
  }

  /** 新的一局 */
  reset() {
    this.handNumber++;
    if (this.dealerKnown) this.prevDealer = this.dealer;
    this.dealerKnown = false;
    /** @type {SeenDiscard[][]} 各家打過的牌（含被拿走的），依打出順序 */
    this.discards = [[], [], [], []];
    /** @type {string[][][]} 各家副露（畫面上看到的） */
    this.melds = [[], [], [], []];
    /** @type {Array<Array<{claimed:number, from:number}|null>>} 各家每組副露拿的是哪張、誰打的（看得出來才有） */
    this.meldSource = [[], [], [], []];
    /** @type {string[][]} */
    this.flowers = [[], [], [], []];
    this.ready = [false, false, false, false];
    /** @type {number|null} */
    this.drawable = null;
    this.dealer = 0;
    /** @type {string[]} */
    this.hand = [];
    /** @type {string|null} */
    this.drawn = null;
    /** @type {ScreenState|null} */
    this.last = null;
    /** 你最近一次打牌之後有沒有吃碰（決定吃碰後不能打哪些牌） @type {{kind:'chow'|'pong', claimed:number, base:number}|null} */
    this.myClaim = null;
    /** 剛吃碰時自己的副露組數與暗手（手牌變了就是已經打牌） */
    this.myClaimMelds = 0;
    this.myClaimTiles = '';
    /** 最後看到別家打出、在放大圈裡的那張（每張畫面都看） @type {{position:number, kind:number}|null} */
    this.lastPop = null;
    /** 上一張畫面的放大圈（已經記進牌河了，還留在畫面上時不能再記一次） @type {{position:number, label:string, count:number}|null} */
    this.popped = null;
  }

  /**
   * 吃進一張穩定的畫面。
   * @param {ScreenState} s
   */
  update(s) {
    const shown = s.rivers.map((r) => r.length);
    const tracked = this.discards.map((d) => d.filter((x) => !x.claimed).length);
    // 新的一局：四家牌河都空了、剩餘張數變多，或牌河整體少了好幾張（中間漏看了換局）
    const count = Number.parseInt(s.marks.counter ?? '', 10);
    const sum = (/** @type {number[]} */ a) => a.reduce((x, y) => x + y, 0);
    const hidden = s.rivers.some((r) => r.includes(HIDDEN));
    // 剛開局牌很少：被蓋住的、剛被拿走的扣掉，還有少才是真的空了
    const covered = sum(tracked.map((n, p) => Math.min(n, s.riverCut?.[p] ?? 0))), taken = Math.max(0, sum(s.melds.map((m, p) => m.length - this.melds[p].length)));
    if (this.last && ((shown.every((n) => n === 0) && sum(tracked) > covered + taken)
      || (Number.isFinite(count) && this.drawable != null && count > this.drawable + 3)
      || (!hidden && sum(shown) + sum(s.riverCut ?? [0]) + 2 < sum(tracked)))) this.reset();

    // 副露：新多出來的一組，拿的是某家牌河最後一張（那張從牌河消失）
    for (let p = 0; p < 4; p++) {
      const before = this.melds[p].length;
      const now = s.melds[p];
      if (now.length > before) {
        for (let k = before; k < now.length; k++) {
          const source = this.claimSource(now[k], s, p);
          this.meldSource[p][k] = source;
          // 明槓會補一張：沒有「剛吃碰」的限制
          if (source && p === 0 && now[k].length === 3) {
            const kinds = now[k].slice(0, 3).map(kindOfLabel);
            const same = kinds.every((x) => x === kinds[0]);
            this.myClaimMelds = now.length;
            this.myClaimTiles = '';
            this.myClaim = same ? { kind: 'pong', claimed: source.claimed, base: kinds[0] } : { kind: 'chow', claimed: source.claimed, base: Math.min(...kinds) };
          }
        }
      }
      this.melds[p] = now.map((m) => [...m]);
    }

    // 第四張晚一點才疊上去：先看成碰，其實是槓
    const mine = this.myClaim;
    if (mine?.kind === 'pong' && this.melds[0].some((m) => m.length === 4 && m.some((l) => kindOfLabel(l) === mine.claimed))) this.myClaim = null;

    // 吃碰後手牌變了（同樣幾組副露）就是已經打過牌（自家牌河被動作列蓋住時看不到它變長）
    const tiles = [...s.hand, ...(s.drawn ? [s.drawn] : [])].sort().join();
    if (this.myClaim && s.melds[0].length === this.myClaimMelds) {
      if (!this.myClaimTiles) this.myClaimTiles = tiles;
      else if (tiles !== this.myClaimTiles) this.myClaim = null;
    }

    // 牌河：畫面上（沒被拿走的）比記錄的多，就把多的補上
    const popNow = s.pop && s.pop.label !== HIDDEN ? s.pop : null, old = this.popped;
    // 同一個人同一種牌的圈還在：是同一張。隔了一輪（剩餘張數少了好幾張）才是又打了一張
    const stay = popNow != null && old != null && old.position === popNow.position && old.label === popNow.label && !(old.count - count >= 3);
    this.popped = popNow && { ...popNow, count };
    for (let p = 0; p < 4; p++) {
      const river = s.rivers[p], cut = s.riverCut?.[p] ?? 0;
      const known = this.discards[p].filter((x) => !x.claimed);
      // 放大圈裡是這家剛打的牌（還沒落進牌河）
      const pop = popNow?.position === p ? popNow.label : null;
      // 最後面被蓋住的格子：之前記過的牌還在那裡，新打的要接在它後面，不能寫在它的位置上
      const covered = Math.min(cut, Math.max(0, known.length - (pop && stay ? 1 : 0) - river.length));
      // 還沒記到、但主控看過的（圈剛好一直蓋住）也在那裡；剛被拿走的那張不算
      const seen = (s.riverSeen?.[p] ?? []).slice(river.length, river.length + cut), last = this.discards[p].at(-1);
      if (seen.length && last?.claimed && last.kind === kindOfLabel(seen[seen.length - 1])) seen.pop();
      const list = [...river, ...(seen.length > covered ? seen : /** @type {string[]} */ (Array(covered).fill(HIDDEN))), ...(pop ? [pop] : [])];
      // 中間有一格看不出是哪張：先佔一格，後面的才對得上；最後面看不出來的先不記
      const end = list.findLastIndex((label) => label !== HIDDEN) + 1;
      for (let i = known.length; i < end; i++) {
        this.discards[p].push({ kind: kindOfLabel(list[i]), claimed: false, readyDeclared: false });
        if (p === 0) this.myClaim = null;
      }
      // 記錄的比畫面多（認錯或漏看）：照畫面修正
      const unclaimed = this.discards[p].filter((x) => !x.claimed);
      // 最後面被蓋住的格子可能有牌：記錄多出來的在那範圍內就先不刪
      if (unclaimed.length > list.length && !river.includes(HIDDEN)) {
        let extra = unclaimed.length - list.length;
        for (let i = this.discards[p].length - 1; i >= 0 && extra > 0; i--) {
          if (!this.discards[p][i].claimed) {
            this.discards[p].splice(i, 1);
            extra--;
          }
        }
      }
      // 畫面上的牌跟記錄不同（之前認錯）：照畫面
      const fresh = this.discards[p].filter((x) => !x.claimed);
      list.forEach((label, i) => {
        if (label !== HIDDEN && fresh[i] && fresh[i].kind !== kindOfLabel(label)) fresh[i].kind = kindOfLabel(label);
      });
    }

    // 聽牌：圓章剛出現，那家最近打的那張就是宣告時打的
    for (let p = 0; p < 4; p++) {
      const on = s.marks[`badge${p}`] !== undefined && s.marks[`badge${p}`] !== EMPTY;
      if (on && !this.ready[p]) {
        const own = this.discards[p];
        if (own.length) own[own.length - 1].readyDeclared = true;
      }
      if (on) this.ready[p] = true;
    }

    if (Number.isFinite(count)) this.drawable = count;
    // 莊家標記：剛好一個位置有才算（面板蓋住時會亂認）
    const dealers = [0, 1, 2, 3].filter((p) => s.marks[`dealer${p}`] && s.marks[`dealer${p}`] !== EMPTY);
    if (dealers.length === 1) {
      this.dealer = dealers[0];
      if (!this.dealerKnown) {
        this.dealerKnown = true;
        this.dealerStreak = this.prevDealer === this.dealer ? this.dealerStreak + 1 : 0;
      }
      // 莊家方塊旁邊的「X 連莊數」讀得到就以它為準；方塊在、字沒有就是沒連莊
      const st = s.marks[`streak${this.dealer}`];
      if (st != null) this.dealerStreak = st === EMPTY ? 0 : Number(st) || this.dealerStreak;
    }
    // 圈風：狀態列「東風南局」的第一個字（沒寫就沿用；空字串找得到、位置是 0，會變成「東」）
    const wind = '東南西北'.indexOf(s.marks['round.wind'] ?? EMPTY);
    if (wind >= 0) this.roundWind = wind;
    // 自己的門風（有些遊戲的門風不跟著莊家轉，畫面上直接寫「門風X」）：讀得到就以它為準，別家依座位順序往下推
    const seatWind = '東南西北'.indexOf(s.marks['seat.wind'] ?? EMPTY);
    if (seatWind >= 0) this.seatWind = seatWind;
    // 底台：marks['rules.base']、marks['rules.perTai'] 是數字字串，讀得到就覆蓋
    for (const [key, field] of /** @type {const} */ ([['rules.base', 'base'], ['rules.perTai', 'perTai']])) {
      const v = Number(s.marks[key]);
      if (s.marks[key] != null && Number.isFinite(v) && v > 0) this.stakes[field] = v;
    }
    // 花：同一局只會變多；畫面上變少（被動作列蓋住、疊在一起看不清）就保留之前看到的
    // 只收真的是花的牌（認不清的「?」或認成別的牌會變成不合法的 id，讓電腦決定出錯）
    this.flowers = s.flowers.map((f, p) => {
      const ok = f.filter((l) => kindOfLabel(l) >= 34);
      return ok.length >= this.flowers[p].length ? ok : this.flowers[p];
    });
    this.hand = [...s.hand];
    this.drawn = s.drawn;
    this.last = s;
  }

  /**
   * 每張畫面（不論穩不穩定）都看一下放大圈：記下最後看到別家打出的那張。
   * 吃碰常在畫面還沒穩定前就發生，那張牌可能從沒進過穩定畫面的牌河。
   * @param {ScreenState} s
   */
  seePop(s) {
    if (s.pop && s.pop.label !== HIDDEN && kindOfLabel(s.pop.label) >= 0) this.lastPop = { position: s.pop.position, kind: kindOfLabel(s.pop.label) };
  }

  /**
   * 新的一組副露是從哪家牌河拿的：那張牌（組裡跟別家牌河最後一張相同的）。
   * @param {string[]} meld @param {ScreenState} s @param {number} p 吃碰的人
   * @returns {{claimed:number, from:number}|null}
   */
  claimSource(meld, s, p) {
    // 三張不一樣是吃：只能吃上家打的
    const chow = new Set(meld).size === 3, prev = (p + 3) % 4;
    const gone = (/** @type {boolean} */ loose) => {
      for (let d = 1; d <= (chow ? 1 : 3); d++) {
        const from = (p + 4 - d) % 4;
        const own = this.discards[from];
        const lastIdx = own.length - 1;
        if (lastIdx < 0 || own[lastIdx].claimed) continue;
        const k = own[lastIdx].kind;
        if (!meld.map(kindOfLabel).includes(k)) continue;
        // 畫面上那家牌河少了最後一張才算
        const shownNow = s.rivers[from].length + (loose ? 0 : s.riverCut?.[from] ?? 0);
        const known = own.filter((x) => !x.claimed).length;
        if (shownNow < known) {
          own[lastIdx].claimed = true;
          return { claimed: k, from };
        }
      }
      return null;
    };
    const sure = gone(false);
    if (sure) return sure;
    // 牌河裡找不到：用最後看到的放大圈那張（打出到被拿走之間沒有穩定畫面），補進那家牌河、標成被拿走
    const lp = this.lastPop;
    if (lp && lp.position !== p && (!chow || lp.position === prev) && meld.map(kindOfLabel).includes(lp.kind)) {
      const own = this.discards[lp.position];
      const last = own[own.length - 1];
      if (last && last.kind === lp.kind && !last.claimed) last.claimed = true;
      else own.push({ kind: lp.kind, claimed: true, readyDeclared: false });
      this.lastPop = null;
      return { claimed: lp.kind, from: lp.position };
    }
    // 沒看到放大圈：最後一張剛好被蓋住，也可能就是它
    return gone(true);
  }

  /**
   * 組成引擎格式的 Observation（viewer = 0）。牌的實體 id 依牌種分配（每種 4 張，0..135；花 136..143）。
   * @param {{request?: import('../../core/contracts.js').DecisionRequest|null}} [o]
   * @returns {Observation}
   */
  observation({ request = null } = {}) {
    const used = new Map();
    const idOf = (/** @type {number} */ kind) => {
      if (kind >= 34) return 136 + (kind - 34);
      const n = used.get(kind) ?? 0;
      used.set(kind, n + 1);
      return kind * 4 + Math.min(3, n);
    };
    const dealer = this.dealer;
    /** @type {any[]} */
    const seats = [0, 1, 2, 3].map((p) => {
      // 看不出是哪張的：留著位置（張數、順序要對），不算是哪一種牌
      const discards = this.discards[p].map((d) => ({ tile: d.kind < 0 ? NO_KIND : idOf(d.kind), claimed: d.claimed || d.kind < 0, readyDeclared: d.readyDeclared, fromDrawn: false }));
      const melds = this.melds[p].map((m, k) => {
        // 暗槓蓋著的牌：看得到的那張就是這組的牌（你自己的暗槓在畫面上也蓋著）
        const face = m.find((l) => l !== 'back');
        const concealed = m.includes('back');
        const kinds = m.map((l) => kindOfLabel(l === 'back' && face ? face : l));
        const tiles = kinds.map((x, j) => (m[j] === 'back' && p !== 0 ? null : x < 0 ? null : idOf(x)));
        const same = kinds.slice(0, 3).every((x) => x === kinds[0]);
        const src = this.meldSource[p][k];
        const claimedTile = src ? tiles[kinds.indexOf(src.claimed)] ?? null : null;
        return { type: m.length === 4 ? 'kong' : same ? 'pong' : 'chow', kong: m.length === 4 ? (concealed ? 'concealed' : src ? 'exposed' : 'added') : null, tiles, claimedTile, fromSeat: src ? src.from : null };
      });
      const flowers = this.flowers[p].filter((l) => kindOfLabel(l) >= 34).map((l) => idOf(kindOfLabel(l)));
      const concealed = p === 0 ? this.hand.length + (this.drawn ? 1 : 0) : 16 - 3 * melds.length;
      return {
        seat: p, name: '', wind: this.seatWind != null ? (this.seatWind + p) % 4 : (p - dealer + 4) % 4, isDealer: p === dealer, score: 0, concealedCount: concealed,
        hand: null, drawn: null, hasDrawnTile: false, melds, flowers, discards, ready: { declared: this.ready[p], earth: false }, autoPlay: false,
      };
    });
    const me = seats[0];
    me.hand = this.hand.map((l) => idOf(kindOfLabel(l))).sort((a, b) => a - b);
    me.drawn = this.drawn ? idOf(kindOfLabel(this.drawn)) : null;
    me.hasDrawnTile = this.drawn != null;
    // 最近一張還在牌河上的捨牌：畫面上有放大圈就是那張
    let lastDiscard = null;
    const pop = this.last?.pop;
    // 直接用放大圈上的牌：那張可能還沒記進牌河（剛打出、或前幾張畫面沒看到），牌河最後一張會是前一張
    if (pop && pop.label !== HIDDEN && pop.position !== 0 && kindOfLabel(pop.label) >= 0) {
      lastDiscard = { seat: pop.position, tile: idOf(kindOfLabel(pop.label)) };
    }
    const drawable = this.drawable ?? 60, reserve = this.rules.reserveTiles;
    return /** @type {Observation} */ ({
      viewer: 0,
      phase: request ? request.kind : 'turn',
      turnSeat: request?.kind === 'turn' ? 0 : pop ? pop.position : 0,
      wall: { remaining: drawable + reserve, drawable, reserve, total: 144, head: 0, tail: 0, dice: [], breakSeat: 0, breakStack: 0 },
      seats,
      lastDiscard,
      request,
      result: null,
      match: {
        names: ['', '', '', ''], scores: [0, 0, 0, 0], netScores: [0, 0, 0, 0], startingChips: 0, handNumber: this.handNumber,
        roundWind: this.roundWind, roundHand: 0, dealer, dealerStreak: this.dealerStreak, base: this.stakes.base, perTai: this.stakes.perTai, roundsTotal: this.rules.rounds, seed: 'screen',
      },
    });
  }
}
