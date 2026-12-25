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
import { ALIASES, namesOf, violations } from './live-scan.js';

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

/** 規則包：core/<包>/ 與 ai/<包>/。回傳這個檔案屬於哪一包，共用的回傳 null @param {string} rel */
const packOf = (rel) => rel.match(/^(?:core|ai)\/([^/]+)\//)?.[1] ?? null;

test('規則包互相隔開：一包不引用另一包，共用的 core、ai 不引用任何一包', () => {
  const packs = new Set(modules.map((m) => packOf(m.rel)).filter(Boolean));
  assert.ok(packs.has('taiwan'));
  const violations = [];
  for (const m of modules.filter((m) => m.layer === 'core' || m.layer === 'ai')) {
    for (const spec of m.imports) {
      const target = relative(SRC, resolve(dirname(m.file), spec)).split(sep).join('/'), to = packOf(target);
      if (to && to !== packOf(m.rel)) violations.push(`${m.rel} → ${target}`);
    }
  }
  assert.deepEqual(violations, []);
});

/** 還直接用到台灣包的共用程式：只能變少，不能變多（怎麼處理見 docs/jp-agent.md） */
const STILL_TAIWAN = [
  'assist/advisor.js', 'assist/legal.js', 'assist/tracker.js', 'browser/main.js', 'di/profiles.js', 'live/brain.js', 'live/policies/g08-new-hand.js', 'live/site-rules.js',
  'runtime/human.js', 'runtime/replay.js', 'runtime/session.js', 'view/fixtures.js', 'view/match-end-scenes.js', 'view/scene.js',
];

test('共用程式不新增對規則包的依賴：只有 di/packs.js 可以引用每一包', () => {
  const found = modules.filter((m) => m.rel !== 'di/packs.js' && !packOf(m.rel)).flatMap((m) => m.imports.filter((s) => s.startsWith('.'))
    .map((s) => packOf(relative(SRC, resolve(dirname(m.file), s)).split(sep).join('/'))).filter(Boolean).map((pack) => `${m.rel} → ${pack}`));
  assert.deepEqual([...new Set(found)].sort(), STILL_TAIWAN.map((f) => `${f} → taiwan`).sort());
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

/** sites/ 底下的網站：加了新網站自動算進來 */
const SITES = readdirSync(join(ROOT, 'sites'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
const NAMES = namesOf(SITES);

test('src/live 不寫網站名、座標、顏色、樣板；時間、亂數、截圖、點擊都由外面給', () => {
  const live = modules.filter((m) => m.layer === 'live');
  assert.ok(live.length > 0);
  assert.deepEqual(live.flatMap((m) => violations(readFileSync(m.file, 'utf8'), NAMES).map((v) => `${m.rel}: ${v}`)), []);
});

test('每個網站都登記了別名（中文名）：不然主控寫死中文名稱會抓不到', () => {
  assert.ok(SITES.length > 0);
  for (const site of SITES) assert.ok(ALIASES[site]?.length, `${site} 要在 test/live-scan.js 的 ALIASES 補上別名`);
});

test('掃描自己沒有失靈：故意違規的都抓得到', () => {
  const names = namesOf(['newsite']);
  /** @type {Record<string, string[]>} */
  const bad = {
    網站名稱: ["if (id === 'newsite') go();", "const a = 'NewSite';", '// 給 newsite 用的', "'mingxing'", "'Godcome'", '沙盒', '明星三缺一', 'const isSandbox = true;'],
    座標: ['p = { x: 500, y: 600 };', 'p = { x: 12, y: 30 };', 'if (b.x > 640) go();', 'const y = 20;', 'io.click(100, 200);', 'if (40 < b.x) go();', 'return c.y - 25;', 'const box = { w: 90, h: 90 };', 'p = { x: 0.5 };', 'p = { x: 0, y: 7 };'],
    像座標的數字: ['const p = [126, 187];', 'const p = [20, 30];', 'const BUTTON_X = 500;', 'const LEFT = 700, TOP = 300;', 'const spot = 455;', 'go(1_200);', 'const n = `${b.at + 640}`;', 'const HAND_ROW = 700;', 'const n = 4e2;', 'const SIZE = 700;', 'const TILE_SIZE = 700;', 'const X0 = 500, Y1 = 300;', 'const BUTTONX = 500;', 'const HANDY = 600;', 'const TILESIZE = 700;'],
    顏色: ['if (g > 200 && r < 40) go();', "const c = '#ff8800';", "const c = 'rgb(1,2,3)';", 'const c = 0x28c;', "const c = \"#fff\";", 'if (90 < b) go();'],
    像素: ['const v = im.data[4 * i];'],
    樣板: ["const T = ['..##..', '.#..#.'];", "const T = '0110110001';", "read('assets/coins.json');", "load('hand.png');", 'const t = templates.hand;', `const T = '${'QUJD'.repeat(12)}';`],
    時間: ['const t = Date.now();', 'const t = new Date;', 'const t = Date();', 'const t = `${Date.now()}`;', 'setTimeout(go, n);', 'setImmediate(go);', 'queueMicrotask(go);', 'const t = performance.now();', 'process.hrtime();', 'globalThis.setTimeout(go, n);', 'global.setTimeout(go, n);', 'self.performance.now();', 'global.process.exit();', 'new self.Date();', 'window?.setInterval(go, n);'],
    亂數: ['const n = Math.random();', "const n = Math['random']();", 'const { random } = Math;', 'crypto.getRandomValues(a);', 'crypto.randomUUID();'],
  };
  for (const [what, list] of Object.entries(bad)) for (const code of list) assert.ok(violations(code, names).some((v) => v.startsWith(what)), `沒抓到${what}：${code}（${violations(code, names).join('、') || '什麼都沒抓到'}）`);
});

test('掃描不會冤枉正常的寫法', () => {
  const good = ['for (let r = 0; r < 4; r++) go(r);', 'const at = { x: 0, y: 0 };', 'const MAX = 3000, SHOT_EVERY = 2000, DELAY = 500, RETRY = 700, UNTIL_READY = 1500, STEADY = 1500;', 'const WAIT = 1500, HOLD = 3000;', 'const WALL = 50;', 'for (let k = 0; k < 34; k++) c[k]++;', 'note(`每 ${SLOW / 1000} 秒 500 次`);', 'const n = (17 - hand.length) % 3;', 'if (Math.abs(c.x - b.x) <= b.size.w / 2) go();', '// 12:08 剩 120 張、#160、http://a.b',
    "/** 底 300 @param {{x:number}} p */", 'return a / b / c;', "s.replace(/[?~]{40,50}'/g, '');", '[0, 1, 2, 3].map(go);', "const a = x ? `甲${y ? `乙${z}` : ''}丙` : '';", "type: 'discard', ready: false", 'await io.click(c.x, c.y);', 'io.sleep(timing.poll);', 'const s = { key: \'\', until: 0, n: 0 };'];
  for (const code of good) assert.deepEqual(violations(code, namesOf(['newsite'])), [], code);
});
