// @ts-check
/** 「開啟神來也」：認得使用者說的是哪個網站、開哪一頁、接著怎麼打。 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SITES, findSite } from '../../sites/list.js';
import { openArgs } from '../../scripts/live-options.js';

const DIR = fileURLToPath(new URL('../../sites/', import.meta.url));
const built = readdirSync(DIR, { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(`${DIR}${e.name}/index.js`)).map((e) => e.name);

test('照使用者說的話找網站：整句話、簡稱、數字寫法、代號都認得', () => {
  for (const [said, id] of Object.entries({
    開啟神來也: 'godcome', '幫我開 神來也麻將': 'godcome', godcome: 'godcome', Gamesofa: 'godcome',
    開啟明星三缺一: 'mingxing', 明星3缺1: 'mingxing', 三缺一: 'mingxing', 打開沙盒: 'sandbox', 開啟日麻沙盒: 'riichisandbox', 日本麻將沙盒: 'riichisandbox', 開啟雀魂: 'majsoul', 開啟天鳳: 'tenhou', 麻雀一番街: 'riichicity', 麻雀格闘倶楽部: 'konamimfc',
  })) assert.equal(findSite(said)?.id, id, said);
  for (const said of ['開啟記事本', '', '麻將']) assert.equal(findSite(said), null, said);
  assert.equal(findSite('開啟神來也跟明星三缺一'), null, '說到兩個網站：不猜');
  assert.equal(findSite('開啟沙盒和日麻沙盒'), null, '真的說了兩個沙盒：不猜');
});

test('文件裡的 open.js 指令照打就能用', () => {
  let n = 0;
  for (const f of ['CLAUDE.md', 'README.md', 'README.en.md', 'docs/sandbox.md', 'docs/screen-assist.md']) {
    for (const m of readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').matchAll(/node scripts\/open\.js((?: [^\s`<#]+)+)/g)) { n++; const o = openArgs(m[1].trim().split(' '), SITES); assert.ok(!('error' in o), `${f}　${m[0]}：${/** @type {any} */ (o).error}`); }
  }
  assert.ok(n >= 3, '有掃到指令');
});

test('每個做好的網站都在清單裡，視窗標題跟轉接層找的一樣', async () => {
  assert.deepEqual(built.filter((id) => !SITES.some((s) => s.id === id)), []);
  for (const id of built) {
    const { createAdapter } = await import(`../../sites/${id}/index.js`), adapter = await createAdapter();
    try { assert.equal(SITES.find((s) => s.id === id)?.title, adapter.window.title, id); } finally { await adapter.close(); }
  }
});

test('登入頁一律走 https，只有本機的沙盒例外', () => {
  for (const s of SITES) assert.match(s.url, /sandbox$/.test(s.id) ? /^http:\/\/127\.0\.0\.1:\d+\/(riichi\.html)?$/ : /^https:\/\//, s.id);
});

test('開啟之後怎麼打：預設自動點、照清單的選項；自己寫的優先', () => {
  assert.deepEqual(openArgs(['開啟神來也'], SITES), { site: SITES.find((s) => s.id === 'godcome'), args: ['--site', 'godcome', '--stakes', 'min', '--click'] });
  assert.deepEqual(/** @type {any} */ (openArgs(['神來也', '--stakes', '100/50', '--min-coins', '300'], SITES)).args, ['--site', 'godcome', '--stakes', '100/50', '--min-coins', '300', '--click']);
  assert.deepEqual(/** @type {any} */ (openArgs(['神來也', '--watch'], SITES)).args, ['--site', 'godcome', '--stakes', 'min', '--watch']);
  assert.deepEqual(/** @type {any} */ (openArgs(['開啟', '沙盒'], SITES)).args, ['--site', 'sandbox', '--click'], '名稱可以分開寫');
  assert.match(/** @type {any} */ (openArgs(['記事本'], SITES)).error, /神來也.*明星三缺一/, '不認得就列出有哪些');
  assert.match(/** @type {any} */ (openArgs(['神來也', '--stop'], SITES)).error, /--stop/, '停止不是開啟');
  assert.match(/** @type {any} */ (openArgs(['神來也', '--stakes', '亂寫'], SITES)).error, /--stakes/, '選項寫錯要先說，不要等登入完才說');
});
