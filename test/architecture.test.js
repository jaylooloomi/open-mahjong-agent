// @ts-check
/**
 * 分層規則：邏輯與畫面徹底分離。
 *
 * 靜態掃描 src/ 每個模組的 import，確認相依只往允許的方向走；
 * 並確認邏輯層與純場景模組沒有碰瀏覽器全域物件，可在沒有 DOM 的 Node 裡完整執行。
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

/** 每一層可以 import 的層（自己那層一律可以） */
const ALLOWED = {
  core: ['core'],
  ai: ['core'],
  runtime: ['core', 'ai'],
  view: ['core'],
  // 聲音：照牌局事件、重播時間表與開場動畫的時間點出聲（不改牌局狀態，也不碰 DI）
  audio: ['core', 'runtime', 'view'],
  di: ['core', 'ai', 'runtime', 'view'],
  // 比對：影片與重播畫面的逐元素比對（純像素運算，不碰牌局）
  compare: [],
  // 影像工具：讀字、認牌面、找色塊（純像素運算，不知道是哪個網站）
  vision: [],
  // 看畫面給建議：只看像素，用版面公式找牌、用電腦打法判斷（不碰引擎、DI、執行期）
  assist: ['core', 'ai', 'view'],
  // 看畫面打牌的主控：記憶、現在是什麼情況、決定、保護規則（不知道是哪個網站，也不碰像素）
  live: ['core', 'ai', 'assist'],
  browser: ['core', 'ai', 'runtime', 'view', 'di', 'audio', 'compare'],
  cli: ['core', 'ai', 'runtime', 'view', 'di'],
};

/** 會在瀏覽器執行的層不能用 node: 內建模組 */
const NODE_BUILTINS_ALLOWED = new Set(['cli']);

/** 只有這些畫面模組可以碰 DOM／Canvas；其餘畫面模組（場景、版面、點擊判定、文字畫面）必須是純函式 */
const DOM_MODULES = new Set(['view/canvas-view.js', 'view/canvas-painter.js', 'view/tile-painter.js', 'view/preview.js', 'browser/main.js', 'browser/video-compare.js']);

const DOM_GLOBALS = /(?<![\w$.])(document|window|localStorage|sessionStorage|requestAnimationFrame|cancelAnimationFrame|HTMLElement|HTMLCanvasElement|CanvasRenderingContext2D|OffscreenCanvas)\b(?!\s*:)/g;

/** @param {string} dir @returns {string[]} */
function listJs(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return listJs(p);
    return e.name.endsWith('.js') ? [p] : [];
  });
}

/** 去掉註解，避免說明文字被誤判 @param {string} code */
function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');
}

/** @param {string} code @returns {string[]} */
function importSpecifiers(code) {
  const out = [];
  const patterns = [
    /^\s*(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/gm,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of code.matchAll(re)) out.push(m[1]);
  return out;
}

const modules = listJs(SRC).map((file) => {
  const rel = relative(SRC, file).split(sep).join('/');
  const layer = rel.split('/')[0];
  const code = stripComments(readFileSync(file, 'utf8'));
  return { file, rel, layer, code, imports: importSpecifiers(code) };
});

test('src 底下每個模組都屬於已知的層', () => {
  assert.ok(modules.length > 20, `只找到 ${modules.length} 個模組`);
  for (const m of modules) assert.ok(m.layer in ALLOWED, `${m.rel} 不在任何一層`);
});

test('相依只往允許的方向走：core 只用 core；ai、runtime 不碰畫面與 DI；view 不碰 runtime 與 DI；audio 不碰 DI', () => {
  const violations = [];
  for (const m of modules) {
    for (const spec of m.imports) {
      if (spec.startsWith('node:')) {
        if (!NODE_BUILTINS_ALLOWED.has(m.layer)) violations.push(`${m.rel} → ${spec}（瀏覽器端不能用 Node 內建模組）`);
        continue;
      }
      assert.ok(spec.startsWith('.'), `${m.rel} import 了外部套件 ${spec}（專案應零相依）`);
      const target = relative(SRC, resolve(dirname(m.file), spec)).split(sep).join('/');
      const targetLayer = target.split('/')[0];
      if (targetLayer !== m.layer && !ALLOWED[/** @type {keyof typeof ALLOWED} */ (m.layer)].includes(targetLayer)) {
        violations.push(`${m.rel} → ${target}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('邏輯層與純畫面模組不使用瀏覽器全域物件', () => {
  const violations = [];
  for (const m of modules) {
    if (DOM_MODULES.has(m.rel)) continue;
    for (const hit of m.code.matchAll(DOM_GLOBALS)) violations.push(`${m.rel}: ${hit[1]}`);
  }
  assert.deepEqual(violations, []);
});

test('邏輯層、DI 與純畫面模組在沒有 DOM 的 Node 裡都能載入', async () => {
  assert.equal(typeof globalThis.document, 'undefined');
  const pure = modules.filter((m) => m.layer !== 'browser' && !DOM_MODULES.has(m.rel) && m.layer !== 'cli');
  for (const m of pure) await import(pathToFileURL(m.file).href);
  assert.ok(pure.length > 15);
});

test('src/live 不寫網站名、座標、顏色；時間、截圖、點擊都由外面給', () => {
  const live = modules.filter((m) => m.layer === 'live'), bad = [];
  assert.ok(live.length > 0);
  for (const m of live) {
    const raw = readFileSync(m.file, 'utf8');
    for (const hit of raw.matchAll(/godcome|gamesofa|神來也|明星|sandbox|沙盒/g)) bad.push(`${m.rel}: ${hit[0]}`);
    for (const hit of m.code.matchAll(/\b(Date\.now|performance|setTimeout|setInterval|Math\.random|process)\b|new Date\(\s*\)/g)) bad.push(`${m.rel}: ${hit[0]}`);
    // 座標與顏色都是數字：主控裡大於 40 的只能是毫秒（整百），或還沒讀到張數時的預設值
    const code = m.code.replace(/'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, "''").replace(/const WALL = \d+/, '');
    for (const hit of code.matchAll(/(?<![\w$.#])\d+(?:\.\d+)?(?![\w$])/g)) { const n = Number(hit[0]); if (n > 40 && n % 100) bad.push(`${m.rel}: ${hit[0]}`); }
  }
  assert.deepEqual(bad, []);
});
