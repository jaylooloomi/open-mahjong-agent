#!/usr/bin/env node
// @ts-check
/**
 * 畫面辨識的樣板學習與準確率檢查。
 *
 *   node scripts/assist-train.js train [--samples output/assist/samples] [--out src/assist/templates.json]
 *   node scripts/assist-train.js eval  [--samples output/assist/samples] [--templates src/assist/templates.json] [--every 1]
 *
 * 樣本是沙盒自己的畫面：node scripts/serve.js --collect output/assist/samples 之後，在瀏覽器讓電腦自己打，
 * 每隔一段時間把畫布存成 PNG、把當下的牌局（observation）與每個元素的標準答案（getGroundTruth）存成同名 JSON
 * （見 docs/screen-assist.md）。train 照牌局資料算出每一格該是哪張牌，用標準答案確認那一格當下真的畫在那裡
 * （動畫中途的跳過），取樣平均成樣板；eval 只看像素辨識，再跟牌局資料比對。
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import * as G from '../src/assist/geometry.js';
import { decodePng, normalize } from '../src/assist/image.js';
import { DIGIT_GRID, EMPTY, GRID, HIDDEN, MARKS, Templates, counterGlyphs, recognize, sampleMark, sampleSlot } from '../src/assist/recognize.js';
import { LABELS, kindOf } from '../src/core/tiles.js';
import { createBot } from '../src/ai/taiwan/bots.js';
import { Advisor, describe } from '../src/assist/taiwan/advisor.js';
import { HEIGHT, READY_BADGE, WIDTH } from '../src/view/layout.js';

/** @typedef {import('../src/assist/geometry.js').Slot} Slot */

const args = process.argv.slice(2);
const command = args[0];
const opt = (/** @type {string} */ name, /** @type {string} */ fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const samplesDir = opt('--samples', 'output/assist/samples');
const templatesPath = opt('--templates', opt('--out', 'src/assist/templates.json'));

/** @param {string} name */
function loadSample(name) {
  const meta = JSON.parse(readFileSync(path.join(samplesDir, `${name}.json`), 'utf8'));
  const img = decodePng(readFileSync(path.join(samplesDir, `${name}.png`)), (b) => inflateSync(b));
  const map = { sx: img.width / WIDTH, sy: img.height / HEIGHT };
  return { meta, img, map };
}

const label = (/** @type {number|null} */ id) => (id == null ? null : LABELS[kindOf(id)]);

/**
 * 照牌局資料算出每一格該有的牌（只有 viewer = 0、畫面位置 = 座位時）。
 * @param {any} obs @param {any[]} gt
 * @returns {Array<{group:string, slot:Slot, label:string, area:string, seat:number, index:number}>}
 */
function expectedTiles(obs, gt) {
  /** @type {Array<{group:string, slot:Slot, label:string, area:string, seat:number, index:number}>} */
  const out = [];
  const seats = obs.seats;
  const me = seats[0];
  const pop = gt.find((g) => g.type === 'pop');
  // 你的副露
  me.melds.forEach((/** @type {any} */ m, /** @type {number} */ k) => {
    m.tiles.forEach((/** @type {number|null} */ id, /** @type {number} */ j) => {
      const down = id == null || (m.type === 'kong' && m.kong === 'concealed' && j < 3);
      out.push({ group: j === 3 ? 'kong0' : 'meld0', slot: G.bottomMeldSlot(k, j), label: down ? 'back' : /** @type {string} */ (label(id)), area: 'meld', seat: 0, index: k * 4 + j });
    });
  });
  // 你的暗手
  if (Array.isArray(me.hand)) {
    const capacity = 16 - 3 * me.melds.length;
    const main = [...me.hand];
    let extra = null;
    if (me.drawn != null) extra = me.drawn;
    else if (main.length > capacity) extra = main.pop();
    const slots = G.handSlots(me.melds.length, main.length);
    main.forEach((id, i) => out.push({ group: 'hand', slot: slots[i], label: /** @type {string} */ (label(id)), area: 'hand', seat: 0, index: i }));
    if (extra != null) out.push({ group: 'hand', slot: G.drawnSlot(), label: /** @type {string} */ (label(extra)), area: 'drawn', seat: 0, index: main.length });
  }
  // 花
  seats.forEach((/** @type {any} */ s, /** @type {number} */ p) => {
    const n = s.flowers.length;
    s.flowers.forEach((/** @type {number} */ id, /** @type {number} */ i) => {
      const slot = p === 0 ? G.bottomFlowerSlot(i, n) : G.opponentFlowerSlot(p, i, n);
      out.push({ group: `flower${p}`, slot, label: /** @type {string} */ (label(id)), area: 'flower', seat: p, index: i });
    });
  });
  // 別家副露
  for (const p of [1, 2, 3]) {
    seats[p].melds.forEach((/** @type {any} */ m, /** @type {number} */ k) => {
      m.tiles.forEach((/** @type {number|null} */ id, /** @type {number} */ j) => {
        const down = id == null || (m.type === 'kong' && m.kong === 'concealed' && j < 3);
        out.push({ group: p === 2 ? 'meld2' : `side${p}`, slot: G.opponentMeldSlot(p, k, j), label: down ? 'back' : /** @type {string} */ (label(id)), area: 'meld', seat: p, index: k * 4 + j });
      });
    });
  }
  // 牌河（被拿走的不畫；可吃碰而放大的那張也先不畫）
  seats.forEach((/** @type {any} */ s, /** @type {number} */ p) => {
    const shown = s.discards.filter((/** @type {any} */ d) => !d.claimed && !(pop && pop.seat === p && label(d.tile) === pop.label && d === s.discards[s.discards.length - 1]));
    const slots = G.riverSlots(p, shown.length, me.flowers.length);
    shown.forEach((/** @type {any} */ d, /** @type {number} */ i) => out.push({ group: 'river', slot: slots[i], label: /** @type {string} */ (label(d.tile)), area: 'river', seat: p, index: i }));
  });
  // 確定沒牌的格子（學「空格」長什麼樣）：每一排的下一格
  const blank = (/** @type {string} */ group, /** @type {Slot} */ slot, /** @type {string} */ area, /** @type {number} */ seat) => out.push({ group, slot, label: EMPTY, area, seat, index: -1 });
  if (Array.isArray(me.hand) && me.drawn == null && me.hand.length <= 16 - 3 * me.melds.length) blank('hand', G.drawnSlot(), 'drawn', 0);
  if (Array.isArray(me.hand)) {
    const capacity = 16 - 3 * me.melds.length;
    const n = Math.min(me.hand.length, capacity);
    if (n < capacity) blank('hand', G.handSlots(me.melds.length, n + 1)[0], 'hand', 0);
  }
  seats.forEach((/** @type {any} */ s, /** @type {number} */ p) => {
    const n = s.flowers.length;
    if (n < 5) blank(`flower${p}`, p === 0 ? G.bottomFlowerSlot(n, n + 1) : G.opponentFlowerSlot(p, n, n + 1), 'flower', p);
    const k = s.melds.length;
    if (k < 4) blank(p === 0 ? 'meld0' : p === 2 ? 'meld2' : `side${p}`, p === 0 ? G.bottomMeldSlot(k, 0) : G.opponentMeldSlot(p, k, 0), 'meld', p);
    const shown = s.discards.filter((/** @type {any} */ d) => !d.claimed).length;
    if (shown < 13) blank('river', G.riverSlots(p, shown + 1, me.flowers.length)[shown], 'river', p);
    if (!pop) blank('pop', G.popSlot(p), 'claim', p);
  });
  if (pop) {
    const claim = gt.find((g) => g.area === 'claim');
    if (claim) out.push({ group: 'pop', slot: G.popSlot(pop.index), label: pop.label, area: 'claim', seat: pop.seat, index: 0 });
  }
  return out;
}

/**
 * 那一格有沒有被別的東西蓋住（放大圈、吃碰大字、面板、拖著的牌…）：標準答案裡跟它重疊的非牌桌元素。
 * @param {Slot} slot @param {any[]} gt
 */
function covered(slot, gt) {
  const [x, y, w, h] = boundsOf(slot);
  return gt.some((g) => {
    if (['avatar', 'pin', 'wall', 'status', 'dealer', 'counter', 'signal', 'button'].includes(g.type) && g.area !== 'panel') return false;
    if (g.type === 'tile' && g.area !== 'claim' && g.area !== 'drag') return false;
    const [gx, gy, gw, gh] = g.bounds;
    return gx < x + w && x < gx + gw && gy < y + h && y < gy + gh;
  });
}

/** 一格的外框（邏輯座標） @param {Slot} s */
function boundsOf(s) {
  if (s.kind === 'rect') return [s.x, s.y, s.w, s.h];
  const P3 = [s.PX[0] + s.PY[0] - s.P0[0], s.PX[1] + s.PY[1] - s.P0[1]];
  const xs = [s.P0[0], s.PX[0], s.PY[0], P3[0]];
  const ys = [s.P0[1], s.PX[1], s.PY[1], P3[1]];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
}

/**
 * 那一格當下真的畫在算出來的位置（標準答案裡同一張牌的框跟算的差不到 3 px）。
 * @param {{slot:Slot, label:string, area:string, seat:number, index:number}} t @param {any[]} gt
 */
function confirmed(t, gt) {
  if (t.label === EMPTY) return !covered(t.slot, gt);
  const b = boundsOf(t.slot);
  return gt.some((g) => g.type === 'tile' && g.area === t.area && g.seat === t.seat && g.index === t.index && g.label === t.label
    && Math.abs(g.bounds[0] - b[0]) < 3 && Math.abs(g.bounds[1] - b[1]) < 3 && Math.abs(g.bounds[0] + g.bounds[2] - b[0] - b[2]) < 4);
}

/**
 * 每個固定標記在這張畫面的標準答案：框的中心附近有沒有對應的元素、上面寫什麼。
 * @param {any[]} gt @param {any} [obs] 圈風從牌局資料拿（狀態列文字沒有 gt）
 * @returns {Record<string, string>}
 */
export function markTruth(gt, obs) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [name, m] of Object.entries(MARKS)) {
    if (m.group === 'round' || m.group === 'streak') continue;
    const cx = m.rect.x + m.rect.w / 2;
    const cy = m.rect.y + m.rect.h / 2;
    const types = m.group === 'badge' ? ['badge'] : m.group === 'dealer' ? ['dealer'] : m.group === 'counter' ? ['counter'] : ['button'];
    const hit = gt.find((g) => types.includes(g.type) && (m.group !== 'button' || g.area === 'actionBar') && (m.group !== 'cancel' || g.label === '取消')
      && (m.group !== 'dealer' || g.area === 'table')
      && Math.abs(g.bounds[0] + g.bounds[2] / 2 - cx) < 12 && Math.abs(g.bounds[1] + g.bounds[3] / 2 - cy) < 12);
    out[name] = !hit ? EMPTY : m.group === 'button' ? `${hit.label}${hit.enabled === false ? '-' : ''}` : hit.label;
  }
  for (let p = 0; p < 4; p++) out[`badge${p}`] = gt.some((g) => g.area === 'readyBadge' && g.seat != null && seatPos(g, gt) === p) ? '聽' : EMPTY;
  out.counter = gt.find((g) => g.type === 'counter')?.label ?? EMPTY;
  // 狀態列有畫（看得到幣／分／戰）才有圈風字
  const bar = gt.some((g) => g.type === 'status' && g.area === 'statusBar');
  out['round.wind'] = bar && obs?.match ? '東南西北'[obs.match.roundWind] ?? EMPTY : EMPTY;
  // 連莊字：只在桌上的莊家方塊有畫、而且連莊數 > 0 時才有（位置 = 莊家座位，畫面視角是座位 0）
  for (let p = 0; p < 4; p++) {
    const shown = out[`dealer${p}`] !== EMPTY && obs?.match?.dealer === p && (obs.match.dealerStreak ?? 0) > 0;
    out[`streak${p}`] = shown ? String(obs.match.dealerStreak) : EMPTY;
  }
  return out;
}

/** 標準答案裡圓章的位置（依圓心最近的 READY_BADGE.spots） @param {any} g @param {any[]} _gt */
function seatPos(g, _gt) {
  const cx = g.bounds[0] + g.bounds[2] / 2;
  const cy = g.bounds[1] + g.bounds[3] / 2;
  let best = 0;
  READY_BADGE.spots.forEach((s, p) => {
    if (Math.hypot(s.cx - cx, s.cy - cy) < Math.hypot(READY_BADGE.spots[best].cx - cx, READY_BADGE.spots[best].cy - cy)) best = p;
  });
  return best;
}

/** 只用這些前綴的樣本（--only c2,c3；train／eval／replay 都適用，用來分開訓練集與測試集） */
const only = opt('--only', '').split(',').filter(Boolean);

function names() {
  return readdirSync(samplesDir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
    .filter((n) => !only.length || only.some((p) => n.startsWith(p.includes("_") ? p : `${p}_`))).sort();
}

function train() {
  /** @type {Record<string, Map<string, Float32Array[]>>} */
  const acc = {};
  let used = 0;
  let skipped = 0;
  /** @type {Record<string, {w:number, h:number}>} */
  const sizes = {};
  for (const name of names()) {
    const { meta, img, map } = loadSample(name);
    if (meta.obs.viewer !== 0) continue;
    for (const t of expectedTiles(meta.obs, meta.gt)) {
      if (!confirmed(t, meta.gt)) {
        skipped++;
        continue;
      }
      const v = sampleSlot(img, t.slot, map);
      const g = (acc[t.group] ??= new Map());
      if (!g.has(t.label)) g.set(t.label, []);
      /** @type {Float32Array[]} */ (g.get(t.label)).push(v);
      used++;
    }
    // 剩餘張數：切出來的字數跟答案一樣才學
    const counter = meta.gt.find((/** @type {any} */ g) => g.type === 'counter');
    if (counter) {
      const glyphs = counterGlyphs(img, map);
      if (glyphs.length === counter.label.length) {
        const g = (acc.digit ??= new Map());
        glyphs.forEach((v, k) => {
          const d = counter.label[k];
          if (!g.has(d)) g.set(d, []);
          /** @type {Float32Array[]} */ (g.get(d)).push(v);
        });
        sizes.digit = { w: DIGIT_GRID.w, h: DIGIT_GRID.h };
      }
    }
    // 固定標記：被面板或放大圈蓋住的不學
    const truth = markTruth(meta.gt, meta.obs);
    for (const [name, m] of Object.entries(MARKS)) {
      const slot = /** @type {Slot} */ ({ kind: 'rect', ...m.rect, edge: 0 });
      if (covered(slot, meta.gt.filter((/** @type {any} */ g) => g.type !== 'button' && g.type !== 'badge' && g.type !== 'counter'))) continue;
      const v = sampleMark(img, m, map);
      const g = (acc[m.group] ??= new Map());
      if (!g.has(truth[name])) g.set(truth[name], []);
      /** @type {Float32Array[]} */ (g.get(truth[name])).push(v);
      sizes[m.group] = { w: m.w, h: m.h };
    }
  }
  /** @type {Record<string, {labels:string[], vecs:Float32Array[], w?:number, h?:number}>} */
  const groups = {};
  const report = [];
  for (const [group, byLabel] of Object.entries(acc)) {
    const n = sizes[group] ? sizes[group].w * sizes[group].h * 3 : GRID.w * GRID.h * 3;
    const labels = [...byLabel.keys()].sort((a, b) => LABELS.indexOf(a) - LABELS.indexOf(b));
    // 兩輪：先平均，再丟掉跟平均差太多的（遮住、動畫），重新平均
    const vecs = labels.map((l) => {
      const list = /** @type {Float32Array[]} */ (byLabel.get(l));
      let mean = average(list, n);
      const kept = list.filter((v) => dotN(v, mean) > 0.8);
      if (kept.length) mean = average(kept, n);
      return mean;
    });
    groups[group] = { labels, vecs, ...(sizes[group] ?? {}) };
    report.push(`${group}: ${labels.length} 種牌、${labels.reduce((s, l) => s + /** @type {Float32Array[]} */ (byLabel.get(l)).length, 0)} 個樣本`);
  }
  writeFileSync(templatesPath, `${JSON.stringify(new Templates(groups).toJSON())}\n`);
  console.log(`用了 ${used} 格、跳過 ${skipped} 格（動畫中或位置不符）`);
  for (const line of report) console.log(`  ${line}`);
  console.log(`樣板寫到 ${templatesPath}`);
}

/** @param {Float32Array[]} list @param {number} n */
function average(list, n) {
  const m = new Float32Array(n);
  for (const v of list) for (let i = 0; i < n; i++) m[i] += v[i];
  return normalize(m);
}

/** @param {Float32Array} a @param {Float32Array} b */
function dotN(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function evaluate() {
  const T = Templates.fromJSON(JSON.parse(readFileSync(templatesPath, 'utf8')));
  const every = Number(opt('--every', '1'));
  const show = opt('--show', '');
  /** @type {Record<string, {ok:number, total:number}>} */
  const stats = {};
  const bump = (/** @type {string} */ k, /** @type {boolean} */ ok) => {
    const s = (stats[k] ??= { ok: 0, total: 0 });
    s.total++;
    if (ok) s.ok++;
  };
  /** @type {string[]} */
  const misses = [];
  let frames = 0;
  let ms = 0;
  names().forEach((name, i) => {
    if (i % every !== 0) return;
    const { meta, img, map } = loadSample(name);
    if (meta.obs.viewer !== 0) return;
    // 只比對靜止的畫面：所有該有的牌都在算出來的位置
    const want = expectedTiles(meta.obs, meta.gt).filter((t) => t.label !== EMPTY);
    if (!want.every((t) => confirmed(t, meta.gt))) return;
    frames++;
    const t0 = performance.now();
    const got = recognize(img, map, T);
    ms += performance.now() - t0;
    const pick = (/** @type {string} */ area, /** @type {number} */ seat) => want.filter((t) => t.area === area && t.seat === seat).map((t) => t.label);
    const same = (/** @type {string[]} */ a, /** @type {string[]} */ b) => a.length === b.length && a.every((x, k) => x === b[k] || x === HIDDEN);
    const check = (/** @type {string} */ field, /** @type {string[]} */ a, /** @type {string[]} */ b) => {
      const ok = same(a, b);
      bump(field, ok);
      if (!ok && misses.length < 30 && (!show || field.startsWith(show))) misses.push(`${name} ${field}：認成 ${a.join(' ')}｜應為 ${b.join(' ')}`);
    };
    const truth = markTruth(meta.gt, meta.obs);
    for (const [k, v] of Object.entries(truth)) {
      // 你的圓章在動作列出現時看不到
      if (k === 'badge0' && got.marks.cancel !== EMPTY) continue;
      const group = MARKS[k]?.group ?? k.replace(/\d$/, '');
      bump(`標記:${group}`, got.marks[k] === v);
      if (got.marks[k] !== v && misses.length < 30 && (!show || k.startsWith(show))) misses.push(`${name} ${k}：認成 ${got.marks[k]}｜應為 ${v}`);
    }
    check('手牌', [...got.hand, ...(got.drawn ? [got.drawn] : [])], [...pick('hand', 0), ...pick('drawn', 0)]);
    for (let p = 0; p < 4; p++) {
      check(`牌河${p}`, got.rivers[p], pick('river', p));
      check(`花${p}`, got.flowers[p], pick('flower', p));
      check(`副露${p}`, got.melds[p].flat(), pick('meld', p));
    }
  });
  console.log(`比對 ${frames} 張靜止畫面，每張辨識平均 ${(ms / Math.max(1, frames)).toFixed(1)} ms`);
  for (const [k, s] of Object.entries(stats)) console.log(`  ${k}：${s.ok}/${s.total}（${((100 * s.ok) / s.total).toFixed(1)}%）`);
  if (misses.length) {
    console.log('認錯的例子：');
    for (const m of misses) console.log(`  ${m}`);
  }
}

/**
 * 從頭到尾照順序看樣本，每張等你決定的畫面（tag = prompt）比較：看畫面給的建議 vs 直接拿牌局資料的同一隻電腦。
 */
function replay() {
  const T = Templates.fromJSON(JSON.parse(readFileSync(templatesPath, 'utf8')));
  const prefix = opt('--prefix', '');
  const advisor = new Advisor(T);
  let total = 0;
  let same = 0;
  let none = 0;
  /** @type {string[]} */
  const diffs = [];
  for (const name of names()) {
    if (prefix && !name.startsWith(prefix)) continue;
    const { meta, img, map } = loadSample(name);
    advisor.look(img, map);
    const { advice } = advisor.look(img, map);
    if (meta.tag !== 'prompt' || !meta.obs.request) continue;
    total++;
    const truth = createBot('standard').decide(meta.obs, meta.obs.request);
    if (!advice) {
      none++;
      if (diffs.length < 25) diffs.push(`${name}：沒有建議｜應為 ${describe(truth, meta.obs.request)}`);
      continue;
    }
    const key = (/** @type {any} */ a) => (a.type === 'discard' ? `d${kindOf(a.tile)}${a.ready ? 'r' : ''}` : a.type === 'chow' ? `c${a.base}` : a.type);
    if (key(advice.action) === key(truth)) same++;
    else if (diffs.length < 25) diffs.push(`${name}：建議 ${advice.text}｜直接接後端 ${describe(truth, meta.obs.request)}`);
  }
  console.log(`等你決定的畫面 ${total} 張：建議一致 ${same}（${((100 * same) / Math.max(1, total)).toFixed(1)}%）、沒給建議 ${none}`);
  for (const d of diffs) console.log(`  ${d}`);
}

if (command === 'train') train();
else if (command === 'eval') evaluate();
else if (command === 'replay') replay();
else {
  console.log('用法：node scripts/assist-train.js train|eval|replay [--samples 資料夾] [--templates 檔案]');
  process.exitCode = 1;
}
