// @ts-check
/**
 * 上家（左）、下家（右）的副露：沿著牌牆斜斜排，牌橫躺。用斜的取樣框對齊牌面，再跟手牌樣板比。
 * 不寫死起點：沿斜線找到任何一張當種子，再往上、往下一張一張走。被標記（箭頭、數字圈）蓋住的最多跳過兩格（記 '?'），
 * 分組時用同組其他牌補回來。只在紙色的位置比樣板，跟桌面顏色無關。
 */
import { backFace } from '../../../src/vision/back.js';
import { colorDistance, paperLike, rgb } from '../../../src/vision/color.js';
import { packCoarse, tileVectorAffine } from '../../../src/vision/tiles.js';
import { LABELS } from '../../../src/core/tiles.js';
import { layout } from '../layout.js';
import { noMelds } from './bare.js';
import { kindOf, legalGroup, sortTiles } from './groups.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {import('../../../src/vision/color.js').RGB} RGB */
/** @typedef {import('../../../src/vision/tiles.js').TileTemplates} TileTemplates */
/** @typedef {typeof layout.sideMelds.left} Side */
/** @typedef {[string, number][]} Alt  每種牌的最高分，由高到低 */
/** @typedef {{label:string, score:number, x:number, y:number, alt:Alt, back?:boolean, gap?:boolean}} Tile  back：牌背；gap：被蓋住 */

/** @type {WeakMap<TileTemplates, ReturnType<typeof packCoarse>>} */
const PACKED = new WeakMap();

/** 位置 (x, y) 的取樣框：左上角 o、往牌面右邊 U、往牌面下面 V（越下面透視越大） @param {Side} S @param {number} x @param {number} y */
function frame(S, x, y) {
  const B = S.box, u = B.u + B.du * (y - B.at), v = B.v + B.dv * (y - B.at), n = Math.hypot(B.skew, 1);
  if (!S.flip) return { o: [x + v, y], U: [(B.skew / n) * u, (1 / n) * u], V: [-v, 0] };
  const U = [(-B.skew / n) * u, (-1 / n) * u];
  return { o: [x - U[0], y - U[1]], U, V: [v, 0] };
}

/** 取樣框裡是不是大多是紙色：不是就不用比樣板 @param {Image} im @param {ReturnType<typeof frame>} f */
function papery(im, { o, U, V }) {
  let p = 0, n = 0;
  for (const a of [0.2, 0.5, 0.8]) for (const c of [0.15, 0.4, 0.65, 0.9]) {
    const [r, g, b] = rgb(im, Math.round(o[0] + a * U[0] + c * V[0]), Math.round(o[1] + a * U[1] + c * V[1]));
    n++;
    if (paperLike(r, g, b, 60)) p++;
  }
  return p / n >= 0.4;
}

/** 沿牌牆走一遍，回由上到下的每一張 @param {TileTemplates} T @param {Image} im @param {Side} S @returns {Tile[]} */
function walk(T, im, S) {
  let match = PACKED.get(T);
  if (!match) PACKED.set(T, (match = packCoarse(T)));
  const look = (/** @type {number} */ x, /** @type {number} */ y) => {
    const f = frame(S, x, y);
    return papery(im, f) ? { .../** @type {NonNullable<typeof match>} */ (match)(tileVectorAffine(im, f.o, f.U, f.V)), x, y } : null;
  };
  const backAt = (/** @type {number} */ x, /** @type {number} */ y) => { const { o, U, V } = frame(S, x, y); return backFace(im, (a, c) => [o[0] + a * U[0] + c * V[0], o[1] + a * U[1] + c * V[1]]); };
  const lineX = (/** @type {number} */ y) => S.line.x + S.line.slope * (y - S.line.y);
  const pitch = (/** @type {number} */ y) => S.step.base + S.step.per * (y - S.step.at);
  const inside = (/** @type {number} */ y) => y >= S.y[0] - 30 && y <= S.y[1] + 20;

  const best = (/** @type {number[][]} */ cands) => { /** @type {Tile|null} */ let b = null; for (const [x, y] of cands) { const r = look(x, y); if (r && (!b || r.score > b.score)) b = r; } return b; };
  // 附近再比一次取最高分；同時把附近每種牌的最高分收進 alt（一組不合法時拿來換）
  const refine = (/** @type {Tile} */ b, rx = 1, ry = 1) => {
    /** @type {Map<string, number>} */
    const alt = new Map();
    const add = (/** @type {Tile} */ r) => { for (const [l, s] of r.alt) if (!((alt.get(l) ?? -9) >= s)) alt.set(l, s); };
    add(b);
    let top = b;
    for (let dy = -ry; dy <= ry; dy++) for (let dx = -rx; dx <= rx; dx++) {
      if (!dx && !dy) continue;
      const r = look(b.x + dx, b.y + dy);
      if (!r) continue;
      add(r);
      if (r.score > top.score) top = r;
    }
    return { ...top, alt: [...alt].sort((a, c) => c[1] - a[1]) };
  };

  // 種子：沿斜線由上往下粗掃，第一個夠像的就停（往上那段之後會再走回去）
  /** @type {Tile|null} */
  let seed = null;
  for (let y = S.y[0]; y <= S.y[1] && !seed; y += 2) {
    const x0 = Math.round(lineX(y)), c = [];
    for (let x = x0 - 18; x <= x0 + 18; x += 3) c.push([x, y]);
    const b = best(c);
    if (b && b.score > 0.68) { const r = refine(refine(b, 2, 2)); if (r.score > 0.78) seed = r; }
  }
  if (!seed) return [];

  /** 從某一張往 dir 方向 d0～d1 的候選位置 @param {{x:number, y:number}} from @param {number} dir @param {number} d0 @param {number} d1 */
  const ahead = (from, dir, d0, d1) => { const c = []; for (let dy = d0; dy <= d1; dy += 2) for (let j = -4; j <= 4; j += 2) c.push([Math.round(from.x + dir * S.sx * (S.slope * dy + j)), from.y + dir * dy]); return c; };
  const step = (/** @type {{x:number, y:number}} */ from, /** @type {number} */ dir, /** @type {number} */ d0, /** @type {number} */ d1) => { const b = best(ahead(from, dir, d0, d1)); return b && refine(b, 1, 2); };
  // 下一張：同組近一點、換組多一點空隙
  const near = (/** @type {{x:number, y:number}} */ from) => { const e = pitch(from.y); return /** @type {const} */ ([Math.round(0.8 * e), Math.round(e + 8)]); };
  const good = (/** @type {Tile|null} */ t, /** @type {number} */ min) => (t && t.score >= min && inside(t.y) ? t : null);
  // 牌背：候選位置裡是牌背的那些取中心
  const backStep = (/** @type {{x:number, y:number}} */ from, /** @type {number} */ dir) => {
    let n = 0, sx = 0, sy = 0;
    /** @type {RGB|null} */
    let C = null;
    for (const [x, y] of ahead(from, dir, ...near(from))) { const c = backAt(x, y); if (c && (!C || colorDistance(c, C) < 40)) { C ??= c; n++; sx += x; sy += y; } }
    return n ? { x: sx / n, y: Math.round(sy / n), C } : null;
  };

  const go = (/** @type {number} */ dir) => {
    /** @type {Tile[]} */
    const out = [];
    let cur = /** @type {Tile} */ (seed);
    while (out.length < 22) {
      const next = good(step(cur, dir, ...near(cur)), 0.6);
      if (next) { out.push(next); cur = next; continue; }
      // 牌背（暗槓）：同色 2～4 張（5 張以上是一長條，不算）。後面接得到正面的牌才收；
      // 在靠手牌那一頭（後面沒牌）不收，免得把立著的手牌當成暗槓
      const run = [];
      /** @type {{x:number, y:number}} */
      let at = cur;
      while (run.length < 5) { const b = backStep(at, dir); if (!b || !inside(b.y) || (run.length && colorDistance(b.C, run[0].C) > 40)) break; run.push(b); at = b; }
      if (run.length >= 2 && run.length <= 4) {
        const after = good(step(at, dir, ...near(at)), 0.6);
        if (after || dir !== S.handSide) {
          for (const b of run) out.push({ label: 'back', score: 1, x: b.x, y: b.y, alt: [], back: true });
          if (!after) break;
          out.push(after);
          cur = after;
          continue;
        }
      }
      // 這一格（或兩格）被蓋住：往前多跳找，很像的才接受，中間補 '?'
      const e = pitch(cur.y), far = good(step(cur, dir, Math.round(1.8 * e), Math.round(4.2 * e)), 0.8);
      if (!far) break;
      const m = Math.max(1, Math.min(2, Math.round(Math.abs(far.y - cur.y) / e) - 1));
      for (let j = 1; j <= m; j++) out.push({ label: '?', score: 0, x: cur.x + ((far.x - cur.x) * j) / (m + 1), y: cur.y + ((far.y - cur.y) * j) / (m + 1), alt: [], gap: true });
      out.push(far);
      cur = far;
    }
    return out;
  };
  return trim([...go(-1).reverse(), seed, ...go(1)]);
}

/** 頭尾的 '?' 拿掉 @param {Tile[]} tiles */
function trim(tiles) {
  let a = 0, b = tiles.length;
  while (a < b && tiles[a].gap) a++;
  while (b > a && tiles[b - 1].gap) b--;
  return tiles.slice(a, b);
}

/** '?' 補回：兩張已知一樣 → 刻；同花色差 1～2 → 順（缺在最上面往小補，否則往大補；9 不能再大） @param {string[]} g @returns {string[]|null} */
function fill(g) {
  const known = g.filter((x) => x !== '?');
  if (known.length === g.length) return g;
  if (g.length !== 3 || known.length !== 2) return null;
  const [a, b] = known.map(kindOf).sort((x, y) => x - y);
  if (a === b) return [known[0], known[0], known[0]];
  if (a >= 27 || Math.floor(a / 9) !== Math.floor(b / 9) || b - a > 2) return null;
  const r = a % 9;
  let miss = b - a === 2 ? a + 1 : g[0] === '?' ? a - 1 : b + 1;
  if (b - a === 1 && miss === a - 1 && r === 0) miss = b + 1;
  if (b - a === 1 && miss === b + 1 && b % 9 === 8) miss = a - 1;
  return [...known, LABELS[miss]];
}

/**
 * 一組讀出來不合法（例如七、九萬斜放很像）：每張牌拿分數接近的第二、三名來換，挑合法而且總分最高的組合。
 * @param {Tile[]} p @returns {string[]|null}
 */
function solve(p) {
  const opts = p.map((t) => (t.gap ? /** @type {Alt} */ ([['?', 0]]) : (t.alt.length ? t.alt : /** @type {Alt} */ ([[t.label, t.score]])).filter(([, s], i) => i === 0 || s >= t.score - 0.12).slice(0, 3)));
  /** @type {{g:string[], sum:number}|null} */
  let best = null;
  const pick = (/** @type {number} */ i, /** @type {string[]} */ cur, /** @type {number} */ sum) => {
    if (i === opts.length) { const g = fill(cur); if (g && legalGroup(g) && (!best || sum > best.sum + 1e-9)) best = { g, sum }; return; }
    for (const [l, s] of opts[i]) pick(i + 1, [...cur, l], sum + s);
  };
  pick(0, [], 0);
  const found = /** @type {{g:string[]}|null} */ (/** @type {unknown} */ (best));
  return found && sortTiles([...found.g]);
}

/** 組跟組之間比組內間距大 2.5 像素以上；'?'（間距量不到）所在的段落照 3 張切 @param {Tile[]} tiles @returns {string[][]} */
function split(tiles) {
  if (!tiles.length) return [];
  /** @type {Tile[][]} */
  const segs = [[tiles[0]]];
  /** @type {number|null} */
  let prev = null;
  for (let i = 1; i < tiles.length; i++) {
    const a = tiles[i - 1], b = tiles[i], d = Math.abs(b.y - a.y), known = !a.gap && !b.gap;
    if (known && prev != null && d - prev >= 2.5) { segs.push([b]); prev = null; continue; }
    if (known) prev = d;
    segs[segs.length - 1].push(b);
  }
  /** @type {string[][]} */
  const out = [];
  for (const s of segs) {
    // 最後一組只看到兩張一樣、又很像（第三張被畫面邊緣或頭像蓋住）→ 當作碰
    if (s === segs[segs.length - 1] && s.length === 2 && s[0].label === s[1].label && s.every((t) => t.score >= 0.8)) { out.push([s[0].label, s[0].label, s[0].label]); continue; }
    const parts = s.length > 4 && s.length % 3 === 0 ? Array.from({ length: s.length / 3 }, (_, i) => s.slice(3 * i, 3 * i + 3)) : [s];
    for (const p of parts) {
      let g = solve(p);
      // 頭尾多抓到一張不太像的（旁邊的牌河、特效）：去掉再試
      if (!g && p.length === 4 && !p[3].gap && p[3].score < 0.75) g = solve(p.slice(0, 3));
      if (!g && p.length === 4 && !p[0].gap && p[0].score < 0.75) g = solve(p.slice(1));
      if (g) out.push(g);
    }
  }
  return out;
}

/** 這段正面剛好是完整的幾組，沒有多出來的牌 @param {Tile[]} run */
const complete = (run) => { const n = run.filter((t) => !t.gap).length; return n >= 3 && n === run.length && split(run).flat().length === n; };

/**
 * 分組。牌背那段 2～4 張，加上旁邊的正面湊滿 4 張成一組（3 背＋1 面：取靠得近的那張；2 背：兩邊要一樣）；湊不成的牌背丟掉。
 * 別家的暗槓是三張牌背、第四張疊在中間，看不到正面：旁邊的正面已經是完整的一組（例如碰），就不能借，四張都當牌背。
 * @param {Tile[]} tiles @returns {string[][]}
 */
function group(tiles) {
  /** @type {string[][]} */
  const out = [];
  /** @type {Tile[]} */
  let cur = [];
  const flush = () => { out.push(...split(trim(cur))); cur = []; };
  const dist = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(tiles[a].y - tiles[b].y);
  for (let i = 0; i < tiles.length; ) {
    if (!tiles[i].back) { cur.push(tiles[i++]); continue; }
    let j = i;
    while (j < tiles.length && tiles[j].back) j++;
    const n = j - i, prev = cur.length && !tiles[i - 1].gap ? i - 1 : null, next = j < tiles.length && !tiles[j].gap ? j : null;
    /** @type {number[]} */
    let faces = [];
    if (n === 3) faces = prev != null && next != null ? [dist(next, j - 1) < dist(prev, i) ? next : prev] : prev != null ? [prev] : next != null ? [next] : [];
    else if (n === 2 && prev != null && next != null && tiles[prev].label === tiles[next].label) faces = [prev, next];
    let end = j;
    while (end < tiles.length && !tiles[end].back) end++;
    const hidden = n === 3 && faces.length > 0 && complete(faces[0] === prev ? cur : tiles.slice(j, end));
    if (hidden) faces = [];
    const whole = hidden || n + faces.length === 4;
    if (whole && prev != null && faces.includes(prev)) cur.pop();
    flush();
    if (whole) out.push([...faces.map((x) => tiles[x].label), ...Array(4 - faces.length).fill('back')]);
    i = j + (whole && next != null && faces.includes(next) ? 1 : 0);
  }
  flush();
  return out;
}

/** 一組都沒認出來、又看不到那裡是空的，回 null（讀不到） @param {TileTemplates} T @param {Image} im @param {'left'|'right'} side @returns {{tiles:string[], score:number}[]|null} */
export function readSideMelds(T, im, side) {
  const tiles = walk(T, im, layout.sideMelds[side]);
  const score = Math.min(1, ...tiles.filter((t) => !t.gap && !t.back).map((t) => t.score));
  const groups = group(tiles);
  return groups.length || noMelds(im, layout.noMelds[side === 'left' ? 3 : 1]) ? groups.map((g) => ({ tiles: g, score })) : null;
}
