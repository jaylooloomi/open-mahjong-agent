#!/usr/bin/env node
// @ts-check
/**
 * 沙盒端到端驗證：看畫面的主控（sites/sandbox ＋ src/live）自己打整將，每次決定都跟「直接接後端的電腦」比對。
 *
 *   node scripts/sandbox-verify.js --match 10 --seed cmp1    同一個種子先讓後端的電腦打一將，再讓看畫面的主控自己點完同一將
 *   node scripts/sandbox-verify.js --prompts 100             只看不點：比對建議，再替它按下後端的決定讓牌局繼續
 *
 * 選項：--from K 從第 K 將開始；--rounds N 每將幾圈（預設 1）；--speed N 沙盒速度；--scenario JSON 固定第一局配牌（--prompts 用）；
 *   --dump 不一致或沒點成時存截圖與牌面；--port N、--cdp N 換連接埠；
 *   --show 開真的視窗，截圖與點擊走跟實戰一樣的路（PrintWindow、PostMessage）；沒寫就用看不見的瀏覽器，不會蓋到別的視窗
 *
 * 主控只看得到截圖。window.sandbox 的真實狀態只拿來比對，以及它 10 秒內沒做成時替它按下，讓牌局繼續（算「沒點成」）。
 * 標準答案是「從這一將開頭就坐在你位子上的電腦」：它記得有人報聽之後別家打過哪些牌（現物）。每次用全新電腦算的答案（舊的比法）另外列。
 * 紀錄在 output/live/sandbox-verify/（設了環境變數 MAJ_DATA 就在它裡面的 sandbox-verify/）。
 */
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { encodePng } from '../platform/png.js';
import { Screen } from '../platform/windows/screen.js';
import { createAdapter } from '../sites/sandbox/index.js';
import { createBot } from '../src/ai/taiwan/bots.js';
import { describe } from '../src/assist/taiwan/advisor.js';
import { decodePng } from '../src/assist/image.js';
import { kindOf } from '../src/core/tiles.js';
import { createBrain } from '../src/live/taiwan/brain.js';
import { createController } from '../src/live/controller.js';
import { labelOf } from '../src/live/describe.js';
import { rulesOf } from '../src/live/site-rules.js';
import { kindOfLabel } from '../src/live/table-state.js';
import { Browser } from './assist/cdp.js';
import { verifyDirs } from './live-options.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2), has = (/** @type {string} */ k) => argv.includes(k);
const opt = (/** @type {string} */ k, /** @type {string} */ d) => { const i = argv.indexOf(k); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const sleep = (/** @type {number} */ ms) => /** @type {Promise<void>} */ (new Promise((r) => { setTimeout(r, ms); }));

/** 等它自己做成最多多久；做得慢算超過多久；看建議時等畫面反映多久 */
const LIMIT = 10000, SLOW = 3000, SETTLE = 1200;
const at = verifyDirs(ROOT, process.env.MAJ_DATA);
if ('error' in at) { console.error(at.error); process.exit(1); }
const { dir: DIR, profile: PROFILE } = at, STAMP = Date.now(), LOG = path.join(DIR, `${STAMP}.ndjson`);

/** 後端的決定與主控的意圖換成同一種寫法來比 @param {any} a */
const keyOfAction = (a) => (a.type === 'discard' ? `d${kindOf(a.tile)}${a.ready ? 'r' : ''}` : a.type === 'chow' ? `c${a.base}` : a.type === 'ron' || a.type === 'tsumo' ? 'win' : a.type);
/** @param {import('../src/live/table-state.js').Intent} i */
const keyOfIntent = (i) => (i.type === 'discard' ? `d${kindOfLabel(i.tile)}${i.ready ? 'r' : ''}` : i.type === 'chow' ? `c${Math.min(...i.tiles.map(kindOfLabel))}` : i.type);

/** 已宣告聽牌、只能打剛摸那張：沙盒會自己打掉，不用比 @param {any} obs */
const automatic = (obs) => obs.request.kind === 'turn' && obs.seats[0].ready.declared && obs.request.options.length === 1 && obs.request.options[0].type === 'discard' && !obs.request.options[0].ready;

mkdirSync(DIR, { recursive: true });
const write = (/** @type {object} */ line) => appendFileSync(LOG, `${JSON.stringify(line)}\n`);
const port = Number(opt('--port', '8792')), show = has('--show'), match = has('--match') || !has('--prompts');
const server = spawn(process.execPath, [path.join(ROOT, 'scripts/serve.js'), '--port', String(port)], { stdio: 'ignore' });
await sleep(800);
const browser = await Browser.launch({ url: `http://127.0.0.1:${port}/dev.html`, port: Number(opt('--cdp', '9334')), profile: path.join(PROFILE, opt('--cdp', '9334')), headless: !show });
await browser.waitSandbox();
await sleep(1500);

/** @type {{intent:import('../src/live/table-state.js').Intent, text:string, at:number, first:number, tries:number, policies:any}|null} 主控最近一次的決定 */
let last = null;
/** @type {{t:string, at:number}[]} 主控最近的紀錄（沒點成時查原因） */
let recent = [];
/** @type {import('../src/vision/color.js').Image|null} */
let image = null;
let clicking = false, stopped = false, frames = 0;

const adapter = await createAdapter(), screen = show ? new Screen() : null, rules = rulesOf(adapter.rules), brain = createBrain({ watch: adapter.defaults.watch, rules });
/** 主控最近一次決定時，它以為的牌面（跟真的比，查為什麼決定不一樣） @type {any} */
let believed = null;
let hwnd = 0;
const controller = createController({
  adapter, rules, brain,
  io: {
    async capture() {
      frames++;
      if (!screen) return (image = decodePng(await browser.screenshot(), (b) => inflateSync(b)));
      hwnd = await screen.findWindow(adapter.window.title);
      return (image = (await screen.captureWindow(hwnd)).img);
    },
    click: async (x, y) => { if (screen) await screen.click(hwnd, x, y); else await browser.click(x, y); },
    now: Date.now, sleep,
    enabled: () => clicking,
    record(e) {
      recent.push(e);
      if (recent.length > 60) recent = recent.slice(-40);
      const x = /** @type {any} */ (e);
      if (e.t === 'decision') believed = brain.advisor.tracker.observation();
      if (e.t === 'decision') last = { intent: x.intent, text: labelOf(x.intent, { drawn: x.state?.drawn }) ?? x.intent.type, at: e.at, first: last && last.intent === x.intent ? last.first : e.at, tries: 1, policies: x.policies };
      if (e.t === 'confirm' && last) last.tries = Math.max(last.tries, x.tries);
      if (e.t === 'error') console.log(`  出錯：${x.text}`);
    },
  },
});
const looking = controller.run(() => stopped);

const state = () => /** @type {Promise<any>} */ (browser.eval('sandbox.getState()'));
const actFor = (/** @type {any} */ a) => browser.eval(`(sandbox.act(${JSON.stringify(a)}), true)`).catch(() => {});
let count = 0;
/** 存下這一刻的畫面與紀錄 @param {object} info */
function dump(info) {
  if (!has('--dump') || !image) return;
  const base = path.join(DIR, `${STAMP}-${String(count).padStart(4, '0')}`);
  writeFileSync(`${base}.png`, encodePng(image));
  writeFileSync(`${base}.json`, JSON.stringify({ ...info, believed, memory: controller.memory, recent }, null, 1));
}

/** 等到輪到你決定；牌局結束回 null @param {() => Promise<boolean>} ended */
async function nextPrompt(ended) {
  for (;;) {
    if (await ended()) return null;
    const st = await state(), obs = st.frame?.observation;
    if (!st.status.waitingForHuman || !obs?.request) { await sleep(150); continue; }
    if (obs.request.seat !== obs.viewer) { await actFor({ type: 'pass' }); continue; }
    if (automatic(obs)) { await sleep(500); continue; }
    return obs;
  }
}

const tally = { total: 0, same: 0, missed: 0, fresh: 0, /** @type {number[]} */ times: [] };
/** 坐在你位子上的電腦：換將才換一隻 */
let judge = createBot('standard');
/** 自己點：等它把這次決定做完 @param {any} obs @param {string} seed */
async function playPrompt(obs, seed) {
  const asked = Date.now(), key = JSON.stringify(obs.request), truth = judge.decide(obs, obs.request), fresh = createBot('standard').decide(obs, obs.request), canWin = obs.request.options.some((/** @type {any} */ o) => o.type === 'ron' || o.type === 'tsumo');
  let done = false;
  while (!done && Date.now() - asked < LIMIT) {
    await sleep(120);
    const now = await state(), r = now.frame?.observation?.request;
    done = !now.status.waitingForHuman || !r || JSON.stringify(r) !== key;
  }
  const did = last && last.at >= asked - 500 ? last : null, ok = done && did != null && keyOfIntent(did.intent) === keyOfAction(truth), ms = did ? Math.max(0, did.first - asked) : null;
  count++; tally.total++;
  if (!done) tally.missed++; else if (ok) tally.same++;
  if (done && did && keyOfIntent(did.intent) === keyOfAction(fresh)) tally.fresh++;
  tally.times.push(done && ms != null ? ms : LIMIT);
  const line = { t: 'prompt', n: count, seed, kind: obs.request.kind, canWin, truth: describe(truth, obs.request), fresh: describe(fresh, obs.request), did: did?.text ?? null, ms, tries: did?.tries ?? 0, policies: did?.policies, done, ok };
  write(has('--dump') ? { ...line, obs } : line);
  if (!ok || canWin || (ms ?? LIMIT) > SLOW) console.log(`  ${ok ? '✓' : done ? '✗' : '－'}${canWin ? '［可胡］' : ''} 第 ${count} 次　後端：${line.truth}｜主控：${done ? line.did ?? '（不明）' : `${LIMIT / 1000} 秒內沒做成（${line.did ?? '沒有決定'}）`}　${ms ?? '－'} ms`);
  if (!ok) dump({ ...line, obs });
  if (!done) await actFor(truth);
}

const start = (/** @type {string} */ seed, /** @type {number} */ rounds, extra = '') => { judge = createBot('standard'); return browser.eval(`(sandbox.session.eventLog.clear(), sandbox.newMatch({seed: ${JSON.stringify(seed)}, rounds: ${rounds}${extra}}), true)`); };
/** 沙盒的事件紀錄裡這一將的結果；還沒打完回 null @param {string} seed @returns {Promise<{scores:number[], hands:any[]}|null>} */
async function result(seed) {
  const lines = /** @type {any[]} */ (String(await browser.eval('sandbox.session.eventLog.toNdjson()')).split('\n').filter(Boolean).map((l) => JSON.parse(l)));
  const end = lines.find((r) => r.t === 'matchEnd' && r.seed === seed);
  return end ? { scores: end.scores, hands: lines.filter((r) => r.t === 'handEnd' && r.match === end.match && r.seed === seed).map((r) => r.result) } : null;
}
/** 一將裡你的成績 @param {{scores:number[], hands:any[]}} r */
const mine = ({ scores, hands }) => { const won = hands.filter((h) => h.winner === 0); return { score: scores[0], hands: hands.length, win: won.length, tsumo: won.filter((h) => h.winType === 'tsumo').length, dealIn: hands.filter((h) => h.loser === 0).length, tai: won.reduce((a, h) => a + h.tai, 0) }; };

async function matches() {
  const n = Number(opt('--match', '4')) || 4, from = Number(opt('--from', '0')), rounds = Number(opt('--rounds', '1')), seed = opt('--seed', `match-${STAMP}`);
  /** @type {{seed:string, backend:ReturnType<typeof mine>, live:ReturnType<typeof mine>}[]} */
  const rows = [];
  for (let i = from; i < from + n; i++) {
    const s = `${seed}-${i}`;
    clicking = false;
    await browser.eval("(sandbox.setMode('headless'), sandbox.setAutoPlay(true), true)");
    await start(s, rounds);
    let backend = await result(s);
    while (!backend) { await sleep(300); backend = await result(s); }
    await browser.eval("(sandbox.setAutoPlay(false), sandbox.setMode('rendered'), true)");
    await start(s, rounds);
    clicking = true;
    /** @type {Awaited<ReturnType<typeof result>>} */
    let live = null;
    for (;;) {
      const obs = await nextPrompt(async () => (live = await result(s)) != null);
      if (!obs) break;
      await playPrompt(obs, s);
    }
    const row = { seed: s, backend: mine(backend), live: mine(/** @type {any} */ (live)) };
    rows.push(row);
    write({ t: 'match', ...row });
    console.log(`第 ${i + 1} 將（${s}）：後端 ${row.backend.score}｜主控 ${row.live.score}；胡 ${row.backend.win}/${row.live.win}、放槍 ${row.backend.dealIn}/${row.live.dealIn}`);
  }
  const sum = (/** @type {(r:any) => number} */ f) => rows.reduce((a, r) => a + f(r), 0), pct = (/** @type {number} */ a, /** @type {number} */ b) => `${((100 * a) / Math.max(1, b)).toFixed(1)}%`;
  const diffs = rows.map((r) => r.live.score - r.backend.score), mean = diffs.reduce((a, b) => a + b, 0) / rows.length, sd = Math.sqrt(diffs.reduce((a, d) => a + (d - mean) ** 2, 0) / Math.max(1, rows.length - 1));
  for (const [name, k] of /** @type {const} */ ([['後端', 'backend'], ['主控', 'live']])) {
    const hands = sum((r) => r[k].hands), win = sum((r) => r[k].win);
    console.log(`${name}：每將 ${(sum((r) => r[k].score) / rows.length).toFixed(1)} 分、${hands} 局、胡 ${pct(win, hands)}、自摸 ${pct(sum((r) => r[k].tsumo), hands)}、放槍 ${pct(sum((r) => r[k].dealIn), hands)}、平均台 ${(sum((r) => r[k].tai) / Math.max(1, win)).toFixed(2)}`);
  }
  console.log(`差（主控−後端）：每將 ${mean.toFixed(1)} ± ${((1.96 * sd) / Math.sqrt(rows.length)).toFixed(1)} 分（${rows.length} 將）`);
  const t = tally.times.slice().sort((a, b) => a - b), q = (/** @type {number} */ p) => t[Math.min(t.length - 1, Math.floor(p * t.length))] ?? 0;
  console.log(`${tally.total} 次決定：一致 ${tally.same}（${pct(tally.same, tally.total)}）、不同 ${tally.total - tally.same - tally.missed}、沒點成 ${tally.missed}；跟全新的電腦比 ${pct(tally.fresh, tally.total)}；3 秒內 ${pct(t.filter((x) => x <= SLOW).length, t.length)}（中位數 ${q(0.5)}、90% ${q(0.9)}、最慢 ${q(1)} ms）；看了 ${frames} 張`);
}

/** 只看不點：比對建議 */
async function advise() {
  const limit = Number(opt('--prompts', '100')) || 100, seed = opt('--seed', `verify-${STAMP}`);
  let game = 0;
  const begin = () => start(`${seed}-${game++}`, 4, has('--scenario') ? `, scenario: ${opt('--scenario', '{}')}` : '');
  await browser.eval('(sandbox.setAutoPlay(false), true)');
  await begin();
  while (tally.total < limit) {
    const obs = await nextPrompt(async () => { const { status } = await state(); if (!status.running && !status.waitingForHuman) await begin(); return false; });
    const asked = Date.now(), truth = judge.decide(obs, obs.request);
    while (Date.now() - asked < LIMIT / 2 && !(last && last.at >= asked && Date.now() - asked >= SETTLE)) await sleep(100);
    const did = last && last.at >= asked ? last : null, ok = did != null && keyOfIntent(did.intent) === keyOfAction(truth);
    count++; tally.total++;
    if (!did) tally.missed++; else if (ok) tally.same++;
    const line = { t: 'advice', n: count, kind: obs.request.kind, truth: describe(truth, obs.request), did: did?.text ?? null, ok };
    write(line);
    if (!ok) { console.log(`  ${did ? '✗' : '－'} 第 ${count} 次　後端：${line.truth}｜主控：${line.did ?? '（沒有建議）'}`); dump({ ...line, obs }); }
    await actFor(truth);
    await sleep(200);
  }
  console.log(`${tally.total} 次：一致 ${tally.same}（${((100 * tally.same) / tally.total).toFixed(1)}%）、不同 ${tally.total - tally.same - tally.missed}、沒有建議 ${tally.missed}；看了 ${frames} 張`);
}

try {
  await browser.eval(`(sandbox.setSpeed(${Number(opt('--speed', '1'))}), true)`);
  await (match ? matches() : advise());
  console.log(`紀錄：${path.relative(ROOT, LOG)}`);
} finally {
  stopped = true;
  await Promise.race([looking, sleep(2000)]);
  screen?.close();
  browser.close();
  server.kill();
}
process.exit(0);
