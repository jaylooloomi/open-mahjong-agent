// @ts-check
/**
 * 日麻沙盒的轉接層：只看截圖，把整張牌桌換成 TableState，把意圖換成要點哪裡。
 * 看不清楚的一律回「讀不到」或 '?'，不猜。
 */
import { readFileSync } from 'node:fs';
import { rgbAt } from '../../src/vision/color.js';
import { MISSING, alike, dealerFromSeatWind, kindOfLabel, litButton, missing, seen, sorted } from '../../src/live/table-state.js';
import { HAND, NEXT, SHAPES, TITLE, buttonAt, choiceBoxes, doraQuad, fillSpots, flatQuad, fromOf, handTile, hudText, labelOf, meldQuads, panelText, riverTile, rowOf, stickSpots } from './layout.js';
import { Templates, findCanvas, isBack, isFace, readText, sampleLabel, sampleTile, wayOf } from './look.js';
import { ALL_POINTS, STICK_POINTS, defaults, rules } from './rules.js';

/** @typedef {import('../../src/vision/color.js').Image} Image */
/** @typedef {import('../../src/live/table-state.js').TableState} TableState */
/** @typedef {import('../../src/live/table-state.js').Field} Field */
/** @typedef {import('../../src/live/table-state.js').Button} Button */
/** @typedef {import('../../src/live/table-state.js').ButtonAction} ButtonAction */
/** @typedef {import('../../src/live/table-state.js').Intent} Intent */
/** @typedef {import('../../src/live/table-state.js').Meld} Meld */
/** @typedef {import('../../src/live/table-state.js').Click} Click */
/** @typedef {import('../../src/live/table-state.js').SiteAdapter} SiteAdapter */
/** @typedef {import('./layout.js').Quad} Quad */
/** @typedef {import('./layout.js').Rect} Rect */
/** @typedef {import('./look.js').Place} Place */
/** @typedef {{x:number, y:number, tiles:string[]}} Choice 選擇框的中間（畫布座標）、裡面的牌 */
/** @typedef {{label:string, off:number, base:number[]}} Seen 一張牌：label 是牌、'back' 或 '' （不是牌） */

const SEATS = [0, 1, 2, 3], WINDS = '東南西北';
/** 差多少以內才算認得、跟第二像的至少要差多少；差太多就不是一張牌 */
const SURE_OFF = 0.17, SURE_GAP = 0.012, NOT_TILE = 0.3;
/** 白板沒有圖案，跨過兩張中間的縫也很像：副露裡的白板要幾乎全空才算（真的在 0.003 以內，跨縫的 0.066 以上） */
const BLANK_OFF = 0.04;
/** 對家加槓疊上去的那張常被牌山蓋住，只露出上緣：上緣跟牌面一樣亮（1.00）是疊著一張，暗一階（0.88）是底下那張的側面，中間的看不清 */
const TOP_LIT = 0.97, TOP_DARK = 0.95;
/** 字要多像才算 */
const TEXT = 0.72, LABEL = 0.8;
/** 每種按鈕：什麼動作、什麼底色 @type {Record<string, [ButtonAction, [number, number, number]]>} */
const BUTTONS = { 吃: ['chow', [63, 157, 90]], 碰: ['pong', [47, 127, 208]], 槓: ['kong', [138, 85, 200]], 立直: ['ready', [224, 122, 34]], 和: ['win', [212, 58, 58]], 自摸: ['win', [212, 58, 58]], 流局: ['abort', [107, 118, 134]], 跳過: ['pass', [89, 99, 111]], 取消: ['pass', [89, 99, 111]] };
const NEXT_FILL = [201, 138, 43], STICK = [244, 241, 230], ARROW = [255, 215, 106];
const close = (/** @type {number[]|null} */ c, /** @type {number[]} */ want, tol = 14) => c != null && c.every((v, i) => Math.abs(v - want[i]) <= tol);
const center = (/** @type {Rect} */ r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const POINTS = ['dd,ddd', 'd,ddd', 'ddd,ddd', 'ddd', 'd', '-d,ddd', '-dd,ddd', '-ddd'];

/** 一張截圖認得的東西；同一張截圖分幾次讀時不重做 */
class Look {
  /** @param {Image} im @param {Place} p @param {Templates} T */
  constructor(im, p, T) { this.im = im; this.p = p; this.T = T; /** @type {Map<string, Seen>} */ this.tiles = new Map(); }

  /** @param {number[]} at */
  color([x, y]) { return rgbAt(this.im, x * this.p.s + this.p.ox - 0.5, y * this.p.s + this.p.oy - 0.5); }

  /** @param {Quad} q @param {boolean} [flat] 平面的牌（手牌、寶牌…） @returns {Seen} */
  tile(q, flat = false) {
    const key = q[0].map(Math.round).join() + q[2].map(Math.round).join(), have = this.tiles.get(key);
    if (have) return have;
    const f = sampleTile(this.im, this.p, q);
    /** @type {Seen} */
    let out = { label: '', off: 1, base: f.base };
    if (isBack(f)) out = { ...out, label: 'back', off: 0 };
    else if (isFace(f)) { const { label, off, gap } = this.T.tile(flat ? 'tile' : `tile${wayOf(q)}`, f); out = { ...out, off, label: off > NOT_TILE ? '' : off > SURE_OFF || gap < SURE_GAP ? '?' : label }; }
    this.tiles.set(key, out);
    return out;
  }

  /** 這一格有沒有放滿一張牌：左右兩邊都是牌底或牌背（摸到的那張跟手牌隔開，只會蓋到一部分） @param {Rect} r */
  solid(r) {
    return [0.15, 0.85].every((a) => [0.13, 0.5, 0.87].some((b) => { const c = this.color([r.x + r.w * a, r.y + r.h * b]); return c != null && isFace({ ink: new Float32Array(0), base: c }); }));
  }

  /** 手牌與摸到的牌；一張都沒有回 null @returns {{hand:string[], drawn:string, dim:string[], extra:boolean}|null} extra：吃碰完、最右邊那張當成摸到的 */
  get hand() {
    /** @type {string[]} */
    const hand = [], /** @type {string[]} */ dim = [], bright = [];
    const at = (/** @type {number} */ i, gap = false) => {
      for (const up of [false, true]) { const r = handTile(i, { gap, up }); if (!this.solid(r)) continue; const t = this.tile(flatQuad(r), true); if (t.label && t.label !== 'back') return t; }
      return null;
    };
    const put = (/** @type {Seen} */ t) => { (t.base[0] < 185 ? dim : bright).push(t.label); return t.label; };
    for (let i = 0; i <= HAND; i++) { const t = at(i); if (!t) break; hand.push(put(t)); }
    const last = at(hand.length, true);
    let drawn = last ? put(last) : '';
    if (!hand.length && !drawn) return null;
    const extra = !drawn && hand.length % 3 === 2;
    if (extra) drawn = /** @type {string} */ (hand.pop());
    return { hand, drawn, dim: bright.length ? dim : [], extra };
  }

  /** 橫放的那張上面有沒有疊著一張：只看疊著的那張的上緣，看不清回 null @param {Quad} on 疊著的那張 @param {number[]} base 橫放那張的牌底 */
  topped([a, b, c, d], base) {
    const lit = [0.12, 0.3, 0.5, 0.7, 0.88].map((t) => this.color([0, 1].map((k) => (a[k] * (1 - t) + d[k] * t) * 0.92 + (b[k] * (1 - t) + c[k] * t) * 0.08))).map((v) => (v ? v[1] / base[1] : 0)).sort((x, y) => x - y)[2];
    return lit >= TOP_LIT ? true : lit < TOP_DARK ? false : null;
  }

  /** 某家的副露；有一組看不清楚就整家回 null @param {number} seat @returns {Meld[]|null} */
  melds(seat) {
    /** @type {Meld[]} */
    const out = [], /** @type {import('./layout.js').Shape[]} */ known = [];
    while (out.length < 4) {
      /** @type {{meld:Meld, shape:import('./layout.js').Shape, n:number, off:number}|null} */
      let best = null;
      let some = false;
      for (const shape of SHAPES) {
        const quads = meldQuads(seat, [...known, shape]), got = quads.map((q) => this.tile(q.quad, seat === 0));
        if (got.some((t, i) => !t.label || (t.label === 'back') !== quads[i].down)) continue;
        const labels = got.map((t) => t.label), off = got.reduce((a, t) => a + t.off, 0) / got.length;
        some = true;
        if (labels.includes('?') || got.some((t) => t.label === 'P' && t.off > BLANK_OFF)) continue;
        const faces = labels.filter((l) => l !== 'back'), ks = faces.map(kindOfLabel).sort((a, b) => a - b), same = ks.every((k) => k === ks[0]);
        const run = labels.length === 3 && shape.called === 0 && ks[2] < 27 && ks[1] === ks[0] + 1 && ks[2] === ks[0] + 2 && ks[0] % 9 < 7;
        if (!same && !run) continue;
        if (best && (labels.length < best.n || (labels.length === best.n && off >= best.off))) continue;
        const tiles = shape.back ? labels : sorted(labels), called = shape.called == null ? {} : { called: tiles.indexOf(labels[shape.called]), from: (seat + fromOf(shape)) % 4 };
        best = { shape, n: labels.length, off, meld: { type: shape.back ? 'concealedKong' : labels.length === 4 ? 'kong' : run ? 'chow' : 'pong', tiles, ...called } };
      }
      if (!best) return some ? null : out;
      const { shape, meld } = best;
      if (seat === 2 && meld.type === 'pong') {
        const added = SHAPES.find((s) => s.added && s.called === shape.called), quads = added ? meldQuads(seat, [...known, added]) : [];
        const on = added ? this.topped(quads[3].quad, this.tile(quads[/** @type {number} */ (shape.called)].quad).base) : false;
        if (on == null) return null;
        // 第四張一定是同一種；五的話赤五只有一張，前三張沒有就是它
        if (on && added) {
          const { tiles } = meld, five = tiles.find((t) => t[0] === '5'), all = sorted([...tiles, five && tiles.every((t) => t === five) ? `0${five[1]}` : five ?? tiles[0]]);
          best = { ...best, shape: added, meld: { ...meld, type: 'kong', tiles: all, called: all.indexOf(tiles[/** @type {number} */ (meld.called)]) } };
        }
      }
      out.push(best.meld);
      known.push(best.shape);
    }
    return out;
  }

  /** 某家的牌河：橫放的那張不知道在第幾張，每種可能都比一次，挑最像的 @param {number} seat @returns {{tiles:string[], side:number|null, last:boolean}} last：最後一張上面有箭頭（剛打出來） */
  river(seat) {
    /** @param {number|null} side */
    const row = (side) => {
      const list = [];
      let off = 0;
      for (let i = 0; i < 24; i++) {
        const lay = side == null || rowOf(i) !== rowOf(side) || i < side ? 'plain' : i === side ? 'side' : 'after', spot = riverTile(seat, i, lay), t = this.tile(spot.quad);
        if (!t.label || t.label === 'back') break;
        list.push({ label: t.label, spot });
        off += Math.min(t.off, SURE_OFF * 1.5);
      }
      return { side, list, off };
    };
    const all = [row(null)];
    for (let i = 0; i <= all[0].list.length; i++) all.push(row(i));
    const n = Math.max(...all.map((r) => r.list.length));
    // 少讀到一張，當作那張完全不像
    const cost = (/** @type {typeof all[0]} */ r) => r.off + (n - r.list.length) * NOT_TILE;
    const best = all.reduce((a, b) => (cost(b) < cost(a) - 0.02 ? b : a)), last = best.list.at(-1);
    return { tiles: best.list.map((t) => t.label), side: best.side != null && best.side < best.list.length ? best.side : null, last: last != null && this.arrow(last.spot.tips) };
  }

  /** 金色的箭頭：尖端在兩個高度之間晃，往上至少有一段是金色 @param {[number, number][]} tips */
  arrow([high, low]) {
    let n = 0, most = 0;
    for (let y = high[1] - 14; y <= low[1]; y++) { n = close(this.color([(high[0] + low[0]) / 2, y]), ARROW, 12) ? n + 1 : 0; most = Math.max(most, n); }
    return most >= 8;
  }

  /** 按鈕，從右邊數來 @returns {{name:string, at:{x:number, y:number}}[]} */
  get buttons() {
    const out = [];
    for (let i = 0; i < 7; i++) {
      const r = buttonAt(i), fills = fillSpots(r).map((s) => this.color(s));
      if (!Object.values(BUTTONS).some(([, c]) => fills.every((f) => close(f, c)))) break;
      const { label, score } = this.T.glyph('button', sampleLabel(this.im, this.p, labelOf(r, 70)));
      if (score < LABEL || !fills.every((f) => close(f, BUTTONS[label][1]))) break;
      out.push({ name: label, at: center(r) });
    }
    return out;
  }

  /** 結算面板的確認鈕上寫什麼；沒有面板回空字串，有面板但認不出字回 '?' */
  get next() {
    if (!fillSpots(NEXT).every((s) => close(this.color(s), NEXT_FILL))) return '';
    const { label, score } = this.T.glyph('next', sampleLabel(this.im, this.p, labelOf(NEXT, 100)));
    return score >= LABEL ? label : '?';
  }

  /** 選吃法（每框 2 張）、選槓哪一種（每框 4 張） @returns {{tiles:number, list:Choice[]}|null} */
  get choices() {
    /** @type {{tiles:number, list:Choice[], off:number}|null} */
    let best = null;
    for (const tiles of [2, 4]) for (let n = 2; n <= 6; n++) {
      if (tiles === 4 && n > 4) continue;
      // 每一框左右都要有金色的邊
      if (!choiceBoxes(n, tiles).every(({ box: b }) => [b.x, b.x + b.w].every((x) => close(this.color([x, b.y + b.h / 2]), ARROW, 60)))) continue;
      const got = choiceBoxes(n, tiles).map((b) => ({ box: b.box, seen: b.quads.map((q) => this.tile(q, true)) }));
      if (got.some((b) => b.seen.some((t) => !t.label || t.label === '?' || t.label === 'back'))) continue;
      const off = got.flatMap((b) => b.seen).reduce((a, t) => a + t.off, 0) / (n * tiles);
      // 三個框剛好也落在五個框裡面：取框最多的
      if (!best || got.length > best.list.length || (got.length === best.list.length && off < best.off)) best = { tiles, off, list: got.map((b) => ({ ...center(b.box), tiles: b.seen.map((t) => t.label) })) };
    }
    return best;
  }

  /** @param {import('./layout.js').TextAt} at @param {string} group @param {string} font @param {string[]} formats */
  text(at, group, font, formats) { const got = readText(this.im, this.p, this.T, at, group, font, formats); return got.score >= TEXT ? got.text : null; }

  /** 最後面的數字 @param {string|null} s */
  static number(s) { const m = s?.match(/-?[\d,]+$/); return m ? Number(m[0].replace(',', '')) : null; }

  /** 自己的門風：四家的字一起看，轉到最像的那個方向 */
  get seatWind() {
    let best = -1, top = -1;
    for (const w of SEATS) {
      const score = SEATS.reduce((a, s) => a + readText(this.im, this.p, this.T, panelText(s, 'wind'), `panel${s}`, 'panel', [WINDS[(w + s) % 4]]).score, 0) / 4;
      if (score > top) { top = score; best = w; }
    }
    return top >= TEXT ? best : null;
  }

  /** 四家點數；加起來不對就是有一家讀錯 @param {number|null} deposits */
  points(deposits) {
    const list = SEATS.map((s) => Look.number(this.text(panelText(s, 'points'), `panel${s}`, 'panel', POINTS)));
    if (deposits == null || list.some((n) => n == null)) return null;
    return list.reduce((/** @type {number} */ a, n) => a + /** @type {number} */ (n), 0) === ALL_POINTS - deposits * STICK_POINTS ? /** @type {number[]} */ (list) : null;
  }

  get dora() {
    const out = [];
    for (let i = 0; i < 5; i++) { const { label } = this.tile(doraQuad(i), true); if (label === 'back') break; if (!label) return null; out.push(label); }
    return out.length ? out : null;
  }
}

/** @param {{templates?: Templates}} [o] @returns {Promise<SiteAdapter>} */
export async function createAdapter({ templates } = {}) {
  const T = templates ?? Templates.fromJSON(JSON.parse(readFileSync(new URL('./assets/templates.json', import.meta.url), 'utf8')));
  /** @type {WeakMap<Image, Look|null>} */
  const memo = new WeakMap();
  /** @param {Image} im */
  const look = (im) => { let got = memo.get(im); if (got === undefined) { const p = findCanvas(im); got = p && new Look(im, p, T); memo.set(im, got); } return got; };

  return {
    id: 'riichisandbox',
    game: 'riichi',
    window: { title: TITLE },
    rules, defaults,
    async read(im, want) {
      const L = look(im), ask = new Set(want), none = { ...missing(want), ...(ask.has('buttons') ? { buttons: [], prompt: seen(/** @type {const} */ ('none')) } : {}) };
      if (!L) return { at: 0, screen: 'unknown', ...none };
      const { p } = L, at = (/** @type {{x:number, y:number}} */ c) => ({ x: Math.round(c.x * p.s + p.ox), y: Math.round(c.y * p.s + p.oy) }), next = L.next;
      if (next === '?') return { at: 0, screen: 'unknown', ...none };
      if (next) return { at: 0, ...none, screen: next === '確認' ? 'result' : 'matchEnd', buttons: [{ action: next === '確認' ? 'close' : 'again', lit: true, ...at(center(NEXT)), score: 1 }], site: { place: p } };
      const names = L.buttons, back = names.some((b) => b.name === '取消'), choices = back ? L.choices : null, hand = L.hand;
      /** @type {TableState} */
      const out = { at: 0, screen: 'table', site: { place: p, extra: hand?.extra ?? false, choices: choices?.list ?? null } };
      if (ask.has('hand')) { out.hand = hand ? seen(hand.hand) : MISSING; out.drawn = hand ? seen(hand.drawn) : MISSING; }
      if (ask.has('buttons')) {
        /** @type {Button[]} */
        const list = names.map(({ name, at: c }) => ({ action: BUTTONS[name][0], lit: true, ...at(c), score: 1, ...(name === '立直' ? { pressed: false } : {}), ...(name === '自摸' || name === '和' ? { byText: true, byColor: true } : {}) }));
        // 只剩「取消」：選吃法、選槓哪一種；都不是就是按過立直，在選要打哪一張
        if (choices?.tiles === 4) list.push({ action: 'kong', lit: true, ...at(choices.list[0]), score: 1 });
        else if (back && !choices && hand?.drawn) list.push({ action: 'ready', lit: true, ...at(center(buttonAt(1))), score: 1, pressed: true });
        out.buttons = list;
        const mine = Boolean(hand?.drawn);
        out.prompt = seen(!list.length ? 'none' : mine ? 'turn' : 'claim');
        out.banned = seen(mine && !back && hand ? hand.dim : []);
      }
      for (const seat of SEATS) if (ask.has(/** @type {Field} */ (`melds${seat}`))) (out.melds ??= [])[seat] = seen(L.melds(seat));
      if (ask.has('rivers') || ask.has('lastDiscard')) {
        const rivers = SEATS.map((s) => L.river(s)), last = rivers.findIndex((r) => r.last);
        if (ask.has('rivers')) {
          // 選吃法、選槓的框蓋住自己的牌河：看不到，不是沒有
          out.rivers = rivers.map((r, i) => (i === 0 && choices ? MISSING : seen(r.tiles))); out.riverSide = rivers.map((r) => r.side); }
        if (ask.has('lastDiscard')) out.lastDiscard = last < 0 ? seen(/** @type {const} */ (false)) : seen({ seat: last, tile: /** @type {string} */ (rivers[last].tiles.at(-1)), floating: true });
      }
      if (ask.has('wall')) out.wall = seen(Look.number(L.text(panelText(0, 'wall'), 'panel0', 'panel', ['餘 dd', '餘 d'])));
      if (ask.has('roundWind')) { const text = L.text(panelText(0, 'round'), 'panel0', 'panel', ['wd局']); out.roundWind = seen(text ? WINDS.indexOf(text[0]) : null); out.roundHand = seen(text ? Number(text[1]) - 1 : null); }
      if (ask.has('seatWind') || ask.has('dealer')) { const w = L.seatWind; if (ask.has('seatWind')) out.seatWind = seen(w); if (ask.has('dealer')) out.dealer = w == null ? MISSING : seen({ seat: /** @type {number} */ (dealerFromSeatWind(w)), streak: null }); }
      if (ask.has('ready')) out.ready = SEATS.map((s) => seen(stickSpots(s).every((c) => close(L.color(c), STICK))));
      const deposits = ask.has('deposits') || ask.has('points') ? Look.number(L.text(hudText('deposits'), 'hud', 'hud', ['立直棒 d', '立直棒 dd'])) : null;
      if (ask.has('deposits')) out.deposits = seen(deposits);
      if (ask.has('honba')) out.honba = seen(Look.number(L.text(hudText('honba'), 'hud', 'hud', ['本場 d', '本場 dd'])));
      if (ask.has('points')) out.points = seen(L.points(deposits));
      if (ask.has('dora')) out.dora = seen(L.dora);
      if (ask.has('choices')) out.choices = seen(choices?.tiles === 2 ? choices.list.map(at) : []);
      // 沒有花、底台、寄幣；吃碰時手牌不會變亮，拿哪張看箭頭就知道
      if (ask.has('flowers')) out.flowers = SEATS.map(() => seen(/** @type {string[]} */ ([])));
      for (const f of /** @type {const} */ (['stakes', 'coins', 'litTiles'])) if (ask.has(f)) out[f] = MISSING;
      return out;
    },
    locate,
    close() {},
  };
}

/** 意圖 → 點哪裡；這張畫面上找不到就回 null @param {Intent} intent @param {TableState} state @returns {Click[]|null} */
export function locate(intent, state) {
  const { place, extra, choices } = /** @type {{place?:Place, extra?:boolean, choices?:Choice[]|null}} */ (state.site ?? {});
  if (!place || intent.type === 'wait' || intent.type === 'scroll') return null;
  const { s, ox, oy } = place, size = buttonAt(0);
  /** @param {{x:number, y:number}} c 截圖座標 @param {{w:number, h:number}} b 畫布上多大 @returns {Click[]} */
  const press = (c, b) => [{ x: Math.round(c.x), y: Math.round(c.y), box: { x: Math.round(c.x - (b.w * s) / 2), y: Math.round(c.y - (b.h * s) / 2), w: Math.round(b.w * s), h: Math.round(b.h * s) } }];
  const onCanvas = (/** @type {{x:number, y:number}} */ c) => ({ x: c.x * s + ox, y: c.y * s + oy });
  if (intent.type === 'discard') {
    const hand = state.hand?.value, drawn = state.drawn?.value;
    if (!hand) return null;
    const spot = drawn && (intent.fromDrawn || drawn === intent.tile) ? handTile(hand.length, { gap: !extra }) : hand.includes(intent.tile) ? handTile(hand.lastIndexOf(intent.tile)) : null;
    return spot && press(onCanvas(center(spot)), spot);
  }
  if (choices) {
    if (intent.type === 'chow') {
      // 框裡寫的是手上要用掉的兩張：一定要一模一樣（赤五、普通五分開）
      const used = [...intent.tiles];
      used.splice(used.indexOf(intent.claimed), 1);
      const c = choices.find((x) => sorted(x.tiles).join() === sorted(used).join());
      return c && choices.length === intent.choice.of ? press(onCanvas(c), size) : null;
    }
    if ((intent.type === 'concealedKong' || intent.type === 'addedKong') && intent.tile) { const { tile } = intent, c = choices.find((x) => x.tiles.some((t) => alike(t, tile))); return c ? press(onCanvas(c), size) : null; }
  }
  const b = litButton(state, intent.type === 'concealedKong' || intent.type === 'addedKong' ? 'kong' : intent.type);
  return b && press(b, size);
}

