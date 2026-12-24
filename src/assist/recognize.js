// @ts-check
/**
 * 從一張畫面（只有像素）辨識出牌局看得到的部分：你的手牌、副露、花，四家牌河、別家副露與花、放大圈裡的牌。
 *
 * 做法：每一格的位置照版面公式（geometry.js），把牌面取樣成小格向量，跟「樣板」比相關係數，最像的就是那張牌；
 * 最像的也不夠像就當作那裡沒有牌。樣板由 scripts/assist-train.js 從沙盒自己的畫面學來（templates.json）。
 */
import { dot, normalize, sampleGrid } from './image.js';
import * as G from './geometry.js';
import * as L from '../view/layout.js';
import { DISCARD_POP } from '../view/layout.js';

/** @typedef {import('./image.js').Image} Image */
/** @typedef {import('./geometry.js').Slot} Slot */
/** @typedef {{sx:number, sy:number, ox?:number, oy?:number}} PixelMap  像素 = 邏輯 × s + o */

/** 取樣格數（牌面圖案正向） */
export const GRID = Object.freeze({ w: 10, h: 14 });

/**
 * @param {Image} img @param {Slot} slot @param {PixelMap} map
 * @returns {Float32Array} 正規化過的向量
 */
export function sampleSlot(img, slot, map) {
  return normalize(sampleGrid(img, (u, v) => G.facePoint(slot, u, v), map, GRID.w, GRID.h));
}

/**
 * 樣板：每組每種牌一個平均向量。同一組的牌畫法與大小一樣：
 * hand 你的暗手、meld0 你的副露、kong0 你的槓疊上去那張、river 牌河、flower0 你的花、
 * meld2 對家副露、flower2 對家的花、side1／side3 下家／上家的副露（平躺）、flower1／flower3 下家／上家的花、pop 放大圈
 */
export class Templates {
  /** @param {Record<string, {labels:string[], vecs:Float32Array[], w?:number, h?:number}>} groups */
  constructor(groups) {
    this.groups = groups;
  }

  /**
   * @param {string} group @param {Float32Array} vec
   * @returns {{label:string|null, score:number, second:number}}
   */
  classify(group, vec) {
    const g = this.groups[group];
    if (!g) return { label: null, score: 0, second: 0 };
    let best = -2;
    let second = -2;
    let label = null;
    for (let i = 0; i < g.labels.length; i++) {
      const s = dot(g.vecs[i], vec);
      if (s > best) {
        second = best;
        best = s;
        label = g.labels[i];
      } else if (s > second) second = s;
    }
    return { label, score: best, second };
  }

  /**
   * 每個樣板的相關係數（樣板名稱 → 分數）。
   * @param {string} group @param {Float32Array} vec
   * @returns {Map<string, number>}
   */
  scores(group, vec) {
    const g = this.groups[group];
    /** @type {Map<string, number>} */
    const out = new Map();
    if (g) g.labels.forEach((l, i) => out.set(l, dot(g.vecs[i], vec)));
    return out;
  }

  /** @returns {object} 可存成 JSON：向量量化成 int8、base64 */
  toJSON() {
    /** @type {Record<string, {labels:string[], data:string}>} */
    const out = {};
    for (const [name, g] of Object.entries(this.groups)) {
      const n = (g.w ?? GRID.w) * (g.h ?? GRID.h) * 3;
      const bytes = new Int8Array(g.labels.length * n);
      g.vecs.forEach((v, i) => {
        for (let k = 0; k < n; k++) bytes[i * n + k] = Math.max(-127, Math.min(127, Math.round(v[k] * 127 * 8)));
      });
      out[name] = { labels: g.labels, data: toBase64(new Uint8Array(bytes.buffer)), ...(g.w ? { w: g.w, h: g.h } : {}) };
    }
    return { grid: GRID, groups: out };
  }

  /** @param {{grid:{w:number,h:number}, groups:Record<string, {labels:string[], data:string, w?:number, h?:number}>}} json */
  static fromJSON(json) {
    if (json.grid.w !== GRID.w || json.grid.h !== GRID.h) throw new Error('樣板的取樣格數跟程式不同，請重新產生 templates.json');
    /** @type {Record<string, {labels:string[], vecs:Float32Array[], w?:number, h?:number}>} */
    const groups = {};
    for (const [name, g] of Object.entries(json.groups)) {
      const n = (g.w ?? GRID.w) * (g.h ?? GRID.h) * 3;
      const bytes = new Int8Array(fromBase64(g.data).buffer);
      const vecs = g.labels.map((_, i) => normalize(Float32Array.from(bytes.subarray(i * n, (i + 1) * n), (b) => b / (127 * 8))));
      groups[name] = { labels: g.labels, vecs, ...(g.w ? { w: g.w, h: g.h } : {}) };
    }
    // 樣本裡沒出現過的牌種，借相近組的樣板（牌面一樣，取樣時已正規化成同樣格數）：
    // 你的副露只學過一部分牌種，沒學過的會比不贏「當成手牌」而整組副露漏掉，牌數對不上就不給建議
    for (const [name, from] of Object.entries(BORROW)) {
      const g = groups[name];
      const src = groups[from];
      if (!g || !src || (g.w ?? GRID.w) !== (src.w ?? GRID.w) || (g.h ?? GRID.h) !== (src.h ?? GRID.h)) continue;
      src.labels.forEach((label, i) => {
        if (label === EMPTY || g.labels.includes(label)) return;
        g.labels = [...g.labels, label];
        g.vecs = [...g.vecs, name === 'kong0' && label !== 'back' ? stacked(src.vecs[i]) : src.vecs[i]];
      });
    }
    return new Templates(groups);
  }
}

/** @param {Uint8Array} bytes */
function toBase64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** @param {string} text */
function fromBase64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** 沒學過的牌種向哪一組借樣板（依序：槓疊上去那張先借副露的，再借手牌的） */
const BORROW = Object.freeze({ meld0: 'hand', kong0: 'meld0' });

/** 平放的樣板換成疊上去那張的樣子：圖案壓扁、往下移（比例跟沙盒畫的一樣）。沒換的話二萬會像八萬 @param {Float32Array} vec */
function stacked(vec) {
  const { squash, dy } = L.MELD.raisedGlyph, [flat, up] = [0, 3].map((j) => G.bottomMeldSlot(0, j)), row = GRID.w * 3, out = new Float32Array(vec.length);
  const yOf = (/** @type {import('./geometry.js').Slot} */ slot, /** @type {number} */ v) => G.facePoint(slot, 0, v)[1] - /** @type {import('./geometry.js').RectSlot} */ (slot).y;
  const y0 = yOf(flat, 0), tall = yOf(flat, 1) - y0;
  for (let j = 0; j < GRID.h; j++) {
    // 這一排在平放的牌上是哪一排（可能在兩排中間）；超出圖案的是白底，跟最邊上那排一樣
    const at = Math.max(0, Math.min(GRID.h - 1, (((yOf(up, (j + 0.5) / GRID.h) - dy) / squash - y0) / tall) * GRID.h - 0.5)), a = Math.floor(at), b = Math.min(GRID.h - 1, a + 1);
    for (let i = 0; i < row; i++) out[j * row + i] = vec[a * row + i] * (1 - at + a) + vec[b * row + i] * (at - a);
  }
  return normalize(out);
}

/**
 * 固定位置的標記（不是牌）：莊家標記、動作鈕。每個是一塊固定的框、自己的取樣格數，
 * 樣板的名稱就是標準答案的文字（沒有就是 EMPTY）。
 * @typedef {{group:string, rect:{x:number, y:number, w:number, h:number}, w:number, h:number}} Mark
 * @type {Record<string, Mark>}
 */
export const MARKS = (() => {
  /** @type {Record<string, Mark>} */
  const out = {};
  L.DEALER_MARKER.spots.forEach((s, p) => {
    out[`dealer${p}`] = { group: 'dealer', rect: { x: s.cx - L.DEALER_MARKER.w / 2, y: s.cy - L.DEALER_MARKER.h / 2, w: L.DEALER_MARKER.w, h: L.DEALER_MARKER.h }, w: 8, h: 6 };
    // 連莊：莊家方塊右下的黃字「X1」「X2」…（樣板標籤是連莊數）
    const K = L.DEALER_MARKER.streak;
    out[`streak${p}`] = { group: 'streak', rect: { x: s.cx + K.dx - 1, y: s.cy + K.dy - 10, w: 26, h: 20 }, w: 10, h: 8 };
  });
  const A = L.ACTION_BAR;
  const button = (/** @type {string} */ name, /** @type {number} */ cx) => {
    out[name] = { group: 'button', rect: { x: cx - A.radius * 0.7, y: A.centerY - A.radius * 0.7, w: A.radius * 1.4, h: A.radius * 1.4 }, w: 8, h: 8 };
  };
  for (const k of A.order) button(`btn.${k}`, A.x[/** @type {'chow'} */ (k)]);
  for (const k of A.order) button(`hint.${k}`, A.hintLayout.x[/** @type {'chow'} */ (k)]);
  button('late.ready', A.late.x.ready);
  button('late.kong', A.late.x.kong);
  // 狀態列「東風南局」：第一個字是圈風（字大 24.5，從 x 24 開始）
  const S = L.STATUS_BAR;
  out['round.wind'] = { group: 'round', rect: { x: 24, y: S.cy - 13, w: 25, h: 26 }, w: 8, h: 8 };
  out.cancel = { group: 'cancel', rect: { x: A.cancel.cx - A.cancel.w / 2, y: A.cancel.cy - A.cancel.h / 2, w: A.cancel.w, h: A.cancel.h }, w: 10, h: 5 };
  return out;
})();

/**
 * 標記要多像、比第二像的高多少才算（量過 170 張有答案的沙盒畫面，加上把標記蓋掉一部分的試驗）：
 * - 莊：對的 0.493 以上，壓暗的手牌被當成莊的最高 0.365。
 * - 連莊：對的 0.822／0.060 以上。往下移就會把 3 看成 1；用同一種字型畫 4～9（九種視窗大小 648 個）有 19 個會過，多半是 7 看成 2，要補樣板才分得開。
 * - 圈風：對的 0.937／0.334，蓋掉一截看錯的最高 0.420。
 * - 動作鈕：對的 0.928／0.114 以上（搶槓粉紅的「胡」約 0.75／0.14，認成暗的）；一整塊牌面色像「吃」0.614／0.115，暗的「胡」蓋掉一半像亮的 0.696／0.001。
 * @type {Record<string, {score:number, gap:number}>}
 */
const MARK_MIN = { dealer: { score: 0.43, gap: 0.3 }, streak: { score: 0.82, gap: 0.055 }, round: { score: 0.6, gap: 0.1 }, button: { score: 0.65, gap: 0.05 }, cancel: { score: 0.6, gap: 0.3 } };
/** 連莊的「沒有字」要比有字的像這麼多才算（對的 0.337 以上） */
const NO_STREAK_GAP = 0.2;

/**
 * 標記寫什麼。認不清時：文字（連莊、圈風）是 HIDDEN，那裡可能有字；莊、動作鈕是 EMPTY，看不清的鈕不能按。
 * @param {string} group @param {{label:string|null, score:number, second:number}} r @returns {string}
 */
function markText(group, { label, score, second }) {
  if (label == null) return EMPTY;
  const gap = score - second, min = MARK_MIN[group];
  if (label === EMPTY) return group === 'streak' && gap < NO_STREAK_GAP ? HIDDEN : EMPTY;
  if (score >= min.score && gap >= min.gap) return label;
  return group === 'streak' || group === 'round' ? HIDDEN : EMPTY;
}

/**
 * @param {Image} img @param {Mark} m @param {PixelMap} map
 */
export function sampleMark(img, m, map) {
  return normalize(sampleGrid(img, (u, v) => [m.rect.x + u * m.rect.w, m.rect.y + v * m.rect.h], map, m.w, m.h));
}

/** 有牌的門檻：最像的樣板相關係數要到這個值 */
export const PRESENT = 0.6;
/** 一排裡容許一格低於 PRESENT 的下限（被標記壓到的那格） */
const WEAK = 0.3;
/** 牌河中間的格子要這麼像才算看清楚。量過 144 張有答案的沙盒畫面：最新那張上面的箭頭會蓋住前一排的一格，認錯的 30 格都在 0.63 以下，沒蓋住的 99% 在 0.85 以上 */
const CLEAR = 0.75;
/** 最像的兩種只差這麼一點：取樣框差半個像素就會認反（對家的二萬看成三萬），四個方向各移一個單位再比一次 */
const CLOSE = 0.03;
const NUDGES = /** @type {const} */ ([[0, -1], [0, 1], [-1, 0], [1, 0]]);
/** 樣板裡「空格」的名稱 */
export const EMPTY = '·';
/** 被放大圈蓋住、看不清楚的牌；看不清楚的字 */
export const HIDDEN = '?';

/**
 * @typedef {Object} ScreenState  一張畫面看得到的牌（畫面位置 0 下 1 右 2 上 3 左）
 * @property {string[]} hand          你的暗手（左→右，不含另放的那張）
 * @property {string|null} drawn      另放的那張（剛摸到或吃碰後待打）
 * @property {string[][]} melds       每個位置的副露，每組一個字串陣列（槓 4 張）
 * @property {string[][]} flowers     每個位置的花
 * @property {string[][]} rivers      每個位置的牌河（打出順序）
 * @property {number[]} [riverCut]    每個位置的牌河最後面被倒數蓋住、沒算進去的格數（那裡可能還有牌）
 * @property {string[][]} [riverSeen] 每個位置的牌河記得的整排（主控給的）：被蓋住的格子是什麼牌
 * @property {{position:number, label:string}|null} pop  放大圈（可吃碰的那張或剛打出的牌）
 * @property {number} minScore        所有判定為有牌的格子裡最低的相關係數（低代表可能認錯）
 * @property {Record<string, string>} marks  每個固定標記辨識出的文字（MARKS 的名稱 → 樣板名稱）
 */

/**
 * @param {Image} img @param {PixelMap} map @param {Templates} T
 * @returns {ScreenState}
 */
export function recognize(img, map, T) {
  let minScore = 1;
  const nudged = NUDGES.map(([dx, dy]) => ({ ...map, ox: map.ox + dx * map.sx, oy: map.oy + dy * map.sy }));
  const look = (/** @type {string} */ group, /** @type {Slot} */ slot) => {
    const r = T.classify(group, sampleSlot(img, slot, map));
    return r.score < PRESENT || r.score - r.second >= CLOSE ? r : nudged.reduce((best, m) => { const near = T.classify(group, sampleSlot(img, slot, m)); return near.score > best.score ? near : best; }, r);
  };
  /** 三張一起看最像哪一組 @param {string} group @param {(j:number) => Slot} slot */
  const lookMeld = (group, slot) => {
    const at = (/** @type {PixelMap} */ m) => fitMeld([0, 1, 2].map((j) => T.scores(group, sampleSlot(img, slot(j), m)))), fit = at(map);
    return !fit || fit.mean < MELD_FIT || fit.mean - fit.second >= CLOSE ? fit : nudged.reduce((best, m) => { const near = at(m); return near && near.mean > best.mean ? near : best; }, fit);
  };
  const take = (/** @type {{label:string|null, score:number}} */ r) => {
    if (r.label === HIDDEN) return HIDDEN;
    minScore = Math.min(minScore, r.score);
    return /** @type {string} */ (r.label);
  };
  const present = (/** @type {{label:string|null, score:number}} */ r) => r.label !== EMPTY && r.score >= PRESENT;

  // 你的副露與暗手：副露 m 組時暗手是右邊 16 − 3m 張，副露佔左邊 3m 格（比手牌低一截）。
  // 第 k 組算有副露：那三格用副露樣板比，比用手牌樣板比（同一段 x 的第 3k..3k+2 格手牌）更像
  const fullHand = G.handSlots(0, 16);
  let m = 0;
  /** @type {Array<Array<{label:string|null, score:number}>>} */
  const meldRs = [];
  for (let k = 0; k < 5; k++) {
    let rs = readMeld((j) => look(j === 3 ? 'kong0' : 'meld0', G.bottomMeldSlot(k, j)), present);
    // 不是槓：整組一起比（刻子或順子），比逐張各自挑準，借來的樣板分數較低時也撐得住
    if (!rs || rs.length === 3) {
      const fit = lookMeld('meld0', (j) => G.bottomMeldSlot(k, j));
      if (fit && fit.mean >= MELD_FIT) rs = fit.rs;
    }
    if (!rs) break;
    const asHand = [0, 1, 2].map((j) => (fullHand[3 * k + j] ? look('hand', fullHand[3 * k + j]) : { label: EMPTY, score: 0 }));
    const meldMean = rs.slice(0, 3).reduce((t, r) => t + r.score, 0) / 3;
    const handMean = asHand.reduce((t, r) => t + (present(r) ? r.score : 0), 0) / 3;
    if (meldMean <= handMean) break;
    meldRs.push(rs);
    m++;
  }
  const handRs = G.handSlots(m, 16 - 3 * m).map((slot) => look('hand', slot));
  let nHand = 0;
  for (let i = handRs.length - 1; i >= 0 && present(handRs[i]); i--) nHand++;
  // 暗手一張都沒有（發牌前、面板）就不算有副露
  const bestFit = nHand === 0 ? { m: 0, melds: [], hand: [] } : { m, melds: meldRs, hand: handRs.slice(handRs.length - nHand) };
  /** @type {string[][]} */
  const melds = [[], [], [], []];
  for (let k = 0; k < bestFit.m; k++) melds[0].push(bestFit.melds[k].map(take));
  const hand = bestFit.hand.map(take);
  const dr = look('hand', G.drawnSlot());
  const drawn = present(dr) ? take(dr) : null;

  // 花：你的花決定你牌河第二排從哪裡起，所以先看
  /** @type {string[][]} */
  const flowers = [[], [], [], []];
  flowers[0] = countRun((n) => Array.from({ length: n }, (_, i) => G.bottomFlowerSlot(i, n)), 'flower0', 8, look, take);
  for (const position of [1, 2, 3]) {
    flowers[position] = countRun((n) => Array.from({ length: n }, (_, i) => G.opponentFlowerSlot(position, i, n)), `flower${position}`, 8, look, take);
  }

  // 別家副露
  for (const position of [1, 2, 3]) {
    const group = position === 2 ? 'meld2' : `side${position}`;
    for (let k = 0; k < 5; k++) {
      let rs = readMeld((j) => look(group, G.opponentMeldSlot(position, k, j)), present, position === 1 ? 0 : position === 3 ? 2 : null);
      if (!rs || rs.length === 3) {
        const fit = lookMeld(group, (j) => G.opponentMeldSlot(position, k, j));
        // 吃碰動畫蓋住牌面時，移動取樣框仍分不清兩組、整組又不清楚，先保留前面讀到的副露。
        // 否則同一段動畫連續讀到兩次，主控就會把猜錯的那組記到局末。
        if (fit && fit.mean < CLEAR && fit.mean - fit.second < CLOSE) break;
        if (fit && fit.mean >= MELD_FIT) rs = fit.rs;
      }
      if (!rs) break;
      melds[position].push(rs.map(take));
    }
  }

  /** @type {Record<string, string>} */
  const marks = {};
  /** @type {Record<string, number>} */
  const markScores = {};
  for (const [name, m] of Object.entries(MARKS)) {
    const r = T.classify(m.group, sampleMark(img, m, map));
    marks[name] = markText(m.group, r);
    markScores[name] = r.score;
  }
  // 動作鈕有三種排法，位置互相重疊：取整排最像的那一種，其他兩種當作沒有
  const layouts = { btn: L.ACTION_BAR.order.map((k) => `btn.${k}`), hint: L.ACTION_BAR.order.map((k) => `hint.${k}`), late: ['late.ready', 'late.kong'] };
  const fit = (/** @type {string[]} */ keys) => keys.reduce((sum, k) => sum + (marks[k] === EMPTY ? 0 : markScores[k]), 0) / keys.length;
  const bestLayout = /** @type {'btn'|'hint'|'late'} */ (Object.entries(layouts).sort((x, y) => fit(y[1]) - fit(x[1]))[0][0]);
  for (const [name, keys] of Object.entries(layouts)) if (name !== bestLayout || fit(keys) < 0.5) for (const k of keys) marks[k] = EMPTY;
  const actionBar = marks.cancel !== EMPTY || Object.entries(marks).some(([k, v]) => /^(btn|hint|late)\./.test(k) && v !== EMPTY);
  // 聽牌圓章（你的那個在動作列出現時被胡鈕蓋住，不看）與剩餘張數
  for (let p = 0; p < 4; p++) marks[`badge${p}`] = (p !== 0 || !actionBar) && badgeVisible(img, map, p) ? '聽' : EMPTY;
  const digits = readCounter(img, map, T);
  marks.counter = digits ?? EMPTY;

  // 放大圈（先看：它會蓋住附近的牌河）
  /** @type {{position:number, label:string}|null} */
  let pop = null;
  for (let position = 0; position < 4; position++) {
    if (!discVisible(img, map, position)) continue;
    const r = look('pop', G.popSlot(position));
    pop = { position, label: r.score >= PRESENT && r.label !== EMPTY ? take(r) : HIDDEN };
    break;
  }
  const disc = pop ? popDisc(pop.position) : null;
  const hidden = (/** @type {Slot} */ s) => {
    if (s.kind !== 'rect') return false;
    // 動作列的暗帶與按鈕蓋住你的牌河
    if (actionBar && s.y + s.h > L.ACTION_BAR.top && s.y < L.ACTION_BAR.bottom) return true;
    if (!disc) return false;
    const cx = Math.max(s.x, Math.min(disc.cx, s.x + s.w));
    const cy = Math.max(s.y, Math.min(disc.cy, s.y + s.h));
    return Math.hypot(cx - disc.cx, cy - disc.cy) < disc.r;
  };
  // 倒數的圓盤／鬧鐘（各家牌河前、你的在桌面中下）會蓋住牌河：在那附近、又認不清楚的格子當作有牌、內容不明
  const underTimer = (/** @type {Slot} */ s) => s.kind === 'rect' && TIMER_SPOTS.some((t) => {
    const cx = Math.max(s.x, Math.min(t.cx, s.x + s.w));
    const cy = Math.max(s.y, Math.min(t.cy, s.y + s.h));
    return Math.hypot(cx - t.cx, cy - t.cy) < t.r;
  });
  const lookRiver = (/** @type {string} */ group, /** @type {Slot} */ slot) => {
    if (hidden(slot)) return { label: HIDDEN, score: 1 };
    const r = look(group, slot);
    if ((r.label === EMPTY || r.score < PRESENT) && underTimer(slot) && r.score < 0.9) return { label: HIDDEN, score: 1, timer: true };
    return r;
  };
  /** 看不清楚的格子不能猜：主控、電腦打法會用之前看到的補 @param {{label:string|null, score:number}} r */
  const takeRiver = (r) => (r.score < CLEAR ? HIDDEN : take(r));

  // 牌河：試每個張數，取所有格子都有牌的最大張數（被放大圈蓋住的格子當作有牌、內容不明）
  /** @type {number[]} */
  const riverCut = [0, 0, 0, 0];
  const rivers = [0, 1, 2, 3].map((position) => {
    // 同一張畫面、同一家牌河的格子大小固定。排得太滿會改間距，依實際座標共用取樣結果。
    /** @type {Map<string, ReturnType<typeof lookRiver>>} */
    const cells = new Map();
    /** @param {string} group @param {Slot} slot */
    const readCell = (group, slot) => {
      if (slot.kind !== 'rect') return lookRiver(group, slot);
      const key = `${slot.x},${slot.y}`, cached = cells.get(key);
      if (cached) return cached;
      const result = lookRiver(group, slot);
      cells.set(key, result);
      return result;
    };
    return countRun((n) => G.riverSlots(position, n, flowers[0].length), 'river', 30, readCell, takeRiver, (k) => { riverCut[position] = k; });
  });
  return { hand, drawn, melds, flowers, rivers, riverCut, pop, minScore, marks };
}

/**
 * 一排會依張數改版面的牌（牌河、花）：找最大的 n，使得照 n 張的版面每一格都有牌。
 * @param {(n:number) => Slot[]} layout @param {string} group @param {number} max
 * @param {(group:string, slot:Slot) => {label:string|null, score:number}} look
 * @param {(r:{label:string|null, score:number}) => string} take
 * @param {(cut:number) => void} [onCut] 告訴呼叫者最後面拿掉了幾格被倒數蓋住的
 * @returns {string[]}
 */
function countRun(layout, group, max, look, take, onCut) {
  /** @type {Array<{label:string|null, score:number, timer?:boolean}>} */
  let best = [];
  // 從長到短試，第一個成立的就是最長的一排。遇到空格就不用再讀這個排法。
  for (let n = max; n > 0; n--) {
    const slots = layout(n), rs = [];
    let weak = false;
    for (const slot of slots) {
      const r = look(group, slot);
      if (r.label === EMPTY || r.score < WEAK) break;
      // 容許中間一格被箭頭或標記壓到。最後一格不行，會多認一張。
      if (r.score < PRESENT) {
        if (weak || rs.length === slots.length - 1) break;
        weak = true;
      }
      rs.push(r);
    }
    if (rs.length === slots.length) { best = rs; break; }
  }
  // 最後面被倒數蓋住、看不清的格子不算（後面沒有認得到的牌，多半是空位）
  let cut = 0;
  while (best.length && /** @type {any} */ (best[best.length - 1]).timer) {
    best = best.slice(0, -1);
    cut++;
  }
  onCut?.(cut);
  return best.map(take);
}

/** 倒數圓盤與鬧鐘的範圍（鬧鐘的鈴、閃電往上伸，半徑取大一點） */
const TIMER_SPOTS = [...L.TURN_TIMER.spots.map((p, i) => ({ cx: p.cx, cy: p.cy - (i === 0 ? 12 : 0), r: i === 0 ? 62 : 46 })), { cx: L.TURN_TIMER.raised.cx, cy: L.TURN_TIMER.raised.cy - 12, r: 62 }];

/** 放大圈的黑色圓盤（含外光）。 @param {number} position */
function popDisc(position) {
  const s = DISCARD_POP.spots[position];
  return { cx: s.cx, cy: s.cy, r: DISCARD_POP.r + 10 };
}

/**
 * 放大圈停在那個位置：圓盤外緣那圈亮黃色框線（#ffe972）在一圈取樣點上大多看得到。
 * @param {Image} img @param {PixelMap} map @param {number} position
 */
export function discVisible(img, map, position) {
  const s = DISCARD_POP.spots[position];
  const r = DISCARD_POP.r - 2;
  let hit = 0;
  const N = 36;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const px = Math.round((s.cx + r * Math.cos(a)) * map.sx + (map.ox ?? 0));
    const py = Math.round((s.cy + r * Math.sin(a)) * map.sy + (map.oy ?? 0));
    if (px < 0 || py < 0 || px >= img.width || py >= img.height) continue;
    // 框線只有 3 px 寬，縮小後可能落在相鄰像素：看 3×3 裡有沒有亮黃
    let yellow = false;
    for (let dy = -1; dy <= 1 && !yellow; dy++) {
      for (let dx = -1; dx <= 1 && !yellow; dx++) {
        const x = Math.min(img.width - 1, Math.max(0, px + dx));
        const y = Math.min(img.height - 1, Math.max(0, py + dy));
        const o = (y * img.width + x) * 4;
        const [R, Gc, B] = [img.data[o], img.data[o + 1], img.data[o + 2]];
        if (R > 200 && Gc > 170 && B < 160 && R - B > 90) yellow = true;
      }
    }
    if (yellow) hit++;
  }
  return hit >= N * 0.6;
}

/**
 * 聽牌圓章：青綠色圓面（外圈白框）佔了圓心附近大部分。
 * 圓章會定時跳兩下、跳起時只剩一部分在這裡（85 張截圖：有的最低 0.36，沒有的最高 0.05）。
 * 藍色的「聽」鈕滑進來時會經過你的圓章位置：鈕藍得多（藍／綠約 1.78，圓章最高 1.21），不算。
 * @param {Image} img @param {PixelMap} map @param {number} position
 */
export function badgeVisible(img, map, position) {
  const s = L.READY_BADGE.spots[position];
  const r = L.READY_BADGE.r * 0.8;
  let teal = 0;
  let total = 0;
  for (let j = -6; j <= 6; j++) {
    for (let i = -6; i <= 6; i++) {
      if (i * i + j * j > 36) continue;
      const [R, Gc, B] = pixel(img, (s.cx + (i / 6) * r) * map.sx + (map.ox ?? 0), (s.cy + (j / 6) * r) * map.sy + (map.oy ?? 0));
      total++;
      if (R < 90 && Gc > 90 && B > 100 && B >= Gc - 25 && B < Gc * 1.3) teal++;
    }
  }
  return teal / total > 0.25;
}

/** @param {Image} img @param {number} x @param {number} y @returns {[number, number, number]} */
function pixel(img, x, y) {
  const xi = Math.max(0, Math.min(img.width - 1, Math.round(x)));
  const yi = Math.max(0, Math.min(img.height - 1, Math.round(y)));
  const o = (yi * img.width + xi) * 4;
  return [img.data[o], img.data[o + 1], img.data[o + 2]];
}

/** 剩餘張數的數字範圍（邏輯座標）：框右半邊 */
export const COUNTER_DIGITS = Object.freeze({ x: L.TOP_BAR.counter.x + 30, y: L.TOP_BAR.counter.y + 6, w: L.TOP_BAR.counter.w - 33, h: L.TOP_BAR.counter.h - 12 });
/** 每個數字取樣的格數 */
export const DIGIT_GRID = Object.freeze({ w: 7, h: 11 });

/**
 * 把剩餘張數那塊切成一個個數字：以邏輯座標每 0.5 px 取樣，青藍色字的欄位連成一段就是一個數字。
 * @param {Image} img @param {PixelMap} map
 * @returns {Float32Array[]}  每個數字的正規化向量（左→右）
 */
export function counterGlyphs(img, map) {
  const R = COUNTER_DIGITS;
  const step = 0.5;
  const cols = Math.round(R.w / step);
  const rows = Math.round(R.h / step);
  const ink = (/** @type {number} */ i, /** @type {number} */ j) => {
    const [r, g, b] = pixel(img, (R.x + i * step) * map.sx + (map.ox ?? 0), (R.y + j * step) * map.sy + (map.oy ?? 0));
    return b > 140 && g > 120 && r < 160 && b - r > 60 ? 1 : 0;
  };
  /** @type {number[][]} */
  const grid = Array.from({ length: rows }, (_, j) => Array.from({ length: cols }, (_, i) => ink(i, j)));
  const colInk = Array.from({ length: cols }, (_, i) => grid.reduce((n, row) => n + row[i], 0));
  /** @type {Array<[number, number]>} */
  const runs = [];
  let start = -1;
  for (let i = 0; i <= cols; i++) {
    const on = i < cols && colInk[i] > 0;
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      if (i - start >= 3) runs.push([start, i]);
      start = -1;
    }
  }
  return runs.map(([a, b]) => {
    let top = rows;
    let bottom = 0;
    for (let j = 0; j < rows; j++) for (let i = a; i < b; i++) if (grid[j][i]) { top = Math.min(top, j); bottom = Math.max(bottom, j + 1); }
    const v = new Float32Array(DIGIT_GRID.w * DIGIT_GRID.h * 3);
    for (let y = 0; y < DIGIT_GRID.h; y++) {
      for (let x = 0; x < DIGIT_GRID.w; x++) {
        const i0 = a + Math.floor((x * (b - a)) / DIGIT_GRID.w);
        const i1 = a + Math.max(1, Math.floor(((x + 1) * (b - a)) / DIGIT_GRID.w));
        const j0 = top + Math.floor((y * (bottom - top)) / DIGIT_GRID.h);
        const j1 = top + Math.max(1, Math.floor(((y + 1) * (bottom - top)) / DIGIT_GRID.h));
        let n = 0;
        let c = 0;
        for (let j = j0; j < Math.max(j1, j0 + 1); j++) for (let i = i0; i < Math.max(i1, i0 + 1); i++) { n += grid[j]?.[i] ?? 0; c++; }
        v[(y * DIGIT_GRID.w + x) * 3] = n / c;
      }
    }
    return normalize(v);
  });
}

/**
 * 剩餘張數（字串）；看不出來時 null。
 * 門檻：對的字分數 0.815、差距 0.0197 以上；用這組門檻，數字蓋掉一截時看錯的從 1,335 次降到 308 次。
 * @param {Image} img @param {PixelMap} map @param {Templates} T
 */
export function readCounter(img, map, T) {
  const glyphs = counterGlyphs(img, map);
  if (!glyphs.length || glyphs.length > 3 || !T.groups.digit) return null;
  let text = '';
  for (const g of glyphs) {
    const r = T.classify('digit', g);
    if (r.label == null || r.score < 0.8 || r.score - r.second < 0.015) return null;
    text += r.label;
  }
  return text;
}

/** 整組副露比對：三格平均相關係數到這個值才算有一組 */
const MELD_FIT = 0.5;

/** 所有可能的副露：刻子與順子（照牌名） */
const MELD_SHAPES = (() => {
  const names = ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', 'E', 'S', 'W', 'N', 'C', 'F', 'P'];
  /** @type {string[][]} */
  const out = names.map((n) => [n, n, n]);
  for (let suit = 0; suit < 3; suit++) {
    for (let r = 0; r < 7; r++) {
      const [a, b, c] = [r, r + 1, r + 2].map((x) => names[suit * 9 + x]);
      out.push([a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]);
    }
  }
  return out;
})();

/**
 * 三格各自對每個樣板的分數 → 最像的那組刻子或順子。
 * @param {Map<string, number>[]} sc
 * @returns {{rs: {label:string, score:number}[], mean:number, second:number}|null} second：第二像的那組多像
 */
function fitMeld(sc) {
  let best = null, second = -1;
  const empty = sc.map((m) => m.get(EMPTY) ?? -1);
  for (const shape of MELD_SHAPES) {
    const v = shape.map((l, j) => sc[j].get(l));
    // 每一格都要比「空格」更像
    if (v.some((x, j) => x === undefined || x <= empty[j])) continue;
    const mean = (/** @type {number[]} */ (v)).reduce((a, b) => a + b, 0) / 3;
    if (!best || mean > best.mean) { second = best?.mean ?? -1; best = { rs: shape.map((label, j) => ({ label, score: /** @type {number} */ (v[j]) })), mean }; } else second = Math.max(second, mean);
  }
  return best && { ...best, second };
}

/**
 * 一組副露的三張（或槓的四張）。槓的第四張疊在中間那張上面、把它蓋住：中間那張認不出來但兩邊與疊上去的那張一樣時，
 * 中間那張就是同一種牌。暗槓蓋著的三張是牌背。
 * @param {(j:number) => {label:string|null, score:number}} at  第 j 張（3 = 疊上去那張）
 * @param {(r:{label:string|null, score:number}) => boolean} present
 * @param {number|null} [near] 左右兩家：靠近自己、沒被蓋住的是第幾張。平躺的牌疊上去會蓋掉另外兩張，只看這張跟疊的那張
 * @returns {Array<{label:string|null, score:number}>|null}
 */
export function readMeld(at, present, near = null) {
  const rs = [0, 1, 2].map(at);
  const top = at(3);
  if (near != null && present(top) && present(rs[near]) && rs[near].label === top.label) return [rs[near], rs[near], rs[near], top];
  const kongTop = present(top) && top.label !== 'back';
  if (rs.every(present)) {
    const same = rs[0].label === rs[2].label;
    if (kongTop && (rs[1].label === top.label || (same && rs[0].label === top.label) || rs.every((r) => r.label === 'back'))) return [...rs, top];
    return rs;
  }
  // 自己與對家：只蓋住中間那張，兩邊跟疊的一樣就是槓；兩邊都是牌背是暗槓，疊的那張看不清楚就當作不知道是哪張
  if (near == null && present(rs[0]) && present(rs[2]) && rs[0].label === rs[2].label) {
    if (kongTop && top.label === rs[0].label) return [rs[0], rs[0], rs[2], top];
    if (!kongTop && rs[0].label === 'back') return [rs[0], rs[0], rs[2], rs[2]];
  }
  // 疊上去的那張蓋住中間（左右兩家平躺的槓還會蓋到旁邊那張的一部分）：看得到的幾張都跟疊上去的一樣就是槓
  if (kongTop) {
    const seen = rs.filter((r) => r.score >= 0.4);
    const match = seen.filter((r) => r.label === top.label || r.label === 'back');
    if (match.length >= 2 && match.length === seen.length) return [0, 1, 2].map((j) => (rs[j].label === 'back' ? rs[j] : { label: top.label, score: Math.max(rs[j].score, top.score) })).concat([top]);
  }
  return null;
}
