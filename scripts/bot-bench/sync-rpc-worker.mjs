// @ts-check
/**
 * sync-rpc.mjs 的背景執行緒：與子程序的 stdin／stdout 通訊，把回應交給主執行緒。
 * 子程序啟動失敗、結束、stdin 寫不進去，都會記成「已死」；之後每一筆請求立刻回錯誤，主執行緒不會卡住。
 */
import { parentPort, workerData } from 'node:worker_threads';
import { spawn } from 'node:child_process';

const { command, args, env, cwd, sab } = workerData;
const ctrl = new Int32Array(sab, 0, 2);
const payload = new Uint8Array(sab, 8);
const READY = 1;
const ERROR = 2;

/** 主執行緒正在等回應 */
let waiting = false;
/** 子程序不能用的原因；null = 還活著 @type {string|null} */
let dead = null;
let stderrTail = '';
let acc = '';

/** @param {number} status @param {string} text */
function reply(status, text) {
  if (!waiting) return;
  waiting = false;
  let bytes = Buffer.from(text, 'utf8');
  if (bytes.length > payload.length) {
    status = ERROR;
    bytes = Buffer.from(`回應太長（${bytes.length} 位元組）`, 'utf8');
  }
  payload.set(bytes);
  ctrl[1] = bytes.length;
  Atomics.store(ctrl, 0, status);
  Atomics.notify(ctrl, 0);
}

/** @param {string} why */
function die(why) {
  dead ??= `${why}${stderrTail ? `：${stderrTail.slice(-2000)}` : ''}`;
  reply(ERROR, dead);
}

const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env, cwd, windowsHide: true });
child.on('error', (err) => die(`子程序錯誤（${err.message}）`));
child.on('close', (code, signal) => die(`子程序結束（代碼 ${code ?? signal}）`));
child.stdin.on('error', (err) => die(`寫不進子程序（${err.message}）`));
child.stderr.setEncoding('utf8');
child.stderr.on('data', (/** @type {string} */ d) => { stderrTail = (stderrTail + d).slice(-4000); });
child.stdout.setEncoding('utf8');
child.stdout.on('data', (/** @type {string} */ chunk) => {
  acc += chunk;
  let i;
  while ((i = acc.indexOf('\n')) >= 0) {
    const line = acc.slice(0, i);
    acc = acc.slice(i + 1);
    reply(READY, line);
  }
});

parentPort?.on('message', (/** @type {any} */ msg) => {
  if (msg.type === 'req') {
    waiting = true;
    if (dead) reply(ERROR, dead);
    else child.stdin.write(`${msg.line}\n`);
  } else if (msg.type === 'close') {
    dead ??= '已關閉';
    child.stdin.end();
    // 不肯自己結束就強制結束（只結束自己啟動的這一個）
    setTimeout(() => child.kill('SIGKILL'), msg.graceMs ?? 1000).unref();
    if (msg.kill) child.kill('SIGKILL');
  }
});
