import assert from 'node:assert/strict';
import { test } from 'node:test';
import { childEnv, startSyncRpc } from '../../scripts/bot-bench/sync-rpc.mjs';

/** 用 node 當假的外部程式：每收到一行就執行 body（m = 收到的訊息，say = 回一行） */
const fake = (body, options = {}) => startSyncRpc({
  command: process.execPath,
  args: ['-e', `const say=(x)=>process.stdout.write(JSON.stringify(x)+'\\n');require('readline').createInterface({input:process.stdin}).on('line',(l)=>{const m=JSON.parse(l);if(m.op==='ping')return say({ok:true});${body}})`],
  ...options,
});

test('來回呼叫：內容完整（含中文）', () => {
  const rpc = fake('say({ got: m.x })');
  for (let i = 0; i < 50; i++) assert.deepEqual(rpc.call({ op: 'act', x: `第${i}筆` }), { got: `第${i}筆` });
  rpc.close();
});

test('程式不存在：立刻報錯，不會卡住', () => {
  const t0 = performance.now();
  assert.throws(() => startSyncRpc({ command: 'no-such-program-xyz', startTimeoutMs: 20_000 }), /子程序/);
  assert.ok(performance.now() - t0 < 10_000);
});

test('一啟動就結束：報錯並附上 stderr', () => {
  assert.throws(() => startSyncRpc({ command: process.execPath, args: ['-e', 'console.error("壞掉了");process.exit(3)'], startTimeoutMs: 20_000 }), /代碼 3.*壞掉了/s);
});

test('中途結束，以及結束後再呼叫：都立刻報錯，不會卡住', () => {
  const rpc = fake('process.exit(7)', { timeoutMs: 20_000 });
  const t0 = performance.now();
  assert.throws(() => rpc.call({ op: 'act' }), /代碼 7/);
  assert.equal(rpc.alive(), false);
  assert.throws(() => rpc.call({ op: 'act' }), /外部程序錯誤/);
  assert.ok(performance.now() - t0 < 10_000);
});

test('完全不回應：逾時報錯，這條連線作廢', () => {
  const rpc = fake('', { timeoutMs: 200 });
  assert.throws(() => rpc.call({ op: 'act' }), /200 毫秒/);
  assert.equal(rpc.alive(), false);
});

test('回應不是 JSON：報錯', () => {
  const rpc = fake("process.stdout.write('hello\\n')");
  assert.throws(() => rpc.call({ op: 'act' }), /不是 JSON/);
});

test('環境變數只留白名單，子程序看不到其他的', () => {
  assert.deepEqual(childEnv({ PATH: '/bin', Lang: 'C', GH_TOKEN: 'x', HOME: '/root', HTTPS_PROXY: 'y' }, { A: '1' }), { PATH: '/bin', Lang: 'C', A: '1' });
  process.env.BENCH_FAKE_SECRET = 'secret';
  try {
    const rpc = fake('say(Object.keys(process.env))');
    const keys = rpc.call({ op: 'act' }).map((k) => k.toUpperCase());
    rpc.close();
    assert.ok(!keys.includes('BENCH_FAKE_SECRET') && !keys.includes('HOME'));
    for (const k of keys) assert.ok(['PATH', 'LANG', 'LANGUAGE', 'LC_ALL', 'LC_CTYPE', 'TZ', 'SYSTEMROOT'].includes(k), k);
  } finally { delete process.env.BENCH_FAKE_SECRET; }
});
