// @ts-check
/** 執行入口：參數打錯要說、同時只能跑一支、截圖不能放進 repo。 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createRules } from '../../src/core/taiwan/rules.js';
import { dataDir, lastStakes, lock, mayClick, parseArgs, pointer, running, saveStakes, startEntry, unlock, verifyDirs, reloader } from '../../scripts/live-options.js';
import { split } from '../live-scan.js';

/** scripts/ 裡的程式（一載入就會開始跑，只能看原始碼接得對不對） @param {string} f */
const script = (f) => readFileSync(new URL(`../../scripts/${f}`, import.meta.url), 'utf8');
const args = (/** @type {string} */ text) => parseArgs(text.split(' ').filter(Boolean));

test('參數：認得的都收，打錯的直接說，不會默默開始打', () => {
  assert.deepEqual(args('--site godcome'), { site: 'godcome', mode: 'go', minCoins: undefined, overlay: true });
  assert.deepEqual(args('--site godcome --watch --min-coins 1500 --no-overlay'), { site: 'godcome', mode: 'watch', minCoins: 1500, overlay: false });
  for (const bad of ['', '--site', '--site ../x', '--site godcome --stopp', '--site godcome --min-coins', '--site godcome --min-coins --watch', '--site godcome --min-coins 1.5k', '--site godcome --watch --click']) assert.ok('error' in args(bad), bad);
});

test('--once 可以配固定底台，啟動時交給主控', () => {
  assert.deepEqual(args('--site godcome --stakes 100/50 --once --click'), {
    site: 'godcome', mode: 'click', minCoins: undefined, overlay: true, once: true, stakes: { base: 100, perTai: 50 },
  });
  assert.match(script('live.js'), /once: opt\.once/);
});

test('--until-broke：沒有打得起的桌就用代碼 3 結束', () => {
  assert.equal(/** @type {any} */ (args('--site godcome --until-broke')).untilBroke, true);
  assert.match(script('live.js'), /process\.exit\(controller\.broke \? BROKE : 0\)/);
  assert.match(script('open.js'), /if \(code !== BROKE \|\| !now\) process\.exit\(code\)/, '打完、停止、出錯都不會換帳號');
  assert.match(script('open.js'), /if \(!next\) \{\s*await goHome\([\s\S]*/, '沒有帳號可換：回到選單');
  assert.match(script('open.js'), /run\('open\.js', wantsMenu\(argv\) \? argv : \[\]\)/);
  assert.match(script('open.js'), /if \(code === CLOSED\) await goHome\(/, '使用者關掉遊戲視窗：回到選單');
});

test('--ready-min：聽牌剩幾張以上才按聽', () => {
  assert.equal(/** @type {any} */ (args('--site godcome --ready-min 6')).readyMin, 6);
  assert.equal(/** @type {any} */ (args('--site godcome')).readyMin, undefined);
  for (const bad of ['--ready-min', '--ready-min 0', '--ready-min x']) assert.ok('error' in args(`--site godcome ${bad}`), bad);
});

test('--stakes：固定底台、max 或 min，寫錯要說', () => {
  assert.equal(/** @type {any} */ (args('--site godcome --stakes min')).stakes, 'min');
  assert.equal(startEntry({ site: 'x', rules: createRules({}), stakes: 'min' }, 7).stakes, 'min');
  assert.deepEqual(startEntry({ site: 'x', rules: /** @type {any} */ ({}), stakes: null }, 7), { t: 'start', at: 7, hand: 0, site: 'x', stakes: null }, '日麻不分底台');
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

test('沙盒驗證的紀錄也照 MAJ_DATA 放：沒寫就在 output/live/，瀏覽器的設定檔跟紀錄分開', () => {
  const root = path.resolve('/repo'), live = path.join(root, 'output', 'live');
  assert.deepEqual(verifyDirs(root, undefined), { dir: path.join(live, 'sandbox-verify'), profile: path.join(live, 'sandbox-profile') });
  const other = path.resolve('/other');
  assert.deepEqual(verifyDirs(root, other), { dir: path.join(other, 'sandbox-verify'), profile: path.join(other, 'sandbox-profile') }, '不能跟實戰的紀錄混在一起');
  assert.ok('error' in verifyDirs(root, path.join(root, 'docs')));
  assert.match(script('sandbox-verify.js'), /= verifyDirs\(ROOT, process\.env\.MAJ_DATA\)/, 'MAJ_DATA 有真的傳進去');
});

test('什麼時候可以點：規則確定、視窗露得出來，而且是 --click 或資料夾裡有 GO', () => {
  const at = (/** @type {object} */ o) => mayClick({ ban: null, covered: 0, mode: 'go', go: false, ...o });
  assert.equal(at({ mode: 'click' }), true);
  assert.equal(at({ go: true }), true);
  assert.equal(at({}), false, '沒寫 --click、也沒有 GO');
  for (const go of [true, false]) {
    assert.equal(at({ mode: 'watch', go }), false, '--watch 有 GO 也不點');
    assert.equal(at({ mode: 'stop', go }), false);
    for (const mode of ['click', 'go']) {
      assert.equal(at({ mode, go, ban: '還有不確定的規則：base' }), false);
      assert.equal(at({ mode, go, covered: 1 }), false, '蓋住第一次就不點');
    }
  }
  assert.match(script('live.js'), /enabled: \(\) => mayClick\(\{ ban, covered, mode, go: existsSync\(GO\) \}\)/, 'live.js 用的是這一個');
});

test('點擊與滾輪：交給現在那個視窗，座標照順序，每次都附上標題', async () => {
  /** @type {any[]} */
  const got = [];
  let hwnd = 0;
  const io = pointer({ click: async (...a) => { got.push(['click', ...a]); }, wheel: async (...a) => { got.push(['wheel', ...a]); } }, '甲 乙', () => hwnd);
  hwnd = 7;
  await io.click(12, 34);
  hwnd = 8;
  await io.wheel(56, 78, -2);
  assert.deepEqual(got, [['click', 7, 12, 34, '甲 乙'], ['wheel', 8, 56, 78, -2, '甲 乙']]);
  const source = script('live.js');
  assert.match(source, /\.\.\.pointer\(screen, title, \(\) => hwnd, \(\) => lift\)/, 'live.js 用的是這一個');
  assert.doesNotMatch(source, /screen\.(?:click|wheel)\(/, '沒有另外自己點');
});

test('scripts 不自己寫死 output/live：位置都由 live-options.js 決定', () => {
  const dir = new URL('../../scripts/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js') && x !== 'live-options.js')) {
    assert.doesNotMatch(split(readFileSync(new URL(f, dir), 'utf8')).strings.join('\n'), /output[\\/]live/, f);
  }
});

test('文件裡的指令照打就能用；提到的檔案、啟動設定都在', () => {
  const root = new URL('../../', import.meta.url), text = (/** @type {string} */ f) => readFileSync(new URL(f, root), 'utf8');
  const launch = JSON.parse(text('.claude/launch.json')).configurations.map((/** @type {{name:string}} */ c) => c.name);
  let commands = 0;
  for (const f of ['README.md', 'README.en.md', 'docs/sandbox.md', 'docs/screen-assist.md', 'scripts/assist-collect.browser.js']) {
    text(f).split('\n').forEach((line, i) => {
      const at = `${f}:${i + 1}`;
      // 指令到反引號、「#」或連續空白（後面是說明）為止
      for (const m of line.matchAll(/node scripts\/live\.js((?: [\w./-]+)*)/g)) { commands++; const o = args(m[1]); assert.ok(!('error' in o), `${at}　${m[0]}：${/** @type {any} */ (o).error}`); }
      for (const m of line.matchAll(/(?<![\w/.-])(?:src|scripts|sites|platform|test|docs)\/[\w./-]*\w/g)) assert.ok(existsSync(new URL(m[0], root)), `${at}　沒有 ${m[0]}`);
      for (const m of line.matchAll(/launch\.json`? 的 `?([\w-]+)/g)) assert.ok(launch.includes(m[1]), `${at}　launch.json 沒有 ${m[1]}`);
    });
  }
  assert.ok(commands >= 7, '有掃到指令');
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

test('重新整理：只按專用瀏覽器視窗的鈕，附上標題；平常的瀏覽器不按', async () => {
  /** @type {any[]} */
  const got = [], screen = { click: async (/** @type {any[]} */ ...a) => { got.push(a); } };
  assert.equal(await reloader(screen, '遊戲', () => 0)(), false);
  assert.deepEqual(got, []);
  assert.equal(await reloader(screen, '遊戲', () => 7)(), true);
  assert.deepEqual(got, [[7, 95, 63, '遊戲']]);
  assert.match(script('live.js'), /reload: reloader\(screen, title, \(\) => \(awake \? hwnd : 0\)\)/);
});
