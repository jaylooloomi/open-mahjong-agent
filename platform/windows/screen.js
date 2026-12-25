// @ts-check
/**
 * 截圖與點擊：常駐一個 PowerShell 子程序（screen.ps1），讀回 RGBA。
 * 直接截某個視窗的內容（captureWindow，用 PrintWindow，被別的視窗蓋住也截得到）；點擊、滾輪送訊息進視窗，不動到滑鼠。
 * 座標是實體像素（子程序設成 DPI aware）。只在 Windows 上能用。
 */
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const SCRIPT = fileURLToPath(new URL('./screen.ps1', import.meta.url));

/** @typedef {{hwnd:number, pid:number, title:string}} Win */

export class Screen {
  constructor() {
    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    this.file = join(tmpdir(), `omg-assist-${process.pid}.bgra`);
    /** @type {((line: string) => void)[]} */
    this.waiting = [];
    const rl = createInterface({ input: /** @type {import('node:stream').Readable} */ (this.proc.stdout) });
    rl.on('line', (line) => this.waiting.shift()?.(line.trim()));
    this.ready = this.reply();
    this.proc.on('exit', () => { for (const w of this.waiting.splice(0)) w('err exited'); });
  }

  /** @returns {Promise<string>} */
  reply() {
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  /** @param {string} cmd */
  async send(cmd) {
    await this.ready;
    const p = this.reply();
    /** @type {import('node:stream').Writable} */ (this.proc.stdin).write(`${cmd}\n`);
    const line = await p;
    if (line.startsWith('err')) throw new Error(`截圖失敗：${line}`);
    return line;
  }

  /** 找標題含這段文字的視窗，回傳 hwnd（找不到 0）。 @param {string} title */
  async findWindow(title) {
    return Number(await this.send(`find ${title}`));
  }

  /**
   * 找遊戲視窗：標題以這段文字開頭（搜尋結果頁不算）。原本那個還符合就繼續用它，不會因為別的視窗疊上來就換掉；找不到回 0。
   * @param {string} title @param {number} [prefer] 原本用的 hwnd
   */
  async pickWindow(title, prefer = 0) {
    return Number(await this.send(`pick ${prefer} ${title}`));
  }

  /**
   * 截視窗的內容區。回傳影像與內容區在螢幕上的位置（實體像素）。
   * @param {number} hwnd
   */
  async captureWindow(hwnd) {
    const [x, y, w, h] = (await this.send(`wcap ${hwnd} ${this.file}`)).split(' ').map(Number);
    return { client: { x, y, w, h }, img: this.read(w, h) };
  }

  /**
   * 在視窗內容區 (x, y)（實體像素）點一下：送訊息進視窗，不動到滑鼠、被蓋住也點得到。
   * title：點之前再確認視窗標題還是以這段文字開頭（分頁被切走就不點，丟錯）。
   * @param {number} hwnd @param {number} x @param {number} y @param {string} [title]
   */
  async click(hwnd, x, y, title = '') {
    await this.send(`click ${hwnd} ${Math.round(x)} ${Math.round(y)}${title && ` ${title}`}`);
  }

  /**
   * 在視窗內容區 (x, y) 轉滾輪：送訊息進視窗，不動到滑鼠。
   * @param {number} hwnd @param {number} x @param {number} y @param {number} notches 幾格；負的往下 @param {string} [title] 點之前再確認的視窗標題
   */
  async wheel(hwnd, x, y, notches, title = '') {
    await this.send(`wheel ${hwnd} ${Math.round(x)} ${Math.round(y)} ${Math.round(notches)}${title && ` ${title}`}`);
  }

  /**
   * 螢幕上這塊區域（實體像素）有幾個取樣點（0～5）最上面是這個視窗：被別的視窗蓋住時變少。
   * @param {number} hwnd @param {{x:number, y:number, w:number, h:number}} r
   */
  async visible(hwnd, r) {
    return Number(await this.send(`vis ${hwnd} ${Math.round(r.x)} ${Math.round(r.y)} ${Math.round(r.w)} ${Math.round(r.h)}`));
  }

  /** 開那個視窗的程式的完整指令列；查不到回空字串 @param {number} hwnd */
  async argsOf(hwnd) {
    return this.send(`args ${hwnd}`);
  }

  /** 看得見的瀏覽器視窗 @returns {Promise<Win[]>} */
  async windows() {
    return (await this.send('list')).split(';').filter(Boolean).map((one) => {
      const [hwnd, pid, title = ''] = one.split(' ');
      return { hwnd: Number(hwnd), pid: Number(pid), title: Buffer.from(title, 'base64').toString('utf8') };
    });
  }

  /** 請視窗關掉（跟按 X 一樣） @param {number} hwnd */
  async closeWindow(hwnd) {
    await this.send(`close ${hwnd}`);
  }

  /** 讀暫存檔的 BGRA，轉成 RGBA。 @param {number} w @param {number} h */
  read(w, h) {
    const data = readFileSync(this.file);
    for (let i = 0; i < data.length; i += 4) {
      const b = data[i];
      data[i] = data[i + 2];
      data[i + 2] = b;
      data[i + 3] = 255;
    }
    return { width: w, height: h, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
  }

  close() {
    try { /** @type {import('node:stream').Writable} */ (this.proc.stdin).end('quit\n'); } catch {}
    setTimeout(() => this.proc.kill(), 1000).unref();
    try { rmSync(this.file, { force: true }); } catch {}
  }
}
