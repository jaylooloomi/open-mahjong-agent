// 在另一條執行緒管外部程序：主執行緒用 Atomics.wait 同步等答案（牌局引擎與 majiang-core 都是同步的）。
import { spawn } from 'node:child_process';
import { workerData } from 'node:worker_threads';

const { port, signal, command, args, cwd, env } = workerData, flag = new Int32Array(signal);
let child = null, buffer = '', tail = '', generation = 0;

const send = (msg) => { port.postMessage(msg); Atomics.add(flag, 0, 1); Atomics.notify(flag, 0); };

function start() {
  const mine = ++generation;
  buffer = ''; tail = '';
  // 不把這台電腦的環境變數（可能有金鑰）交給外部程式
  child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  child.stdin.on('error', () => {});
  child.stderr.setEncoding('utf8').on('data', (d) => { tail = (tail + d).slice(-4000); });
  child.stdout.setEncoding('utf8').on('data', (d) => {
    if (mine !== generation) return;
    buffer += d;
    for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) { const line = buffer.slice(0, i).trim(); buffer = buffer.slice(i + 1); if (line) send({ line }); }
  });
  let gone = false;
  const die = (why) => { if (mine === generation && !gone) { gone = true; send({ dead: `${why}：${tail.slice(-1500)}` }); } };
  child.on('error', (e) => die(e.message));
  child.on('close', (code) => die(`結束代碼 ${code}`));
}

port.on('message', (m) => {
  if (m.start) { if (child) { generation++; child.kill('SIGKILL'); } start(); }
  else if (m.write) child?.stdin.write(m.write);
  else if (m.close) {
    generation++;
    const force = setTimeout(() => { child?.kill('SIGKILL'); process.exit(0); }, 500);
    child?.once('close', () => { clearTimeout(force); process.exit(0); });
    child?.stdin.end();
  }
});
start();
