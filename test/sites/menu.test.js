// @ts-check
/** 開始前的選單：選到的組合要變成對的指令；別的網頁不能替使用者按開始。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { canPlay, openMenu, pageOf, planOf, wantsMenu } from '../../scripts/menu.js';
import { findSite, SITES } from '../../sites/list.js';

const argsOf = (/** @type {unknown} */ picked, /** @type {string[]} */ extra = []) => /** @type {any} */ (planOf(picked, SITES, extra)).args;

test('沒說要開哪個才開選單；說了網站照舊直接開', () => {
  for (const argv of [[], ['--watch'], ['--min-coins', '300']]) assert.equal(wantsMenu(argv), true, argv.join(' '));
  for (const argv of [['神來也'], ['神來也', '--watch'], ['--stop']]) assert.equal(wantsMenu(argv), false, argv.join(' '));
});

test('選的遊戲與模式變成 live.js 的參數；另外寫的選項也帶著', () => {
  assert.deepEqual(argsOf({ site: 'godcome', mode: 'max' }), ['--site', 'godcome', '--stakes', 'max', '--click']);
  assert.deepEqual(argsOf({ site: 'godcome', mode: 'min' }), ['--site', 'godcome', '--stakes', 'min', '--click']);
  assert.deepEqual(argsOf({ site: 'godcome', mode: 'min' }, ['--watch', '--min-coins', '300']), ['--site', 'godcome', '--watch', '--min-coins', '300', '--stakes', 'min']);
  assert.deepEqual(argsOf({ site: 'sandbox', mode: 'min' }), ['--site', 'sandbox', '--click'], '不分底台的遊戲不帶模式');
  for (const bad of [null, 'godcome', {}, { site: 'nope', mode: 'max' }, { site: 'godcome' }, { site: 'godcome', mode: '100/50' }]) assert.ok('error' in planOf(bad, SITES), JSON.stringify(bad));
});

test('選單頁列出每個遊戲；還不能自動打的要標出來；官方圖示只放網址', () => {
  const data = JSON.parse(/** @type {RegExpExecArray} */ (/const SITES = (\[.*\]);/.exec(pageOf(SITES)))[1]);
  assert.deepEqual(data.map((/** @type {any} */ s) => [s.name, s.modes, s.plays, s.soon]), [['神來也', true, true, false], ['明星三缺一', false, false, false], ['沙盒', false, true, false], ...['雀魂', '天鳳', '麻雀一番街', 'MJ 麻雀', '麻雀格闘倶楽部'].map((n) => [n, false, false, false]), ['日麻沙盒', false, false, true]]);
  assert.ok('error' in planOf({ site: 'riichi-sandbox' }, SITES), '還沒做的只放位置，不能開始');
  assert.equal(findSite('開啟沙盒')?.id, 'sandbox', '還沒做的不會讓「沙盒」變成兩個');
  assert.deepEqual(data.filter((/** @type {any} */ s) => s.next).map((/** @type {any} */ s) => s.name), ['明星三缺一'], '下一個支援的只有一個');
  assert.equal(canPlay('mingxing'), false);
  for (const s of SITES) if (s.icon) assert.match(s.icon, /^https:\/\/is1-ssl\.mzstatic\.com\//, '跟頁面的 CSP 一致');
  assert.ok(!pageOf([{ ...SITES[0], names: ['</script><script>'] }]).includes('</script><script>'));
});

test('選單伺服器：網址不對進不去、選錯不會開始、只能開始一次，選完回覆接著去哪就關掉', async (t) => {
  const menu = await openMenu({ sites: SITES });
  assert.ok(!('error' in menu));
  t.after(menu.close);
  const { url } = menu, start = (/** @type {unknown} */ body, at = url) => fetch(`${at}start`, { method: 'POST', body: JSON.stringify(body) });
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/$/);
  assert.equal((await fetch(new URL('/', url))).status, 404);
  assert.equal((await start({ site: 'godcome', mode: 'max' }, new URL('/', url).href)).status, 404);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy') ?? '', /default-src 'none'/);
  const text = await page.text();
  assert.match(text, /選擇牌局/);
  for (const [, src] of text.matchAll(/src="(art\/[^"]+)"/g)) { const r = await fetch(url + src); assert.deepEqual([r.status, r.headers.get('content-type')], [200, 'image/webp'], src); }
  for (const src of ['art/icon-tw.webp', 'art/icon-jp.webp']) assert.equal((await fetch(url + src)).status, 200, src);
  for (const src of ['art/render.js', 'art/..%2f..%2fmenu.js', 'art/none.webp']) assert.equal((await fetch(url + src)).status, 404, src);
  assert.equal((await start({ site: 'godcome', mode: 'all' })).status, 400);
  assert.equal((await start('x'.repeat(2000))).status, 413);

  const first = start({ site: 'godcome', mode: 'min' }), { plan, reply } = await menu.chosen;
  assert.equal(plan.site.id, 'godcome');
  assert.equal((await start({ site: 'sandbox' })).status, 409);
  await reply({ go: plan.site.url, text: '好' });
  assert.deepEqual(await (await first).json(), { go: 'https://www.gamesofa.com/mj/', text: '好' });
  await assert.rejects(fetch(url), '選完就關掉');
});

test('另外寫的選項打錯：開選單之前就說', async () => {
  assert.match(/** @type {any} */ (await openMenu({ sites: SITES, extra: ['--min-coins', 'x'] })).error, /--min-coins/);
});

test('open.js 沒說網站時走選單，選完用同一個視窗去遊戲', () => {
  const code = readFileSync(new URL('../../scripts/open.js', import.meta.url), 'utf8');
  assert.match(code, /wantsMenu\(argv\) \? await ask\(\) : openArgs\(argv, SITES\)/);
  assert.match(code, /if \('reply' in plan\) await plan\.reply\(\{ go, text \}\); else if \(go\) openWindow\(go\)/);
});
