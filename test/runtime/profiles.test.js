import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { HeuristicBot } from '../../src/ai/taiwan/bots.js';
import { createConfig, createHeadlessContainer, registerRendered } from '../../src/di/profiles.js';
import { TOKENS, viewToken } from '../../src/di/tokens.js';
import { ImmediateScheduler } from '../../src/runtime/scheduler.js';

const run = promisify(execFile);
const SIM = fileURLToPath(new URL('../../src/cli/sim.js', import.meta.url));

test('無畫面容器：解析 Session 後直接跑完一將', async () => {
  const c = createHeadlessContainer({ seed: 'profile', matchLimit: 1, rules: { rounds: 1 }, audit: true });
  const session = c.resolve(TOKENS.session);
  assert.equal(session.mode, 'headless');
  await session.start();
  assert.equal(session.status().stats.matches, 1);
  assert.ok(c.resolve(TOKENS.auditor).hands >= 4);
  assert.throws(() => session.setMode('rendered'), /沒有註冊有畫面模式/);
});

test('覆寫 token 就能換掉任何一層：自訂 Agent 與自訂畫面', async () => {
  const c = createHeadlessContainer({ seed: 'override', matchLimit: 1, rules: { rounds: 1 } });
  const calls = [];
  const spy = new HeuristicBot({ name: 'spy' });
  const original = spy.decide.bind(spy);
  spy.decide = (obs, req) => { calls.push(req.kind); return original(obs, req); };
  c.register(TOKENS.agents, () => [spy, new HeuristicBot(), new HeuristicBot(), new HeuristicBot()]);
  const frames = [];
  c.register(viewToken('headless'), () => ({ name: 'spy-view', present: (frame) => { frames.push(frame.ui.mode); } }));
  await c.resolve(TOKENS.session).start();
  assert.ok(calls.length > 10);
  assert.ok(frames.length > 0 && frames.every((m) => m === 'headless'));
});

test('註冊有畫面模式後可在兩種模式間切換，畫面實作只在第一次切換時建立', async () => {
  const c = createHeadlessContainer({ seed: 'switch', matchLimit: 1, rules: { rounds: 1 } });
  let created = 0;
  const rendered = [];
  registerRendered(c, {
    createView: () => {
      created++;
      return { name: 'fake-canvas', present: (frame, events) => { rendered.push(events.length); } };
    },
  });
  c.register('scheduler:rendered', () => new ImmediateScheduler());
  const session = c.resolve(TOKENS.session);
  assert.equal(created, 0);
  const done = session.start();
  session.setMode('rendered');
  assert.equal(created, 1);
  session.setMode('headless');
  session.setMode('rendered');
  assert.equal(created, 1);
  await done;
  assert.ok(rendered.length > 0);
});

test('設定檢查', () => {
  assert.throws(() => createConfig({ mode: 'fancy' }), /mode/);
  assert.throws(() => createConfig({ humanSeat: 4 }), /humanSeat/);
  assert.throws(() => createConfig({ bots: ['standard'] }), /bots/);
  assert.throws(() => createConfig({ rules: { rounds: 9 } }), /rounds/);
  assert.equal(createConfig({ speed: 2 }).speed, 2);
});

test('命令列模擬：JSON 統計與文字畫面', async () => {
  const { stdout } = await run(process.execPath, [SIM, '--matches', '1', '--rounds', '1', '--seed', 'cli', '--audit', '--json']);
  const summary = JSON.parse(stdout);
  assert.equal(summary.matches, 1);
  assert.ok(summary.hands >= 4);
  assert.equal(summary.seats.reduce((a, s) => a + s.total, 0), 0);
  const text = await run(process.execPath, [SIM, '--matches', '1', '--rounds', '1', '--seed', 'cli', '--view', 'text']);
  assert.ok(text.stdout.length > 100);
  assert.match(text.stdout, /完成 1 將/);
});

test('贏家抽成：netTotals 是扣掉抽成後的輸贏，四家合計等於負的總抽成', async () => {
  const c = createHeadlessContainer({ seed: 'fee', matchLimit: 1, rules: { rounds: 1, feePercent: 15 } });
  const session = c.resolve(TOKENS.session);
  await session.start();
  const { totals, netTotals } = session.status().stats;
  assert.equal(totals.reduce((a, b) => a + b, 0), 0);
  const fee = -netTotals.reduce((a, b) => a + b, 0);
  assert.ok(fee > 0, '有人胡牌就會被抽成');
  for (let i = 0; i < 4; i++) assert.ok(netTotals[i] <= totals[i]);
});

test('沒說是哪一種麻將就是台灣麻將；沒有登記的規則包會報錯', () => {
  assert.equal(createConfig().game, 'taiwan');
  assert.throws(() => createConfig({ game: 'nope' }), /沒有這種麻將：nope/);
});
