// @ts-check
/** repo 是公開的：登入資料、帳號清單、email、金鑰都不能進來。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
/** 已經加進來、和還沒加但會被加進來的檔案 */
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const NAMES = /(^|\/)(accounts\.json|browser-([\w-]+-)?\d+\/|cookies(-journal)?$|login data|local state$|\.env(\.|$)|output\/)|\.(ndjson|pem|key|pfx)$/i;
/** @type {[string, RegExp][]} */
const SECRETS = [
  ['email', /[\w.+-]+@(gmail|yahoo|hotmail|outlook|icloud|live)\.[a-z.]+/i],
  ['GitHub token', /gh[pousr]_\w{20,}|github_pat_\w{20,}/],
  ['API 金鑰', /AIza[\w-]{30,}|sk-[\w-]{24,}/],
  ['私鑰', /BEGIN [A-Z ]*PRIVATE KEY/],
  ['個人資料夾', /[A-Z]:[\\/]+Users[\\/]+(?!you\b|<)\w+[\\/]/i],
];

test('登入資料、帳號清單、實戰紀錄都不在 repo 裡', () => {
  assert.ok(files.length > 100);
  assert.deepEqual(files.filter((f) => NAMES.test(f)), []);
  for (const f of ['accounts.json', 'a/browser-7/Default/x', 'x/Cookies', 'x/Login Data', '.env', 'output/live.log', 'a.ndjson']) assert.match(f, NAMES);
});

test('檔案裡沒有 email、金鑰、個人資料夾', () => {
  const bad = files.filter((f) => /\.(js|mjs|json|md|html|css|ps1|txt|svg|ya?ml)$/.test(f) && f !== 'test/repo/private.test.js').flatMap((f) => {
    let text = '';
    try { text = readFileSync(root + f, 'utf8'); } catch { return []; }
    return SECRETS.filter(([, re]) => re.test(text)).map(([what]) => `${f}：${what}`);
  });
  assert.deepEqual(bad, []);
});
