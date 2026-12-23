// @ts-check
/**
 * 看畫面打牌（第一版：只顯示建議）。
 *
 *   node scripts/assist.js                      找標題含「台灣十六張麻將沙盒」的視窗，持續截圖給建議（置頂透明視窗畫框寫字）
 *   node scripts/assist.js --verify             驗證模式：自己開伺服器與瀏覽器視窗，同時用 window.sandbox 的真實狀態比對建議
 *
 * 截圖預設跟著遊戲視窗：用 PrintWindow 直接截那個視窗的內容，被別的視窗蓋住也截得到；
 * 視窗移動、改大小時自動重找畫布、移動建議框。最小化時暫停。
 *
 * 選項：
 *   --fps N           每秒幾張（預設 4）
 *   --window 標題      要看的視窗（標題含這段文字，預設「台灣十六張麻將沙盒」）
 *   --screen          改成截整個螢幕找畫布（畫布被蓋住就看不到）
 *   --rect x,y,w,h    搭配 --screen：直接指定畫布在螢幕上的位置（實體像素），不自動找
 *   --no-overlay      不開建議視窗（只印在主控台）
 *   --auto            第二版：照建議自動點擊（要搭配跟著視窗的截圖；預設用 PostMessage 送進視窗，不動到你的滑鼠）
 *   --real-mouse      搭配 --auto：改成真的移動滑鼠點（PostMessage 沒反應的程式用）
 *   --delay N         搭配 --auto：看到穩定的新建議後等幾毫秒再點（預設 250）；沒反應 0.7 秒後再點，最多 4 次
 *   --verify 選項：--scenario JSON（固定第一局配牌，同 sandbox.newMatch 的 scenario，例如測自摸）、--dump（沒給建議或不一致時存截圖與狀態到 output/assist/verify-dump）、--prompts N（比對幾次後結束，預設 100）、--seed 文字、--speed N（沙盒速度，預設 1）、--port N（預設 8791）
 *   --verify --auto --match N（--from K 從第 K 將開始）：整將自己打，同一個種子先讓直接接後端的電腦（無畫面代打）打一將，再讓看畫面的電腦全程自己點；--rounds N（每將幾圈，預設 1）。紀錄在 output/assist/match-*.ndjson
 *
 * 建議只來自截圖（advisor.look）；--verify 讀到的真實狀態只拿來比對、以及在你的回合替你按下「直接接後端的電腦」的決定讓牌局繼續。
 * 只在 Windows 上能用（截圖與建議視窗用內建的 PowerShell）。
 */
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Advisor, describe } from '../src/assist/advisor.js';
import { clickPlan } from '../src/assist/click.js';
import { litButtons } from '../src/assist/legal.js';
import { locateCanvas } from '../src/assist/locate.js';
import { Templates } from '../src/assist/recognize.js';
import { createBot } from '../src/ai/bots.js';
import { kindOf } from '../src/core/tiles.js';
import { Browser } from './assist/cdp.js';
import { Overlay } from '../platform/windows/overlay.js';
import { encodePng } from '../platform/png.js';
import { Screen } from '../platform/windows/screen.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const has = (/** @type {string} */ k) => argv.includes(k);
const opt = (/** @type {string} */ k, /** @type {string} */ d) => {
  const i = argv.indexOf(k);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d;
};
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

const fps = Number(opt('--fps', '4'));
const verify = has('--verify');
const auto = has('--auto');
const clickDelay = Number(opt('--delay', '250'));
const T = Templates.fromJSON(JSON.parse(readFileSync(path.join(ROOT, 'src/assist/templates.json'), 'utf8')));

/** @typedef {{x:number, y:number, w:number, h:number, sx:number, sy:number}} Canvas  螢幕實體像素 */

/** 動作比對用的鍵（同 assist-train replay） @param {any} a */
export const actionKey = (a) => (a.type === 'discard' ? `d${kindOf(a.tile)}${a.ready ? 'r' : ''}` : a.type === 'chow' ? `c${a.base}` : a.type);

/**
 * 畫面來源：跟著視窗（預設）或截整個螢幕。grab() 回傳影像、影像左上角在螢幕上的位置。
 * @param {Screen} screen
 */
function makeSource(screen) {
  if (has('--screen')) {
    /** @type {{x:number, y:number, w:number, h:number}|null} */
    let area = null;
    const fixed = opt('--rect', '');
    return {
      label: '整個螢幕',
      async grab(/** @type {boolean} */ full) {
        if (fixed) {
          const [x, y, w, h] = fixed.split(',').map(Number);
          return { img: await screen.capture({ x, y, w, h }), origin: { x, y }, fixed: { x: 0, y: 0, w, h, sx: w / 1150, sy: h / 720 } };
        }
        const r = full || !area ? await screen.bounds() : area;
        return { img: await screen.capture(r), origin: { x: r.x, y: r.y }, fixed: null };
      },
      /** 之後只截畫布那塊 @param {{x:number, y:number, w:number, h:number}} r */
      narrow(r) { area = r; },
      /** @type {null|((x:number, y:number) => Promise<void>)} 截整個螢幕時不支援自動點擊 */
      click: null,
      /** @type {null|((r: {x:number, y:number, w:number, h:number}) => Promise<boolean>)} 截整個螢幕時看到的就是最上面那層 */
      visible: null,
    };
  }
  const title = opt('--window', '台灣十六張麻將沙盒');
  let hwnd = 0;
  return {
    label: `視窗「${title}」`,
    async grab() {
      if (!hwnd) hwnd = await screen.findWindow(title);
      if (!hwnd) return null;
      try {
        const { img, client } = await screen.captureWindow(hwnd);
        return { img, origin: { x: client.x, y: client.y }, fixed: null };
      } catch (e) {
        if (/gone/.test(String(e))) hwnd = 0;
        return null;
      }
    },
    narrow() {},
    /** 在截圖（視窗內容區）座標 (x, y) 點一下 @param {number} x @param {number} y */
    click: async (x, y) => {
      if (hwnd) await screen.click(hwnd, x, y, has('--real-mouse') ? 'real' : 'post');
    },
    /** 畫布這塊（螢幕座標）有沒有露在最上面：五個取樣點至少三個是遊戲視窗 @param {{x:number, y:number, w:number, h:number}} r */
    visible: async (r) => !hwnd || (await screen.visible(hwnd, r)) >= 3,
  };
}

const state = {
  /** @type {import('../src/assist/advisor.js').Advice|null} */
  advice: null,
  stableAt: 0,
  /** @type {Array<{t:number, s:number, a:string, h:number, d:number, w:number}>} 每張畫面的狀態變化（查反應慢用） */
  trace: [],
  /** @type {any} */
  prevState: null,
  /** @type {{action: any, at: number, first: number, tries: number, how: string}|null} 最近一次自動點擊的動作（first：這個決定第一次點的時間） */
  lastAuto: null,
  /** @type {{img: import('../src/assist/image.js').Image, canvas: Canvas, advisor: Advisor}|null} 最近一張（驗證時存檔查錯用） */
  last: null,
  frames: 0,
  stop: false,
};

async function main() {
  /** @type {Browser|null} */
  let browser = null;
  /** @type {import('node:child_process').ChildProcess|null} */
  let server = null;
  const screen = new Screen();
  const overlay = has('--no-overlay') ? null : new Overlay();
  const cleanup = () => {
    state.stop = true;
    screen.close();
    overlay?.close();
    browser?.close();
    server?.kill();
  };
  process.on('SIGINT', () => { cleanup(); process.exit(0); });

  try {
    if (verify) {
      const port = Number(opt('--port', '8791'));
      server = spawn(process.execPath, [path.join(ROOT, 'scripts/serve.js'), '--port', String(port)], { stdio: 'ignore' });
      await sleep(800);
      browser = await Browser.launch({ url: `http://127.0.0.1:${port}/dev.html`, port: Number(opt('--cdp', '9333')), profile: path.join(ROOT, 'output/assist/browser-profile') });
      await browser.waitSandbox();
      await sleep(1500);
    }

    const verifying = verify && browser ? (has('--match') ? runMatches(browser) : runVerify(browser)) : null;
    await Promise.race([lookLoop(makeSource(screen), overlay), verifying ?? new Promise(() => {})]);
    state.stop = true;
    if (verifying) await verifying;
  } finally {
    cleanup();
  }
}

/**
 * 截圖 → advisor.look() → 有新建議就更新視窗。畫布位置（相對截圖）在第一次、截圖大小改變、或連續很多張不穩定時重找。
 * @param {ReturnType<typeof makeSource>} source @param {Overlay|null} overlay
 */
async function lookLoop(source, overlay) {
  const advisor = new Advisor(T);
  /** @type {Canvas|null} 畫布在截圖裡的位置 */
  let canvas = null;
  let size = '';
  let area = '';
  let unstable = 0;
  let lastText = '';
  let spent = 0;
  let warned = false;
  if (auto && !source.click) console.log('自動點擊要用跟著視窗的截圖（不要加 --screen），這次只給建議');
  // 自動點擊：同一個決定（建議＋當時的畫面）只點一次；1.5 秒後畫面還一樣就再點，最多 3 次
  let actKey = '';
  let actAt = 0;
  let tries = 0;
  let firstSeen = 0;
  let waitSince = 0;
  let relocated = false;
  let relocate = false;
  let emptySince = 0;
  /** @type {Set<number>} 這手牌點了沒反應的牌種 */
  const ban = new Set();
  let banKey = '';
  /** 這次要做的事之前，最後點的是不是吃／碰（只有吃碰後才有不准打的牌） */
  let afterClaim = false;
  /** 正在點的動作種類 */
  let actType = '';
  while (!state.stop) {
    const t0 = Date.now();
    const shot = await source.grab(!canvas);
    if (!shot) {
      if (!warned) console.log(`找不到${source.label}（沒開、已關閉或最小化），等它出現…`);
      warned = true;
      await overlay?.clear();
      canvas = null;
      await sleep(1000);
      continue;
    }
    const { img, origin } = shot;
    const sizeNow = `${img.width}x${img.height}`;
    if (!canvas || sizeNow !== size || unstable > 40 || relocate) {
      relocate = false;
      canvas = shot.fixed ?? locateCanvas(img);
      unstable = 0;
      size = sizeNow;
      if (!canvas) {
        if (!warned) console.log(`${source.label}裡找不到牌桌畫布，1 秒後再找`);
        warned = true;
        await overlay?.clear();
        await sleep(1000);
        continue;
      }
      warned = false;
      console.log(`畫布：螢幕 (${origin.x + canvas.x}, ${origin.y + canvas.y}) ${canvas.w}×${canvas.h}，縮放 ${canvas.sx.toFixed(3)}`);
      if (has('--screen') && !shot.fixed) {
        source.narrow({ x: origin.x + canvas.x, y: origin.y + canvas.y, w: canvas.w, h: canvas.h });
        canvas = { ...canvas, x: 0, y: 0 };
        size = `${canvas.w}x${canvas.h}`;
        continue;
      }
    }
    // 畫布在螢幕上的位置（視窗移動時跟著動）
    const sc = { x: origin.x + canvas.x, y: origin.y + canvas.y, w: canvas.w, h: canvas.h };
    const areaNow = `${sc.x},${sc.y},${sc.w},${sc.h}`;
    if (areaNow !== area) {
      area = areaNow;
      await overlay?.area(sc);
      overlay && (overlay.last = '');
    }
    const r = advisor.look(img, { sx: canvas.sx, sy: canvas.sy, ox: canvas.x, oy: canvas.y });
    state.last = { img, canvas, advisor };
    state.frames++;
    unstable = r.stable ? 0 : unstable + 1;
    {
      // 跟上一張畫面哪裡不一樣（查畫面一直不穩定）
      const q = state.prevState;
      const parts = (/** @type {any} */ x) => ({ hand: x.hand, drawn: x.drawn, melds: x.melds, ...Object.fromEntries(x.rivers.map((rv, i) => [`river${i}`, rv])), pop: x.pop, flowers: x.flowers.map((f) => f.length), ...Object.fromEntries(Object.entries(x.marks).filter(([k]) => !k.startsWith('streak') && !k.startsWith('round.'))) });
      const diff = q ? Object.entries(parts(r.state)).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(parts(q)[k])).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ') : '';
      state.prevState = r.state;
      const e = { t: Date.now(), s: r.stable ? 1 : 0, a: r.advice?.text ?? '', h: r.state.hand.length, d: r.state.drawn ? 1 : 0, w: Advisor.waiting(r.state) ? 1 : 0, diff };
      const p = state.trace[state.trace.length - 1];
      if (!p || p.s !== e.s || p.a !== e.a || p.h !== e.h || p.d !== e.d || p.w !== e.w || e.diff) state.trace.push(e);
      if (state.trace.length > 400) state.trace.splice(0, 200);
    }
    // 連手牌都認不到 2 秒：畫布多半找錯了（例如找到整頁），重找
    if (r.state.hand.length === 0 && !r.state.drawn) {
      if (!emptySince) emptySince = Date.now();
      else if (Date.now() - emptySince >= 2000) {
        emptySince = 0;
        relocate = true;
      }
    } else emptySince = 0;
    if (r.stable) {
      state.stableAt = Date.now();
      // 3 秒內一定要有決定：畫面在等你、卻給不出建議時，1 秒後放寬張數重新判斷（並重找畫布），2 秒後用保守做法
      let a = r.advice;
      // 同一手牌之前點了沒反應的牌，繼續排除
      if (a && a.action.type === 'discard' && ban.size && JSON.stringify([a.state.hand, a.state.drawn]) === banKey && ban.has(kindOf(a.action.tile))) {
        const b = advisor.decide(a.state, { ban }) ?? advisor.decide(a.state, { ban, loose: true });
        if (b) a = { ...b, how: 'ban' };
      }
      if (!a && Advisor.waiting(r.state)) {
        if (!waitSince) waitSince = Date.now();
        const waited = Date.now() - waitSince;
        if (waited >= 1000 && !relocated) {
          relocated = true;
          relocate = true;
        }
        if (waited >= 1000) a = advisor.decide(r.state, { loose: true });
        if (!a && waited >= 2000) a = advisor.fallback(r.state);
      } else waitSince = 0;
      if (r.advice) relocated = false;
      state.advice = a;
      // 遊戲視窗被別的視窗蓋住時不畫框（框會畫在蓋住它的視窗上）；自動點擊照常
      const shown = !source.visible || (await source.visible(sc));
      if (a && shown) {
        const t = a.target;
        const box = t ? { x: sc.x + t.x * canvas.sx, y: sc.y + t.y * canvas.sy, w: t.w * canvas.sx, h: t.h * canvas.sy } : null;
        await overlay?.show(box, a.text);
      } else {
        await overlay?.clear();
      }
      const text = a ? a.text : '';
      if (text !== lastText && (!verify || auto)) console.log(text ? `  建議：${text}` : '（沒有建議）');
      lastText = text;
      if (auto && a && source.click) {
        const key = JSON.stringify([actionKey(a.action), a.state.hand, a.state.drawn, a.state.pop, [...litButtons(a.state)].sort()]);
        // 打牌點了三次畫面都沒變：那張多半是灰的（規則不准打），排除它重新判斷（兩次太急：點擊偶爾被吃掉）
        // 不是剛吃碰完：沒有不准打的牌，多半是點擊被吃掉，繼續點同一張（最多 8 次）
        if (key === actKey && tries >= 3 && a.action.type === 'discard' && afterClaim && Date.now() - actAt >= 700) {
          const handKey = JSON.stringify([a.state.hand, a.state.drawn]);
          if (handKey !== banKey) ban.clear();
          banKey = handKey;
          ban.add(kindOf(a.action.tile));
          const b = advisor.decide(a.state, { ban }) ?? advisor.decide(a.state, { ban, loose: true });
          if (b && b.action.type === 'discard' && !ban.has(kindOf(b.action.tile))) {
            console.log(`  ${a.text} 點了沒反應（可能不准打），改成：${b.text}`);
            a = { ...b, how: 'ban' };
            state.advice = a;
          }
        }
        const key2 = JSON.stringify([actionKey(a.action), a.state.hand, a.state.drawn, a.state.pop, [...litButtons(a.state)].sort()]);
        if (key2 !== actKey) {
          // 換成新的事要做：上一件點的是吃碰（例如吃了之後輪到你打），這一件就是吃碰後的打牌
          if (a.how !== 'ban') afterClaim = actType === 'chow' || actType === 'pong';
          actType = a.action.type;
          actKey = key2;
          tries = 0;
          actAt = 0;
          firstSeen = Date.now();
        }
        const due = tries === 0 ? Date.now() - firstSeen >= clickDelay : Date.now() - actAt >= 700;
        if (due && tries < (a.action.type === 'discard' && !afterClaim ? 8 : 4)) {
          const plan = clickPlan(a.action, a.request, a.state);
          if (plan) {
            tries++;
            actAt = Date.now();
            state.lastAuto = { action: a.action, at: actAt, first: tries === 1 ? actAt : (state.lastAuto?.first ?? actAt), tries, how: a.how ?? 'normal' };
            console.log(`  點擊：${plan.map((p) => p.what).join(' → ')}${tries > 1 ? `（第 ${tries} 次）` : ''}${a.how && a.how !== 'normal' ? `［${a.how === 'loose' ? '重新判斷' : '保守做法'}］` : ''}`);
            for (const [i, p] of plan.entries()) {
              if (i > 0) await sleep(p.what.startsWith('variant') ? 700 : 350); // 選項框、聽牌模式要等畫面切過去
              await source.click(canvas.x + p.x * canvas.sx, canvas.y + p.y * canvas.sy);
            }
          } else if (tries === 0) {
            tries = 99;
            console.log(`  點不了：畫面上找不到「${a.text}」要點的地方`);
          }
        }
      }
    }
    const dt = Date.now() - t0;
    spent += dt;
    if (state.frames % 50 === 0) console.log(`  …${state.frames} 張，平均每張 ${(spent / state.frames).toFixed(0)} ms`);
    await sleep(Math.max(0, 1000 / fps - dt));
  }
}

/**
 * 沒給建議或不一致時存下：截圖（只有畫布）、辨識結果、Tracker 組出的 Observation、真實的 Observation。
 * @param {string} base @param {any} obs @param {any} truth
 */
function dump(base, obs, truth) {
  const L = state.last;
  if (!L) return;
  mkdirSync(path.dirname(base), { recursive: true });
  const { img, canvas: c, advisor } = L;
  const crop = { width: c.w, height: c.h, data: new Uint8Array(c.w * c.h * 4) };
  for (let y = 0; y < c.h; y++) crop.data.set(img.data.subarray(((y + c.y) * img.width + c.x) * 4, ((y + c.y) * img.width + c.x + c.w) * 4), y * c.w * 4);
  writeFileSync(`${base}.png`, encodePng(crop));
  const seen = advisor.tracker.observation();
  writeFileSync(`${base}.json`, JSON.stringify({ truth: describe(truth, obs.request), request: obs.request, state: advisor.prev, myClaim: advisor.tracker.myClaim, seen, obs }, null, 1));
}

/**
 * 驗證：照真實狀態找出「等你決定」的時刻，等看畫面這邊有穩定的新畫面後比對，再替你按下直接接後端的電腦的決定。
 * @param {Browser} browser
 */
async function runVerify(browser) {
  const limit = Number(opt('--prompts', '100'));
  const seed = opt('--seed', `assist-${Date.now()}`);
  const log = path.join(ROOT, 'output/assist', `verify-${Date.now()}.ndjson`);
  mkdirSync(path.dirname(log), { recursive: true });
  await browser.eval(`(sandbox.setAutoPlay(false), sandbox.setSpeed(${Number(opt('--speed', '1'))}), sandbox.newMatch({seed: ${JSON.stringify(seed)}, rounds: 4${has('--scenario') ? `, scenario: ${opt('--scenario', '{}')}` : ''}}), true)`);
  let total = 0;
  let same = 0;
  let none = 0;
  while (!state.stop && total < limit) {
    await sleep(200);
    /** @type {any} */
    const st = await browser.eval('sandbox.getState()');
    if (!st.status.running && !st.status.waitingForHuman) {
      await browser.eval(`(sandbox.newMatch({seed: ${JSON.stringify(`${seed}-${total}`)}, rounds: 4}), true)`);
      continue;
    }
    if (!st.status.waitingForHuman) continue;
    const obs = st.frame?.observation;
    if (!(obs?.request && obs.request.seat === obs.viewer)) {
      await browser.eval("(sandbox.act({type: 'pass'}), true)");
      continue;
    }
    const tPrompt = Date.now();
    // 已宣告聽牌、只能打剛摸那張：沙盒會自己打掉，不用點（等它過去）
    const plain = obs.request.options.filter((/** @type {any} */ o) => o.type === 'discard' && !o.ready);
    if (auto && obs.request.kind === 'turn' && obs.seats[0].ready.declared && plain.length === 1 && obs.request.options.length === 1) {
      await sleep(1500);
      continue;
    }
    if (auto) {
      // 自動點擊：不替你按，等看畫面的那邊自己點；10 秒內沒解決就算沒點成，改由這裡按下真實的決定
      const promptKey = JSON.stringify(obs.request);
      const truth = createBot('standard').decide(obs, obs.request);
      let resolved = false;
      while (Date.now() - tPrompt < 10000) {
        await sleep(150);
        /** @type {any} */
        const now = await browser.eval('sandbox.getState()');
        const o = now.frame?.observation;
        if (!now.status.waitingForHuman || !o?.request || JSON.stringify(o.request) !== promptKey) {
          if (process.env.OMG_DEBUG) console.log('  [debug] 結束於', Date.now() - tPrompt, 'ms', now.status.waitingForHuman, JSON.stringify(o?.request)?.slice(0, 200), '原本', promptKey.slice(0, 200));
          resolved = true;
          break;
        }
      }
      const did = state.lastAuto && state.lastAuto.at >= tPrompt - 500 ? state.lastAuto.action : null;
      total++;
      const ok = resolved && !!did && actionKey(did) === actionKey(truth);
      if (!resolved) none++;
      else if (ok) same++;
      const line = { n: total, kind: obs.request.kind, truth: describe(truth, obs.request), clicked: did ? describe(did, obs.request) : null, resolved, ok };
      appendFileSync(log, `${JSON.stringify(line)}\n`);
      console.log(`${String(total).padStart(3)} ${ok ? '✓' : resolved ? '✗' : '－'} 後端：${line.truth}｜自動點：${resolved ? (line.clicked ?? '（不明）') : '（10 秒內沒點成）'}`);
      if (!ok && has('--dump')) dump(path.join(path.dirname(log), 'verify-dump', `${path.basename(log, '.ndjson')}-${String(total).padStart(3, '0')}`), obs, truth);
      if (!resolved) {
        await browser.eval(`(sandbox.act(${JSON.stringify(truth)}), true)`).catch(() => {});
      }
      continue;
    }
    // 等你決定：至少等 1.2 秒，再等一張在那之後的穩定畫面（最多 5 秒）
    await sleep(1200);
    while (state.stableAt < tPrompt + 1000 && Date.now() - tPrompt < 5000) await sleep(100);
    const truth = createBot('standard').decide(obs, obs.request);
    const advice = state.stableAt >= tPrompt + 1000 ? state.advice : null;
    total++;
    const ok = !!advice && actionKey(advice.action) === actionKey(truth);
    if (!advice) none++;
    else if (ok) same++;
    const line = { n: total, kind: obs.request.kind, truth: describe(truth, obs.request), advice: advice?.text ?? null, ok, hand: obs.handNumber ?? null };
    appendFileSync(log, `${JSON.stringify(line)}\n`);
    if (!ok && has('--dump')) dump(path.join(path.dirname(log), 'verify-dump', `${path.basename(log, '.ndjson')}-${String(total).padStart(3, '0')}`), obs, truth);
    console.log(`${String(total).padStart(3)} ${ok ? '✓' : advice ? '✗' : '－'} 後端：${line.truth}｜看畫面：${line.advice ?? '（沒有建議）'}`);
    // 牌局可能已經被別的事件改變：用最新的 request 決定再按
    /** @type {any} */
    const st2 = await browser.eval('sandbox.getState()');
    const o2 = st2.frame?.observation;
    if (st2.status.waitingForHuman && o2?.request && o2.request.seat === o2.viewer) {
      const act = createBot('standard').decide(o2, o2.request);
      await browser.eval(`(sandbox.act(${JSON.stringify(act)}), true)`);
    }
  }
  const pct = (/** @type {number} */ n) => `${((100 * n) / Math.max(1, total)).toFixed(1)}%`;
  if (auto) {
    console.log(`\n自動點擊 ${total} 次：點成而且跟直接接後端一樣 ${same}（${pct(same)}）、點成但不一樣 ${total - same - none}（${pct(total - same - none)}）、沒點成 ${none}（${pct(none)}）；看了 ${state.frames} 張`);
    console.log(`紀錄：${path.relative(ROOT, log)}`);
    return;
  }
  console.log(`\n驗證 ${total} 次：建議一致 ${same}（${pct(same)}）、不一致 ${total - same - none}（${pct(total - same - none)}）、沒給建議 ${none}（${pct(none)}）；看了 ${state.frames} 張`);
  console.log(`紀錄：${path.relative(ROOT, log)}`);
}

/** 讀沙盒事件紀錄裡這個種子第一將的局結果與最後分數（開將前先清掉紀錄） @param {Browser} browser @param {string} seed */
async function matchRecord(browser, seed) {
  /** @type {string} */
  const text = await browser.eval('sandbox.session.eventLog.toNdjson()');
  const lines = text.split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const end = lines.find((r) => r.t === 'matchEnd' && r.seed === seed);
  return end ? { scores: end.scores, hands: lines.filter((r) => r.t === 'handEnd' && r.match === end.match && r.seed === seed).map((r) => r.result) } : null;
}

/** 清掉事件紀錄再開一將 @param {Browser} browser @param {string} seed @param {number} rounds */
async function startMatch(browser, seed, rounds) {
  await browser.eval(`(sandbox.session.eventLog.clear(), sandbox.newMatch({seed: ${JSON.stringify(seed)}, rounds: ${rounds}}), true)`);
}

/** 一將裡你的統計 @param {{scores:number[], hands:any[]}} r */
const seatStats = (r) => ({
  score: r.scores[0],
  hands: r.hands.length,
  win: r.hands.filter((h) => h.winner === 0).length,
  tsumo: r.hands.filter((h) => h.winner === 0 && h.winType === 'tsumo').length,
  dealIn: r.hands.filter((h) => h.loser === 0).length,
  tai: r.hands.filter((h) => h.winner === 0).reduce((a, h) => a + h.tai, 0),
});

/**
 * 比戰績：同一個種子先讓直接接後端的電腦（代打、無畫面）打一將，再讓看畫面的電腦自己點完同一將，比較你的分數。
 * 看畫面這邊整將都由截圖與點擊決定；10 秒內沒點成的那一步才由這裡按下後端的決定（算進「沒點成」）。
 * @param {Browser} browser
 */
async function runMatches(browser) {
  const count = Number(opt('--match', '4'));
  const rounds = Number(opt('--rounds', '1'));
  const seed = opt('--seed', `match-${Date.now()}`);
  const log = path.join(ROOT, 'output/assist', `match-${Date.now()}.ndjson`);
  mkdirSync(path.dirname(log), { recursive: true });
  await browser.eval(`(sandbox.setSpeed(${Number(opt('--speed', '1'))}), true)`);
  /** @type {{backend: any, screen: any}[]} */
  const rows = [];
  let prompts = 0;
  let missed = 0;
  let differ = 0;
  /** @type {number[]} 每次決定從輪到你到第一次點下去的毫秒（沒點成算 10000） */
  const times = [];
  /** @type {Record<string, number>} */
  const hows = {};
  const from = Number(opt('--from', '0'));
  for (let i = from; i < from + count && !state.stop; i++) {
    const s = `${seed}-${i}`;
    // 直接接後端：無畫面＋代打，跑完讀紀錄
    await browser.eval("(sandbox.setMode('headless'), sandbox.setAutoPlay(true), true)");
    await startMatch(browser, s, rounds);
    /** @type {any} */
    let backend = null;
    while (!backend && !state.stop) {
      await sleep(300);
      backend = await matchRecord(browser, s);
    }
    if (!backend) break;
    // 看畫面：有畫面、不代打，整將交給自動點擊
    await browser.eval("(sandbox.setAutoPlay(false), sandbox.setMode('rendered'), true)");
    await startMatch(browser, s, rounds);
    /** @type {any} */
    let screen = null;
    while (!screen && !state.stop) {
      await sleep(200);
      screen = await matchRecord(browser, s);
      if (screen) break;
      /** @type {any} */
      const st = await browser.eval('sandbox.getState()');
      const obs = st.frame?.observation;
      if (!st.status.waitingForHuman || !obs?.request) continue;
      if (obs.request.seat !== obs.viewer) {
        await browser.eval("(sandbox.act({type: 'pass'}), true)");
        continue;
      }
      const tPrompt = Date.now();
      const plain = obs.request.options.filter((/** @type {any} */ o) => o.type === 'discard' && !o.ready);
      if (obs.request.kind === 'turn' && obs.seats[0].ready.declared && plain.length === 1 && obs.request.options.length === 1) {
        await sleep(1500);
        continue;
      }
      const key = JSON.stringify(obs.request);
      const truth = createBot('standard').decide(obs, obs.request);
      let resolved = false;
      while (Date.now() - tPrompt < 10000 && !state.stop) {
        await sleep(150);
        /** @type {any} */
        const now = await browser.eval('sandbox.getState()');
        const o = now.frame?.observation;
        if (!now.status.waitingForHuman || !o?.request || JSON.stringify(o.request) !== key) {
          resolved = true;
          break;
        }
      }
      prompts++;
      const did = state.lastAuto && state.lastAuto.at >= tPrompt - 500 ? state.lastAuto.action : null;
      const ok = resolved && !!did && actionKey(did) === actionKey(truth);
      const canWin = obs.request.options.some((/** @type {any} */ o) => o.type === 'win');
      const ms = did ? state.lastAuto.first - tPrompt : null;
      const seenMatch = state.last?.advisor.tracker.observation().match;
      const seenSeats = state.last?.advisor.tracker.observation().seats;
      const table = {
        wind: [seenMatch?.roundWind, obs.match?.roundWind], streak: [seenMatch?.dealerStreak, obs.match?.dealerStreak],
        flowers: [seenSeats?.map((x) => x.flowers.length), obs.seats.map((/** @type {any} */ x) => x.flowers.length)],
      };
      const line = { t: 'prompt', seed: s, table, hand: obs.handNumber ?? null, kind: obs.request.kind, canWin, ms, endMs: Date.now() - tPrompt, tries: did ? state.lastAuto.tries : 0, how: did ? state.lastAuto.how : null, truth: describe(truth, obs.request), clicked: did ? describe(did, obs.request) : null, resolved, ok, advice: state.advice?.text ?? null,
        trace: ms != null && ms > 3000 ? state.trace.filter((e) => e.t >= tPrompt - 1000 && e.t <= tPrompt + ms + 200).map((e) => ({ ...e, t: e.t - tPrompt })) : undefined };
      appendFileSync(log, `${JSON.stringify(line)}\n`);
      times.push(resolved && ms != null ? ms : 10000);
      if (line.how) hows[line.how] = (hows[line.how] ?? 0) + 1;
      if (!ok || canWin) console.log(`  ${ok ? '✓' : resolved ? '✗' : '－'}${canWin ? '［可胡］' : ''} 後端：${line.truth}｜自動點：${resolved ? (line.clicked ?? '（不明）') : '（10 秒內沒點成）'}｜建議：${line.advice ?? '（沒有）'}`);
      if (!ok && has('--dump')) dump(path.join(path.dirname(log), 'match-dump', `${path.basename(log, '.ndjson')}-${String(prompts).padStart(4, '0')}`), obs, truth);
      if (!resolved) {
        missed++;
        await browser.eval(`(sandbox.act(${JSON.stringify(truth)}), true)`).catch(() => {});
      } else if (!ok) differ++;
    }
    if (!screen) break;
    const row = { seed: s, backend: seatStats(backend), screen: seatStats(screen) };
    rows.push(row);
    appendFileSync(log, `${JSON.stringify({ ...row, backendScores: backend.scores, screenScores: screen.scores })}\n`);
    console.log(`第 ${i + 1} 將（${s}）：後端 ${row.backend.score}｜看畫面 ${row.screen.score}（差 ${row.screen.score - row.backend.score}）；胡 ${row.backend.win}/${row.screen.win}、放槍 ${row.backend.dealIn}/${row.screen.dealIn}`);
  }
  const n = rows.length;
  if (!n) return;
  const sum = (/** @type {(r: any) => number} */ f) => rows.reduce((a, r) => a + f(r), 0);
  const hb = sum((r) => r.backend.hands);
  const hs = sum((r) => r.screen.hands);
  const diffs = rows.map((r) => r.screen.score - r.backend.score);
  const mean = diffs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(diffs.reduce((a, d) => a + (d - mean) ** 2, 0) / Math.max(1, n - 1));
  const pct = (/** @type {number} */ a, /** @type {number} */ b) => `${((100 * a) / Math.max(1, b)).toFixed(1)}%`;
  for (const [name, k, h] of /** @type {const} */ ([['直接接後端', 'backend', hb], ['看畫面', 'screen', hs]])) {
    const win = sum((r) => r[k].win);
    console.log(`${name}：每將 ${(sum((r) => r[k].score) / n).toFixed(1)} 分、${h} 局、胡 ${pct(win, h)}、自摸 ${pct(sum((r) => r[k].tsumo), h)}、放槍 ${pct(sum((r) => r[k].dealIn), h)}、平均台 ${(sum((r) => r[k].tai) / Math.max(1, win)).toFixed(2)}`);
  }
  console.log(`差（看畫面−後端）：每將 ${mean.toFixed(1)} ± ${(1.96 * sd / Math.sqrt(n)).toFixed(1)} 分（${n} 將）`);
  console.log(`看畫面這邊 ${prompts} 次決定：沒點成 ${missed}、點的跟後端不同 ${differ}`);
  const sorted = times.slice().sort((a, b) => a - b);
  const q = (/** @type {number} */ p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
  console.log(`反應時間（輪到你→第一次點）：中位數 ${q(0.5)} ms、90% ${q(0.9)} ms、最慢 ${q(1)} ms；3 秒內 ${pct(times.filter((t) => t <= 3000).length, times.length)}`);
  console.log(`怎麼決定的：${Object.entries(hows).map(([k, v]) => `${k === 'normal' ? '正常' : k === 'loose' ? '重新判斷' : k === 'ban' ? '排除不准打的牌' : '保守做法'} ${v}`).join('、')}`);
  console.log(`紀錄：${path.relative(ROOT, log)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
