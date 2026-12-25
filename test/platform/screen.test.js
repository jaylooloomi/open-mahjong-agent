// @ts-check
/**
 * 點擊真的送得到：對自己開的隱藏視窗送訊息（不動滑鼠、不碰別的視窗），看它收到什麼。只能在 Windows 上跑。
 * 走的是跟 scripts/live.js 一樣的路：pointer() → screen.js → screen.ps1 → 視窗。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Screen } from '../../platform/windows/screen.js';
import { pointer } from '../../scripts/live-options.js';

const TITLE = '測試 麻將 a b';

/** 開隱藏視窗。take(n)：收到 n 行就回，最多等 3 秒，少了就回已經收到的 */
function openHidden() {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('./hidden-window.ps1', import.meta.url)), '-Parent', String(process.pid), '-Title', Buffer.from(`${TITLE} - 視窗`).toString('base64')], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  const gone = once(child, 'exit');
  /** @type {string[]} */
  const lines = [];
  createInterface({ input: child.stdout }).on('line', (l) => lines.push(l.trim()));
  const take = async (/** @type {number} */ n, limit = 3000) => {
    for (const until = Date.now() + limit; lines.length < n && Date.now() < until;) await sleep(20);
    return lines.splice(0);
  };
  return {
    take,
    /** 視窗開好了，回傳 hwnd */
    async ready() { const [first = '（沒開起來）'] = await take(1, 30000); assert.match(first, /^hwnd [1-9]\d*$/); return Number(first.slice(5)); },
    async close() { child.kill(); await gone; },
  };
}

test('列視窗：只有瀏覽器的，標題原樣拿回來', { skip: process.platform !== 'win32' && '只有 Windows 有' }, async () => {
  const screen = new Screen(), closed = once(screen.proc, 'exit');
  try {
    for (const w of await screen.windows()) assert.ok(w.hwnd > 0 && w.pid > 0 && typeof w.title === 'string');
    await assert.rejects(screen.closeWindow(0), /err gone/);
  } finally { screen.close(); await closed; }
});

test('點擊送到指定的視窗：座標對、標題（有空白）對得上才點、不符就丟錯', { skip: process.platform !== 'win32' && '只有 Windows 有' }, async () => {
  const screen = new Screen(), closed = once(screen.proc, 'exit'), win = openHidden();
  try {
    // 截圖程序沒回應時不能一直等：收掉它，等著的那一個就會丟錯
    const stuck = setTimeout(() => screen.proc.kill(), 40000);
    try {
      const hwnd = await win.ready();
      const at = (/** @type {string} */ title, id = hwnd) => pointer(screen, title, () => id);
      // 不該點的先試：真的點了，下面收到的就會多出來
      await assert.rejects(at('測試 麻將 a c').click(1, 2), /err title/, '只差空白後面的字');
      await assert.rejects(at('麻將 a b').click(1, 2), /err title/, '要從頭開始一樣');
      await assert.rejects(at('測試 麻將 a c').wheel(1, 2, 1), /err title/);
      await assert.rejects(at(TITLE, 0).click(1, 2), /err gone/, '視窗不在');
      await at(TITLE).click(12.4, 34);
      await screen.click(hwnd, 56, 78);
      await at(TITLE).wheel(10, 20, -2);
      await at(TITLE).wheel(10, 20, 1);
      assert.deepEqual(await win.take(7), ['down 12 34', 'up 12 34', 'down 56 78', 'up 56 78', 'wheel -120', 'wheel -120', 'wheel 120']);
    } finally { clearTimeout(stuck); }
  } finally {
    screen.close();
    await Promise.all([closed, win.close()]);
  }
});
