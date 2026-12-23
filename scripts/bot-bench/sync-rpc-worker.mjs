// @ts-check
/** sync-rpc.mjs 的背景執行緒：與子程序的 stdin／stdout 通訊，把回應交給主執行緒。 */
import { parentPort, workerData } from 'node:worker_threads';
import { spawn } from 'node:child_process';

const { command, args, env, sab } = workerData;
const ctrl = new Int32Array(sab, 0, 2);
const payload = new Uint8Array(sab, 8);
const READY = 1;
const ERROR = 2;

const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...(env ?? {}) }, windowsHide: true });
/** @type {string[]} */
let stderrTail = [];
child.stderr.setEncoding('utf8');
child.stderr.on('data', (/** @type {string} */ d) => { stderrTail.push(d); if (stderrTail.length > 50) stderrTail = stderrTail.slice(-50); });
child.stdout.setEncoding('utf8');
let acc = '';
child.stdout.on('data', (/** @type {string} */ chunk) => {
  acc += chunk;
  let i;
  while ((i = acc.indexOf('\n')) >= 0) {
    const line = acc.slice(0, i);
    acc = acc.slice(i + 1);
    const bytes = Buffer.from(line, 'utf8');
    if (bytes.length > payload.length) {
      ctrl[1] = 0;
      Atomics.store(ctrl, 0, ERROR);
      Atomics.notify(ctrl, 0);
      continue;
    }
    payload.set(bytes);
    ctrl[1] = bytes.length;
    Atomics.store(ctrl, 0, READY);
    Atomics.notify(ctrl, 0);
  }
});
child.on('exit', (code) => {
  // 子程序結束時若主執行緒還在等，就讓它報錯（附上 stderr 尾端）
  const tail = Buffer.from(`子程序結束（代碼 ${code}）：${stderrTail.join('').slice(-2000)}`, 'utf8');
  const n = Math.min(tail.length, payload.length);
  payload.set(tail.subarray(0, n));
  ctrl[1] = n;
  Atomics.store(ctrl, 0, ERROR);
  Atomics.notify(ctrl, 0);
});

parentPort?.on('message', (/** @type {any} */ msg) => {
  if (msg.type === 'req') child.stdin.write(`${msg.line}\n`);
  else if (msg.type === 'close') child.stdin.end();
});
