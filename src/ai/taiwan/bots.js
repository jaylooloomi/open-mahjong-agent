// @ts-check
/**
 * 電腦玩家。只讀 Observation，回傳合法動作。平常看不到別人的暗手；開著「看四家手牌」時
 * Observation 裡別家的暗手是翻開的，電腦就把它算進看得到的牌，避開會讓別家胡的牌、
 * 避開讓別家吃碰後就聽牌的牌、不加槓給人搶，並且只在別家都還沒聽牌時才宣告聽牌（宣告後手牌鎖住容易被迫放槍）。
 * 看不到時（standard）從牌河推測危險牌（discardBlind、claimBlind、blindThreats；對已宣告者用聽張模型 waitProb），參數在 BLIND。
 * 同一個 Agent 介面也給 runtime 的人類玩家與外部程式使用。
 */
import { effectiveTiles, shanten, waitingKinds } from '../../core/analysis.js';
import { Rng } from '../../core/rng.js';
import { countsOfIds, isDragonKind, isHonorKind, isTerminalKind, kindOf } from '../../core/tiles.js';

/** @typedef {import('../../core/contracts.js').Action} Action */
/** @typedef {import('../../core/contracts.js').Observation} Observation */
/** @typedef {import('../../core/contracts.js').DecisionRequest} DecisionRequest */
/** @typedef {import('../../core/contracts.js').SeatView} SeatView */

/**
 * @typedef {Object} Agent
 * @property {string} name
 * @property {(obs: Observation, req: DecisionRequest) => Action|Promise<Action>} decide
 * @property {() => void} [cancel]  放棄等待中的決定（例如切換成代打時）
 */

/** 依 Observation 算出每種牌還看不到幾張 @param {Observation} obs @param {number} seat */
export function unseenCounts(obs, seat) {
  const seen = new Uint8Array(34);
  const mark = (/** @type {number|null} */ id) => {
    if (id === null) return;
    const k = kindOf(id);
    if (k < 34) seen[k]++;
  };
  // 自己的暗手，以及看得到的別家暗手（看四家手牌時）
  for (const s of obs.seats) {
    for (const id of s.hand ?? []) mark(id);
    mark(s.drawn);
  }
  for (const s of obs.seats) {
    for (const m of s.melds) for (const id of m.tiles) if (id !== null) mark(id);
    for (const d of s.discards) if (!d.claimed) mark(d.tile);
  }
  const unseen = new Uint8Array(34);
  for (let k = 0; k < 34; k++) unseen[k] = Math.max(0, 4 - seen[k]);
  return unseen;
}

/**
 * 看得到暗手的別家（看四家手牌時）現在聽哪些牌：打出這些就會讓那家胡。看不到暗手時回傳 null。
 * @param {Observation} obs @param {number} seat @returns {Set<number>|null}
 */
export function opponentWaits(obs, seat) {
  /** @type {Set<number>|null} */
  let waits = null;
  for (const s of obs.seats) {
    if (s.seat === seat || !Array.isArray(s.hand)) continue;
    waits ??= new Set();
    const counts = countsOfIds(s.hand);
    for (const k of waitingKinds(counts, 5 - s.melds.length)) waits.add(k);
  }
  return waits;
}

/**
 * 看不到別家暗手時的危險度推測，只防宣告聽牌的人（統計上放槍幾乎都發生在有人宣告之後；
 * 沒宣告的人也拿來防，反而少胡得更多）。依牌型估每種牌被胡的機會：
 *   - 宣告聽牌的人手牌鎖死，宣告之後他自己摸切的牌、以及宣告之後別人打出而他沒胡的牌都是現物（0 危險）。
 *   - 數牌看能湊成兩面、嵌張、邊張的另外兩張還剩幾張（壁）；他打過相隔三的牌（筋）時兩面的機會減半。
 *   - 字牌看還剩幾張：全見就安全，只剩一張只可能單吊。
 *   - 他自己打過的牌比較不可能是他聽的牌。
 * @typedef {{seat:number, threat:number, safe:Set<number>, discarded:Set<number>, info?:WaitInfo, trueWaits?:Set<number>}} BlindThreat
 */

/**
 * 記得每一局「誰在什麼時候宣告聽牌」與當時各家牌河的長度，用來找現物。
 * 每個電腦一份，換局（種子、局數不同或牌河變短）自動清掉。
 */
export class DiscardMemory {
  constructor() {
    this.key = '';
    this.total = 0;
    /** @type {Map<number, number[]>} 宣告聽牌的座位 → 從各家牌河的第幾張起是他宣告之後打的 */
    this.readySnap = new Map();
    /** @type {number[]|null} 上次看到的各家牌河長度 */
    this.lastLens = null;
  }

  /** @param {Observation} obs @param {number} seat 自己的座位 */
  update(obs, seat) {
    const key = `${obs.match.seed}|${obs.match.handNumber}`;
    const lens = obs.seats.map((s) => s.discards.length);
    const total = lens.reduce((a, b) => a + b, 0);
    if (key !== this.key || total < this.total) {
      this.key = key;
      this.readySnap.clear();
      this.lastLens = null;
    }
    this.total = total;
    for (const s of obs.seats) {
      if (!s.ready.declared || this.readySnap.has(s.seat)) continue;
      const own = s.discards.findIndex((d) => d.readyDeclared);
      this.readySnap.set(s.seat, obs.seats.map((x) => {
        if (x.seat === s.seat) return own >= 0 ? own + 1 : lens[x.seat];
        // 照出牌順序排在他後面、在自己前面的人，上次看到之後才打的牌是他宣告之後打的
        const after = (x.seat - s.seat + 4) % 4 < (seat - s.seat + 4) % 4;
        return after && this.lastLens ? Math.min(this.lastLens[x.seat], lens[x.seat]) : lens[x.seat];
      }));
    }
    this.lastLens = lens;
  }
}

/**
 * 已宣告聽牌的別家（威脅 1）與他們的現物；damaSeats 裡沒宣告的別家（真人：常默聽）則從副露數與連續摸切估默聽機率當威脅。
 * 電腦對手聽牌幾乎都會宣告（沒宣告卻已聽牌只占 0.7%），對他們這樣防反而少胡，所以預設只防真人座位。
 * @param {Observation} obs @param {number} seat @param {DiscardMemory} memory @param {Set<number>|null} [damaSeats]
 * @returns {BlindThreat[]}
 */
export function blindThreats(obs, seat, memory, damaSeats = null, blind = BLIND) {
  memory.update(obs, seat);
  /** @type {BlindThreat[]} */
  const out = [];
  for (const s of obs.seats) {
    if (s.seat === seat || !s.ready.declared) continue;
    const discarded = new Set(s.discards.map((d) => kindOf(d.tile)));
    const safe = new Set();
    const snap = memory.readySnap.get(s.seat);
    if (snap) {
      for (const x of obs.seats) {
        for (let i = Math.max(0, snap[x.seat]); i < x.discards.length; i++) safe.add(kindOf(x.discards[i].tile));
      }
    }
    out.push({ seat: s.seat, threat: 1, safe, discarded, info: waitInfo(s) });
  }
  // 沒宣告的別家（真人）：副露多、又連續摸切時可能已經默聽（看得到四家手牌的資料：三副露且連續摸切三張以上約 10% 已聽牌、94% 一進聽以內）
  for (const s of obs.seats) {
    if (s.seat === seat || s.ready.declared || !damaSeats?.has(s.seat) || s.discards.length < 8) continue;
    let streak = 0;
    for (let j = s.discards.length - 1; j >= 0 && s.discards[j].fromDrawn; j--) streak++;
    const p = Math.min(1, DAMA_TENPAI[Math.min(s.melds.length, 3)][Math.min(streak, 3)] * blind.damaScale);
    if (p < blind.damaMinP) continue;
    out.push({ seat: s.seat, threat: p, safe: new Set(), discarded: new Set(s.discards.map((d) => kindOf(d.tile))) });
  }
  return out;
}

/** 收手時把沒宣告的別家當成多大的威脅：只用來比哪張比較安全，有人宣告時以他為主 */
const HIDDEN_THREAT = 0.05;

/** 沒宣告的別家已經聽牌的機率（打出 8 張以上）：[副露數 0..3+][最近連續摸切張數 0..3+] */
const DAMA_TENPAI = [
  [0.006, 0.011, 0.015, 0.015],
  [0.009, 0.014, 0.019, 0.023],
  [0.019, 0.026, 0.038, 0.060],
  [0.058, 0.082, 0.091, 0.103],
];

/**
 * 打出 kind 對一個已宣告聽牌者的危險度：用「看得到四家手牌」時記錄的真實放槍率校準（scripts/deal-lab.js 的快照庫，
 * 8000 局、約 110 萬筆候選牌），除以 0.11，所以沒見過、沒筋的中張約為 1。
 * - 宣告後別人打過他沒胡的牌（現物）0%；他自己打過的牌 0.2%（同一種牌很少又是他聽的）
 * - 字牌：剩 3 張 3.5%、剩 2 張 1.6%、剩 1 張以下 0%
 * - 數牌：一九 5.8%、二八 8.7%、三七 11.7%、四六 10.8%、五 11.6%；
 *   筋（他打過 k±3）：一九 ×0.29、二八 ×0.40、三七 ×0.70、四五六單邊 ×0.8、兩邊 ×0.4；
 *   這張還剩 0/1/2 張 ×0.6/0.75/0.9；相鄰張見光（壁）×0.65
 * @param {number} k @param {BlindThreat} t @param {Uint8Array} unseen
 */
export function blindKindDanger(k, t, unseen) {
  if (t.safe.has(k)) return 0;
  if (t.discarded.has(k)) return 0.002 / 0.11;
  if (isHonorKind(k)) return (unseen[k] >= 3 ? 0.035 : unseen[k] === 2 ? 0.016 : 0) / 0.11;
  const r = k % 9;
  const edge = Math.min(r, 8 - r);
  let p = [0.058, 0.087, 0.117, 0.108, 0.116][edge];
  const sujiLow = r >= 3 && t.discarded.has(k - 3);
  const sujiHigh = r <= 5 && t.discarded.has(k + 3);
  if (edge <= 2) { if (sujiLow || sujiHigh) p *= [0.29, 0.40, 0.70][edge]; }
  else p *= sujiLow && sujiHigh ? 0.4 : sujiLow || sujiHigh ? 0.8 : 1;
  p *= [0.6, 0.75, 0.9, 1][Math.min(unseen[k], 3)];
  if ((r >= 1 && unseen[k - 1] === 0) || (r <= 7 && unseen[k + 1] === 0)) p *= 0.65;
  return p / 0.11;
}

/**
 * @typedef {{nd:number, di:number, declK:number, declH:number, early:Set<number>, lastH:number[], suit:number[], ns:number,
 *   msuit:number[], nm:number, mhon:number, meldKinds:number[]}} WaitInfo
 */

/** 已宣告者牌河與副露的摘要，給 waitProb 用 @param {SeatView} s @returns {WaitInfo} */

export function waitInfo(s) {
  const d = s.discards;
  const nd = d.length;
  let di = d.findIndex((x) => x.readyDeclared);
  if (di < 0) di = nd - 1;
  const kinds = d.map((x) => kindOf(x.tile));
  const early = new Set(kinds.slice(0, Math.max(3, di >> 1)));
  const lastH = [];
  for (let j = 0; j < di; j++) if (!d[j].fromDrawn) lastH.push(kinds[j]);
  const suit = [0, 0, 0];
  for (const k of kinds) if (k < 27) suit[(k / 9) | 0]++;
  const msuit = [0, 0, 0];
  let mhon = 0;
  /** @type {number[]} */
  const meldKinds = [];
  for (const m of s.melds) {
    const ids = m.tiles.filter((x) => x !== null).map((x) => kindOf(/** @type {number} */ (x)));
    if (!ids.length) continue;
    if (ids[0] < 27) msuit[(ids[0] / 9) | 0]++; else mhon++;
    meldKinds.push(...ids);
  }
  return { nd, di, declK: kinds[di] ?? -1, declH: d[di] && !d[di].fromDrawn ? 1 : 0, early, lastH: lastH.slice(-3), suit,
    ns: Math.max(1, suit[0] + suit[1] + suit[2]), msuit, nm: s.melds.length, mhon, meldKinds };
}

/**
 * 聽張模型（邏輯迴歸）的係數：依牌類（H 字牌、E0 一九、E1 二八、E2 三七、E3 四六、E4 五）分開，b 是常數項。
 * 用 scripts/deal-lab.js 的快照庫（lab20k 第 10000～15999 局，四家目前電腦看不到暗手重打，約 106 萬筆非現物候選牌）訓練，
 * 第 16000～19999 局驗證：AUC 0.702（原本查表 0.648），打最安全的兩成牌放槍 0.97%（原本 1.59%）。
 * 實戰（BLIND.waitScale 0.6，labB 2 萬局同一副牌配對，對查表）：每局 +9.1±2.3、胡牌率 +0.22±0.06、放槍率 −0.15±0.09 個百分點。
 */
const WAIT_LR = {
  H: { b: -4.965, disc: -1.407, hdrag: 0.22, hon_lateDecl: -0.151, honmeld: -0.154, hu2: 1.178, hu3: 1.552, ndb: -0.151, nm: -0.004, since: 0.391 },
  E0: { b: -3.918, decl1: 0.458, decl2: 0.125, decl3: -0.389, declH_near: 0.588, disc: -2.984, early_nb: -0.563, kabe: -0.569, lastH_near: -0.349, late_nb: -0.34, meldnb: -0.557, nb1low: -0.262, nbsum: 0.783, ndb: 1.311, nm: -0.13, offsuit: 0.127, onesuit: 0.017, othermeld: 0.17, since: 1.33, suitfrac: 0.262, suitfrac2: -0.521, suitmeld: 0.012, suji0: -1.511, u0: -0.577, u1: -0.475, u2: -0.347 },
  E1: { b: -3.755, decl1: -0.022, decl2: 0.064, decl3: -0.435, declH_near: 0.063, disc: -3.551, early_nb: -0.608, kabe: -0.12, kabe2: -0.09, lastH_near: -0.468, late_nb: -0.033, meldnb: -0.755, nb1low: 0.008, nbsum: 0.624, ndb: 1.286, nm: 0.042, offsuit: -0.076, onesuit: -0.162, othermeld: 0.067, since: 1.321, suitfrac: 0.163, suitfrac2: -0.232, suitmeld: 0.055, suji1: -0.92, u0: -0.607, u1: -0.475, u2: -0.18 },
  E2: { b: -3.102, decl1: -0.226, decl2: 0.045, decl3: 0.083, declH_near: -0.181, disc: -3.982, early_nb: -0.244, kabe: -0.279, kabe2: -0.392, lastH_near: -0.325, late_nb: 0.032, meldnb: -0.774, nb1low: -0.194, nbsum: 0.374, ndb: 1.114, nm: -0.005, offsuit: -0.073, onesuit: 0.082, othermeld: 0.154, since: 1.322, suitfrac: -0.075, suitfrac2: -0.744, suitmeld: -0.003, suji2: -0.479, u0: -0.435, u1: -0.137, u2: -0.052 },
  E3: { b: -3.139, decl1: 0.007, decl2: 0.034, decl3: 0.414, declH_near: 0.049, disc: -3.411, early_nb: -0.237, kabe: -0.289, kabe2: -0.103, lastH_near: -0.412, late_nb: -0.097, meldnb: -0.333, nb1low: -0.199, nbsum: 0.269, ndb: 1.079, nm: 0.056, offsuit: -0.004, onesuit: -0.256, othermeld: 0.112, since: 0.987, suitfrac: 0.421, suitfrac2: -0.919, suitmeld: -0.104, sujiBoth: -1.171, sujiOne: -0.48, u0: -0.212, u1: -0.176, u2: -0.084 },
  E4: { b: -3.46, decl1: 0.111, decl2: -0.031, decl3: 0.229, declH_near: -0.052, disc: -3.387, early_nb: -0.322, kabe: -0.205, kabe2: 0.005, lastH_near: -0.311, late_nb: 0.092, meldnb: -0.23, nb1low: -0.077, nbsum: 0.447, ndb: 1.222, nm: 0.032, offsuit: 0.104, onesuit: -0.126, othermeld: 0.06, since: 0.949, suitfrac: -0.055, suitfrac2: -0.455, suitmeld: -0.073, sujiBoth: -0.98, sujiOne: -0.376, u0: -0.505, u1: -0.206, u2: -0.093 },
};

/**
 * 打出 kind 給一個已宣告聽牌者胡的機率（聽張模型）：除了筋、壁、剩幾張，還看他打過的花色多寡（少打的花色危險）、
 * 宣告那張與宣告前手切的牌附近（宣告牌旁邊危險、宣告前手切牌附近較安全）、早巡打過的鄰張、副露的牌、
 * 宣告多久了（宣告後越久還沒人打出的牌越危險）。現物 0。
 * @param {number} k @param {BlindThreat} t @param {Uint8Array} unseen
 */
export function waitProb(k, t, unseen) {
  if (t.safe.has(k)) return 0;
  const i = /** @type {WaitInfo} */ (t.info);
  const disc = t.discarded.has(k) ? 1 : 0;
  const since = Math.min(i.nd - i.di - 1, 10) / 10;
  const ndb = i.di / 10;
  let z;
  if (k >= 27) {
    const w = WAIT_LR.H;
    const u = unseen[k];
    z = w.b + w.disc * disc + w.hu3 * (u >= 3 ? 1 : 0) + w.hu2 * (u === 2 ? 1 : 0) + w.hdrag * (k >= 31 ? 1 : 0)
      + w.honmeld * i.mhon + (w.hon_lateDecl + w.ndb) * ndb + w.nm * i.nm + w.since * since;
  } else {
    const r = k % 9;
    const s = (k / 9) | 0;
    const e = Math.min(r, 8 - r);
    const w = /** @type {Record<string, number>} */ (/** @type {any} */ (WAIT_LR)[`E${e}`]);
    const nb = (/** @type {number} */ d) => (r + d >= 0 && r + d <= 8 ? unseen[k + d] : -1);
    const m1 = nb(-1), p1 = nb(1), m2 = nb(-2), p2 = nb(2);
    const sl = r >= 3 && t.discarded.has(k - 3);
    const sh = r <= 5 && t.discarded.has(k + 3);
    const u = unseen[k];
    const near = (/** @type {number} */ d) => (i.declK < 27 && ((i.declK / 9) | 0) === s && Math.abs(i.declK - k) === d ? 1 : 0);
    const msum = i.msuit[0] + i.msuit[1] + i.msuit[2];
    const frac = i.suit[s] / i.ns;
    let earlyNb = 0, lateNb = 0;
    for (const d of [-2, -1, 1, 2]) {
      if (r + d < 0 || r + d > 8) continue;
      if (i.early.has(k + d)) earlyNb++;
      else if (t.discarded.has(k + d)) lateNb++;
    }
    /** @type {Record<string, number>} */
    const f = {
      disc,
      u0: u === 0 ? 1 : 0, u1: u === 1 ? 1 : 0, u2: u === 2 ? 1 : 0,
      kabe: m1 === 0 || p1 === 0 ? 1 : 0, kabe2: m1 === 0 && p1 === 0 ? 1 : 0,
      nbsum: [m1, p1, m2, p2].reduce((a, x) => a + Math.max(0, x), 0) / 8,
      nb1low: (m1 >= 0 && m1 <= 1 ? 1 : 0) + (p1 >= 0 && p1 <= 1 ? 1 : 0),
      suitfrac: frac, suitfrac2: frac * frac, suitmeld: i.msuit[s], othermeld: msum - i.msuit[s],
      onesuit: i.nm >= 2 && i.msuit[s] === i.nm - i.mhon && i.msuit[s] >= 2 ? 1 : 0,
      offsuit: i.nm >= 2 && i.msuit[s] === 0 && msum >= 2 ? 1 : 0,
      decl1: near(1), decl2: near(2), decl3: near(3), declH_near: (near(1) + near(2)) * i.declH,
      lastH_near: i.lastH.some((x) => x < 27 && ((x / 9) | 0) === s && Math.abs(x - k) <= 2) ? 1 : 0,
      early_nb: earlyNb, late_nb: lateNb,
      meldnb: i.meldKinds.some((x) => x < 27 && ((x / 9) | 0) === s && Math.abs(x - k) <= 2) ? 1 : 0,
      nm: i.nm, since, ndb,
    };
    if (e <= 2) f[`suji${e}`] = sl || sh ? 1 : 0;
    else { f.sujiOne = sl !== sh ? 1 : 0; f.sujiBoth = sl && sh ? 1 : 0; }
    z = w.b;
    for (const key in f) if (f[key] && w[key] !== undefined) z += w[key] * f[key];
  }
  return 1 / (1 + Math.exp(-z));
}

/** 打出 kind 的總危險度 @param {number} k @param {BlindThreat[]} threats @param {Uint8Array} unseen @param {typeof BLIND} [blind] */
export function blindDanger(k, threats, unseen, blind = BLIND) {
  let safeAll = 1;
  // 看得到這家暗手（只看得到部分別家時）：直接用他真正聽的牌
  if (threats.some((t) => t.trueWaits)) {
    for (const t of threats) {
      if (t.threat <= 0) continue;
      const p = t.trueWaits ? (t.trueWaits.has(k) ? 1 : 0)
        : blind.waitModel && t.info ? waitProb(k, t, unseen) * blind.waitScale : blindKindDanger(k, t, unseen) * 0.11;
      safeAll *= 1 - t.threat * p;
    }
    return (1 - safeAll) / 0.11;
  }
  if (blind.waitModel) {
    // 聽張模型給的是機率，合併後再換成危險度單位（÷0.11）；沒宣告的（默聽）仍用查表
    for (const t of threats) if (t.threat > 0) safeAll *= 1 - t.threat * (t.info ? waitProb(k, t, unseen) * blind.waitScale : blindKindDanger(k, t, unseen) * 0.11);
    return (1 - safeAll) / 0.11;
  }
  for (const t of threats) if (t.threat > 0) safeAll *= 1 - t.threat * blindKindDanger(k, t, unseen);
  return 1 - safeAll;
}

/**
 * 看不到別家暗手時的參數（用 scripts/deal-lab.js 在同一批牌局上配對比較調出來的）。
 * 危險度 1 相當於幾向聽：差兩張以上就拆牌打安全牌；差一張只在進張差不多時挑安全的，
 * 但牌牆剩不多時（後半局差一張也不太胡得到）改成跟差兩張一樣收手；聽牌照衝
 * （這套計分胡一把約抵 1.7 次放槍，太保守反而輸）。
 */
/** 副露裡的役牌刻（三元、門風、圈風）數 @param {SeatView} seatView @param {number} roundWind */
function valuablePongs(seatView, roundWind) {
  let n = 0;
  for (const m of seatView.melds) {
    const id = m.tiles.find((x) => x !== null);
    if (id === undefined || id === null || m.type === 'chow') continue;
    const k = kindOf(id);
    if (isDragonKind(k) || k === 27 + seatView.wind || k === 27 + roundWind) n++;
  }
  return n;
}

/**
 * 輸贏大小（單位是台，底算 2.5 台）：mine = 自己胡了值多少，theirs = 放槍給已宣告聽牌者要付多少（沒人宣告為 0）。
 * 自己胡：平均 1.6 台＋莊家台（自己是莊）＋門清＋役牌刻，再 ×1.6（約三成是自摸三家付）；
 * 放槍：平均 3.6 台（含聽牌）＋莊家台（他或自己是莊）＋他的役牌刻。
 * @param {Observation} obs @param {number} seat @param {BlindThreat[]} threats
 */
function stakes(obs, seat, threats) {
  const me = obs.seats[seat];
  const dealerTai = 1 + 2 * (obs.match.dealerStreak ?? 0);
  const mine = (2.5 + 1.6 + (me.isDealer ? dealerTai : 0) + (me.melds.length === 0 ? 1 : 0) + valuablePongs(me, obs.match.roundWind)) * 1.6;
  let theirs = 0;
  for (const t of threats) {
    if (t.threat < 1) continue;
    const o = obs.seats[t.seat];
    theirs = Math.max(theirs, 2.5 + 3.6 + (o.isDealer || me.isDealer ? dealerTai : 0) + valuablePongs(o, obs.match.roundWind));
  }
  return { mine, theirs };
}

/** 輸贏大小的比值（放槍要付的 ÷ 自己胡的），相對一般情況（6.1 ÷ 8.16）= 1 @param {{mine:number, theirs:number}} st */
function stakeRatio(st) {
  return st.theirs > 0 ? (st.theirs / st.mine) / (6.1 / (5.1 * 1.6)) : 1;
}

export const BLIND = {
  foldWeight: 2.5,  // 差兩張以上（8 收太兇：看得到手牌時有 19% 的收手其實打危險牌也不會放槍）
  nearWeight: 0.3,  // 差一張
  tenpaiWeight: 0,  // 已經聽牌
  lateDraw: 0,      // 牌牆可摸張數少於此值時，差一張改用 lateNear（0 = 不看牌牆，改看別家進度）
  lateDeclared: 2,  // 已宣告聽牌的別家達這麼多家時，差一張改用 lateNear
  lateNear: 3,      // 收手時差一張的權重
  valueExp: 0,      // 依輸贏大小調整防守：權重 × (放槍要付的 ÷ 自己胡的，相對一般情況)^valueExp；0 = 不看（改用 winEv）
  winEv: true,      // 有人宣告、自己差一張以內時，改用「胡牌機率 × 胡了值多少 − 放槍機率 × 要付多少」挑牌
  winSurvive: 0.9,  // 只有一家宣告時，自己還來得及胡的比例
  winSurviveDecay: 0.5, // 每多一家宣告，來得及胡的比例再打這個折（看別家進度收手）
  winDrawMul: 2,    // 自己摸之外，別家打出的也能胡：聽牌時每巡當成摸這麼多張
  winStepMul: 1.5,  // 差一張時，吃碰也能進張：每巡當成摸這麼多張
  accW: 0.004,      // 每張有效進張折抵多少向聽
  twoStepDiv: 1,    // 差一張時改看「聽牌品質」（waitQuality ÷ 此值）代替進張數；0 = 只看進張數
  waitHonor: 0.5,   // 挑聽張時，字牌聽張每張多算這麼多（別人收手時常打字牌）
  waitTrap: 0.5,    // 挑聽張時，在別家眼中越安全的聽張（自己打過的牌、筋、一九）多算這麼多（別家照危險度挑牌，這種牌常被打出來；這套規則沒有振聽）
  readyLive: 4,     // 聽張剩這麼多張以上才宣告聽牌（只剩 3 張時默聽：少 1 台，但手牌不鎖、別家也不防）。跟 waitTrap 一起，一對三 6 萬局配對：每局 +2.2±1.0、胡牌率 +0.47、放槍率 −0.47 個百分點
  damaScale: 3,     // 真人比電腦常默聽：默聽機率表（電腦對手的統計）乘這個倍數
  damaMinP: 0.02,   // 沒宣告的別家默聽機率達此值才當成威脅（見 DAMA_TENPAI）
  claimEqual: 2,    // 吃碰後向聽數不變、但打完一張的進張變成原本的這麼多倍以上時也吃碰（差兩張以內）；0 = 不做
  foldDraws: 0,     // 自己還能摸的張數（剩餘 ÷ 4）× 此值 < 還差幾張才聽牌：不吃碰槓、只打最安全的牌；0 = 不看牌牆剩幾張
  waitScale: 0.6,   // 聽張模型的機率乘這個倍數（模型本身校準過，但配合 winEv 與收手權重，打折後胡牌與放槍都較好）
  twoFar: 50,       // 差兩張以上時，進張最多的幾張改比「往下看兩步」的進張（twoStepAcceptance ÷ 此值）；0 = 只比進張數。
                    // 一對三配對（共 17 萬局）：聽牌率 +0.2～0.8、胡牌率約 +0.2 個百分點、放槍率不變，每局合計約 +3.6±1.5
  twoFarTop: 5,     // 只替進張數前幾名算兩步（全部都算太慢；前 5 名跟全部算挑到同一張的比例 99.8%）
  waitModel: 1,     // 1 = 對已宣告者用聽張模型 waitProb（邏輯迴歸）代替 blindKindDanger 查表；0 = 查表
  defend: true,     // false = 完全不防守，只打最快聽牌的牌（看得到四家手牌時也不避開別家要胡的牌）
};

/**
 * 電腦的打法（個性）：每一種是對 BLIND 的覆寫，沒寫到的參數照 BLIND。
 * 要調整某一隻電腦的個性，可以用 createBot(kind, { style: { foldWeight: 1, ... } }) 再細調任何 BLIND 參數。
 * - standard 標準：目前的打法（最快聽牌＋依別家進度與勝率估算攻守）
 * - fast 只求聽牌：完全不防守，永遠打最快聽牌、進張最多的牌
 * - aggressive 進攻：差兩張以上也不太收，兩家宣告也照衝，只有三家宣告才收手
 * - cautious 保守：有人宣告就收手，差一張也收
 * @type {Readonly<Record<string, Readonly<Partial<typeof BLIND>>>>}
 */
export const BOT_STYLES = Object.freeze({
  standard: Object.freeze({}),
  fast: Object.freeze({ defend: false }),
  aggressive: Object.freeze({ foldWeight: 1, lateDeclared: 3, winSurvive: 1, winSurviveDecay: 0.8 }),
  cautious: Object.freeze({ foldWeight: 8, lateDeclared: 1, winSurvive: 0.7, winSurviveDecay: 0.4 }),
});

/** 打法的中文名稱（畫面與報表用） */
export const BOT_STYLE_NAMES = Object.freeze({ standard: '標準', fast: '只求聽牌', aggressive: '進攻', cautious: '保守' });

/**
 * 差一張（3n+1 張）的手牌的聽牌品質：每一種進張摸進來後，打掉一張最多能聽幾張；依進張張數加權加總。
 * 只比進張數會把「進張多但聽得很差」排在前面，看兩步可以挑到之後聽張多的打法。
 * @param {Uint8Array} c @param {number} need @param {Uint8Array} unseen
 */
export function waitQuality(c, need, unseen) {
  let q = 0;
  for (const t of effectiveTiles(c, need, unseen).kinds) {
    c[t]++;
    let bestLive = 0;
    for (let j = 0; j < 34; j++) {
      if (!c[j]) continue;
      c[j]--;
      if (shanten(c, need) === 0) {
        let live = 0;
        for (const w of waitingKinds(c, need)) live += unseen[w] - (w === t ? 1 : 0);
        if (live > bestLive) bestLive = live;
      }
      c[j]++;
    }
    c[t]--;
    q += unseen[t] * bestLive;
  }
  return q;
}

/**
 * 差兩張以上的手牌往下看兩步：每一種進張摸進來後，打掉一張（向聽數不變）最多還有幾張進張；依進張張數加權加總。
 * 只比進張數時，「進張多但進了之後很難再進」的打法會排在前面。
 * @param {Uint8Array} c @param {number} need @param {Uint8Array} unseen
 */
export function twoStepAcceptance(c, need, unseen) {
  let q = 0;
  for (const t of effectiveTiles(c, need, unseen).kinds) {
    c[t]++;
    const base = shanten(c, need);
    let best = 0;
    for (let j = 0; j < 34; j++) {
      if (!c[j]) continue;
      c[j]--;
      if (shanten(c, need) === base) best = Math.max(best, effectiveTiles(c, need, unseen).count);
      c[j]++;
    }
    c[t]--;
    q += unseen[t] * best;
  }
  return q;
}

/** @param {Observation} obs @param {number} seat */
function ownTiles(obs, seat) {
  const me = obs.seats[seat];
  const ids = [...(me.hand ?? [])];
  if (me.drawn !== null) ids.push(me.drawn);
  return ids;
}

/** 牌的保留價值：字牌孤張最低，么九次之（用於同分時決定先丟哪張） @param {Uint8Array} counts @param {number} k @param {number} seatWind @param {number} roundWind */
function keepValue(counts, k, seatWind, roundWind) {
  if (isHonorKind(k)) {
    const valuable = isDragonKind(k) || k === 27 + seatWind || k === 27 + roundWind;
    return (counts[k] >= 2 ? 6 : 0) + (valuable ? 1 : 0);
  }
  let v = isTerminalKind(k) ? 1 : 2;
  const r = k % 9;
  for (const d of [-2, -1, 1, 2]) {
    const rr = r + d;
    if (rr >= 0 && rr <= 8 && counts[k + d] > 0) v += Math.abs(d) === 1 ? 2 : 1;
  }
  if (counts[k] >= 2) v += 2;
  return v;
}

/**
 * 別家（看得到暗手時）的情況：各家向聽數與聽的牌。看不到暗手時回傳 null。
 * @param {Observation} obs @param {number} seat
 * @returns {Array<{seat:number, shanten:number, waits:number[], need:number, counts:Uint8Array, ready:boolean}>|null}
 */
export function opponentStates(obs, seat) {
  /** @type {Array<{seat:number, shanten:number, waits:number[], need:number, counts:Uint8Array, ready:boolean}>|null} */
  let states = null;
  for (const s of obs.seats) {
    if (s.seat === seat || !Array.isArray(s.hand)) continue;
    states ??= [];
    const need = 5 - s.melds.length;
    const counts = countsOfIds(s.hand);
    states.push({ seat: s.seat, shanten: shanten(counts, need), waits: waitingKinds(counts, need), need, counts, ready: s.ready.declared });
  }
  return states;
}

/** 三家別家的暗手都看得到（看四家手牌） @param {Observation} obs @param {number} seat */
function allOpen(obs, seat) {
  return obs.seats.every((s) => s.seat === seat || Array.isArray(s.hand));
}

/**
 * 只看得到部分別家暗手時：看得到的那幾家改用真實狀況當威脅——已宣告的用他真正聽的牌，
 * 沒宣告但其實已經聽牌的也當成威脅（真實聽張），沒聽牌的不防。看不到的別家照 blindThreats 推測。
 * @param {BlindThreat[]} threats @param {NonNullable<ReturnType<typeof opponentStates>>} open
 */
function addOpenThreats(threats, open) {
  for (const o of open) {
    const i = threats.findIndex((t) => t.seat === o.seat);
    const t = i >= 0 ? threats[i] : null;
    if (t && t.threat >= 1) { t.trueWaits = new Set(o.waits); continue; }
    if (i >= 0) threats.splice(i, 1);
    if (o.shanten === 0) threats.push({ seat: o.seat, threat: 1, safe: new Set(), discarded: new Set(), trueWaits: new Set(o.waits) });
  }
}

/**
 * 打出 k 之後，有幾家能碰（任何人）或吃（只有下家）這張而變成聽牌。
 * @param {NonNullable<ReturnType<typeof opponentStates>>} opponents @param {number} seat @param {number} k
 */
function claimHelps(opponents, seat, k) {
  let n = 0;
  for (const o of opponents) {
    if (o.shanten > 1) continue;
    const c = o.counts;
    let best = o.shanten;
    const tryAfter = (/** @type {number[]} */ used) => {
      for (const u of used) c[u]--;
      // 吃碰後手上是 3*(need-1)+2 張，shanten 算的就是再打一張之後最好的向聽
      best = Math.min(best, shanten(c, o.need - 1));
      for (const u of used) c[u]++;
    };
    if (c[k] >= 2) tryAfter([k, k]);
    if (o.seat === (seat + 1) % 4 && k < 27) {
      const r = k % 9;
      for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]]) {
        if (r + a < 0 || r + b > 8) continue;
        if (c[k + a] && c[k + b]) tryAfter([k + a, k + b]);
      }
    }
    if (best < o.shanten && best <= 0) n++;
  }
  return n;
}

/** @param {number[]} a @param {number[]} b */
function compareScores(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** standard 電腦的打法細節 */
export const DEFAULT_TACTICS = Object.freeze({
  /**
   * 看得到四家手牌時宣告聽牌：always / never / safe（別家都還沒聽牌才宣告）。
   * 宣告後手牌鎖住，看牌時幾乎所有放槍都出在這裡；safe 讓放槍率減半、輸贏不輸 always。
   */
  peekReady: /** @type {'always'|'never'|'safe'} */ ('safe'),
  /** safe 時，別家向聽數小於等於此值就不宣告（0 = 有人聽牌就不宣告） */
  peekReadyShanten: 0,
  /** 看得到四家手牌時，同向聽數下避開讓別家碰、槓或下家吃了就聽牌的牌 */
  denyClaims: true,
});

export class HeuristicBot {
  /**
   * @param {Object} [options]
   * @param {string} [options.name]
   * @param {'basic'|'standard'} [options.level]  basic 只看向聽數；standard 再比有效進張並防守（看得到四家手牌時再挑聽牌時機、不餵別家吃碰）
   * @param {string|number} [options.seed]
   * @param {number} [options.readyThreshold]   聽張剩餘張數達此值才宣告聽牌
   * @param {Partial<typeof DEFAULT_TACTICS>} [options.tactics]  打法細節（統計與實驗用）
   * @param {number[]} [options.humanSeats]  真人座位：看不到暗手時，這些人沒宣告也從摸切手切防默聽
   * @param {string|Partial<typeof BLIND>} [options.style]  打法（個性）：BOT_STYLES 的名稱，或直接給要覆寫的 BLIND 參數
   */
  constructor({ name = '電腦', level = 'standard', seed = 'bot', readyThreshold = 3, tactics = {}, humanSeats = [], style = 'standard' } = {}) {
    this.name = name;
    this.setStyle(style);
    this.level = level;
    this.rng = new Rng(seed);
    this.readyThreshold = readyThreshold;
    this.tactics = { ...DEFAULT_TACTICS, ...tactics };
    this.damaSeats = new Set(humanSeats);
    /** 看不到別家暗手時記牌河（找現物）用 */
    this.memory = new DiscardMemory();
  }

  /**
   * 換打法（隨時可換，下一次決策就生效）。
   * @param {string|Partial<typeof BLIND>} style BOT_STYLES 的名稱，或要覆寫的 BLIND 參數
   */
  setStyle(style) {
    const over = typeof style === 'string' ? BOT_STYLES[style] : style;
    if (!over) throw new RangeError(`未知的電腦打法：${style}`);
    /** 這隻電腦的參數：沒覆寫的照 BLIND（用原型鏈，BLIND 之後改了也跟著變） @type {typeof BLIND} */
    this.blind = Object.assign(Object.create(BLIND), over);
    this.style = typeof style === 'string' ? style : 'custom';
  }

  /** @param {Observation} obs @param {DecisionRequest} req @returns {Action} */
  decide(obs, req) {
    const win = req.options.find((o) => o.type === 'tsumo' || o.type === 'ron');
    if (win) return win;
    if (req.kind === 'turn') return this.decideTurn(obs, req);
    if (req.kind === 'claim') return this.decideClaim(obs, req);
    return { type: 'pass' };
  }

  /** @private @param {Observation} obs @param {DecisionRequest} req @returns {Action} */
  decideTurn(obs, req) {
    const seat = req.seat;
    const me = obs.seats[seat];
    const need = 5 - me.melds.length;
    const counts = countsOfIds(ownTiles(obs, seat));
    const current = shanten(counts, need);
    const standard = this.level === 'standard';
    const opponents = opponentStates(obs, seat);

    for (const o of req.options) {
      if (o.type === 'concealedKong') {
        const after = Uint8Array.from(counts);
        after[o.kind] -= 4;
        if (shanten(after, need - 1) <= current) return o;
      } else if (o.type === 'addedKong') {
        // 加槓可能被搶槓：看得到別家正好聽這張就不加
        if (opponents?.some((s) => s.waits.includes(o.kind))) continue;
        const after = Uint8Array.from(counts);
        after[o.kind] -= 1;
        if (shanten(after, need) <= current) return o;
      }
    }

    const discards = /** @type {Array<{type:'discard', tile:number, ready?:boolean}>} */ (req.options.filter((o) => o.type === 'discard'));
    const plain = discards.filter((o) => !o.ready);
    if (plain.length === 1) {
      const only = plain[0];
      const ready = discards.find((o) => o.ready && o.tile === only.tile);
      return ready && this.shouldDeclare(obs, seat, counts, kindOf(only.tile), need, allOpen(obs, seat) ? opponents : null) ? ready : only;
    }

    const unseen = unseenCounts(obs, seat);
    const threatened = obs.seats.some((s) => s.seat !== seat && s.ready.declared);
    // 看得到別家暗手時：確定會放槍的牌排最後（比向聽數還優先避開）
    const feeds = opponents ? new Set(opponents.flatMap((s) => s.waits)) : null;
    // 只看得到部分別家（例如只看下家）時也走看不到的打法：看得到的那家用真實聽張，其餘照推測防守
    if ((!feeds || !this.blind.defend || !allOpen(obs, seat)) && this.level === 'standard') return this.discardBlind(obs, seat, counts, current, need, plain, discards, unseen);
    /** @type {Map<number, {score:number[], option: {type:'discard', tile:number}}>} */
    const byKind = new Map();
    // 同一種牌手上也有、剛摸的也有：打剛摸的那張（摸切），不從牌架中間抽一張一樣的出來
    const drawnFirst = plain.slice().sort((a, b) => Number(b.tile === me.drawn) - Number(a.tile === me.drawn));
    for (const o of drawnFirst) {
      const k = kindOf(o.tile);
      if (byKind.has(k)) continue;
      counts[k]--;
      const s = shanten(counts, need);
      let acceptance = 0;
      if (standard && s <= current) acceptance = effectiveTiles(counts, need, unseen).count;
      counts[k]++;
      const danger = threatened && standard && s >= 1 ? unseen[k] : 0;
      const feed = feeds?.has(k) ? 1 : 0;
      const helps = opponents && standard && this.tactics.denyClaims ? claimHelps(opponents, seat, k) : 0;
      const keep = keepValue(counts, k, me.wind, obs.match.roundWind);
      // 分數越小越好：確定放槍、向聽、危險度、讓別家吃碰後聽牌、負的進張、保留價值
      byKind.set(k, { score: [feed, s, danger, helps, -acceptance, keep], option: o });
    }
    const ranked = [...byKind.values()].sort((a, b) => compareScores(a.score, b.score));
    const best = ranked[0].option;
    const readyOption = discards.find((o) => o.ready && o.tile === best.tile);
    if (readyOption && this.shouldDeclare(obs, seat, counts, kindOf(best.tile), need, opponents)) return readyOption;
    return best;
  }

  /**
   * 看不到別家暗手時打哪張（standard）：向聽數、有效進張與推測的危險度一起算。
   * 沒人有威脅時跟原本一樣只求快；有人聽牌時，離聽牌越遠越願意拆牌打安全牌。
   * @private
   * @param {Observation} obs @param {number} seat @param {Uint8Array} counts @param {number} current @param {number} need
   * @param {Array<{type:'discard', tile:number, ready?:boolean}>} plain @param {Array<{type:'discard', tile:number, ready?:boolean}>} discards
   * @param {Uint8Array} unseen
   * @returns {Action}
   */
  discardBlind(obs, seat, counts, current, need, plain, discards, unseen) {
    const me = obs.seats[seat];
    const threats = this.blind.defend ? blindThreats(obs, seat, this.memory, this.damaSeats, this.blind) : [];
    const open = this.blind.defend ? opponentStates(obs, seat) : null;
    if (open) addOpenThreats(threats, open);
    const maxThreat = threats.reduce((m, t) => Math.max(m, t.threat), 0);
    /** @type {Array<{k:number, s:number, acceptance:number, live:number, eff:number, quality:number, danger:number, keep:number, option:{type:'discard', tile:number}}>} */
    const cands = [];
    const seen = new Set();
    // 同一種牌手上也有、剛摸的也有：打剛摸的那張（摸切）
    const drawnFirst = plain.slice().sort((a, b) => Number(b.tile === me.drawn) - Number(a.tile === me.drawn));
    for (const o of drawnFirst) {
      const k = kindOf(o.tile);
      if (seen.has(k)) continue;
      seen.add(k);
      counts[k]--;
      const s = shanten(counts, need);
      let acceptance = 0;
      let live = 0; // 聽牌時聽張還剩幾張
      let eff = 0; // 差一張時的進張數（winEv 用）
      let quality = 0; // 差一張時的聽牌品質
      if (s === 0) {
        // 聽牌：比聽張張數，字牌聽張多算一點
        // 別家看自己（假如宣告了）的危險度：自己打過的牌（含這張）在別家眼中幾乎是安全牌
        const mine = { seat, threat: 1, safe: new Set(), discarded: new Set([...me.discards.map((d) => kindOf(d.tile)), k]) };
        for (const w of waitingKinds(counts, need)) {
          const trap = this.blind.waitTrap * Math.max(0, 1 - blindKindDanger(w, mine, unseen));
          acceptance += unseen[w] * ((w >= 27 ? 1 + this.blind.waitHonor : 1) + trap);
          live += unseen[w];
        }
      } else if (s <= current) {
        if (s === 1 && this.blind.twoStepDiv) {
          quality = waitQuality(counts, need, unseen);
          acceptance = quality / this.blind.twoStepDiv;
          if (this.blind.winEv && maxThreat >= 1) eff = effectiveTiles(counts, need, unseen).count;
        } else {
          acceptance = effectiveTiles(counts, need, unseen).count;
        }
      }
      counts[k]++;
      const danger = maxThreat > 0 ? blindDanger(k, threats, unseen, this.blind) : 0;
      cands.push({ k, s, acceptance, live, eff, quality, danger, keep: keepValue(counts, k, me.wind, obs.match.roundWind), option: o });
    }
    if (this.blind.twoFar) {
      // 差兩張以上：先比進張數，只替進張最多的幾張往下看兩步
      // 其餘的照進張數 × 前幾名「兩步 ÷ 進張」的最小比值估算，分數尺度跟全部都算時一樣（防守的取捨不變）
      const far = cands.filter((c) => c.s >= 2 && c.s <= current).sort((a, b) => b.acceptance - a.acceptance);
      let ratio = Infinity;
      for (const c of far.slice(0, this.blind.twoFarTop)) {
        counts[c.k]--;
        const q = twoStepAcceptance(counts, need, unseen);
        counts[c.k]++;
        if (c.acceptance > 0) ratio = Math.min(ratio, q / c.acceptance);
        c.acceptance = q / this.blind.twoFar;
      }
      if (!Number.isFinite(ratio)) ratio = 0;
      for (const c of far.slice(this.blind.twoFarTop)) c.acceptance = (c.acceptance * ratio) / this.blind.twoFar;
    }
    const best = Math.min(...cands.map((c) => c.s));
    // 危險度換算成幾向聽：離聽牌越遠越不值得冒險；兩家以上宣告聽牌時差一張也收手（看別家進度，不看牌牆剩幾張）
    const declared = threats.filter((t) => t.threat >= 1).length;
    const late = (obs.wall?.drawable ?? Infinity) < this.blind.lateDraw || declared >= this.blind.lateDeclared;
    const near = late ? this.blind.lateNear : this.blind.nearWeight;
    let weight = maxThreat === 0 ? 0 : best >= 2 ? this.blind.foldWeight : best === 1 ? near : this.blind.tenpaiWeight;
    const st = stakes(obs, seat, threats);
    // 放槍要付得多（對方或自己是莊、對方有役牌刻）就收得更兇；自己這手值錢（莊家、門清、役牌）就衝
    if (maxThreat > 0 && this.blind.valueExp) weight *= Math.pow(stakeRatio(st), this.blind.valueExp);
    const cost = (/** @type {typeof cands[number]} */ c) => c.s + weight * c.danger - c.acceptance * this.blind.accW;
    if (this.hopeless(obs, current)) {
      // 摸不到聽牌了：只求不放槍，一樣安全才看牌型。沒人宣告時照每一家都可能默聽來比
      const all = [...threats, ...obs.seats.filter((s) => s.seat !== seat && !threats.some((t) => t.seat === s.seat)).map((s) => ({ seat: s.seat, threat: HIDDEN_THREAT, safe: new Set(), discarded: new Set(s.discards.map((d) => kindOf(d.tile))) }))];
      const risk = new Map(cands.map((c) => [c.k, blindDanger(c.k, all, unseen, this.blind)]));
      const of = (/** @type {typeof cands[number]} */ c) => /** @type {number} */ (risk.get(c.k));
      return cands.sort((a, b) => of(a) - of(b) || cost(a) - cost(b) || a.keep - b.keep)[0].option;
    }
    cands.sort((a, b) => cost(a) - cost(b) || a.keep - b.keep);
    let pick = cands[0].option;
    if (this.blind.winEv && declared > 0 && best <= 1 && st.theirs > 0) pick = this.pickByWinEv(cands, unseen, obs.wall?.drawable ?? Infinity, declared, st);
    const readyOption = discards.find((o) => o.ready && o.tile === pick.tile);
    // 宣告聽牌照原本的規則（統計上不宣告、或有人聽了就不宣告都比較差）
    if (readyOption && this.shouldDeclare(obs, seat, counts, kindOf(pick.tile), need)) return readyOption;
    return pick;
  }

  /** 剩下能摸的次數不夠摸到聽牌：這手沒希望了 @private @param {Observation} obs @param {number} current 還差幾張才聽牌（向聽數） */
  hopeless(obs, current) {
    return this.blind.defend && this.blind.foldDraws > 0 && this.blind.foldDraws * (obs.wall?.drawable ?? Infinity) / 4 < current;
  }

  /**
   * 有人宣告聽牌、自己差一張以內時的挑牌：估算打每張後「胡牌機率 × 胡了值多少 − 放槍機率 × 要付多少」，挑最大的。
   * 胡牌機率：自己還能摸 drawable/4 張（別家打出的也算，乘 winDrawMul），聽張剩 live 張；差一張時先算進張機率再算聽牌後的；
   * 再乘「來得及胡」的比例（winSurvive，每多一家宣告打 winSurviveDecay 折）。放槍機率 = 危險度 × 0.11（校準時的平均放槍率）。
   * @private
   * @param {Array<{s:number, live:number, eff:number, quality:number, danger:number, option:{type:'discard', tile:number}}>} cands 已照 cost 排好
   * @param {Uint8Array} unseen @param {number} drawable @param {number} declared @param {{mine:number, theirs:number}} st
   */
  pickByWinEv(cands, unseen, drawable, declared, st) {
    let total = 0;
    for (let x = 0; x < 34; x++) total += unseen[x];
    const turns = Math.max(1, drawable / 4);
    const survive = this.blind.winSurvive * Math.pow(this.blind.winSurviveDecay, Math.max(0, declared - 1));
    const hit = (/** @type {number} */ n, /** @type {number} */ tries) => 1 - Math.pow(1 - n / total, tries);
    const winP = (/** @type {typeof cands[number]} */ c) => {
      if (c.s === 0) return survive * hit(c.live, turns * this.blind.winDrawMul);
      if (c.s === 1 && c.eff > 0) return survive * hit(c.eff, turns * this.blind.winStepMul) * 0.5 * hit(c.quality / c.eff, turns * this.blind.winDrawMul / 2);
      return 0;
    };
    let pick = cands[0].option;
    let bestEv = -Infinity;
    for (const c of cands) {
      const ev = winP(c) * st.mine - c.danger * 0.11 * st.theirs;
      if (ev > bestEv + 1e-9) { bestEv = ev; pick = c.option; }
    }
    return pick;
  }

  /**
   * 看不到別家暗手時的吃碰槓：跟原本一樣向聽數有降就吃碰（役牌不降也碰）；幾種吃法選打完一張進張最多的；
   * 向聽數不變但進張大增時也吃碰。
   * @private @param {Observation} obs @param {DecisionRequest} req @returns {Action}
   */
  claimBlind(obs, req) {
    const seat = req.seat;
    const me = obs.seats[seat];
    const need = 5 - me.melds.length;
    const counts = countsOfIds(me.hand ?? []);
    const current = shanten(counts, need);
    // 摸不到聽牌了：吃碰槓只會少掉能躲的牌
    if (this.hopeless(obs, current)) return { type: 'pass' };
    const tileKind = kindOf(/** @type {number} */ (req.tile));
    const valuable = isDragonKind(tileKind) || tileKind === 27 + me.wind || tileKind === 27 + obs.match.roundWind;
    const unseen = unseenCounts(obs, seat);
    /** 吃碰後打掉一張，最好的向聽數與進張 @param {Uint8Array} after @param {number} left */
    const follow = (after, left) => {
      let bestS = 99;
      let bestAcc = 0;
      for (let k = 0; k < 34; k++) {
        if (!after[k]) continue;
        after[k]--;
        const s = shanten(after, left);
        if (s < bestS || (s === bestS && this.blind.claimEqual)) {
          const acc = this.blind.claimEqual ? effectiveTiles(after, left, unseen).count : 0;
          if (s < bestS || acc > bestAcc) bestAcc = acc;
          bestS = Math.min(bestS, s);
        }
        after[k]++;
      }
      return { s: bestS, acc: bestAcc };
    };
    /** @type {{action: Action, after: number, acc: number}|null} */
    let best = null;
    for (const o of req.options) {
      const after = Uint8Array.from(counts);
      if (o.type === 'kong') after[tileKind] -= 3;
      else if (o.type === 'pong') after[tileKind] -= 2;
      else if (o.type === 'chow') { for (const k of [o.base, o.base + 1, o.base + 2]) if (k !== tileKind) after[k]--; }
      else continue;
      // 吃碰之後還要打一張：照打完那張的向聽數與進張比
      const f = o.type === 'kong' ? { s: shanten(after, need - 1), acc: 0 } : follow(after, need - 1);
      if (!best || f.s < best.after || (f.s === best.after && f.acc > best.acc)) best = { action: o, after: f.s, acc: f.acc };
    }
    if (!best) return { type: 'pass' };
    const chosen = /** @type {{action: Action, after: number, acc: number}} */ (best);
    const isPong = chosen.action.type === 'pong' || chosen.action.type === 'kong';
    const gain = current - chosen.after;
    let take = (isPong && valuable && gain >= 0) || gain >= 1;
    if (!take && this.blind.claimEqual && gain === 0 && current <= 2) take = chosen.acc > effectiveTiles(counts, need, unseen).count * this.blind.claimEqual;
    // 能槓就不只碰（同 decideClaim）：槓完跟碰完丟第四張一樣，還多補一張
    const kong = req.options.find((o) => o.type === 'kong');
    if (kong) {
      const after = Uint8Array.from(counts);
      after[tileKind] -= 3;
      const kongAfter = shanten(after, need - 1);
      if (take && chosen.action.type === 'pong' && kongAfter <= chosen.after) return kong;
      if (!take && me.melds.length > 0 && kongAfter <= current) return kong;
    }
    return take ? chosen.action : { type: 'pass' };
  }

  /**
   * 打出 discardKind 後若聽牌且聽張夠多就宣告。宣告後手牌鎖住、只能摸什麼打什麼：
   * 看得到四家手牌時，別家本來就知道你聽什麼，宣告只換來 1 台卻常被迫放槍，所以預設只在
   * 沒有別家已經聽牌時才宣告（見 DEFAULT_TACTICS.peekReady）。
   * @private @param {Observation} obs @param {number} seat @param {Uint8Array} counts @param {number} discardKind @param {number} need
   * @param {ReturnType<typeof opponentStates>} [opponents]
   */
  shouldDeclare(obs, seat, counts, discardKind, need, opponents = null) {
    const after = Uint8Array.from(counts);
    after[discardKind]--;
    const waits = waitingKinds(after, need);
    if (!waits.length) return false;
    const unseen = unseenCounts(obs, seat);
    const live = waits.reduce((sum, k) => sum + unseen[k], 0);
    // 看不到別家暗手（standard）時聽張要多一點才宣告：只剩 3 張時默聽（見 BLIND.readyLive）
    const blind = this.level === 'standard' && !obs.seats.some((s) => s.seat !== seat && Array.isArray(s.hand));
    if (live < (blind ? Math.max(this.readyThreshold, this.blind.readyLive) : this.readyThreshold)) return false;
    if (opponents && this.level === 'standard') {
      const mode = this.tactics.peekReady;
      if (mode === 'never') return false;
      // 別家離聽牌都還遠才宣告：鎖住手牌後被迫放槍的機會小
      if (mode === 'safe' && opponents.some((s) => s.shanten <= this.tactics.peekReadyShanten)) return false;
    }
    return true;
  }

  /** @private @param {Observation} obs @param {DecisionRequest} req @returns {Action} */
  decideClaim(obs, req) {
    if (this.level === 'standard' && !allOpen(obs, req.seat)) return this.claimBlind(obs, req);
    const seat = req.seat;
    const me = obs.seats[seat];
    const need = 5 - me.melds.length;
    const counts = countsOfIds(me.hand ?? []);
    const current = shanten(counts, need);
    const tileKind = kindOf(/** @type {number} */ (req.tile));
    const valuable = isDragonKind(tileKind) || tileKind === 27 + me.wind || tileKind === 27 + obs.match.roundWind;

    /** @type {{action: Action, after: number}|null} */
    let best = null;
    const consider = (/** @type {Action} */ action, /** @type {number} */ after) => {
      if (!best || after < best.after) best = { action, after };
    };
    for (const o of req.options) {
      if (o.type === 'kong') {
        const after = Uint8Array.from(counts);
        after[tileKind] -= 3;
        consider(o, shanten(after, need - 1));
      } else if (o.type === 'pong') {
        const after = Uint8Array.from(counts);
        after[tileKind] -= 2;
        consider(o, shanten(after, need - 1));
      } else if (o.type === 'chow') {
        const after = Uint8Array.from(counts);
        for (const k of [o.base, o.base + 1, o.base + 2]) if (k !== tileKind) after[k]--;
        consider(o, shanten(after, need - 1));
      }
    }
    if (!best) return { type: 'pass' };
    const chosen = /** @type {{action: Action, after: number}} */ (best);
    const isPong = chosen.action.type === 'pong' || chosen.action.type === 'kong';
    const kong = req.options.find((o) => o.type === 'kong');
    const take = chosen.after < current || (isPong && valuable && chosen.after <= current);
    // 能槓就不只碰：槓完手牌跟碰完丟掉第四張一樣，還多補一張牌。
    // 只有第四張留著有用（例如跟旁邊的牌搭成順子）時，槓的向聽才會比碰多，那時照樣碰
    if (kong) {
      const after = Uint8Array.from(counts);
      after[tileKind] -= 3;
      const kongAfter = shanten(after, need - 1);
      if (take && chosen.action.type === 'pong' && kongAfter <= chosen.after) return kong;
      // 已經吃碰過（沒有門清可保）時，手上的暗刻換成明槓只是白拿一張補牌
      if (!take && me.melds.length > 0 && kongAfter <= current) return kong;
    }
    if (take) return chosen.action;
    return { type: 'pass' };
  }
}

/** 隨機合法動作（測試與壓力測試用） */
export class RandomBot {
  constructor({ name = '隨機', seed = 'random' } = {}) {
    this.name = name;
    this.rng = new Rng(seed);
  }

  /** @param {Observation} _obs @param {DecisionRequest} req @returns {Action} */
  decide(_obs, req) {
    const win = req.options.find((o) => o.type === 'tsumo' || o.type === 'ron');
    if (win) return win;
    if (req.kind !== 'turn') return this.rng.int(3) === 0 ? this.rng.pick(req.options) : { type: 'pass' };
    return this.rng.pick(req.options.filter((o) => o.type === 'discard' && !o.ready));
  }
}

/**
 * 依名稱建立電腦玩家。
 * @param {string} kind  'standard' | 'basic' | 'random'
 * @param {{name?: string, seed?: string|number}} [options]
 * @returns {Agent}
 */
export function createBot(kind, options = {}) {
  if (kind === 'random') return new RandomBot(options);
  if (kind === 'basic') return new HeuristicBot({ ...options, level: kind });
  // standard 以及各種打法（fast / aggressive / cautious）都是 standard 等級，只是個性不同
  if (kind in BOT_STYLES) return new HeuristicBot({ style: kind, ...options, level: 'standard' });
  throw new RangeError(`未知的電腦等級：${kind}`);
}
