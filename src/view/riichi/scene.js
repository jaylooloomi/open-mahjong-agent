// @ts-check
/**
 * 日麻桌要畫什麼：純計算，不碰畫布。buildScene() 把牌局的資料排成一張一張的牌、文字、按鈕，painter.js 照著畫。
 * 版面和操作照雀魂：自己的手牌在最下面單擊出牌，按鈕在手牌上面，寶牌在左上角，中間的面板是點數和剩幾張。
 */
import { isRedFive } from '../../core/riichi/tiles.js';
import { kindOf } from '../../core/tiles.js';
import { HEIGHT, TILE, WIDTH, at, distance, facing, project } from './camera.js';

export { HEIGHT, WIDTH };
const WINDS = ['東', '南', '西', '北'];
export const COLOR = Object.freeze({ ivory: '#f7f3e8', side: '#ddd6c4', edge: '#cfc7b2', back: '#e59a35', backSide: '#c97f1f', backDark: '#a9660f', gold: '#ffd76a', ink: '#1b2430', panel: 'rgba(12,20,32,0.86)' });
const BUTTONS = /** @type {Record<string,string>} */ ({ chow: '#3f9d5a', pong: '#2f7fd0', kong: '#8a55c8', ready: '#e07a22', ron: '#d43a3a', tsumo: '#d43a3a', abort: '#6b7686', pass: '#59636f', back: '#59636f' });

/** 位置：離桌子中間多遠 */
const PANEL = 3.05, RIVER = 3.45, WALL = 9.35, HAND = 11.7, EDGE = 13.3;
/** 自己的手牌 */
export const MINE = Object.freeze({ x: 158, y: 610, w: 68, h: 96, gap: 16, meld: 48, right: 1268 });

/** @typedef {[number, number][]} Quad */
/** @typedef {{pts:Quad, fill:string}} Face3 */
/** @typedef {{far:number, faces:Face3[], print:{pts:Quad, kind:number, red:boolean, tint?:string}|null, glow?:string}} Box */
/** @typedef {{x:number, y:number, w:number, h:number, act:any}} Hit */

/**
 * 一張立體的牌。
 * @param {number} seat @param {number} u @param {number} v
 * @param {{tile?:number|null, z?:number, pose?:'up'|'down'|'side'|'stand', tint?:string, glow?:string}} [o]
 *   up：平放、牌面朝上；down：平放、蓋著；side：橫放（立直宣言牌、副露拿來的那張）；stand：立著，看到的是牌背
 * @returns {Box}
 */
export function tileBox(seat, u, v, { tile = null, z = 0, pose = 'up', tint, glow } = {}) {
  const lay = pose !== 'stand', du = (pose === 'side' ? TILE.h : TILE.w) / 2 - 0.02, dv = (lay ? (pose === 'side' ? TILE.w : TILE.h) : TILE.d) / 2 - 0.02, h = lay ? TILE.d : TILE.h;
  const p = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c) => project(at(seat, u + a * du, v + b * dv, z + c * h));
  /** @type {Face3[]} */
  const faces = [];
  const add = (/** @type {Quad} */ pts, /** @type {string} */ fill) => { if (facing(pts)) faces.push({ pts, fill }); };
  // 四面：平放的牌下面三分之一是牌背的顏色（蓋著的在上面）；立著的牌靠桌子中間那半是牌背
  const sides = [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]];
  const cut = pose === 'down' ? 0.62 : 0.36;
  sides.forEach(([a, b, c, d], i) => {
    if (!lay) {
      if (i === 2) return add([p(a, b, 1), p(c, d, 1), p(c, d, 0), p(a, b, 0)], COLOR.back);
      if (i === 0) return add([p(a, b, 1), p(c, d, 1), p(c, d, 0), p(a, b, 0)], COLOR.ivory);
      const m = -0.25;
      const [s, t] = i === 1 ? [1, 1] : [-1, -1];
      // 側面分兩半：靠自己的白、靠桌子中間的是牌背
      for (const [from, to, fill] of /** @type {[number,number,string][]} */ ([[1, m, COLOR.side], [m, -1, COLOR.backSide]])) add(i === 1 ? [p(s, from, 1), p(t, to, 1), p(t, to, 0), p(s, from, 0)] : [p(s, to, 1), p(t, from, 1), p(t, from, 0), p(s, to, 0)], fill);
      return;
    }
    const [low, high] = pose === 'down' ? [COLOR.side, COLOR.backSide] : [COLOR.backSide, COLOR.side];
    add([p(a, b, cut), p(c, d, cut), p(c, d, 0), p(a, b, 0)], low);
    add([p(a, b, 1), p(c, d, 1), p(c, d, cut), p(a, b, cut)], high);
  });
  const top = /** @type {Quad} */ ([p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)]);
  if (lay) add(top, pose === 'down' ? COLOR.back : COLOR.ivory);
  else for (const [from, to, fill] of /** @type {[number,number,string][]} */ ([[-1, -0.25, COLOR.back], [-0.25, 1, COLOR.edge]])) add([p(-1, from, 1), p(1, from, 1), p(1, to, 1), p(-1, to, 1)], fill);
  // 橫放的牌：頭朝左
  const pts = pose === 'side' ? /** @type {Quad} */ ([top[3], top[0], top[1], top[2]]) : top;
  return { far: distance(at(seat, u, v, z + h / 2)), faces, print: tile === null || !lay || pose === 'down' ? null : { pts, kind: kindOf(tile), red: isRedFive(tile), tint }, glow };
}

/** 牌河裡每張牌的位置：一排六張，第三排放不下就繼續往右；立直宣言牌橫放（被吃碰走就換下一張） @param {any[]} discards */
export function riverSpots(discards) {
  /** @type {{tile:number, u:number, v:number, side:boolean}[]} */
  const out = [];
  let sideways = false, n = 0, u = -3;
  for (const d of discards) {
    if (d.readyDeclared) sideways = true;
    if (d.claimed) continue;
    const row = Math.min(2, Math.floor(n / 6));
    if (n % 6 === 0 && n <= 12) u = -3;
    const w = sideways ? TILE.h : TILE.w;
    out.push({ tile: d.tile, u: u + w / 2, v: RIVER + TILE.h / 2 + row * (TILE.h + 0.04), side: sideways });
    u += w;
    sideways = false;
    n++;
  }
  return out;
}

/**
 * 副露一組牌怎麼排：拿來的那張橫放，擺在跟誰拿的那一邊；加槓的那張疊在它上面；暗槓兩邊蓋著。
 * @param {any} m @param {number} seat @returns {{tile:number, side:boolean, down:boolean, stacked:boolean}[]}
 */
export function meldTiles(m, seat) {
  const plain = (/** @type {number} */ tile, down = false) => ({ tile, side: false, down, stacked: false });
  if (m.kong === 'concealed') return m.tiles.map((/** @type {number} */ t, /** @type {number} */ i) => plain(t, i === 0 || i === 3));
  const added = m.kong === 'added' ? m.tiles[m.tiles.length - 1] : null;
  const rest = m.tiles.filter((/** @type {number} */ t) => t !== m.claimedTile && t !== added).sort((/** @type {number} */ a, /** @type {number} */ b) => a - b).map((/** @type {number} */ t) => plain(t));
  const from = (m.fromSeat - seat + 4) % 4, spot = from === 3 ? 0 : from === 2 ? 1 : rest.length;
  const claimed = [{ tile: m.claimedTile, side: true, down: false, stacked: false }, ...(added === null ? [] : [{ tile: added, side: true, down: false, stacked: true }])];
  return [...rest.slice(0, spot), ...claimed, ...rest.slice(spot)];
}

/** 牌牆還剩哪些墩：tile 是牌山裡第幾張。嶺上那兩墩先拿上面的 @param {any} wall @param {number} dora 翻開幾張 */
export function wallSpots(wall, dora) {
  const out = [];
  for (let i = wall.head; i < wall.total; i++) {
    const spot = i >= wall.total - 4 ? i ^ 1 : i;
    if (i >= wall.tail && i >= wall.total - 4) continue;
    const p = wall.breakStack + (spot >> 1), side = Math.floor(p / 17), n = p % 17, open = i < wall.total - 4 && (wall.total - 6 - i) % 2 === 0 && (wall.total - 6 - i) / 2 < dora ? (wall.total - 6 - i) / 2 : -1;
    // 從那一面的右手邊往左數，數完換上家那一面
    out.push({ seat: (((wall.breakSeat - side) % 4) + 4) % 4, u: 8 - n, top: spot % 2 === 0, open });
  }
  return out;
}

/** 別家的副露：從右手邊往左排，每張在哪、怎麼擺。left：副露左邊的邊界 @param {number} seat @param {any[]} melds */
export function sideMelds(seat, melds) {
  /** @type {{tile:number, u:number, v:number, pose:'up'|'down'|'side', group:number}[]} */
  const tiles = [];
  let right = [0, 12.6, 11.9, 9][seat]; // 上家的右手邊靠近畫面下緣，太靠邊會被自己的手牌蓋住；對家的靠近上家最後一張手牌
  melds.forEach((m, group) => {
    const list = meldTiles(m, seat), wide = list.reduce((n, t) => n + (t.stacked ? 0 : t.side ? TILE.h : TILE.w), 0);
    let u = right - wide, spot = u;
    for (const t of list) {
      const w = t.side ? TILE.h : TILE.w;
      if (t.stacked) { tiles.push({ tile: t.tile, u: spot + w / 2, v: HAND + 0.18 - TILE.w, pose: 'side', group }); continue; }
      spot = u;
      tiles.push({ tile: t.tile, u: u + w / 2, v: HAND + (t.side ? 0.18 : 0), pose: t.down ? 'down' : t.side ? 'side' : 'up', group });
      u += w;
    }
    right -= wide + 0.25;
  });
  return { tiles, left: right };
}

/** 自己的手牌和副露（平面的） @param {any} me */
export function myTiles(me) {
  const hand = me.hand ?? [], out = [];
  let x = MINE.x;
  for (const tile of hand) { out.push({ tile, x, drawn: false }); x += MINE.w; }
  if (me.drawn !== null && me.drawn !== undefined) out.push({ tile: me.drawn, x: x + MINE.gap, drawn: true });
  const melds = [], w = MINE.meld, h = Math.round(w * TILE.h);
  let right = MINE.right;
  for (const m of me.melds) {
    const list = meldTiles(m, 0), wide = list.reduce((n, t) => n + (t.stacked ? 0 : t.side ? h : w), 0);
    let left = right - wide, last = left;
    for (const t of list) {
      if (t.stacked) melds.push({ ...t, x: last, y: MINE.y + MINE.h - 2 * w, w, h });
      else { last = left; melds.push({ ...t, x: left, y: MINE.y + MINE.h - (t.side ? w : h), w, h }); left += t.side ? h : w; }
    }
    right -= wide + 10;
  }
  return { hand: out, melds };
}

const between = (/** @type {number} */ x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const num = (/** @type {number} */ n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
const signed = (/** @type {number} */ n) => (n > 0 ? `+${num(n)}` : n < 0 ? `-${num(-n)}` : '±0');

/** 面板上的字：放在桌面上、朝著那一家 @param {number} seat @param {number} u @param {number} v @param {number} size @param {string} text @param {string} color */
export function lying(seat, u, v, size, text, color) {
  const o = project(at(seat, u, v, 0.16)), r = project(at(seat, u + 1, v, 0.16)), d = project(at(seat, u, v + 1, 0.16));
  return { type: 'lying', m: [r[0] - o[0], r[1] - o[1], d[0] - o[0], d[1] - o[1], o[0], o[1]], size, text, color };
}

/** 面板上的字在哪：[往右, 往自己, 多大]。局數、剩餘張數朝著自己，點數、門風朝著各家 */
export const PANEL_TEXT = Object.freeze({ round: [0, -0.62, 0.82], wall: [0, 0.42, 0.72], points: [0.35, 2.15, 0.72], wind: [-1.95, 2.15, 0.78] });
/** 立直棒的中間 */
export const STICK_AT = Object.freeze([0, 1.61]);
/** 畫面上固定的框：寶牌、本場與立直棒的字、按鈕、吃法、結算的確認鈕 */
export const HUD = Object.freeze({ dora: { x: 24, y: 20, w: 36, h: 49, step: 39 }, honba: { x: 24, y: 88, size: 17 }, deposits: { x: 112, y: 88, size: 17 }, button: { right: 1140, y: 530, w: 118, h: 50, gap: 12 }, variants: { cx: 640, y: 440, h: 76, pad: 10, step: 42, w: 41, top: 10, tileH: 56, gap: 14 }, waits: { left: 250, right: 740, y: 518, h: 71, label: 52, step: 42 }, next: { x: 894, y: 588, w: 180, h: 54 } });
/** 剛打出的牌上面的箭頭：尖端離桌面多高、上下晃多少 */
export const POINTER = Object.freeze({ z: 1.35, swing: 0.18 });

/** 選吃法、選槓哪一種的框：每框幾張牌 → 每框在哪、牌在哪 @param {number[]} counts */
export function variantBoxes(counts) {
  const V = HUD.variants, sizes = counts.map((n) => n * V.step + 2 * V.pad), all = sizes.reduce((a, b) => a + b + V.gap, -V.gap);
  let left = V.cx - all / 2;
  return sizes.map((w, i) => { const x = left; left += w + V.gap; return { x, w, tiles: Array.from({ length: counts[i] }, (_, k) => x + V.pad + k * V.step) }; });
}

/** 頭像與名牌的位置 */
const FACES = [{ x: 62, y: 506, kind: 'cat', outfit: '#3d7f9e' }, { x: 1216, y: 300, kind: 'tiger', outfit: '#9e4f3d' }, { x: 852, y: 52, kind: 'rabbit', outfit: '#6c57a8' }, { x: 64, y: 300, kind: 'panda', outfit: '#3f8a5c' }];
/** 喊出來的字在哪裡 */
const SHOUTS = [[640, 500], [960, 300], [640, 150], [320, 300]];

/** 建議的動作在畫面上是哪一張牌、哪個按鈕、哪一種吃法 @param {any} a @param {any} ask @returns {{tile?:number, button?:string, variant?:number}|null} */
export function tipOf(a, ask) {
  if (!ask) return null;
  if (ask.mode === 'variants') {
    const key = (/** @type {any} */ x) => `${x.type} ${x.kind ?? x.base ?? ''} ${(x.tiles ?? []).slice().sort((/** @type {number} */ p, /** @type {number} */ q) => p - q)}`;
    const n = ask.variants.findIndex((/** @type {any} */ v) => key(v.action) === key(a));
    return n < 0 ? null : { variant: n };
  }
  if (a.type === 'discard') return a.ready && ask.mode === 'main' ? { button: 'ready' } : !a.ready && ask.mode === 'ready' ? { button: 'back' } : { tile: a.tile };
  return ask.mode === 'main' ? { button: /kong/i.test(a.type) ? 'kong' : a.type } : { button: 'back' };
}

/**
 * @param {any} f    RiichiTable.frame()
 * @param {{hover?:number|null, waits?:any, hoverKind?:number|null}} [ui]   滑鼠指著哪一張；打掉它（或現在）聽什麼
 */
export function buildScene(f, ui = {}) {
  /** @type {Face3[]} */
  const ground = [];
  /** @type {Box[]} */
  const boxes = [];
  /** @type {any[]} */
  const marks = [], hud = [];
  /** @type {Hit[]} */
  const hits = [];
  if (!f) return { ground, boxes, marks, hud, hits };
  const { obs, ask, screen } = f, seats = obs.seats, dora = new Set(f.doraKinds), me = seats[0], hoverKind = ui.hoverKind ?? null;
  const flat = (/** @type {number} */ r, /** @type {string} */ fill, z = 0) => ground.push({ pts: /** @type {Quad} */ ([[-r, r], [r, r], [r, -r], [-r, -r]].map(([x, y]) => project([x, y, z]))), fill });
  flat(EDGE + 1.1, '#3a2519', -0.5);
  flat(EDGE + 0.55, '#5b3a25');
  flat(EDGE, 'felt');
  flat(PANEL, '#0f1a27', 0.08);
  flat(PANEL - 0.12, '#1b2b3c', 0.12);
  flat(1.45, '#0d1722', 0.14);

  // 中間的面板
  const turn = f.over ? -1 : ask?.req.kind === 'turn' ? 0 : obs.turnSeat;
  const text = (/** @type {number} */ seat, /** @type {readonly number[]} */ [u, v, size], /** @type {string} */ t, /** @type {string} */ color) => lying(seat, u, v, size, t, color);
  marks.push(text(0, PANEL_TEXT.round, `${WINDS[obs.match.roundWind % 4]}${obs.match.roundHand + 1}局`, '#f3ead2'), text(0, PANEL_TEXT.wall, `餘 ${obs.wall.drawable}`, '#8fd3e8'));
  for (const s of seats) {
    marks.push(text(s.seat, PANEL_TEXT.points, num(f.over ? f.points[s.seat] : obs.match.points[s.seat]), s.seat === turn ? '#ffe9a0' : '#e8e2d0'));
    marks.push(text(s.seat, PANEL_TEXT.wind, WINDS[s.wind], s.wind ? '#9fb4c6' : '#ff8d6b'));
    if (s.seat === turn) ground.push({ pts: /** @type {Quad} */ ([[-2.6, 2.98], [2.6, 2.98], [2.6, 2.8], [-2.6, 2.8]].map(([u, v]) => project(at(s.seat, u, v, 0.16)))), fill: f.now % 1000 < 550 ? '#ffd76a' : '#b98e2c' });
    if (s.ready.declared) {
      ground.push({ pts: /** @type {Quad} */ ([[-1.6, 1.72], [1.6, 1.72], [1.6, 1.5], [-1.6, 1.5]].map(([u, v]) => project(at(s.seat, u, v, 0.17)))), fill: '#f4f1e6' });
      ground.push({ pts: /** @type {Quad} */ ([[-0.13, 1.7], [0.13, 1.7], [0.13, 1.52], [-0.13, 1.52]].map(([u, v]) => project(at(s.seat, u, v, 0.18)))), fill: '#d43a3a' });
    }
  }

  // 牌牆
  for (const w of wallSpots(obs.wall, obs.dora.length)) boxes.push(tileBox(w.seat, w.u, WALL, { z: w.top ? TILE.d : 0, pose: w.open >= 0 ? 'up' : 'down', tile: w.open >= 0 ? obs.dora[w.open] : null }));

  // 牌河、別家的手牌和副露
  const tintOf = (/** @type {number} */ id) => (hoverKind !== null && kindOf(id) === hoverKind ? 'rgba(80,170,255,0.45)' : dora.has(kindOf(id)) || isRedFive(id) ? 'rgba(255,205,70,0.28)' : undefined);
  for (const s of seats) {
    const spots = riverSpots(s.discards);
    spots.forEach((d, i) => {
      const last = obs.lastDiscard?.seat === s.seat && i === spots.length - 1;
      let { u, v } = d, z = 0;
      const t = last && f.flying?.seat === s.seat && f.flying.tile === d.tile ? between((f.now - f.flying.at) / (180 / f.options.speed)) : 1;
      if (t < 1) { const e = 1 - (1 - t) ** 3; u = (f.flying.from === 'drawn' ? 6.5 : 0) * (1 - e) + u * e; v = 11 * (1 - e) + v * e; z = 1.6 * (1 - e); }
      boxes.push(tileBox(s.seat, u, v, { tile: d.tile, z, pose: d.side ? 'side' : 'up', tint: tintOf(d.tile) }));
      if (last && t === 1) { const [x, y] = project(at(s.seat, u, v, POINTER.z + POINTER.swing * Math.sin(f.now / 180))); marks.push({ type: 'pointer', x, y }); }
    });
    if (s.seat === 0) continue;
    const { tiles, left: right } = sideMelds(s.seat, s.melds);
    for (const t of tiles) boxes.push(tileBox(s.seat, t.u, t.v, { tile: t.tile, pose: t.pose, tint: tintOf(t.tile) }));
    const show = s.hand, n = show ? show.length : s.concealedCount - (s.hasDrawnTile ? 1 : 0), left = Math.min(-(n / 2) - 0.3, right - n - 1.45);
    for (let i = 0; i < n; i++) boxes.push(tileBox(s.seat, left + i + 0.5, HAND, show ? { tile: show[i], tint: tintOf(show[i]) } : { pose: 'stand' }));
    if (s.hasDrawnTile) boxes.push(tileBox(s.seat, left + n + 0.9, HAND, show && s.drawn !== null ? { tile: s.drawn } : { pose: 'stand' }));
  }
  boxes.sort((a, b) => b.far - a.far);

  // 頭像、名字
  for (const s of seats) {
    const p = FACES[s.seat], mood = f.over && obs.result?.wins?.some((/** @type {any} */ w) => w.seat === s.seat) ? 'happy' : obs.result?.loser === s.seat ? 'sad' : 'normal';
    hud.push({ type: 'avatar', ...p, r: 26, mood, active: s.seat === turn, name: f.names[s.seat], sub: `${WINDS[s.wind]}家`, ready: s.ready.declared });
  }

  // 左上角：寶牌指示牌五格、本場、立直棒
  hud.push({ type: 'box', x: 14, y: 12, w: 214, h: 92, fill: COLOR.panel, r: 10 });
  for (let i = 0; i < 5; i++) hud.push({ type: 'tile', x: HUD.dora.x + i * HUD.dora.step, y: HUD.dora.y, w: HUD.dora.w, h: HUD.dora.h, tile: obs.dora[i] ?? null, back: i >= obs.dora.length });
  hud.push({ type: 'text', ...HUD.honba, text: `本場 ${obs.match.honba}`, color: '#e8e2d0' }, { type: 'text', ...HUD.deposits, text: `立直棒 ${obs.match.deposits}`, color: '#e8e2d0' });

  // 自己的手牌
  const mine = myTiles(me), choosing = ask && ask.mode !== 'variants' && ask.req.kind === 'turn';
  for (const t of mine.hand) {
    const ok = !!choosing && ask.selectable.has(t.tile), up = ui.hover === t.tile && ok ? 16 : 0;
    hud.push({ type: 'tile', x: t.x, y: MINE.y - up, w: MINE.w, h: MINE.h, tile: t.tile, dim: !!choosing && !ok, glow: dora.has(kindOf(t.tile)) || isRedFive(t.tile), mark: ask?.mode === 'ready' && ok });
    hits.push({ x: t.x, y: MINE.y - 16, w: MINE.w, h: MINE.h + 26, act: { type: 'tile', tile: t.tile, ok } });
  }
  for (const m of mine.melds) hud.push({ type: 'tile', x: m.x, y: m.y, w: m.w, h: m.h, tile: m.tile, back: m.down, side: m.side });

  // 左下角的自動開關
  [['autoWin', '自動和牌'], ['noCall', '不吃碰槓'], ['autoDrop', '自動摸切']].forEach(([key, label], i) => {
    const y = 612 + i * 33;
    hud.push({ type: 'toggle', x: 12, y, w: 126, h: 28, label, on: f.options[key] });
    hits.push({ x: 12, y, w: 126, h: 28, act: { type: 'toggle', key } });
  });

  // 聽什麼牌、各剩幾張：在自己的牌河和手牌中間、按鈕左邊，不蓋住副露和牌河；張數多就縮小
  if (ui.waits && !screen) {
    const w = ui.waits, n = w.waits.length, B = HUD.button, W = HUD.waits;
    const right = Math.min(W.right, B.right - (ask ? (ask.mode === 'main' ? ask.buttons.length : 1) : 0) * (B.w + B.gap) - B.gap), step = Math.min(W.step, Math.floor((right - W.left - W.label) / n)), x = right - W.label - n * step, k = step / W.step;
    hud.push({ type: 'box', x, y: W.y, w: right - x, h: W.h, fill: COLOR.panel, r: 10 }, { type: 'text', x: x + 23, y: W.y + (w.furiten ? 28 : 40), text: '聽', size: 19, color: COLOR.gold, align: 'center', bold: true });
    if (w.furiten) hud.push({ type: 'text', x: x + 23, y: W.y + 52, text: '振聽', size: 15, color: '#ff8d6b', align: 'center', bold: true });
    w.waits.forEach((/** @type {any} */ t, /** @type {number} */ i) => { const left = x + W.label - 6 + i * step; hud.push({ type: 'tile', x: left, y: W.y + 5, w: 34 * k, h: 46 * k, kind: t.kind, dim: !t.left }, { type: 'text', x: left + 17 * k, y: W.y + 65, text: k < 1 ? `${t.left}` : `${t.left}張`, size: 14, color: t.left ? '#e8e2d0' : '#8a94a0', align: 'center' }); });
  }

  // 打牌建議：金色箭頭指著建議的牌、按鈕或吃法。選立直要打哪張之前，先指著立直鈕
  const tip = !screen && f.advice ? tipOf(f.advice.action, ask) : null, point = (/** @type {number} */ x, /** @type {number} */ y) => hud.push({ type: 'tip', x, y });
  if (tip?.tile !== undefined) { const t = mine.hand.find((x) => x.tile === tip.tile); if (t) point(t.x + MINE.w / 2, MINE.y - 4 - (ui.hover === t.tile ? 16 : 0)); }

  // 按鈕、倒數、吃法
  if (ask && !screen) {
    const list = ask.mode === 'main' ? ask.buttons : [{ id: 'back', label: '取消' }];
    list.forEach((/** @type {any} */ b, /** @type {number} */ i) => {
      const { w, h, y } = HUD.button, x = HUD.button.right - (list.length - i) * (w + HUD.button.gap);
      hud.push({ type: 'button', x, y, w, h, label: b.label, fill: BUTTONS[b.id] ?? '#59636f' });
      hits.push({ x, y, w, h, act: { type: 'press', id: b.id } });
      if (tip?.button === b.id) point(x + w / 2, y - 3);
    });
    if (ask.mode === 'variants') {
      const V = HUD.variants;
      variantBoxes(ask.variants.map((/** @type {any} */ v) => v.tiles.length)).forEach((b, n) => {
        hud.push({ type: 'box', x: b.x, y: V.y, w: b.w, h: V.h, fill: COLOR.panel, stroke: COLOR.gold, r: 10 });
        b.tiles.forEach((x, i) => hud.push({ type: 'tile', x, y: V.y + V.top, w: V.w, h: V.tileH, tile: ask.variants[n].tiles[i] }));
        hits.push({ x: b.x, y: V.y, w: b.w, h: V.h, act: { type: 'choose', n } });
        if (tip?.variant === n) point(b.x + b.w / 2, V.y - 3);
      });
    }
    if (f.options.timer) hud.push({ type: 'text', x: 1210, y: 556, text: ask.base > 0 ? `${Math.ceil(ask.base / 1000)}+${Math.ceil(f.bank / 1000)}` : `${Math.ceil(f.bank / 1000)}`, size: 34, color: ask.base <= 0 && f.bank < 6000 ? '#ff6b5a' : '#ffe9a0', align: 'center', bold: true });
  }

  // 喊出來的字
  for (const c of f.calls) {
    const t = (f.now - c.at) * f.options.speed;
    if (t >= 1200) continue;
    const [x, y] = c.seat < 0 ? [640, 300] : SHOUTS[c.seat];
    hud.push({ type: 'shout', x, y, text: c.text, scale: 1 + 0.6 * (1 - between(t / 160)), alpha: between((1200 - t) / 300), hot: /和|自摸|立直/.test(c.text) });
  }
  if (screen) results(f, hud, hits);
  return { ground, boxes, marks, hud, hits };
}

/** 胡牌、點數變動、最後名次 @param {any} f @param {any[]} hud @param {Hit[]} hits */
function results(f, hud, hits) {
  const s = f.screen, text = (/** @type {number} */ x, /** @type {number} */ y, /** @type {string} */ t, /** @type {number} */ size, color = '#f3ead2', align = 'left', bold = false) => hud.push({ type: 'text', x, y, text: t, size, color, align, bold });
  hud.push({ type: 'box', x: 0, y: 0, w: WIDTH, h: HEIGHT, fill: 'rgba(4,8,14,0.62)' }, { type: 'box', x: 170, y: 58, w: 940, h: 604, fill: 'rgba(16,27,41,0.97)', stroke: '#c9a45a', r: 18 });
  if (s.type === 'win') {
    const { win } = s, { score } = win, list = s.hand.hand, won = list[list.length - 1], rest = list.slice(0, -1).sort((/** @type {number} */ a, /** @type {number} */ b) => a - b), w = 44, h = 60;
    text(206, 108, f.names[win.seat], 28, '#ffffff', 'left', true);
    text(1074, 108, s.winType === 'tsumo' ? '自摸' : `${s.winType === 'robKong' ? '搶槓' : '榮和'}　${f.names[s.loser]} 放銃`, 24, '#ff9d7a', 'right', true);
    const melds = s.hand.melds.map((/** @type {any} */ m) => meldTiles(m, win.seat)), wide = rest.length * w + 14 + w + melds.reduce((/** @type {number} */ n, /** @type {any[]} */ m) => n + 14 + m.reduce((a, t) => a + (t.stacked ? 0 : t.side ? h : w), 0), 0);
    let x = 640 - wide / 2;
    for (const tile of rest) { hud.push({ type: 'tile', x, y: 140, w, h, tile }); x += w; }
    x += 14;
    hud.push({ type: 'tile', x, y: 140, w, h, tile: won, mark: true });
    x += w;
    for (const m of melds) {
      x += 14;
      let last = x;
      for (const t of m) { if (t.stacked) hud.push({ type: 'tile', x: last, y: 140 + h - 2 * w, w, h, tile: t.tile, side: true }); else { last = x; hud.push({ type: 'tile', x, y: 140 + h - (t.side ? w : h), w, h, tile: t.tile, back: t.down, side: t.side }); x += t.side ? h : w; } }
    }
    for (const [label, ids, left] of /** @type {[string, number[], number][]} */ ([['寶牌', s.dora, 206], ['裏寶牌', s.ura, 520]])) {
      text(left, 249, label, 18, '#b9c6d2');
      for (let i = 0; i < 5; i++) hud.push({ type: 'tile', x: left + 66 + i * 34, y: 222, w: 32, h: 43, tile: ids[i] ?? null, back: ids[i] === undefined });
    }
    score.items.forEach((/** @type {any} */ y, /** @type {number} */ i) => {
      const col = score.items.length > 7 ? Math.floor(i / 7) : 0, row = score.items.length > 7 ? i % 7 : i, left = score.items.length > 7 ? 230 + col * 420 : 420;
      text(left, 310 + row * 32, y.name, 22);
      text(left + (score.items.length > 7 ? 350 : 440), 310 + row * 32, y.yakuman ? (y.yakuman > 1 ? '兩倍役滿' : '役滿') : `${y.tai} 翻`, 22, COLOR.gold, 'right');
    });
    hud.push({ type: 'box', x: 206, y: 536, w: 868, h: 2, fill: 'rgba(201,164,90,0.5)' });
    text(206, 592, score.yakuman ? '' : `${score.han} 翻 ${score.fu} 符`, 28, '#ffffff', 'left', true);
    if (score.limit) text(480, 592, score.limit, 34, '#ff7a5c', 'center', true);
    text(860, 594, `${num(win.points)} 點`, 42, COLOR.gold, 'right', true);
    text(206, 634, payText(f, win), 18, '#b9c6d2');
  } else if (s.type === 'scores') {
    text(640, 120, s.reason ?? '點數變動', 34, '#ffffff', 'center', true);
    [0, 1, 2, 3].forEach((seat) => {
      const y = 176 + seat * 88, d = s.deltas[seat];
      hud.push({ type: 'box', x: 230, y, w: 820, h: 74, fill: 'rgba(255,255,255,0.05)', r: 12 });
      text(262, y + 46, f.names[seat], 25, '#ffffff', 'left', true);
      if (s.tenpai) text(430, y + 45, s.tenpai[seat] ? '聽牌' : '未聽牌', 20, s.tenpai[seat] ? '#8fe0a8' : '#8a94a0');
      text(760, y + 47, signed(d), 27, d > 0 ? '#8fe0a8' : d < 0 ? '#ff8d7a' : '#8a94a0', 'right', true);
      text(1016, y + 48, num(s.after[seat]), 32, COLOR.gold, 'right', true);
    });
  } else {
    text(640, 120, '終局', 36, '#ffffff', 'center', true);
    s.placement.forEach((/** @type {any} */ p, /** @type {number} */ i) => {
      const y = 176 + i * 88;
      hud.push({ type: 'box', x: 230, y, w: 820, h: 74, fill: i ? 'rgba(255,255,255,0.05)' : 'rgba(255,215,106,0.16)', r: 12 });
      text(272, y + 50, String(p.rank), 38, i ? '#b9c6d2' : COLOR.gold, 'center', true);
      text(330, y + 46, f.names[p.seat], 26, '#ffffff', 'left', true);
      text(800, y + 48, num(p.points), 30, '#f3ead2', 'right', true);
      text(1016, y + 47, `${p.total > 0 ? '+' : ''}${p.total.toFixed(1)}`, 27, p.total > 0 ? '#8fe0a8' : '#ff8d7a', 'right', true);
    });
  }
  const { next } = HUD, label = s.type === 'final' ? '再來一場' : '確認';
  hud.push({ type: 'button', ...next, label, fill: '#c98a2b' });
  hits.length = 0;
  hits.push({ ...next, act: { type: 'next' } });
}

/** 誰付多少 @param {any} f @param {any} win */
const payText = (f, win) => win.payments.map((/** @type {any} */ p) => `${f.names[p.from]} −${num(p.amount)}`).join('　') + (win.liable !== null ? `　${f.names[win.liable]} 包牌` : '');

/** 這一點按到什麼；後面的在上面 @param {Hit[]} hits @param {number} x @param {number} y */
export function hitAt(hits, x, y) {
  for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if (x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h) return h.act; }
  return null;
}
