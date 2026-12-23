// @ts-check
/**
 * 建議視窗：常駐一個 PowerShell 子程序（overlay.ps1），用 stdin 送指令。座標是螢幕實體像素。
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./overlay.ps1', import.meta.url));

export class Overlay {
  constructor() {
    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    this.ready = new Promise((resolve, reject) => {
      this.proc.stdout?.once('data', resolve);
      this.proc.once('exit', (code) => reject(new Error(`建議視窗結束了（${code}）`)));
    });
    this.ready.catch(() => {});
    this.last = '';
  }

  /** @param {string} line */
  async send(line) {
    await this.ready;
    this.proc.stdin?.write(`${line.replace(/[\r\n]/g, ' ')}\n`);
  }

  /** @param {{x:number, y:number, w:number, h:number}} r */
  area(r) {
    return this.send(`area ${[r.x, r.y, r.w, r.h].map(Math.round).join(' ')}`);
  }

  /**
   * 畫框與文字（同樣的內容不重送）。
   * @param {{x:number, y:number, w:number, h:number}|null} box @param {string} text
   */
  show(box, text) {
    const b = box ?? { x: 0, y: 0, w: 0, h: 0 };
    const line = `show ${[b.x, b.y, b.w, b.h].map(Math.round).join(' ')}\t${text}`;
    if (line === this.last) return;
    this.last = line;
    return this.send(line);
  }

  clear() {
    if (this.last === 'clear') return;
    this.last = 'clear';
    return this.send('clear');
  }

  close() {
    try { this.proc.stdin?.end('quit\n'); } catch {}
    setTimeout(() => this.proc.kill(), 1500).unref();
  }
}
