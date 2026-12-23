import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { meanSe, summarize } from '../../scripts/bot-bench/eval.mjs';
import { ExternalBot } from '../../scripts/bot-bench/external-bot.mjs';
import { LOCKDOWN, PROJECTS, available, dockerArgs, startProject } from '../../scripts/bot-bench/projects.mjs';
import { question, quiz, rate } from '../../scripts/bot-bench/quiz.mjs';
import { createBot } from '../../src/ai/bots.js';
import { kindOf } from '../../src/core/tiles.js';

test('誤差以一副牌為單位；只比大家都打完的牌；照每局輸贏排序', () => {
  assert.deepEqual(meanSe([1, 3]), { mean: 2, se: 1 });
  const row = (a, b) => ({ r: [[a, 1, 0, 0, 3], [b, 0, 0, 1, 0]] });
  const data = new Map([
    ['standard', new Map([[1, row(10, 10)], [2, row(0, 0)], [3, row(999, 999)]])],
    ['x', new Map([[1, { ...row(30, 10), st: { asked: 10, illegal: 1, errors: 2, restarts: 0, ms: [1, 2, 3, 4, 100, 5, 6, 7, 8, 9] } }], [2, row(20, 20)]])],
  ]);
  const [x, base] = summarize(data, 'standard');
  assert.equal(x.name, 'x');
  assert.deepEqual([x.deals, x.hands, x.mean, x.win, x.feed, x.tai], [2, 4, 20, 0.5, 0.5, 3]);
  assert.deepEqual([x.diff.mean, x.diff.se], [15, 5]);
  assert.deepEqual([x.asked, x.illegal, x.errors, x.p50], [10, 1, 2, 0.006]);
  assert.deepEqual([base.mean, base.diff], [5, null]);
});

test('外部程式一律沒有網路、非 root、唯讀、限制資源；只掛唯讀資料夾', () => {
  for (const flag of ['none', '--read-only', '65534:65534', 'ALL', 'no-new-privileges', '--memory', '--cpus', '--pids-limit']) assert.ok(LOCKDOWN.includes(flag), flag);
  for (const project of Object.keys(PROJECTS)) {
    const args = dockerArgs(project, 'x');
    assert.ok(LOCKDOWN.every((f) => args.includes(f)));
    args.forEach((a, i) => { if (args[i - 1] === '-v') assert.match(a, /:ro$/); });
    assert.ok(args.includes('-I'));
  }
  assert.throws(() => dockerArgs('nope', 'x'), RangeError);
});

test('牌效題：題目固定、我們的電腦幾乎都打進張最多的', () => {
  const q = question(3);
  assert.deepEqual(question(3).obs.seats[0].hand, q.obs.seats[0].hand);
  const table = rate(q.obs, q.req);
  assert.equal(table.size, new Set(q.req.options.filter((o) => o.type === 'discard').map((o) => kindOf(o.tile))).size);
  const r = quiz(createBot('fast', { seed: 'quiz' }), 10);
  assert.equal(r.asked, 10);
  assert.ok(r.sameShanten >= 9 && r.ratio / r.sameShanten > 0.95);
});

const docker = (() => {
  try { return execFileSync('docker', ['images', '-q', 'bb-py'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).length > 0; } catch { return false; }
})();
const STYLE = { tma: 'rule', maijong: 'lv5', meow: 'mcts:200:500', ryan: 'rule', hovoh: 'teacher' };
for (const project of Object.keys(PROJECTS)) {
  const skip = !available(project) ? `沒有下載 ${PROJECTS[project].repo}` : !docker ? '沒有 Docker 或映像檔 bb-py' : false;
  test(`真的跑一次 ${project}：5 題牌效都合法`, { skip }, () => {
    const bot = new ExternalBot({ start: () => startProject(project, STYLE[project]) });
    try {
      const r = quiz(bot, 5);
      assert.equal(r.asked, 5);
      assert.deepEqual([bot.stats.illegal, bot.stats.errors], [0, 0], JSON.stringify(bot.stats.samples));
      assert.ok(r.sameShanten >= 4);
    } finally { bot.close(); }
  });
}
