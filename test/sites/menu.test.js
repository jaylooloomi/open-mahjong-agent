// @ts-check
/** 開始前的選單：選到的組合要變成對的指令；別的網頁不能替使用者按開始。 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createAccounts } from '../../scripts/accounts.js';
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
  const data = JSON.parse(/** @type {RegExpExecArray} */ (/const SITES = (\[.*\]), ACCOUNTS = null, LANG = null;/.exec(pageOf(SITES)))[1]);
  assert.deepEqual(data.map((/** @type {any} */ s) => [s.name, s.modes, s.plays, s.local]), [['神來也', true, true, false], ['明星三缺一', false, false, false], ['沙盒', false, true, true], ['日麻沙盒', false, false, true], ...['雀魂', '天鳳', '麻雀一番街', 'MJ 麻雀', '麻雀格闘倶楽部'].map((n) => [n, false, false, false])]);
  assert.ok(!('error' in planOf({ site: 'riichisandbox' }, SITES)), '日麻沙盒可以開始');
  assert.equal(findSite('開啟沙盒')?.id, 'sandbox', '沒說日麻就是台麻的');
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
  assert.match(text, /<h1[^>]*>TAIWAN MAHJONG AGENT</);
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
  assert.match(code, /same = 'reply' in plan && .*sameProfile\(profile, home\)/);
  assert.match(code, /if \(go && !same\) openWindow\(go, profile\);/, '換了帳號要開在那個帳號的瀏覽器');
});

test('選單上的帳號：可以新增、改名，選了誰就用誰；沒有的帳號不收', async (t) => {
  const base = mkdtempSync(path.join(tmpdir(), 'acc-')), accounts = createAccounts({ base, usual: false }), menu = await openMenu({ sites: SITES, accounts });
  t.after(() => rmSync(base, { recursive: true, force: true }));
  assert.ok(!('error' in menu));
  t.after(menu.close);
  const post = async (/** @type {string} */ to, /** @type {unknown} */ body) => { const r = await fetch(menu.url + to, { method: 'POST', body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  assert.deepEqual(await post('account', { site: 'godcome', name: ' 小  號 ' }), [200, { id: '2', name: '小 號' }]);
  assert.deepEqual([(await post('lang', { lang: 'ja' }))[0], (await post('lang', { lang: 'fr' }))[0], accounts.lang(), createAccounts({ base, usual: false }).lang()], [200, 400, 'ja', 'ja'], '選過的語言會記得');
  assert.deepEqual(await post('account', { site: 'godcome', id: '1', name: '本尊' }), [200, { id: '1', name: '本尊' }]);
  assert.equal((await post('account', { site: 'godcome', name: '本尊' }))[0], 400, '名稱重複');
  assert.equal((await post('account', { name: '沒說哪個遊戲' }))[0], 400);
  assert.deepEqual(await post('account', { site: 'mingxing', name: '本尊' }), [200, { id: '2', name: '本尊' }], '別的遊戲各有一份，可以同名');
  assert.equal((await post('start', { site: 'majsoul', account: '2' }))[0], 400, '別的遊戲的帳號不能用');
  assert.deepEqual(await post('account', { site: 'mingxing', id: '1', remove: true }), [200, { id: '1' }]);
  assert.deepEqual(await post('account', { site: 'mingxing', id: '2', remove: true }), [200, { id: '2' }]);
  const shown = JSON.parse(/** @type {RegExpExecArray} */ (/ACCOUNTS = (\{.*\}), LANG = "ja";/.exec(await (await fetch(menu.url)).text()))[1]);
  assert.deepEqual([shown.godcome, shown.mingxing, shown.majsoul].map((g) => g.list.map((/** @type {any} */ a) => a.name)), [['本尊', '小 號'], [], ['帳號 1']]);
  assert.ok(!('sandbox' in shown) && !('riichisandbox' in shown), '不用登入的沒有帳號');
  assert.equal((await post('start', { site: 'godcome', mode: 'max', account: '9' }))[0], 400);
  const started = post('start', { site: 'godcome', mode: 'max', account: '2' }), { plan, reply } = await menu.chosen;
  assert.equal(plan.account, '2');
  await reply({ go: null, text: '好' });
  assert.equal((await started)[0], 200);
});

test('三種語言說的話一樣齊；每個遊戲都有英文名', () => {
  const page = pageOf(SITES), from = page.indexOf('const TEXT = {'), to = page.indexOf('const guess =');
  const { TEXT, NAMES } = new Function(`${page.slice(from, to)}; return { TEXT, NAMES };`)();
  const shape = (/** @type {Record<string, unknown>} */ o) => Object.entries(o).map(([k, v]) => `${k}:${typeof v}`).sort();
  assert.deepEqual(Object.keys(TEXT), ['zh', 'en', 'ja']);
  for (const l of ['en', 'ja']) assert.deepEqual(shape(TEXT[l]), shape(TEXT.zh), l);
  for (const [, key] of page.matchAll(/data-t="(\w+)"/g)) assert.equal(typeof TEXT.zh[key], 'string', key);
  for (const s of SITES) assert.ok(NAMES[s.id]?.en, s.id);
  assert.doesNotMatch(JSON.stringify(TEXT.en), /[\u3000-\u9fff]/, '英文裡沒有漏翻的');
  const codes = [...readFileSync(new URL('../../scripts/open.js', import.meta.url), 'utf8').matchAll(/(?:, |code: |\? )'(opened|busy|ready|other)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(codes)].sort(), ['busy', 'opened', 'other', 'ready']);
});

test('預設只打最小；開著過夜問得到誰沒錢了，那一頁關掉很久才結束', async () => {
  let day = '1';
  const base = mkdtempSync(path.join(tmpdir(), 'acc-')), accounts = createAccounts({ base, usual: false, today: () => day }), menu = await openMenu({ sites: SITES, accounts, minute: 20 });
  assert.ok(!('error' in menu));
  const html = await (await fetch(menu.url)).text(), out = async () => (await fetch(`${menu.url}out`)).json();
  assert.match(html, /value="min" checked/);
  assert.doesNotMatch(html, /value="max" checked/);
  accounts.of('godcome').runOut('1');
  assert.deepEqual(await out(), ['godcome/1']);
  day = '2';
  assert.deepEqual(await out(), []);
  let gone = false;
  void menu.left.then(() => { gone = true; });
  for (let i = 0; i < 12; i++) { await out(); await new Promise((r) => { setTimeout(r, 80); }); }
  assert.equal(gone, false, '一直有來問就不結束');
  await menu.left;
  menu.close();
});
