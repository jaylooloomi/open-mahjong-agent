// @ts-check
/** 遊戲視窗整個蓋住也要能打：開視窗的參數，和「這個視窗會不會停止更新」的判斷。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { profileDir, staysAwake, windowArgs } from '../../platform/windows/browser.js';

test('開遊戲用自己的設定檔：放在 repo 外面（裡面有登入狀態）', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url)), base = path.resolve('/users/me/local');
  assert.equal(profileDir(base), path.join(base, 'open-mahjong', 'browser'));
  assert.ok(path.relative(root, profileDir()).startsWith('..') || path.isAbsolute(path.relative(root, profileDir())));
  const args = windowArgs('https://example.com/', 'P');
  assert.equal(args[0], '--user-data-dir=P');
  assert.equal(args.at(-1), 'https://example.com/');
});

test('蓋住也會更新：只認得我們開的視窗，平常的瀏覽器、查不到都當成會停', () => {
  assert.equal(staysAwake(['chrome.exe', ...windowArgs('https://example.com/')].join(' ')), true);
  for (const line of ['', '"C:\\chrome.exe"', 'chrome.exe --disable-backgrounding-occluded-windows-x', 'chrome.exe https://a.b/?--disable-backgrounding-occluded-windows']) assert.equal(staysAwake(line), false, line);
});

test('live.js：會停止更新的視窗蓋住照樣不點；不會停的才繼續，提示框不畫在別的視窗上', () => {
  const code = readFileSync(new URL('../../scripts/live.js', import.meta.url), 'utf8');
  assert.match(code, /if \(awake\) \{ covered = 0; return; \}/);
  assert.match(code, /covered = seen \? 0 : covered \+ 1;/);
  assert.match(code, /if \(!\(awake && hidden\)\) void overlay\?\.show/);
});
