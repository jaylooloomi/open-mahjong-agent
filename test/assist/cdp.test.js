// @ts-check
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Browser } from '../../scripts/assist/cdp.js';

test('瀏覽器沒有開起來：要說出是自己退出了還是連不上，才查得出原因', async () => {
  const profile = mkdtempSync(path.join(tmpdir(), 'cdp-'));
  try {
    // 用 node 冒充瀏覽器：看不懂那些參數，馬上結束
    await assert.rejects(Browser.launch({ url: 'http://127.0.0.1:1/', port: 1, profile, exe: process.execPath, headless: true, tries: 10 }), /沒有開起來：自己退出了（\d+），連不上/);
  } finally { rmSync(profile, { recursive: true, force: true }); }
});
