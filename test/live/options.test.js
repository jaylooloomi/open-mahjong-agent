// @ts-check
/** 執行入口：參數打錯要說、同時只能跑一支、截圖不能放進 repo。 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createRules } from '../../src/core/rules.js';
import { dataDir, lastStakes, lock, parseArgs, running, saveStakes, startEntry, unlock } from '../../scripts/live-options.js';

const args = (/** @type {string} */ text) => parseArgs(text.split(' ').filter(Boolean));

test('參數：認得的都收，打錯的直接說，不會默默開始打', () => {
  assert.deepEqual(args('--site godcome'), { site: 'godcome', mode: 'go', minCoins: undefined, overlay: true });
  assert.deepEqual(args('--site godcome --watch --min-coins 1500 --no-overlay'), { site: 'godcome', mode: 'watch', minCoins: 1500, overlay: false });
  for (const bad of ['', '--site', '--site ../x', '--site godcome --stopp', '--site godcome --min-coins', '--site godcome --min-coins --watch', '--site godcome --min-coins 1.5k', '--site godcome --watch --click']) assert.ok('error' in args(bad), bad);
});

test('--ready-min：聽牌剩幾張以上才按聽', () => {
  assert.equal(/** @type {any} */ (args('--site godcome --ready-min 6')).readyMin, 6);
  assert.equal(/** @type {any} */ (args('--site godcome')).readyMin, undefined);
  for (const bad of ['--ready-min', '--ready-min 0', '--ready-min x']) assert.ok('error' in args(`--site godcome ${bad}`), bad);
});

test('--stakes：固定底台或 max，寫錯要說', () => {
  assert.deepEqual(/** @type {any} */ (args('--site godcome --stakes max')).stakes, 'max');
  assert.deepEqual(/** @type {any} */ (args('--site godcome --stakes 100/50')).stakes, { base: 100, perTai: 50 });
  assert.equal(/** @type {any} */ (args('--site godcome')).stakes, undefined);
  for (const bad of ['--stakes', '--stakes MAX', '--stakes 100', '--stakes 0/50', '--stakes 100/50/1', '--stakes --watch']) assert.ok('error' in args(`--site godcome ${bad}`), bad);
});

test('開始那一筆紀錄寫明底台與抽成：寄幣是抽完才進帳的，分析輸贏要知道', () => {
  const rules = createRules({ base: 100, perTai: 50, feePercent: 15 });
  assert.deepEqual(startEntry({ site: 'x', rules }, 7), { t: 'start', at: 7, hand: 0, site: 'x', stakes: [100, 50], feePercent: 15 });
  assert.deepEqual(startEntry({ site: 'x', rules, stakes: 'max' }, 7).stakes, 'max');
  assert.deepEqual(startEntry({ site: 'x', rules, stakes: { base: 300, perTai: 100 } }, 7).stakes, [300, 100]);
});

test('截圖放哪：repo 裡只能放在 output/', () => {
  const root = path.resolve('/repo');
  assert.deepEqual(dataDir(root, 'godcome', undefined), { dir: path.join(root, 'output', 'live', 'godcome') });
  assert.deepEqual(dataDir(root, 'godcome', path.resolve('/other')), { dir: path.resolve('/other') });
  assert.ok('dir' in dataDir(root, 'godcome', path.join(root, 'output', 'x')));
  for (const bad of [root, path.join(root, 'docs'), path.join(root, 'sites', 'godcome', 'regress')]) assert.ok('error' in dataDir(root, 'godcome', bad), bad);
});

test('同時只能跑一支：另一支還活著就不能開；它結束了、檔案還留著也能開', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'live-'));
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  try {
    assert.equal(running(dir), null);
    writeFileSync(path.join(dir, 'PID'), String(child.pid));
    assert.equal(running(dir), child.pid);
    assert.equal(lock(dir), child.pid, '不能蓋掉它的');
    assert.equal(running(dir), child.pid);
    const gone = new Promise((r) => { child.once('exit', r); });
    child.kill();
    await gone;
    assert.equal(lock(dir), null);
    unlock(dir);
    assert.equal(running(dir), null);
    writeFileSync(path.join(dir, 'PID'), '');
    assert.equal(lock(dir), null, '檔案壞了不能卡住');
  } finally { child.kill(); rmSync(dir, { recursive: true, force: true }); }
});

test('上次打的底台：半小時內重開還記得（結算畫面看不到底台），太久、沒有、壞掉都當成不知道', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'live-')), stakes = { base: 100, perTai: 50 };
  try {
    assert.equal(lastStakes(dir, 0), null);
    saveStakes(dir, stakes, 1000);
    assert.deepEqual(lastStakes(dir, 1000 + 4 * 60000), stakes);
    assert.equal(lastStakes(dir, 1000 + 6 * 60000), null);
    writeFileSync(path.join(dir, 'stakes.json'), '{');
    assert.equal(lastStakes(dir, 1000), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
