// @ts-check
/**
 * 只給「驗證」用：開一個自己的 Chrome（沒有才用 Edge）視窗（遠端除錯埠），用 Chrome DevTools Protocol 讀沙盒的 window.sandbox。
 * 建議本身絕對不能用到這裡的資料——它只拿來比對、以及在驗證模式替你按下真實的決定讓牌局繼續。
 * 用 Node 內建的 fetch 與 WebSocket，不裝套件。
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { findBrowser } from '../../platform/windows/browser.js';

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

export class Browser {
  /**
   * @param {{url: string, port?: number, profile: string, x?: number, y?: number, w?: number, h?: number, exe?: string, headless?: boolean, tries?: number, args?: string[]}} o
   *   headless：不開視窗（不會蓋到別的程式），用 screenshot()、click() 看畫面與點擊
   */
  static async launch({ url, port = 9333, profile, x = 40, y = 40, w = 1280, h = 860, exe, headless = false, tries = 100, args = [] }) {
    const path = exe ?? findBrowser();
    if (!path) throw new Error('找不到 Edge 或 Chrome');
    mkdirSync(profile, { recursive: true });
    const proc = spawn(path, [
      `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
      '--force-device-scale-factor=1', `--window-position=${x},${y}`, `--window-size=${w},${h}`, ...args, ...(headless ? ['--headless=new', '--mute-audio', url] : [`--app=${url}`]),
    ], { stdio: 'ignore' });
    // 沒開起來時說得出原因：自己退出了（同一個設定檔已經有瀏覽器在用）、連不上、還是頁面不對
    let gone = '還開著', saw = '';
    proc.once('exit', (code) => { gone = `自己退出了（${code}）`; }).once('error', (e) => { gone = e.message; });
    for (let i = 0; i < tries; i++) {
      await sleep(200);
      try {
        const list = /** @type {any[]} */ (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json());
        const page = list.find((t) => t.type === 'page' && String(t.url).startsWith(url.split('?')[0]));
        if (page) {
          const b = new Browser(proc, page.webSocketDebuggerUrl);
          await b.opened;
          return b;
        }
        saw = `看到的頁面：${list.map((t) => `${t.type} ${t.url}`).join('、') || '沒有'}`;
      } catch (e) { saw = `連不上（${/** @type {any} */ (e).cause?.code ?? /** @type {Error} */ (e).message}）`; }
    }
    proc.kill();
    throw new Error(`瀏覽器沒有開起來：${gone}，${saw}`);
  }

  /** @param {import('node:child_process').ChildProcess} proc @param {string} ws */
  constructor(proc, ws) {
    this.proc = proc;
    this.id = 0;
    /** @type {Map<number, {resolve: (v: any) => void, reject: (e: Error) => void}>} */
    this.pending = new Map();
    this.ws = new WebSocket(ws);
    this.opened = new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error('連不上瀏覽器'));
    });
    // 視窗被關掉：等著的都不會有回應了，馬上報錯，不要一直等
    this.ws.onclose = () => { for (const p of this.pending.values()) p.reject(new Error('瀏覽器視窗關掉了')); this.pending.clear(); };
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data));
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
    };
  }

  /** @param {string} method @param {object} [params] */
  call(method, params = {}) {
    const id = ++this.id;
    if (this.ws.readyState > 1) return Promise.reject(new Error('瀏覽器視窗關掉了'));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** 在頁面裡跑一段運算式，回傳 JSON 值。 @param {string} expression */
  async eval(expression) {
    const r = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }

  /** 整頁的截圖（PNG） @returns {Promise<Buffer>} */
  async screenshot() {
    return Buffer.from((await this.call('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })).data, 'base64');
  }

  /** 在頁面座標點一下，點完把滑鼠移到角落（停在牌上時那張牌會浮起來，下一張就認不出） @param {number} x @param {number} y */
  async click(x, y) {
    const at = { x, y, button: 'left', clickCount: 1 };
    await this.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.call('Input.dispatchMouseEvent', { type: 'mousePressed', ...at });
    await this.call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at });
    await this.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
  }

  /** 等到頁面上的 window.sandbox 可以用。 */
  async waitSandbox() {
    for (let i = 0; i < 100; i++) {
      if (await this.eval('!!(window.sandbox && window.sandbox.session)').catch(() => false)) return;
      await sleep(200);
    }
    throw new Error('頁面沒有 window.sandbox');
  }

  close() {
    try { this.ws.close(); } catch {}
    try { this.proc.kill(); } catch {}
  }
}
