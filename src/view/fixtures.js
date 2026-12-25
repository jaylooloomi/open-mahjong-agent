// @ts-check
/**
 * 畫面用的固定局面（不經過牌局引擎）：預覽頁、畫面測試與比例校準共用。
 *
 * 每個局面都從完整牌桌推導：每張實體牌只出現一次（allocateIds 檢查），
 * 牌牆張數由手牌、副露、花牌與牌河推算，觀看者看不到的暗手與暗槓以 null 呈現，
 * 規則與牌局引擎的 observe() 相同。
 */
import { allocateIds, parseKinds, kindOf, sortTiles, LABELS, NAMES } from '../core/tiles.js';
import { wallBreak } from '../core/taiwan/wall.js';

/** @typedef {import('../core/contracts.js').Frame} Frame */
/** @typedef {import('../core/contracts.js').UiState} UiState */
/** @typedef {import('../core/contracts.js').Observation} Observation */
/** @typedef {import('../core/contracts.js').MatchView} MatchView */
/** @typedef {import('../core/contracts.js').MeldView} MeldView */
/** @typedef {import('../core/contracts.js').DiscardView} DiscardView */
/** @typedef {import('../core/contracts.js').HistoryEntry} HistoryEntry */
/** @typedef {import('../core/contracts.js').HandResult} HandResult */

export const PLAYER_NAMES = Object.freeze(['玩家', '電腦甲', '電腦乙', '電腦丙']);

/** 局面名稱 → 說明。 */
export const FIXTURE_TITLES = Object.freeze({
  turn: '自己的回合：剛摸牌，選起一張',
  claim: '對家打東：可碰（與參考畫面同一局面）',
  ready: '宣告聽牌：選要打的牌',
  chowVariants: '上家打五條：選吃的組合',
  opponentMelds: '各家副露：碰、吃、明槓、加槓、暗槓',
  flowers: '花牌全出：下方第二排牌河讓位',
  longRivers: '終盤：牌河很長、有人聽牌、剩 2 張',
  settlement: '結算：自摸',
  settlementDraw: '結算：流局亮牌',
  scoreboard: '戰況面板',
  spectator: '旁觀：四家全公開',
  settings: '設定面板',
  chat: '快速聊天：選單打開、四家對話框',
  headless: '無畫面模式',
});

/** @type {ReadonlyArray<keyof typeof FIXTURE_TITLES>} */
export const FIXTURE_NAMES = Object.freeze(/** @type {Array<keyof typeof FIXTURE_TITLES>} */ (Object.keys(FIXTURE_TITLES)));

/**
 * 預設介面狀態，overrides 的 buttons 只需寫要開的鍵。
 * @param {Partial<Omit<UiState, 'buttons'>> & {buttons?: Partial<UiState['buttons']>}} [overrides]
 * @returns {UiState}
 */
export function defaultUi(overrides = {}) {
  const buttons = { chow: false, pong: false, kong: false, ready: false, win: false, winLabel: /** @type {'胡'|'自摸'} */ ('胡'), cancel: false, ...(overrides.buttons ?? {}) };
  return {
    mode: 'rendered',
    selectedTile: null,
    hoverTile: null,
    promptMode: 'none',
    variants: [],
    readyCandidates: [],
    selectableTiles: [],
    timer: null,
    autoPlay: false,
    showScoreboard: false,
    showSettings: false,
    settlement: null,
    toast: null,
    paused: false,
    speedLabel: '一般',
    discardAnimation: null,
    chat: { open: false, bubbles: [] },
    ...overrides,
    buttons,
  };
}

/**
 * @param {string} name
 * @returns {Frame}
 */
export function buildFixture(name) {
  const make = BUILDERS[/** @type {keyof typeof BUILDERS} */ (name)];
  if (!make) throw new RangeError(`沒有這個局面：${name}（可用：${FIXTURE_NAMES.join('、')}）`);
  return make();
}

// ── 戰績 ────────────────────────────────────────────────────────────

/** @type {HistoryEntry[]} */
const HISTORY = [
  { handNumber: 1, roundWind: 0, roundHand: 0, dealer: 1, dealerStreak: 0, type: 'win', winner: 0, loser: 1, winType: 'ron', tai: 3, deltas: [1300, -1300, 0, 0] },
  { handNumber: 2, roundWind: 0, roundHand: 1, dealer: 2, dealerStreak: 0, type: 'win', winner: 2, loser: null, winType: 'tsumo', tai: 4, deltas: [-1500, -1500, 4500, -1500] },
  { handNumber: 3, roundWind: 0, roundHand: 1, dealer: 2, dealerStreak: 1, type: 'draw', winner: null, loser: null, winType: null, tai: 0, deltas: [0, 0, 0, 0] },
  { handNumber: 4, roundWind: 0, roundHand: 1, dealer: 2, dealerStreak: 2, type: 'win', winner: 3, loser: 2, winType: 'ron', tai: 2, deltas: [0, 0, -1900, 1900] },
  { handNumber: 5, roundWind: 0, roundHand: 2, dealer: 3, dealerStreak: 0, type: 'win', winner: 0, loser: null, winType: 'tsumo', tai: 3, deltas: [3500, -1100, -1100, -1300] },
  { handNumber: 6, roundWind: 0, roundHand: 3, dealer: 0, dealerStreak: 0, type: 'win', winner: 1, loser: 0, winType: 'robKong', tai: 4, deltas: [-1500, 1500, 0, 0] },
];

/**
 * @param {number} handNumber 第幾局（1 起算；戰績取前 handNumber-1 局）
 * @param {Partial<MatchView>} [overrides]
 * @returns {MatchView}
 */
function matchAt(handNumber, overrides = {}) {
  const history = HISTORY.slice(0, handNumber - 1).map((h) => ({ ...h, deltas: [...h.deltas] }));
  const scores = [0, 0, 0, 0];
  for (const h of history) h.deltas.forEach((v, s) => { scores[s] += v; });
  return {
    names: [...PLAYER_NAMES],
    scores,
    startingChips: 100000,
    handNumber,
    roundWind: 0,
    roundHand: 1,
    dealer: 2,
    dealerStreak: 0,
    base: 500,
    perTai: 200,
    roundsTotal: 4,
    over: false,
    seed: 'sandbox-0612',
    history,
    ...overrides,
  };
}

// ── 牌桌 ────────────────────────────────────────────────────────────

/** 固定亂序的一般牌 id（0..135），自動補手牌與牌河用。 */
function shuffledIds(/** @type {number} */ seed) {
  const ids = Array.from({ length: 136 }, (_, i) => i);
  let s = seed >>> 0;
  for (let i = ids.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

/**
 * @typedef {Object} SeatDraft
 * @property {number} seat
 * @property {number[]} hand
 * @property {number|null} drawn
 * @property {MeldView[]} melds
 * @property {number[]} flowers
 * @property {DiscardView[]} discards
 * @property {{declared:boolean, earth:boolean}} ready
 * @property {boolean} autoPlay
 */

class Table {
  /**
   * @param {{viewer?: number, dealer?: number, seed?: number, dice?: number[]}} [options]
   *   dice 預設 4、4、5（13 點：對家坐莊時從對家牌牆開門，與參考畫面相同）
   */
  constructor({ viewer = 0, dealer = 2, seed = 20261206, dice = [4, 4, 5] } = {}) {
    this.viewer = viewer;
    this.dealer = dealer;
    this.dice = [...dice];
    /** @type {Set<number>} */
    this.used = new Set();
    this.pool = shuffledIds(seed);
    /** @type {Set<number>} 已被副露取用的捨牌 */
    this.linked = new Set();
    /** @type {SeatDraft[]} */
    this.seats = [0, 1, 2, 3].map((seat) => ({
      seat, hand: [], drawn: null, melds: [], flowers: [], discards: [], ready: { declared: false, earth: false }, autoPlay: false,
    }));
  }

  /** @param {string} text */
  ids(text) {
    return allocateIds(parseKinds(text), this.used);
  }

  /** @param {string} text */
  id(text) {
    return this.ids(text)[0];
  }

  /** 從固定亂序裡取 n 張未用過的牌。 @param {number} n */
  take(n) {
    /** @type {number[]} */
    const out = [];
    for (const id of this.pool) {
      if (out.length >= n) break;
      if (!this.used.has(id)) {
        this.used.add(id);
        out.push(id);
      }
    }
    if (out.length < n) throw new RangeError('牌不夠用');
    return out;
  }

  /**
   * 指定暗手（16 − 3×副露 張，吃碰後待打時多 1 張）。
   * @param {number} seat @param {string} text @param {string|null} [drawn]
   */
  hand(seat, text, drawn = null) {
    const s = this.seats[seat];
    s.hand = sortTiles(this.ids(text));
    s.drawn = drawn ? this.id(drawn) : null;
    const expected = 16 - 3 * s.melds.length;
    if (s.hand.length !== expected && s.hand.length !== expected + 1) {
      throw new RangeError(`座位 ${seat} 暗手 ${s.hand.length} 張，應為 ${expected}`);
    }
    return this;
  }

  /**
   * 自動補暗手。extra：'drawn' = 另有剛摸的牌；'claim' = 吃碰後多一張待打。
   * @param {number} seat @param {'drawn'|'claim'|null} [extra]
   */
  autoHand(seat, extra = null) {
    const s = this.seats[seat];
    const n = 16 - 3 * s.melds.length + (extra === 'claim' ? 1 : 0);
    s.hand = sortTiles(this.take(n));
    s.drawn = extra === 'drawn' ? this.take(1)[0] : null;
    return this;
  }

  /** @param {number} seat @param {string} text 例如 "f1 f5" */
  flowers(seat, text) {
    this.seats[seat].flowers.push(...this.ids(text));
    return this;
  }

  /**
   * 牌河（依打出順序）。[5m] = 已被吃碰槓拿走；*9s = 打這張時宣告聽牌。
   * @param {number} seat @param {string} text
   */
  river(seat, text) {
    for (const token of text.trim().split(/\s+/).filter(Boolean)) {
      const claimed = token.startsWith('[');
      const readyDeclared = token.startsWith('*');
      const tile = this.id(token.replace(/[[\]*]/g, ''));
      this.seats[seat].discards.push({ tile, claimed, readyDeclared });
      if (readyDeclared) this.seats[seat].ready.declared = true;
    }
    return this;
  }

  /**
   * 自動補牌河。
   * @param {number} seat @param {number} count @param {{readyAt?: number}} [options]
   */
  autoRiver(seat, count, { readyAt = -1 } = {}) {
    this.take(count).forEach((tile, i) => {
      this.seats[seat].discards.push({ tile, claimed: false, readyDeclared: i === readyAt });
      if (i === readyAt) this.seats[seat].ready.declared = true;
    });
    return this;
  }

  /** 找出 from 牌河裡被拿走、還沒配到副露的那張。 @param {number} from @param {number} kind */
  claimFrom(from, kind) {
    const d = this.seats[from].discards.find((x) => x.claimed && kindOf(x.tile) === kind && !this.linked.has(x.tile));
    if (!d) throw new RangeError(`座位 ${from} 的牌河沒有被拿走的 ${LABELS[kind]}`);
    this.linked.add(d.tile);
    return d.tile;
  }

  /** @param {number} seat @param {string} label @param {number} from */
  pong(seat, label, from) {
    const kind = parseKinds(label)[0];
    const claimed = this.claimFrom(from, kind);
    const [a, b] = allocateIds([kind, kind], this.used);
    this.seats[seat].melds.push({ type: 'pong', kong: null, tiles: [a, claimed, b], claimedTile: claimed, fromSeat: from });
    return this;
  }

  /** @param {number} seat @param {string} baseLabel 順子最小的牌 @param {string} claimedLabel @param {number} from */
  chow(seat, baseLabel, claimedLabel, from) {
    const base = parseKinds(baseLabel)[0];
    const ck = parseKinds(claimedLabel)[0];
    const claimed = this.claimFrom(from, ck);
    const tiles = [base, base + 1, base + 2].map((k) => (k === ck ? claimed : allocateIds([k], this.used)[0]));
    this.seats[seat].melds.push({ type: 'chow', kong: null, tiles, claimedTile: claimed, fromSeat: from });
    return this;
  }

  /** 明槓。 @param {number} seat @param {string} label @param {number} from */
  kong(seat, label, from) {
    const kind = parseKinds(label)[0];
    const claimed = this.claimFrom(from, kind);
    const own = allocateIds([kind, kind, kind], this.used);
    this.seats[seat].melds.push({ type: 'kong', kong: 'exposed', tiles: [...own, claimed], claimedTile: claimed, fromSeat: from });
    return this;
  }

  /** 加槓（先碰 from 的牌，再補第四張）。 @param {number} seat @param {string} label @param {number} from */
  addedKong(seat, label, from) {
    const kind = parseKinds(label)[0];
    const claimed = this.claimFrom(from, kind);
    const [a, b, c] = allocateIds([kind, kind, kind], this.used);
    this.seats[seat].melds.push({ type: 'kong', kong: 'added', tiles: [a, claimed, b, c], claimedTile: claimed, fromSeat: from });
    return this;
  }

  /** @param {number} seat @param {string} label */
  concealedKong(seat, label) {
    const kind = parseKinds(label)[0];
    const tiles = allocateIds([kind, kind, kind, kind], this.used);
    this.seats[seat].melds.push({ type: 'kong', kong: 'concealed', tiles, claimedTile: null, fromSeat: null });
    return this;
  }

  /** 某家最後一張捨牌。 @param {number} seat */
  lastOf(seat) {
    const river = this.seats[seat].discards;
    const d = river[river.length - 1];
    return d && !d.claimed ? { seat, tile: d.tile } : null;
  }

  /**
   * 牌牆，與牌局引擎相同：drawable = remaining − (16 + 槓數)；
   * 每張花與每個槓各從牌尾補一張，其餘都從牌頭摸。
   */
  wall() {
    let out = 0;
    let kongs = 0;
    let flowers = 0;
    for (const s of this.seats) {
      out += s.hand.length + (s.drawn != null ? 1 : 0) + s.flowers.length;
      out += s.discards.filter((d) => !d.claimed).length;
      flowers += s.flowers.length;
      for (const m of s.melds) {
        out += m.tiles.length;
        if (m.type === 'kong') kongs++;
      }
    }
    const remaining = 144 - out;
    const reserve = 16 + kongs;
    const tail = 144 - flowers - kongs;
    const { breakSeat, breakStack } = wallBreak(this.dealer, this.dice);
    return {
      remaining, drawable: Math.max(0, remaining - reserve), reserve,
      total: 144, head: tail - remaining, tail, dice: [...this.dice], breakSeat, breakStack,
    };
  }

  /**
   * @param {{phase: Observation['phase'], turnSeat: number, lastDiscard?: {seat:number, tile:number}|null,
   *   request?: Observation['request'], result?: HandResult|null, match?: MatchView}} o
   * @returns {Observation}
   */
  observation(o) {
    const reveal = o.phase === 'end';
    const canSee = (/** @type {number} */ seat) => this.viewer < 0 || this.viewer === seat || reveal;
    const match = o.match ?? matchAt(2, { dealer: this.dealer });
    return {
      viewer: this.viewer,
      phase: o.phase,
      turnSeat: o.turnSeat,
      wall: this.wall(),
      seats: this.seats.map((s) => ({
        seat: s.seat,
        name: match.names[s.seat],
        wind: (s.seat - this.dealer + 4) % 4,
        isDealer: s.seat === this.dealer,
        score: match.scores[s.seat],
        concealedCount: s.hand.length + (s.drawn != null ? 1 : 0),
        hand: canSee(s.seat) ? sortTiles(s.hand) : null,
        drawn: canSee(s.seat) ? s.drawn : null,
        hasDrawnTile: s.drawn != null,
        melds: s.melds.map((m) => ({ ...m, tiles: m.kong === 'concealed' && !canSee(s.seat) ? m.tiles.map(() => null) : [...m.tiles] })),
        flowers: [...s.flowers],
        discards: s.discards.map((d) => ({ ...d })),
        ready: { ...s.ready },
        autoPlay: s.autoPlay,
      })),
      lastDiscard: o.lastDiscard ?? null,
      request: o.request ?? null,
      result: o.result ?? null,
      match,
    };
  }

  /** 結算用：四家亮牌（手牌含剛摸的牌）。 */
  revealed() {
    return this.seats.map((s) => ({
      hand: s.drawn != null ? [...s.hand, s.drawn] : [...s.hand],
      melds: s.melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
      flowers: [...s.flowers],
    }));
  }

  /** 觀看者的全部暗手（含剛摸的牌）。 @param {number} seat */
  concealedOf(seat) {
    const s = this.seats[seat];
    return s.drawn != null ? [...s.hand, s.drawn] : [...s.hand];
  }

  /** @param {number} seat @returns {import('../core/contracts.js').DecisionRequest} */
  turnRequest(seat) {
    return {
      kind: 'turn', seat, tile: null, fromSeat: null, forbiddenDiscards: [],
      options: this.concealedOf(seat).map((tile) => ({ type: /** @type {'discard'} */ ('discard'), tile })),
    };
  }
}

/** 某座位暗手中第一張指定牌種的 id。 @param {Table} t @param {number} seat @param {string} label */
function find(t, seat, label) {
  const kind = parseKinds(label)[0];
  const id = t.concealedOf(seat).find((x) => kindOf(x) === kind);
  if (id === undefined) throw new RangeError(`座位 ${seat} 手上沒有 ${label}`);
  return id;
}

// ── 局面 ────────────────────────────────────────────────────────────

/** 中盤、輪到自己剛摸牌；上家吃了對家的牌、下家碰了上家的牌。 */
function turnTable() {
  const t = new Table();
  t.river(2, 'N 9p [4s] 2s 8s 4m S');
  t.river(3, 'W 1p [7p] 2m 9s 8p');
  t.river(0, '9s N 1p F 8m 2s');
  t.river(1, 'E 9m 1s S P 6p');
  t.pong(1, '7p', 3);
  t.chow(3, '3s', '4s', 2);
  t.hand(0, '1m 2m 3m 5m 6m 2p 3p 4p 7p 8p 3s 4s 5s W W C', '6s');
  t.flowers(0, 'f3').flowers(2, 'f2 f5').flowers(1, 'f6');
  t.autoHand(1).autoHand(2).autoHand(3);
  return t;
}

function turnFrame() {
  const t = turnTable();
  const mine = t.concealedOf(0);
  return {
    observation: t.observation({ phase: 'turn', turnSeat: 0, lastDiscard: t.lastOf(3), request: t.turnRequest(0) }),
    ui: defaultUi({ selectableTiles: mine, selectedTile: find(t, 0, 'C'), timer: { seat: 0, seconds: 9 } }),
  };
}

/** 與參考畫面相同的局面：對家（莊家）第一張打東，自己有一對東可碰，剩 60 張。 */
function claimFrame() {
  const t = new Table();
  t.hand(0, '4m 5m 3p 4p 6p 6p 7s 7s 8s 9s E E S N C P');
  t.river(2, 'E');
  t.flowers(0, 'f1').flowers(1, 'f7').flowers(2, 'f2');
  t.autoHand(1).autoHand(2).autoHand(3);
  const e = t.seats[2].discards[0].tile;
  return {
    observation: t.observation({
      phase: 'claim', turnSeat: 2, lastDiscard: { seat: 2, tile: e },
      request: { kind: 'claim', seat: 0, options: [{ type: 'pong' }, { type: 'pass' }], tile: e, fromSeat: 2, forbiddenDiscards: [] },
    }),
    ui: defaultUi({ promptMode: 'main', buttons: { pong: true, cancel: true }, timer: { seat: 0, seconds: 4 } }),
  };
}

/** 摸到九條後可聽：打九條聽六九條、打七條聽七條、打東單吊東。 */
function readyFrame() {
  const t = new Table();
  t.river(2, 'C 1m 9p 2p S');
  t.river(3, 'P 9m 1s N 5p');
  t.river(0, 'F W 1p N');
  t.river(1, 'W 2s *8p 3m');
  t.hand(0, '2m 3m 4m 6m 7m 8m 6p 7p 8p 3s 4s 5s 7s 8s E E', '9s');
  t.flowers(0, 'f5').flowers(3, 'f4');
  t.autoHand(1).autoHand(2).autoHand(3);
  const nine = /** @type {number} */ (t.seats[0].drawn);
  const seven = find(t, 0, '7s');
  const east = find(t, 0, 'E');
  const [s6, s7, s9, ee] = parseKinds('6s 7s 9s E');
  const readyCandidates = [
    { tile: nine, waits: [{ kind: s6, remaining: 4 }, { kind: s9, remaining: 3 }] },
    { tile: seven, waits: [{ kind: s7, remaining: 3 }] },
    { tile: east, waits: [{ kind: ee, remaining: 2 }] },
  ];
  return {
    observation: t.observation({ phase: 'turn', turnSeat: 0, lastDiscard: t.lastOf(3), request: t.turnRequest(0) }),
    ui: defaultUi({
      promptMode: 'ready', buttons: { ready: true, cancel: true }, readyCandidates,
      selectableTiles: [nine, seven, east], selectedTile: nine, timer: { seat: 0, seconds: 7 },
    }),
  };
}

/** 上家打五條，自己可吃 345、456、567 條。 */
function chowVariantsFrame() {
  const t = new Table();
  t.river(2, 'N 1p 8m');
  t.river(3, 'W F 5s');
  t.river(0, 'C 2m');
  t.river(1, 'E 1s');
  t.hand(0, '1m 1m 5m 6m 7m 2p 3p 4p 3s 4s 6s 7s 9s S S P');
  t.flowers(2, 'f8');
  t.autoHand(1).autoHand(2).autoHand(3);
  const five = t.seats[3].discards[2].tile;
  const bases = parseKinds('3s 4s 5s');
  const variants = bases.map((base) => ({
    id: `chow-${base}`,
    label: `吃 ${[base, base + 1, base + 2].map((k) => NAMES[k][0]).join('')}條`,
    kinds: [base, base + 1, base + 2],
    action: /** @type {import('../core/contracts.js').Action} */ ({ type: 'chow', base }),
  }));
  return {
    observation: t.observation({
      phase: 'claim', turnSeat: 3, lastDiscard: { seat: 3, tile: five },
      request: { kind: 'claim', seat: 0, options: [...variants.map((v) => v.action), { type: 'pass' }], tile: five, fromSeat: 3, forbiddenDiscards: [] },
    }),
    ui: defaultUi({ promptMode: 'variants', buttons: { chow: true, cancel: true }, variants, timer: { seat: 0, seconds: 6 } }),
  };
}

/** 各家副露都有：碰、吃、明槓、加槓、暗槓（對家的暗槓蓋著）。 */
function meldTable(viewer = 0) {
  const t = new Table({ viewer });
  t.river(0, '1s [2p] 9p [W] E [5p] 7s');
  t.river(1, '1s [C] 1m [F] 6m 4p');
  t.river(2, '[9m] 2m [8m] 6p [3s] 9s');
  t.river(3, 'E [8s] 1m 4m P');
  t.pong(0, '9m', 2).concealedKong(0, 'S');
  t.chow(1, '1p', '2p', 0).kong(1, '8s', 3);
  t.pong(2, 'C', 1).addedKong(2, 'W', 0).concealedKong(2, 'N');
  t.pong(3, 'F', 1).chow(3, '7m', '8m', 2).pong(3, '5p', 0).chow(3, '2s', '3s', 2);
  t.hand(0, '2m 3m 4m 6p 7p 8p 5s 6s 7s P', 'P');
  t.flowers(0, 'f1').flowers(2, 'f3');
  t.autoHand(1).autoHand(2).autoHand(3);
  return t;
}

function opponentMeldsFrame() {
  const t = meldTable(0);
  return {
    observation: t.observation({ phase: 'turn', turnSeat: 0, lastDiscard: t.lastOf(3), request: t.turnRequest(0) }),
    ui: defaultUi({ selectableTiles: t.concealedOf(0), timer: { seat: 0, seconds: 10 } }),
  };
}

/** 八張花都出了：自己四張，下方第二排牌河從第五格開始。 */
function flowersFrame() {
  const t = new Table();
  t.river(2, 'W 9s 1m 5p S 8m C 2s');
  t.river(3, 'N 1p 7m F 3s 9p P 6m 2p');
  t.river(0, 'N W 1p 9m F 2s 8p S 1m 9s C 7m 3p 6s');
  t.river(1, 'E 1s 9p P 4m N 2p 8s');
  t.hand(0, '2m 3m 4m 5m 6m 4p 5p 6p 7p 3s 4s 5s 7s 8s E E', '9s');
  t.flowers(0, 'f1 f2 f5 f6').flowers(1, 'f3 f8').flowers(2, 'f4').flowers(3, 'f7');
  t.autoHand(1).autoHand(2).autoHand(3);
  return {
    observation: t.observation({ phase: 'turn', turnSeat: 0, lastDiscard: t.lastOf(3), request: t.turnRequest(0) }),
    ui: defaultUi({ selectableTiles: t.concealedOf(0), timer: { seat: 0, seconds: 8 } }),
  };
}

/** 終盤：牌河長到要壓縮、下家聽牌、對家地聽，輪到下家（倒數剩 3 秒）。 */
function longRiversFrame() {
  const t = new Table({ seed: 77 });
  t.hand(0, '1m 1m 2m 3m 4p 5p 6p 6p 7p 8p 3s 4s 5s W W W');
  t.flowers(0, 'f1 f2').flowers(1, 'f3').flowers(2, 'f5');
  t.autoRiver(2, 12, { readyAt: 0 });
  t.seats[2].ready.earth = true;
  t.autoRiver(3, 16);
  t.autoRiver(0, 16);
  t.autoRiver(1, 13, { readyAt: 4 });
  t.autoHand(1, 'drawn').autoHand(2).autoHand(3);
  return {
    observation: t.observation({ phase: 'turn', turnSeat: 1, lastDiscard: t.lastOf(0) }),
    ui: defaultUi({ timer: { seat: 1, seconds: 3 } }),
  };
}

/** 自己自摸：碰了中，門前 234萬 678筒 345條 789條 東東。 */
function settlementFrame() {
  const t = new Table();
  t.river(3, 'W 1p [C] 2m 9s 8p');
  t.pong(0, 'C', 3);
  t.river(2, 'N 9p 2s 8s 4m S 1s');
  t.river(0, '9m N 1p F 8m 2s');
  t.river(1, 'E 9m 1s S P 6p 3m');
  t.hand(0, '2m 3m 4m 6p 7p 8p 3s 4s 5s 7s 8s 9s E', 'E');
  t.flowers(0, 'f3').flowers(1, 'f6');
  t.autoHand(1).autoHand(2).autoHand(3);
  const win = /** @type {number} */ (t.seats[0].drawn);
  /** @type {HandResult} */
  const result = {
    type: 'win', winner: 0, winType: 'tsumo', loser: null, tile: win,
    items: [{ name: '自摸', tai: 1 }, { name: '紅中', tai: 1 }, { name: '花牌', tai: 1 }],
    tai: 3, dealerTai: 1,
    payments: [
      { from: 1, to: 0, tai: 3, amount: 1100 },
      { from: 2, to: 0, tai: 4, amount: 1300 },
      { from: 3, to: 0, tai: 3, amount: 1100 },
    ],
    deltas: [3500, -1100, -1300, -1100],
    revealed: t.revealed(),
  };
  return {
    observation: t.observation({ phase: 'end', turnSeat: 0, result }),
    ui: defaultUi({ settlement: { result, countdown: 8 } }),
  };
}

/** 流局：摸到留牌為止，四家亮牌。 */
function settlementDrawFrame() {
  const t = new Table({ seed: 4242 });
  t.river(1, 'E [6s] N');
  t.chow(2, '5s', '6s', 1);
  t.hand(0, '1m 2m 3m 5p 6p 7p 9p 9p 2s 3s 4s C C F P N');
  t.flowers(0, 'f4').flowers(3, 'f5');
  t.autoHand(1).autoHand(2).autoHand(3);
  let seat = 2;
  while (t.wall().drawable > 0) {
    t.autoRiver(seat, 1);
    seat = (seat + 1) % 4;
  }
  /** @type {HandResult} */
  const result = {
    type: 'draw', winner: null, winType: null, loser: null, tile: null, items: [], tai: 0, dealerTai: 1,
    payments: [], deltas: [0, 0, 0, 0], revealed: t.revealed(),
  };
  return {
    observation: t.observation({ phase: 'end', turnSeat: 1, result }),
    ui: defaultUi({ settlement: { result, countdown: null } }),
  };
}

/** 戰況：第 7 局（南風東局），已打完 6 局。 */
function scoreboardFrame() {
  const t = new Table({ dealer: 1 });
  t.river(1, 'N 9p');
  t.river(2, 'W');
  t.flowers(0, 'f2');
  t.autoHand(0).autoHand(1).autoHand(2).autoHand(3);
  const match = matchAt(7, { roundWind: 1, roundHand: 0, dealer: 1 });
  return {
    observation: t.observation({ phase: 'turn', turnSeat: 3, lastDiscard: t.lastOf(2), match }),
    ui: defaultUi({ showScoreboard: true, timer: { seat: 3, seconds: 6 } }),
  };
}

/** 旁觀：座位 0 在下方，四家暗手全部公開（左右兩家的牌側躺）。 */
function spectatorFrame() {
  const t = meldTable(-1);
  return {
    observation: t.observation({ phase: 'turn', turnSeat: 0, lastDiscard: t.lastOf(3) }),
    ui: defaultUi({ timer: { seat: 0, seconds: 10 } }),
  };
}

function settingsFrame() {
  const t = turnTable();
  return {
    observation: t.observation({ phase: 'turn', turnSeat: 0, lastDiscard: t.lastOf(3), request: t.turnRequest(0) }),
    ui: defaultUi({ showSettings: true, autoPlay: true, selectableTiles: t.concealedOf(0), timer: { seat: 0, seconds: 9 } }),
  };
}

/** 快速聊天：自己剛說完一句、選單又打開；下家碰牌喊聲、對家與上家各說一句。 */
function chatFrame() {
  const t = turnTable();
  return {
    observation: t.observation({ phase: 'turn', turnSeat: 0, lastDiscard: t.lastOf(3), request: t.turnRequest(0) }),
    ui: defaultUi({
      selectableTiles: t.concealedOf(0), timer: { seat: 0, seconds: 9 },
      chat: { open: true, bubbles: [{ seat: 0, text: '這把我要胡了' }, { seat: 1, text: '碰！' }, { seat: 2, text: '好牌！' }, { seat: 3, text: '快一點啦！' }] },
    }),
  };
}

function headlessFrame() {
  const frame = turnFrame();
  frame.ui = { ...frame.ui, mode: 'headless', selectedTile: null };
  return frame;
}

const BUILDERS = Object.freeze({
  turn: turnFrame,
  claim: claimFrame,
  ready: readyFrame,
  chowVariants: chowVariantsFrame,
  opponentMelds: opponentMeldsFrame,
  flowers: flowersFrame,
  longRivers: longRiversFrame,
  settlement: settlementFrame,
  settlementDraw: settlementDrawFrame,
  scoreboard: scoreboardFrame,
  spectator: spectatorFrame,
  settings: settingsFrame,
  chat: chatFrame,
  headless: headlessFrame,
});
