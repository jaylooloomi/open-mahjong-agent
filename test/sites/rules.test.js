// @ts-check
/** 網站轉接層的規則（docs/refactor.md）：網站之間不互相用、座標只寫在 layout.js、相依只往允許的方向走。 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** @param {string} dir @returns {string[]} */
const listJs = (dir) => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listJs(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []));
/** 去掉註解與字串 @param {string} code */
const strip = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
const read = (/** @type {string} */ f) => readFileSync(path.join(ROOT, f), 'utf8');
/** @param {string} f 回 import 的檔案（相對 repo 根目錄；內建模組維持 node:…） */
const imports = (f) => [...read(f).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^\s*(?:import|export)\s+(?:[^'";]*?\s+from\s+)?|\bimport\(\s*)'([^']+)'/gm)].map(([, s]) => (s.startsWith('.') ? path.posix.join(path.posix.dirname(f), s) : s));

const SITES = readdirSync(path.join(ROOT, 'sites'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
/** 每個網站除了自己，還能用什麼 @type {Record<string, RegExp>} */
const MAY_USE = {
  default: /^(node:|src\/vision\/|src\/core\/|src\/live\/table-state\.js$|platform\/png\.js$)/,
  // 沙盒是自己的畫面：辨識與位置都用 src/assist（從沙盒畫面學的樣板、照畫牌桌的公式算的位置）
  sandbox: /^(node:|src\/vision\/|src\/core\/|src\/live\/table-state\.js$|src\/assist\/(geometry|image|locate|recognize)\.js$)/,
  // 日麻沙盒也是自己的畫面：位置都用畫牌桌的那一份算
  riichisandbox: /^(node:|src\/vision\/|src\/core\/|src\/live\/table-state\.js$|platform\/png\.js$|src\/view\/riichi\/(camera|scene)\.js$)/,
};

test('網站之間不互相 import；只用允許的模組', () => {
  assert.ok(SITES.length > 0);
  for (const site of SITES) for (const f of listJs(`sites/${site}`)) for (const spec of imports(f)) {
    if (spec.startsWith(`sites/${site}/`)) continue;
    assert.match(spec, MAY_USE[site] ?? MAY_USE.default, `${f} → ${spec}`);
  }
});

/** 每個網站一定要有的（docs/refactor.md A1） */
const FILES = ['index.js', 'layout.js', 'rules.js', 'regress.json', 'assets/'];
/** 例外：網站 → 缺哪一個、改用哪個檔。沙盒的樣板跟辨識程式放在一起 @type {Record<string, Record<string, string>>} */
const INSTEAD = { sandbox: { 'assets/': 'src/assist/templates.json' } };

/** 少了哪些檔；有寫例外的要看代替的檔在不在 @param {string} site @param {(file:string) => boolean} has 相對 repo 根目錄 */
const missing = (site, has) => FILES.map((f) => INSTEAD[site]?.[f] ?? `sites/${site}/${f}`).filter((f) => !has(f));

test('每個網站必要的檔案都在：index.js、layout.js、rules.js、regress.json、assets/', () => {
  for (const site of SITES) assert.deepEqual(missing(site, (f) => existsSync(path.join(ROOT, f)) && (!f.endsWith('/') || readdirSync(path.join(ROOT, f)).length > 0)), [], site);
  assert.deepEqual(missing('newsite', (f) => !f.endsWith('layout.js') && !f.endsWith('/')), ['sites/newsite/layout.js', 'sites/newsite/assets/'], '少了要抓得到');
});

test('platform 只用 Node 內建模組與自己', () => {
  for (const f of listJs('platform')) for (const spec of imports(f)) assert.match(spec, /^(node:|platform\/|src\/assist\/image\.js$)/, `${f} → ${spec}`);
});

test('座標只寫在 layout.js：其他檔案沒有大到像座標的數字', () => {
  for (const site of SITES) for (const f of listJs(`sites/${site}`)) {
    // rules.js 放底台與等待的毫秒數
    if (/\/(layout|rules)\.js$/.test(f)) continue;
    // 顏色最大 255、三色加總的門檻最大 765：只有「加總跟門檻比」那種可以超過 255
    const code = strip(read(f)).replace(/r \+ g \+ b [<>]=? \d+/g, '');
    const big = [...code.matchAll(/(?<![\w$.#])\d+(?:\.\d+)?(?![\w$])/g)].map((m) => Number(m[0])).filter((n) => n > 255);
    assert.deepEqual(big, [], `${f} 有像座標的數字`);
  }
});
