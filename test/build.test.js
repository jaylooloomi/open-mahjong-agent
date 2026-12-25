// @ts-check
/** 單檔版 index.html 的打包器 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ENTRY, PAGES, ROOT, buildBundle, buildHtml, transformModule } from '../scripts/build.js';

test('每一頁都和開發版網頁、src/ 同步（改了程式要執行 npm run build）', () => {
  assert.deepEqual(PAGES.map((p) => p.output), ['index.html', 'riichi.html']);
  for (const page of PAGES) {
    const current = readFileSync(join(ROOT, page.output), 'utf8').replace(/\r\n/g, '\n');
    assert.ok(current === buildHtml(page), `${page.output} 不是最新的，請執行 npm run build`);
  }
});

test('單檔版：行內 script、沒有模組載入、沒有開發版專用區塊，且語法正確', () => {
  for (const page of PAGES) {
    const html = buildHtml(page);
    assert.ok(!html.includes('type="module"'));
    assert.ok(!html.includes('dev-only'));
    const code = html.slice(html.indexOf('<script>\n') + 9, html.lastIndexOf('</script>'));
    assert.doesNotThrow(() => new Function(code));
  }
});

test('兩個沙盒分開打包：台麻那頁沒有日麻的程式，日麻那頁沒有台麻的規則', () => {
  const riichi = buildBundle(PAGES[1].entry).modules;
  assert.deepEqual(riichi.filter((m) => m.includes('/taiwan/')), []);
  assert.ok(riichi.includes('src/core/riichi/engine.js'));
  assert.deepEqual(buildBundle(PAGES[0].entry).modules.filter((m) => /^src\/(view|runtime|browser)\/riichi\//.test(m)), []);
});

test('從入口收集到瀏覽器需要的每一層，且不含 Node 專用模組', () => {
  const { modules } = buildBundle(ENTRY);
  for (const layer of ['core', 'ai', 'runtime', 'view', 'di', 'browser']) {
    assert.ok(modules.some((m) => m.startsWith(`src/${layer}/`)), `缺少 ${layer}`);
  }
  assert.ok(!modules.some((m) => m.startsWith('src/cli/')));
  assert.ok(modules.includes('src/view/canvas-view.js') && modules.includes('src/runtime/session.js'));
});

test('改寫 import／export：具名（含別名）、命名空間、純副作用、匯出清單', () => {
  const { body, deps } = transformModule('src/x/a.js', [
    "import { one, two as second } from './b.js';",
    "import * as L from '../y/c.js';",
    "import './d.js';",
    'export const VALUE = one + second;',
    'export function hello() { return L.name; }',
    'export class Thing {}',
    'const hidden = 1;',
    'export { hidden as visible };',
  ].join('\n'));
  assert.deepEqual(deps, ['src/x/b.js', 'src/y/c.js', 'src/x/d.js']);
  assert.match(body, /const \{ one, two: second \} = __require\("src\/x\/b\.js"\);/);
  assert.match(body, /const L = __require\("src\/y\/c\.js"\);/);
  assert.match(body, /^__require\("src\/x\/d\.js"\);$/m);
  assert.match(body, /^const VALUE = one \+ second;$/m);
  assert.match(body, /^function hello\(\)/m);
  assert.match(body, /^class Thing \{\}$/m);
  for (const name of ['VALUE', 'hello', 'Thing', 'visible']) assert.match(body, new RegExp(`"${name}": \\{ enumerable: true, get: `));

  // 實際執行改寫後的模組：匯出是即時綁定
  const exports = {};
  const fake = { 'src/x/b.js': { one: 1, two: 2 }, 'src/y/c.js': { name: 'c' }, 'src/x/d.js': {} };
  new Function('exports', '__require', body)(exports, (/** @type {string} */ id) => fake[/** @type {keyof typeof fake} */ (id)]);
  assert.equal(/** @type {any} */ (exports).VALUE, 3);
  assert.equal(/** @type {any} */ (exports).hello(), 'c');
  assert.equal(/** @type {any} */ (exports).visible, 1);
});

test('不支援的寫法直接報錯，不會默默產生壞掉的檔案', () => {
  assert.throws(() => transformModule('src/a.js', "import thing from './b.js';"), /不支援的 import 寫法/);
  assert.throws(() => transformModule('src/a.js', "import { x } from 'some-package';"), /只支援相對路徑/);
  assert.throws(() => transformModule('src/a.js', 'export default 1;'), /不支援這一行/);
  assert.throws(() => transformModule('src/a.js', 'const u = import.meta.url;'), /import\.meta/);
});
