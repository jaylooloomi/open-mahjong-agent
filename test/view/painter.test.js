// @ts-check
/**
 * Node 沒有 canvas：用記錄呼叫的假 2D context 跑過每個局面與每種牌面，
 * 確認繪製程式不會丟錯，且照場景指令畫（例如動畫中隱藏的牌真的沒畫）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paintScene, TABLE_OUTLINE } from '../../src/view/canvas-painter.js';
import { TilePainter, paintFace } from '../../src/view/tile-painter.js';
import { buildScene } from '../../src/view/scene.js';
import { FIXTURE_NAMES, buildFixture } from '../../src/view/fixtures.js';
import { NAMES } from '../../src/core/tiles.js';
import * as L from '../../src/view/layout.js';

/** 假的 CanvasRenderingContext2D：方法呼叫都記下來，屬性照存。 */
function mockContext() {
  /** @type {Array<[string, ...unknown[]]>} */
  const calls = [];
  /** @type {Record<string|symbol, unknown>} */
  const state = { calls };
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (prop === 'measureText') return (/** @type {string} */ s) => ({ width: String(s).length * 8 });
      return (/** @type {unknown[]} */ ...args) => {
        calls.push([prop, ...args]);
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
  return /** @type {any} */ (ctx);
}

function mockTilePainter() {
  const faces = mockContext();
  const painter = new TilePainter({ createCanvas: () => /** @type {any} */ ({ getContext: () => faces }) });
  return { painter, faces };
}

test('每個局面都能畫完，不丟錯', () => {
  for (const name of FIXTURE_NAMES) {
    const ctx = mockContext();
    const { painter } = mockTilePainter();
    painter.setPixelScale(1.5);
    const scene = buildScene(buildFixture(name));
    assert.doesNotThrow(() => paintScene(ctx, scene, { tilePainter: painter, pixelScale: 1.5 }), name);
    assert.ok(ctx.calls.length > 100, name);
  }
});

test('每種牌面、每種擺法都能畫', () => {
  const { painter } = mockTilePainter();
  const ctx = mockContext();
  for (let kind = 0; kind < 42; kind++) {
    for (const style of ['stand', 'flat', 'back']) {
      for (const extra of [{}, { outline: 'selected', dim: true }, { rotation: Math.PI / 2 }, { outline: 'latest' }, { outline: 'win' }]) {
        assert.doesNotThrow(() => painter.draw(ctx, { x: 10, y: 20, w: 35, h: 50, kind, style, edge: 8, ...extra }), `${kind} ${style}`);
      }
    }
  }
  assert.doesNotThrow(() => painter.draw(ctx, { x: 0, y: 0, w: 24, h: 42, kind: null, style: 'back', edge: 5 }));
});

test('左右牌架看不到的牌照多邊形畫（牌頂＋牌背＋近端面＋接縫），被切掉的部分不畫', () => {
  const { painter } = mockTilePainter();
  for (const position of [L.POSITION.LEFT, L.POSITION.RIGHT]) {
    for (const u of [-1.6, 0, 8, 15, 16.6]) {
      const s = L.sideSlat(position, u, { end: u === 15 });
      assert.equal(s.end.length > 0, u === 15, `${position} ${u}：近端那一面只在要的時候算`);
      const ctx = mockContext();
      const item = {
        type: 'tile', ...s.bounds, kind: null, style: 'slat', edge: 0, dim: u === 8, farSeam: s.farSeam, innerEdge: s.innerEdge,
        parts: [
          { tone: 'top', points: s.top, along: s.topAlong, axis: s.topAxis },
          { tone: 'back', points: s.back, along: s.backAlong, axis: s.backAxis },
          { tone: 'end', points: s.end },
        ],
      };
      assert.doesNotThrow(() => painter.draw(ctx, item), `${position} ${u}`);
      const fills = ctx.calls.filter((c) => c[0] === 'fill').length;
      const parts = [s.top, s.back, s.end].filter((p) => p.length >= 3).length;
      assert.equal(fills, parts * (u === 8 ? 3 : 2), `${position} ${u}：每塊兩層（變暗再加一層）`);
      // 不畫圓角矩形的牌身
      assert.ok(!ctx.calls.some((c) => c[0] === 'arcTo'), `${position} ${u}`);
    }
  }
});

test('左右牌架：參考畫面的 16 張暗手佔滿量到的斜帶，牌頂與牌背上下相接、相鄰兩片共用接縫', () => {
  for (const position of [L.POSITION.LEFT, L.POSITION.RIGHT]) {
    const left = position === L.POSITION.LEFT;
    assert.equal(L.sideSeamX(position, 0), left ? 311.5 : 847.5);
    assert.ok(Math.abs(L.sideSeamX(position, 16) - (left ? 143 : 1017)) < 1.5);
    for (let u = 0; u < 16; u++) {
      const a = L.sideSlat(position, u);
      const b = L.sideSlat(position, u + 1);
      assert.equal(a.seams[1], b.seams[0], `${position} ${u}：接縫共用`);
      assert.ok(b.cy > a.cy, `${position} ${u}：越近越下面`);
      assert.ok(b.scale > a.scale, `${position} ${u}：越近越大`);
      for (const p of [...a.top, ...a.back]) assert.ok(p[1] >= (left ? 203 : 216.5) - 1e-9, `${position} ${u}：切在遠端`);
    }
  }
  // 右家另放那張（剛摸的）在遠端，畫到桌面上緣
  const extra = L.sideSlat(L.POSITION.RIGHT, -1.6, { clipY: L.SIDE_RACK.right.extraClipY });
  assert.ok(extra.back.length >= 3 && Math.min(...extra.back.map((p) => p[1])) >= 203);
});

test('牌面圖案：萬子是數字＋紅色萬，字牌與花牌寫上名稱', () => {
  /** @param {number} kind */
  const texts = (kind) => {
    const ctx = mockContext();
    paintFace(ctx, kind, 50, 70);
    return ctx.calls.filter((c) => c[0] === 'fillText').map((c) => c[1]);
  };
  assert.deepEqual(texts(3), ['四', '萬']);
  assert.deepEqual(texts(27), ['東']);
  assert.deepEqual(texts(31), ['中']);
  assert.deepEqual(texts(32), ['發']);
  assert.deepEqual(texts(33), []);
  assert.deepEqual(texts(34), ['春', '1']);
  assert.deepEqual(texts(41), ['竹', '4']);
  for (let kind = 9; kind < 27; kind++) assert.deepEqual(texts(kind), [], NAMES[kind]);
});

test('放大圈裡的字牌照影片量的字框（第三局四個方位的放大圈）：比手牌字框放大來得扁，北往下置中；東跟手牌一樣', () => {
  /** 字框（圖案框 72×97.76 裡的中心與寬高，假 context 的字外框是 90×86）。 @param {number} kind @param {'tile'|'pop'} layout */
  const box = (kind, layout) => {
    const ctx = mockContext();
    paintFace(ctx, kind, 72, 97.76, layout);
    const at = /** @type {[string, number, number]} */ (ctx.calls.find((c) => c[0] === 'translate'));
    const s = /** @type {[string, number, number]} */ (ctx.calls.find((c) => c[0] === 'scale'));
    const weight = Number(ctx.lineWidth);
    return { cx: at[1], cy: at[2], w: s[1] * (90 + weight), h: s[2] * (86 + weight) };
  };
  // 影片墨框（寬、高）；字框是墨框外緣，閾值量墨框會少 0–3 px
  /** @type {Record<string, [number, number]>} */
  const ink = { 南: [53, 54], 西: [55, 48], 北: [51.5, 52], 中: [54, 59.3], 發: [62, 57.3] };
  for (const [name, [w, h]] of Object.entries(ink)) {
    const kind = NAMES.indexOf(name);
    const pop = box(kind, 'pop');
    assert.ok(pop.w - w >= 0 && pop.w - w < 3, `${name} 寬 ${pop.w.toFixed(1)}，影片墨框 ${w}`);
    assert.ok(pop.h - h > -0.5 && pop.h - h < 1.5, `${name} 高 ${pop.h.toFixed(1)}，影片墨框 ${h}`);
    // 牌面中線：牌面 104 高、圖案框從 3.12 開始，影片的字都置中在牌面 y 50.5 附近（量墨框時下緣細筆畫會少 0–1 px；
    // 西另外放低 1.5 px 讓中間那一橫對上）
    const cy = pop.cy + 3.12 - (name === '西' ? 1.5 : 0);
    assert.ok(cy > 50.3 && cy < 51.6, `${name} 中心 y ${cy.toFixed(2)}`);
  }
  // 北、南、中照手牌字框放大會高出 6–10 px
  for (const name of ['北', '南', '中']) {
    const kind = NAMES.indexOf(name);
    assert.ok(box(kind, 'tile').h - box(kind, 'pop').h > 5.5, name);
  }
  assert.ok(box(NAMES.indexOf('北'), 'pop').cy - box(NAMES.indexOf('北'), 'tile').cy > 1.2, '北往下');
  assert.deepEqual(box(NAMES.indexOf('東'), 'pop'), box(NAMES.indexOf('東'), 'tile'));
});

test('七條（量自影片放大圈 55.0、58.3）：竹節細、每根三環，中間一行紅一根接兩根黑，兩側各兩根綠', () => {
  const ctx = mockContext();
  // 放大圈的圖案框 72×97.76（牌面 80×104 去掉邊）
  paintFace(ctx, 24, 72, 97.76, 'pop');
  const rings = ctx.calls.filter((c) => c[0] === 'arc');
  assert.equal(rings.length, 21, '7 根 × 3 環');
  const xs = [...new Set(rings.map((c) => Math.round(Number(c[1]) * 10) / 10))].sort((a, b) => a - b);
  // 三列中心：牌面 x 16.25、40、63.5 → 圖案框 12.4、36、59.6
  assert.deepEqual(xs.map((x) => Math.round(x)), [12, 36, 60]);
  const ys = rings.map((c) => Number(c[2]));
  // 中間一行從圖案框頂端附近排到底（牌面 y 5–99）
  assert.ok(Math.min(...ys) < 9 && Math.max(...ys) > 88, `${Math.min(...ys)}–${Math.max(...ys)}`);
  // 環的外徑約 10.5 px（S 的 0.14 倍）
  const r = Number(rings[0][3]);
  assert.ok(r > 3 && r < 4.2, String(r));
});

test('萬子的八比較扁（影片手牌墨框 35×19、放大圈 45×24）：高度是其他數目字的 0.76 倍、寬與中心不變', () => {
  /** 數目字那一筆的縮放與位置（第一次 translate、scale 是數目字，第二次是萬） @param {number} kind @param {'tile'|'pop'} layout */
  const numeral = (kind, layout) => {
    const ctx = mockContext();
    paintFace(ctx, kind, 72, 97.76, layout);
    const at = /** @type {[string, number, number]} */ (ctx.calls.find((c) => c[0] === 'translate'));
    const s = /** @type {[string, number, number]} */ (ctx.calls.find((c) => c[0] === 'scale'));
    return { cx: at[1], cy: at[2], sx: s[1], sy: s[2] };
  };
  for (const layout of /** @type {const} */ (['tile', 'pop'])) {
    const seven = numeral(6, layout);
    const eight = numeral(7, layout);
    assert.ok(Math.abs(eight.sy / seven.sy - 0.76) < 1e-9, `${layout} 高`);
    assert.equal(eight.sx, seven.sx, `${layout} 寬`);
    assert.deepEqual([eight.cx, eight.cy], [seven.cx, seven.cy], `${layout} 中心`);
  }
});

test('六條（量自影片第五局 449.85 秒的放大圈）：三列同手牌，兩排竹節上下留白；手牌照舊用滿圖案框', () => {
  /** 每排竹節的外緣（圖案框 72×97.76 的 y） @param {'tile'|'pop'} layout */
  const rows = (layout) => {
    const ctx = mockContext();
    paintFace(ctx, 23, 72, 97.76, layout);
    const rings = ctx.calls.filter((c) => c[0] === 'arc').map((c) => [Number(c[1]), Number(c[2]), Number(c[3])]);
    assert.equal(rings.length, 18, `${layout}：6 根 × 3 環`);
    const half = rings[0][2] + Number(ctx.lineWidth) / 2;
    const top = rings.filter(([, y]) => y < 48.9).map(([, y]) => y);
    const bottom = rings.filter(([, y]) => y > 48.9).map(([, y]) => y);
    const xs = [...new Set(rings.map(([x]) => Math.round(x)))].sort((a, b) => a - b);
    return { xs, top: [Math.min(...top) - half, Math.max(...top) + half], bottom: [Math.min(...bottom) - half, Math.max(...bottom) + half] };
  };
  // 放大圈：牌面 y 470–573、圖案框從 473.1 起；影片黑的 475.5–518、綠的 523.5–568
  const pop = rows('pop');
  assert.deepEqual(pop.xs, [15, 36, 57]);
  for (const [got, want] of [[pop.top[0], 2.4], [pop.top[1], 44.9], [pop.bottom[0], 50.4], [pop.bottom[1], 94.9]]) {
    assert.ok(Math.abs(got - want) < 1, `放大圈 ${got.toFixed(1)}，影片 ${want}`);
  }
  // 手牌（第 26830 格逐列比過）照舊：比放大圈的長
  const tile = rows('tile');
  assert.deepEqual(tile.xs, pop.xs);
  assert.ok(tile.top[0] < pop.top[0] - 3 && tile.bottom[1] > pop.bottom[1] + 3);
});

test('九筒（量自影片第五局手牌第 24690、24720、25100 格）：手牌三排分得比牌河開、每顆小一點；牌河照舊排滿', () => {
  /** 九顆圓的圓心與半徑（手牌的圖案框 61.1×76.22） @param {'tile'|'flat'} layout */
  const dots = (layout) => {
    const ctx = mockContext();
    paintFace(ctx, 17, 61.1, 76.22, layout);
    return ctx.calls.filter((c) => c[0] === 'arc').map((c) => [Number(c[1]), Number(c[2]), Number(c[3])]);
  };
  const S = Math.sqrt(61.1 * 76.22 * 0.8);
  /** @param {number[][]} list @param {number} i */
  const uniq = (list, i) => [...new Set(list.map((d) => Math.round(d[i] * 100) / 100))].sort((a, b) => a - b);
  const hand = dots('tile');
  assert.equal(hand.length, 9);
  // 影片三排的圓心相隔 27、26 px，直徑 17.5–18；三列相隔 20.5
  const ys = uniq(hand, 1);
  assert.equal(ys.length, 3);
  assert.ok(Math.abs(ys[1] - ys[0] - 27.2) < 0.5 && Math.abs(ys[2] - ys[1] - 25.7) < 0.5, ys.join(','));
  assert.ok(Math.abs(hand[0][2] * 2 - 18) < 0.3, String(hand[0][2] * 2));
  const xs = uniq(hand, 0);
  assert.ok(Math.abs(xs[1] - xs[0] - 20.7) < 0.3 && Math.abs(xs[2] - xs[1] - 20.7) < 0.3, xs.join(','));
  // 牌河：三排排滿、幾乎相接（同原本量的）
  const flat = dots('flat');
  const fy = uniq(flat, 1);
  assert.deepEqual(fy.map((y) => Math.round((y / 76.22) * 1000) / 1000), [0.202, 0.5, 0.798]);
  assert.ok(Math.abs(flat[0][2] - 0.169 * S) < 1e-9);
});

test('拖著的牌（67.5×120）的圖案跟手牌一樣大、對牌中心的位置也一樣（影片第五局一筒的大圓手牌、拖著都是 60 px）', () => {
  const { painter } = mockTilePainter();
  const H = L.HAND;
  const D = L.HAND_DRAG;
  /** 牌面圖案那一張點陣圖貼上去的位置 [x, y, w, h] @param {any} item */
  const faceAt = (item) => {
    const ctx = mockContext();
    painter.draw(ctx, item);
    const d = ctx.calls.filter((c) => c[0] === 'drawImage');
    assert.equal(d.length, 1);
    return d[0].slice(2).map(Number);
  };
  const hand = faceAt({ x: 100, y: H.top, w: H.tileW, h: H.tileH, kind: 9, style: 'stand', edge: H.edge });
  const cx = 510;
  const cy = 366.5;
  const drag = faceAt({ x: cx - D.tileW / 2, y: cy - D.tileH / 2, w: D.tileW, h: D.tileH, kind: 9, style: 'stand', edge: D.edge, faceAs: { w: H.tileW, h: H.tileH, edge: H.edge } });
  assert.ok(Math.abs(drag[2] - hand[2]) < 1e-9 && Math.abs(drag[3] - hand[3]) < 1e-9, '一樣大');
  /** 圖案中心比牌中心偏多少 @param {number[]} f @param {number} x @param {number} y */
  const off = (f, x, y) => [f[0] + f[2] / 2 - x, f[1] + f[3] / 2 - y];
  const [hx, hy] = off(hand, 100 + H.tileW / 2, H.top + H.tileH / 2);
  const [dx, dy] = off(drag, cx, cy);
  assert.ok(Math.abs(dx - hx) < 1e-9 && Math.abs(dy - hy) < 1e-9, `手牌 (${hx}, ${hy})、拖著 (${dx}, ${dy})`);
  // 影片：一筒的圓心在牌中心下方約 14 px（手牌 625.5 − 611.5、拖著 379.5 − 365.9）
  assert.ok(Math.abs(dy - 13.75) < 0.5, String(dy));
  // 沒寫 faceAs 的照牌身的大小畫（比手牌的大）
  const scaled = faceAt({ x: cx - D.tileW / 2, y: cy - D.tileH / 2, w: D.tileW, h: D.tileH, kind: 9, style: 'stand', edge: D.edge });
  assert.ok(scaled[2] > hand[2] + 2);
});

test('八條（量自影片放大圈 289.5）：上半綠的「｜∧｜」、下半黑的「｜∨｜」，外側兩豎直立，斜的兩根跟外側共用端點的圈', () => {
  const ctx = mockContext();
  paintFace(ctx, 25, 72, 97.76, 'pop');
  const rings = ctx.calls.filter((c) => c[0] === 'arc').map((c) => [Number(c[1]), Number(c[2]), Number(c[3])]);
  // 每串三顆、八串；端點共用的圈畫兩次，不同的圈心 18 個（上下各 9）
  assert.equal(rings.length, 24);
  const centers = new Map(rings.map(([x, y]) => [`${Math.round(x)},${Math.round(y)}`, [x, y]]));
  assert.equal(centers.size, 18);
  // 影片的圈心（換到圖案框）：外側兩豎 x 14.4、57.6，上半 y 9.9、24.2、38.7；正中的尖 (36, 18.2)；下半 y 59.2、73.7、88.1；正中的底 (36, 79.6)
  /** @param {number} x @param {number} y */
  const near = (x, y) => [...centers.values()].some(([cx, cy]) => Math.abs(cx - x) < 0.8 && Math.abs(cy - y) < 0.8);
  for (const x of [14.4, 57.6]) for (const y of [9.9, 24.2, 38.7, 59.2, 73.7, 88.1]) assert.ok(near(x, y), `外側 (${x}, ${y})`);
  for (const [x, y] of [[36, 18.2], [25.4, 28.2], [46.6, 28.2], [36, 79.6], [25.1, 69.5], [46.9, 69.5]]) assert.ok(near(x, y), `中間 (${x}, ${y})`);
  // 圈外徑 15 px：圈線 3.9、圈線中心半徑 5.55
  const r = rings[0][2];
  assert.ok(Math.abs(r + Number(ctx.lineWidth) / 2 - 7.5) < 0.1, String(r));
});

test('牌面依像素大小快取，倍率改變時重畫', () => {
  let created = 0;
  const faces = mockContext();
  const painter = new TilePainter({
    createCanvas: () => {
      created++;
      return /** @type {any} */ ({ getContext: () => faces });
    },
  });
  const ctx = mockContext();
  const item = { x: 0, y: 0, w: 35, h: 50, kind: 5, style: 'flat', edge: 10 };
  painter.draw(ctx, item);
  painter.draw(ctx, { ...item, x: 50 });
  assert.equal(created, 1);
  painter.setPixelScale(2);
  painter.draw(ctx, item);
  assert.equal(created, 2);
});

test('動畫中隱藏的牌與它的標記不畫，飛行中的牌畫在最上層', () => {
  const frame = buildFixture('ready');
  const scene = buildScene(frame);
  const last = /** @type {{tile:number}} */ (frame.observation.lastDiscard);
  /** @type {any[]} */
  const drawn = [];
  const painter = /** @type {any} */ ({ draw: (/** @type {any} */ _ctx, /** @type {any} */ item) => drawn.push(item) });
  const ctx = mockContext();
  const flying = { type: 'tile', x: 1, y: 2, w: 35, h: 50, kind: 7, style: 'flat', edge: 10 };
  paintScene(ctx, scene, { tilePainter: painter, hideTileId: last.tile, flying });
  assert.ok(!drawn.some((it) => it.tileId === last.tile));
  assert.equal(drawn[drawn.length - 1], flying);
  // 不隱藏時那張牌有畫
  drawn.length = 0;
  paintScene(mockContext(), scene, { tilePainter: painter });
  assert.ok(drawn.some((it) => it.tileId === last.tile));
});

test('layer … layerEnd：中間的東西畫在另一層，收層時整層乘 alpha 貼回來；開不了畫布時退回每一筆各自乘 alpha', () => {
  const { painter } = mockTilePainter();
  const items = [
    { type: 'rect', x: 0, y: 0, w: 10, h: 10, fill: '#000' },
    { type: 'layer', alpha: 0.4 },
    { type: 'rect', x: 1, y: 1, w: 5, h: 5, fill: '#f00' },
    { type: 'rect', x: 2, y: 2, w: 5, h: 5, fill: '#0f0', alpha: 0.5 },
    { type: 'layerEnd' },
    { type: 'rect', x: 3, y: 3, w: 5, h: 5, fill: '#00f' },
  ];
  const scene = { width: 1150, height: 720, items, hits: [] };
  /** 記下每次 fill 時的 fillStyle 與 globalAlpha（save / restore 照真的存回 globalAlpha） @param {any} ctx */
  const recordFills = (ctx) => {
    /** @type {Array<[unknown, unknown]>} */
    const fills = [];
    /** @type {unknown[]} */
    const saved = [];
    ctx.globalAlpha = 1;
    ctx.fill = () => fills.push([ctx.fillStyle, ctx.globalAlpha]);
    ctx.save = () => saved.push(ctx.globalAlpha);
    ctx.restore = () => { ctx.globalAlpha = saved.pop(); };
    return fills;
  };
  const main = mockContext();
  const layer = mockContext();
  layer.canvas = { width: 1725, height: 1080 };
  const mainFills = recordFills(main);
  const layerFills = recordFills(layer);
  /** @type {Array<{args: unknown[], alpha: unknown, transform: unknown}>} */
  const pasted = [];
  main.setTransform = (/** @type {unknown[]} */ ...args) => { main.transform = args; };
  main.drawImage = (/** @type {unknown[]} */ ...args) => pasted.push({ args, alpha: main.globalAlpha, transform: main.transform });
  /** @type {Array<[unknown, number]>} */
  const opened = [];
  paintScene(main, scene, { tilePainter: painter, createLayer: (ctx, depth) => (opened.push([ctx, depth]), layer) });
  assert.deepEqual(opened, [[main, 0]], '開一層（第 0 層），大小照畫的那張');
  assert.deepEqual(layerFills.map(([s]) => s), ['#f00', '#0f0'], '層裡的兩筆畫在另一層');
  assert.equal(layerFills[1][1], 0.5, '各自的 alpha 照舊');
  assert.deepEqual(mainFills.map(([s]) => s), ['#000', '#00f'], '層外的照常畫在原本那張');
  assert.equal(pasted.length, 1);
  assert.deepEqual(pasted[0].args, [layer.canvas, 0, 0], '整層貼回來');
  assert.equal(pasted[0].alpha, 0.4, '整層乘 alpha');
  assert.deepEqual(pasted[0].transform, [1, 0, 0, 1, 0, 0], '照實際像素貼（不再乘座標轉換）');
  // 沒有畫布（Node）：每一筆各自乘 alpha
  const plain = mockContext();
  const plainFills = recordFills(plain);
  paintScene(plain, scene, { tilePainter: painter });
  assert.deepEqual(plainFills, [['#000', 1], ['#f00', 0.4], ['#0f0', 0.2], ['#00f', 1]]);
});

test('參考圖疊在最上層，透明度照設定', () => {
  const ctx = mockContext();
  const { painter } = mockTilePainter();
  const image = /** @type {any} */ ({ width: 1150, height: 720 });
  paintScene(ctx, buildScene(buildFixture('claim')), { tilePainter: painter, overlay: { image, opacity: 0.4 } });
  const at = ctx.calls.map((/** @type {any[]} */ c) => c[0]).lastIndexOf('drawImage');
  const last = ctx.calls[at];
  assert.equal(last[1], image);
  assert.deepEqual(last.slice(2), [0, 0, 1150, 720]);
  assert.deepEqual(ctx.calls.slice(at + 1).map((/** @type {any[]} */ c) => c[0]), ['restore']);
  assert.equal(ctx.globalAlpha, 0.4);
});

test('牌桌梯形沿著左右牌架的斜線', () => {
  assert.equal(TABLE_OUTLINE.length, 4);
  const [tl, tr, br, bl] = TABLE_OUTLINE;
  assert.ok(tl[1] === tr[1] && bl[1] === br[1] && tl[1] < bl[1]);
  assert.ok(tl[0] > bl[0] && tr[0] < br[0]);
});
