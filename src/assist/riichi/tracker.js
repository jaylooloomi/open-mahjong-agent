// @ts-check
/**
 * 日本麻將：把一張一張畫面讀到的牌桌，接成電腦打法要的「觀察」（形狀跟引擎的 observe() 一樣）。
 *
 * 畫面上少了幾件事，這裡補上：
 *   - 被吃碰槓的牌會從牌河消失：看副露是跟誰拿的，補回那家打過的牌（自己打過的影響振聽）
 *   - 雙立直、一發：看立直宣言牌是第幾張、之後有沒有人吃碰槓
 * 看不出來的：別家打的是手切還是摸切，一律記 null。
 */
import { isRedFive } from '../../core/riichi/tiles.js';
import { waits } from '../../core/riichi/shape.js';
import { DEAD_WALL } from '../../core/riichi/wall.js';
import { LABELS, countsOfIds, kindOf } from '../../core/tiles.js';

/** called：拿來的那張排第幾；from：跟誰拿的 @typedef {{type:string, tiles:string[], called?:number, from?:number}} Meld */
/**
 * 一張畫面讀到的；讀不到的是 null 或不寫（沿用記得的）。座位 0 是自己。赤五寫 0m 0p 0s
 * @typedef {Object} Seen
 * @property {string[]} hand
 * @property {string|null} drawn
 * @property {(Meld[]|null|undefined)[]} [melds]
 * @property {(string[]|null|undefined)[]} [rivers]
 * @property {(number|null)[]} [side]          各家第幾張是橫放的
 * @property {(boolean|null|undefined)[]} [ready]
 * @property {number|null} [last]              剛打出牌的是誰；沒有人是 null，不知道就不寫
 * @property {string[]|null} [dora]
 * @property {number[]|null} [points]
 * @property {number|null} [honba]
 * @property {number|null} [deposits]
 * @property {number|null} [wall]
 * @property {number|null} [roundWind]
 * @property {number|null} [roundHand]
 * @property {number|null} [seatWind]
 */
/** at：前面有幾張還在牌河裡 @typedef {{tile:string, at:number}} Taken */
/** melds：第一次看到立直時，全場副露長怎樣 @typedef {{melds:string}} Riichi */

const SEATS = [0, 1, 2, 3], WALL = 70;
const kindOfLabel = (/** @type {string} */ t) => LABELS.indexOf(t[0] === '0' ? `5${t[1]}` : t);
/** @param {number} id 赤五是 0m 0p 0s */
export const labelOfId = (id) => { const t = LABELS[kindOf(id)]; return isRedFive(id) ? `0${t[1]}` : t; };
const known = (/** @type {string} */ t) => { const k = kindOfLabel(t); return k >= 0 && k < 34; };

export class RiichiTracker {
  constructor() { this.reset(); }

  /** 新的一局 */
  reset() {
    /** @type {Seen} */
    this.now = { hand: [], drawn: null };
    /** @type {Meld[][]} */
    this.melds = [[], [], [], []];
    /** 現在還在牌河裡的 @type {string[][]} */
    this.rivers = [[], [], [], []];
    /** 打出去被拿走的 @type {Taken[][]} */
    this.taken = [[], [], [], []];
    /** @type {(Riichi|null)[]} */
    this.riichi = [null, null, null, null];
    /** @type {(number|null)[]} */
    this.side = [null, null, null, null];
  }

  /** @param {Seen} s */
  update(s) {
    for (const [key, value] of Object.entries(s)) if (value != null || key === 'drawn' || key === 'last') /** @type {any} */ (this.now)[key] = value;
    /** 這次才看到被拿走的 @type {{tile:string, by:number}[][]} */
    const fresh = [[], [], [], []];
    for (const seat of SEATS) this.seeMelds(seat, s.melds?.[seat], fresh);
    for (const seat of SEATS) this.seeRiver(seat, s.rivers?.[seat], fresh[seat]);
    const shape = this.meldShape();
    for (const seat of SEATS) {
      if (s.side?.[seat] != null && s.rivers?.[seat]) this.side[seat] = s.side[seat];
      if (s.ready?.[seat]) this.riichi[seat] ??= { melds: shape };
    }
  }

  /** 全場有哪些副露（有沒有人吃碰槓過） */
  meldShape() { return this.melds.map((ms) => ms.map((m) => m.tiles.length).join('')).join('|'); }

  /** 副露只增不減：少讀到就用記得的 @private @param {number} seat @param {Meld[]|null|undefined} got @param {{tile:string, by:number}[][]} fresh */
  seeMelds(seat, got, fresh) {
    const old = this.melds[seat];
    if (!got || got.length < old.length || got.some((m, i) => m.tiles.some((t) => t !== 'back' && !known(t)) || (old[i] && m.tiles.length < old[i].tiles.length))) return;
    for (const m of got.slice(old.length)) if (m.called != null && m.from != null) fresh[m.from].push({ tile: m.tiles[m.called], by: seat });
    this.melds[seat] = got;
  }

  /** @private @param {number} seat @param {string[]|null|undefined} got @param {{tile:string, by:number}[]} fresh 這家剛被拿走的 */
  seeRiver(seat, got, fresh) {
    const old = this.rivers[seat];
    let now = old;
    for (const { tile, by } of fresh) {
      // 看過它在牌河最後面：就在那個位置；沒看過（一打出來就被拿走）：當作剛剛才打的，除非之後又輪到這家打過一張
      const last = now.length - 1, there = last >= 0 && now[last] === tile && !(got && got.length > last && got[last] === tile);
      if (there) now = now.slice(0, last);
      this.taken[seat].push({ tile, at: there ? last : Math.max(now.length, (got?.length ?? 0) - (this.thrownSince(seat, by) ? 1 : 0)) });
    }
    // 沒有人拿走，牌河就不會變短：變短是被別的東西蓋住
    if (got && got.length >= now.length) now = got.map((t, i) => (known(t) ? t : now[i] ?? '?'));
    this.rivers[seat] = now;
  }

  /** 這家的牌被 by 拿走之後，又輪到他打過牌了沒：從 by 開始輪，剛打牌的人排在他後面（或就是他） @private @param {number} seat @param {number} by */
  thrownSince(seat, by) { const { last } = this.now; return last != null && (last - by + 4) % 4 >= (seat - by + 4) % 4; }

  /** 引擎 observe(0) 的形狀 @returns {any} */
  observation() {
    const { now } = this, used = new Set();
    /** 換成牌的編號：赤五有固定的編號，其他的隨便一張沒用過的 @param {string} label */
    const idOf = (label) => {
      const k = kindOfLabel(label), all = [0, 1, 2, 3].map((i) => k * 4 + i), red = label[0] === '0', fit = all.filter((id) => isRedFive(id) === red);
      // 同一種超過四張：有一張認錯了，編號重複也沒關係
      const id = fit.find((x) => !used.has(x)) ?? all.find((x) => !used.has(x)) ?? fit[0];
      used.add(id);
      return id;
    };
    const hand = now.hand.filter(known).map(idOf).sort((a, b) => a - b), drawn = now.drawn && known(now.drawn) ? idOf(now.drawn) : null, shape = this.meldShape();
    const melds = SEATS.map((seat) => this.melds[seat].map((m) => {
      const face = m.tiles.find((t) => t !== 'back') ?? '1m', concealed = m.tiles.includes('back');
      // 暗槓蓋著的兩張：五的話有一張是赤五，亮著的沒看到就在蓋著的裡面
      const tiles = concealed ? [0, 1, 2, 3].map((i) => kindOfLabel(face) * 4 + i) : m.tiles.map(idOf);
      if (concealed) for (const id of tiles) used.add(id);
      return {
        type: m.type === 'chow' ? 'chow' : tiles.length === 4 ? 'kong' : 'pong', kong: concealed ? 'concealed' : tiles.length === 4 ? 'exposed' : null, tiles,
        claimedTile: m.called == null ? null : tiles[m.called], fromSeat: m.from ?? null,
      };
    }));
    const dora = (now.dora ?? []).filter(known).map(idOf), wind = now.seatWind ?? 0;
    const claimed = new Map(melds.flatMap((ms) => ms.filter((m) => m.claimedTile != null).map((m) => [`${m.fromSeat}${labelOfId(/** @type {number} */ (m.claimedTile))}`, m.claimedTile])));
    const seats = SEATS.map((seat) => {
      const river = this.rivers[seat], side = this.riichi[seat] ? this.side[seat] : null;
      /** @type {{tile:number, claimed:boolean, readyDeclared:boolean, fromDrawn:boolean|null}[]} */
      const discards = [];
      for (let i = 0; i <= river.length; i++) {
        for (const t of this.taken[seat]) if (t.at === i || (i === river.length && t.at > i)) discards.push({ tile: claimed.get(`${seat}${t.tile}`) ?? idOf(t.tile), claimed: true, readyDeclared: false, fromDrawn: null });
        if (i < river.length && known(river[i])) discards.push({ tile: idOf(river[i]), claimed: false, readyDeclared: i === side, fromDrawn: null });
      }
      const own = seat === 0, r = this.riichi[seat], quiet = r != null && r.melds === shape;
      return {
        seat, name: '', wind: (wind + seat) % 4, isDealer: (wind + seat) % 4 === 0, score: 0, concealedCount: own ? hand.length + (drawn === null ? 0 : 1) : 13 - 3 * melds[seat].length,
        hand: own ? hand : null, drawn: own ? drawn : null, hasDrawnTile: own && drawn !== null, melds: melds[seat], flowers: [], discards,
        ready: { declared: r != null, earth: false, double: r != null && side === 0 && !/\d/.test(r.melds), ippatsu: quiet && side === river.length - 1 }, furiten: false, autoPlay: false,
      };
    });
    const me = seats[0], thrown = new Set(me.discards.map((d) => kindOf(d.tile)));
    if (hand.length % 3 === 1) me.furiten = waits(countsOfIds(hand), 4 - me.melds.length).some((k) => thrown.has(k));
    const last = now.last == null ? undefined : seats[now.last].discards.at(-1), drawable = now.wall ?? WALL, roundHand = now.roundHand ?? 0, points = now.points ?? null;
    return {
      viewer: 0, phase: 'turn', turnSeat: 0, wall: { remaining: drawable + DEAD_WALL, drawable, reserve: DEAD_WALL }, dora, seats,
      lastDiscard: last && !last.claimed ? { seat: now.last, tile: last.tile } : null, request: null, result: null,
      match: { roundWind: now.roundWind ?? 0, roundHand, dealer: seats.findIndex((s) => s.isDealer), honba: now.honba ?? 0, deposits: now.deposits ?? 0, ...(points ? { points } : {}) },
    };
  }
}
