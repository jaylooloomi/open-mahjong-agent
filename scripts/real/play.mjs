// 神來也：看畫面打牌（第一版）。預設只看不點；加 --click 才真的點。
import { readFileSync, appendFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Screen } from '../../scripts/assist/screen.js';
import { encodePng } from '../../scripts/assist/png.js';
import { Advisor, describe } from '../../src/assist/advisor.js';
import { train, trainMelds, readMelds, classify, vec, SLOTS } from './hand.mjs';
import { buttons, CANCEL } from './buttons.mjs';
import { lights } from './hl.mjs';
import { makeReader } from './reader.mjs';
import { readyBadges } from './badges.mjs';
import { tableScore } from './table.mjs';
import { findAgain } from './again.mjs';
import { readLeftMelds, readRightMelds3 as readRightMelds } from './sidemelds.mjs';
// 上家／下家副露讀一次要 1 秒多：不在輪到你的時候、每 5 秒更新一次，做決定時用存著的
let sideMelds = { L: [], R: [], T: [], at: 0 };
import { Worker } from 'node:worker_threads';
const meldWorker = new Worker(new URL('./meldworker.mjs', import.meta.url));
let meldIdle = false;
meldWorker.on('message', (m) => { if (m.ready) { meldIdle = true; return; } if (!m.error) sideMelds = { L: m.L, R: m.R, T: m.T, at: Date.now() }; meldIdle = true; });
meldWorker.on('error', (e) => { log(`副露執行緒出錯：${e.message}`); });
// 別家頭上有「聽」標記就告訴電腦打法（防守靠這個）
const readyB = (im) => readyBadgesM(im);
const badgeMarks = (im, m) => { readyB(im).forEach((on, p) => { if (on) m[`badge${p}`] = '聽'; }); return m; };
import { claimRequest } from '../../src/assist/legal.js';
import { kindFromLabel } from '../../src/core/tiles.js';
import { isComplete } from '../../src/core/analysis.js';
import { createBot } from '../../src/ai/bots.js';
const bot = createBot('standard');
/** 讀左邊（上家）放大圈裡的牌 */
function readPopLeft(im) {
  let b = null;
  for (let x = 273 - 36; x <= 273 - 26; x += 2) for (let y = 430 - 48; y <= 430 - 40; y += 2) for (const w of [58, 64]) { const r = classify(T, vec(im, 0, 0, [x, y, w, 92])); if (!b || r.score > b.score) b = r; }
  return b;
}
import { existsSync } from 'node:fs';
import { Overlay } from '../../scripts/assist/overlay.js';
const overlay = new Overlay();
// 有 output/real/GO 這個檔才真的點（使用者說接手時建立）
const clickOn = () => CLICK || existsSync('output/real/GO');
const CLICK = process.argv.includes('--click');
const L = JSON.parse(readFileSync('output/real/labels.json', 'utf8'));
const T = train(L, 'output/real/shots'), TM = trainMelds(L, 'output/real/shots');
const s = new Screen(); const h = await s.findWindow('神來也麻將');
const log = (m) => { const line = `${new Date().toISOString().slice(11, 23)} ${m}`; console.log(line); appendFileSync('output/real/play.log', line + '\n'); };
mkdirSync('output/real/play', { recursive: true });

/** 讀手牌：整排可能左右偏幾像素，找最好的偏移 */
const R0 = makeReader(T);
// 手牌平行辨識：6 條比對執行緒同時算，結果跟單執行緒完全一樣（25 張截圖對照 0 差異；1.5 秒 → 約 0.3 秒）
import { makePool, makeAsyncHand } from './handpool.mjs';
const handPool = await makePool(6); const readHand = makeAsyncHand(handPool, R0); let readRiversT = null;

const advisor = new Advisor(/** @type {any} */ (null));
let prevKey = '', acted = '', lastShot = 0, lastArea = '';
import { findClose, lobbyScore, PLAY_NOW, pickScore, PICK_100_50 } from './ads.mjs';
let lastAd = 0, lastEnd = 0, lastHint = 0;
let readyBadgesM = null; 
let preClick = null, lastHand = null, lastSig = '', lastPre = null;
// 同一張截圖只讀一次牌河、聽標記
const memo = (f) => { let k = null, v = null; return (im) => (im === k ? v : (k = im, v = f(im))); };
// 牌河：動作列、出牌放大圈會蓋住，讀到的比上次少就沿用上次的（牌河只會變長，一局重來才會變短）
let lastRivers = [[], [], [], []];
const readRiversRaw = memo(R0.readRivers);
readRiversT = (im) => { const r = readRiversRaw(im); const total = r.reduce((a, x) => a + x.length, 0), lastTotal = lastRivers.reduce((a, x) => a + x.length, 0);
  // 全部加起來少了一半以上＝新的一局，直接換；否則只是某家被蓋住，那家沿用上次的
  const out = total * 2 < lastTotal ? r : r.map((x, i) => (x.length < lastRivers[i].length ? lastRivers[i] : x)); lastRivers = out; return out; }; var topMeldsM = memo(R0.readTopMelds); readyBadgesM = memo(readyBadges);
function barMarks(bar) { const m = { counter: '50' }; if (bar?.layout === 'turn') { if (bar.ready === 'lit') m['btn.ready'] = '聽'; if (bar.kong === 'lit') m['btn.kong'] = '槓'; if (bar.win === 'lit') m['btn.win'] = '胡'; } return m; }
let pendingClaim = null, multiChow = 0, chowPick = null;
// 多種吃法時跳出的選擇框：y=520 一排橘色框，由左到右是順子由小到大
function pickBoxes(im) { const y = 520, out = []; let run = null; for (let x = 0; x < im.width; x++) { const i = 4 * (y * im.width + x); const o = im.data[i] > 200 && im.data[i + 1] > 90 && im.data[i + 1] < 180 && im.data[i + 2] < 80; if (o && run == null) run = x; if (!o && run != null) { if (x - run > 100) out.push((run + x) >> 1); run = null; } } return out; }
// 自己的副露：畫面讀不全（剛吃碰完、牌還在動）時，用自己記得的吃碰補上。
// 17:12 碰 3 條後副露只讀到 1 組，電腦打法以為只有 1 組副露，把聽牌拆了打 3 筒
let knownMelds = [];
const NAMES34 = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4p 5p 6p 7p 8p 9p 1s 2s 3s 4s 5s 6s 7s 8s 9s E S W N C F P'.split(' ');
function ownMelds(melds, m) {
  if (m === 0) knownMelds = [];
  const ok = melds.filter((g) => !g.includes('?'));
  if (ok.length >= m) return ok;
  if (knownMelds.length >= m) return knownMelds.slice(0, m);
  // 讀到的組數不夠：讀到的放前面，記得的補後面（記得的通常是剛吃碰的那組）
  const out = [...ok]; for (const g of knownMelds.slice(-(m - ok.length))) out.push(g); return out;
}
for (;;) {
  const cap = await s.captureWindow(h); const im = await cap.img;
  // 不在牌桌（大廳、廣告）：把紅框收起來，回到牌桌再出現
  // 牌桌：左上角兩顆紅鈕（代打、戰況）中間是天空藍。只靠手牌判斷會把大廳、廣告當成牌桌亂點
  const P = (x, y) => { const i = 4 * (y * im.width + x); return [im.data[i], im.data[i + 1], im.data[i + 2]]; };
  const redBtn = ([r, g, b]) => r > 200 && g < 100 && b < 60;
  // 另一個依據（紅鈕有時會被選單蓋掉）：手牌那一排最右邊 6 格至少 4 格像牌面（紙色、有墨跡）。桌面換色也不影響
  const paperAt = (x0, y0) => { let n = 0, p = 0, a = 0, a2 = 0; for (let y = y0; y < y0 + 60; y += 3) for (let x = x0; x < x0 + 42; x += 3) { const c = P(x, y); const mx = Math.max(...c), mn = Math.min(...c); n++; if (mn > 120 && mx - mn < 50) p++; const l = (c[0] + c[1] + c[2]) / 3; a += l; a2 += l * l; } return p / n > 0.35 && Math.sqrt(Math.max(0, a2 / n - (a / n) ** 2)) > 22; };
  const handRow = [668, 728, 788, 848, 908, 985].filter((x) => paperAt(x, 645)).length;
  // 三個依據任一個成立就是在牌桌：中間上方「場次」兩個字、左上角紅鈕、手牌排
  const onTable = tableScore(im) > 0.3 || (redBtn(P(62, 188)) && redBtn(P(152, 188))) || (handRow >= 4 && lobbyScore(im) < 0.5);
  if (!onTable) { if (lastArea !== 'hidden') { await overlay.clear(); await overlay.area({ x: -20, y: -20, w: 1, h: 1 }); lastArea = 'hidden'; } // 一將結束的結算畫面：找「再玩一局」四個字（只看字形，不看顏色）→ 按它
    { const ag = findAgain(im); if (ag && Date.now() - lastAd > 3000) { lastAd = Date.now(); log(`結算畫面 → 按「再玩一局」 @${ag.x},${ag.y}`); await s.click(h, ag.x, ag.y); await new Promise((r) => setTimeout(r, 800)); continue; } }
    const ad = findClose(im); if (ad && Date.now() - lastAd > 1500) { lastAd = Date.now(); log(`${ad.what} @${ad.x},${ad.y}`); writeFileSync(`output/real/play/ad-${Date.now()}.png`, encodePng(im)); await s.click(h, ad.x, ad.y); }
    else if (!ad && Date.now() - lastAd > 15000) { lastAd = Date.now(); writeFileSync(`output/real/play/unknown-${Date.now()}.png`, encodePng(im)); }
    else if (!ad && Date.now() - lastAd > 4000 && pickScore(im) > 0.7) { lastAd = Date.now(); log('自選底台 → 選 100 底 50 台'); await s.click(h, PICK_100_50.x, PICK_100_50.y); }
    else if (!ad && Date.now() - lastAd > 4000 && lobbyScore(im) > 0.6) { lastAd = Date.now(); log('大廳 → 按「自選底台」'); await s.click(h, PLAY_NOW.x, PLAY_NOW.y); }
    await new Promise((r) => setTimeout(r, 500)); continue; }
  // 手牌那一排沒變就沿用上一次讀到的（讀一次要 0.7 秒；畫面穩定時第二張截圖就能馬上動作）
  let sig = ''; for (let y = 600; y < 716; y += 6) for (let x = 4; x < 1050; x += 9) { const i = 4 * (y * im.width + x); sig += (im.data[i] >> 3) + ',' + (im.data[i + 2] >> 3) + ';'; }
  // 吃碰槓選單出現時要搶時間：手牌變暗本來就讀不準，直接用記住的手牌，不讀（省 0.7 秒）
  const quickBar = lastHand ? buttons(im) : null;
  const pre = quickBar?.layout === 'claim' ? { hand: [...lastHand], drawn: null, dx: lastPre?.dx ?? 0 } : sig === lastSig && lastPre ? lastPre : await readHand(im);
  lastSig = sig; lastPre = pre;
  const area = `${cap.client.x},${cap.client.y}`;
  if (area !== lastArea) { lastArea = area; await overlay.area({ x: cap.client.x, y: cap.client.y + 168, w: 1053, h: 592 }); overlay.last = ''; }
  // 右邊的「胡牌提示」面板會擋住下家的副露：看到綠色燈泡鈕就按掉（最多 10 秒按一次）
  { const g = (x, y) => { const c = P(x, y); return c[1] > 80 && c[1] > c[0] + 40 && c[1] > c[2] + 40; };
    if (g(990, 415) && g(1020, 415) && g(990, 440) && g(1020, 440) && Date.now() - lastHint > 10000) { lastHint = Date.now(); log('關掉胡牌提示'); await s.click(h, 1005, 425); } }
  // 被切成代打：中間下方出現紅色「取消代打」鈕，馬上按掉
  {
    const p = (x, y) => { const i = 4 * (y * im.width + x); return [im.data[i], im.data[i + 1], im.data[i + 2]]; };
    const red = (c) => c[0] > 190 && c[1] < 80 && c[2] < 60;
    if (red(p(440, 604)) && red(p(610, 604)) && red(p(526, 590))) {
      log('出現「取消代打」→ 按掉');
      await s.click(h, 526, 604);
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
  }
  let { hand, drawn, dx } = pre; hand = [...hand];
  // 副露交給背景執行緒：它閒著、而且不是吃碰選單的畫面，就把這張截圖丟給它
  if (meldIdle && !buttons(im)) { meldIdle = false; const buf = new Uint8Array(im.data); meldWorker.postMessage({ width: im.width, height: im.height, data: buf.buffer }, [buf.buffer]); }
  // 在牌桌上卻讀不到手牌：多半是一局結束的結算畫面（「再玩一局」）。先存截圖，之後拿來做自動按
  if (hand.length < 4 && !drawn && Date.now() - lastEnd > 3000) { lastEnd = Date.now(); writeFileSync(`output/real/play/end-${Date.now()}.png`, encodePng(im)); }
  const bar = buttons(im);
  // 等別人出牌（吃碰槓選單）時手牌會變暗，常讀不全：用自己上次打完牌記下的手牌
  if (bar?.layout === 'claim' && lastHand && hand.length !== lastHand.length) hand = [...lastHand];
  const m = (16 - hand.length) / 3;
  const melds = Number.isInteger(m) && m >= 0 ? readMelds(TM, im).slice(0, m).map((g) => g.map((x) => x.label)) : [];
  const key = JSON.stringify([hand, drawn, bar && Object.fromEntries(Object.entries(bar).filter(([k]) => !k.endsWith('X')))]);
  const stable = key === prevKey; prevKey = key;
  if (stable && key !== acted && !(bar || drawn)) await overlay.clear();
  if ((stable || bar?.layout === 'claim') && key !== acted) {
    let what = null, at = null;
    // 自己摸牌時的「胡」：手牌要讀完整、而且真的湊成胡才按（17:06 手牌只讀到 5 張，把加槓當胡按下去，拆掉 789 筒）
    const turnWinOk = () => { if (!Number.isInteger(m) || !drawn) return false; const c = new Array(34).fill(0); for (const x of [...hand, drawn]) { const k = kindFromLabel(x); if (k == null || k < 0) return false; c[k]++; } return isComplete(c, 5 - m); };
    if (bar && bar.win === 'lit' && bar.layout === 'turn' && !turnWinOk()) { if (!Number.isInteger(m)) { prevKey = null; continue; } log(`胡鈕亮但手牌沒湊成胡，不按胡（手 ${hand.join(' ')} 摸 ${drawn}）`); bar.win = 'dark'; }
    if (bar && bar.win === 'lit') { what = '胡'; at = [bar.winX, 550]; }
    else if (bar && bar.layout === 'claim' && (bar.pong === 'lit' || bar.chow === 'lit' || bar.kong === 'lit') && Number.isInteger(m)) {
      // 吃碰：亮起來的手牌是能用的牌；碰的那張＝亮的那一對，吃的那張讀左邊放大圈
      // 等別人打牌時手牌變暗、亮起的牌會抬高，容易認錯：張數對得上就用自己上次打完牌記下的手牌
      if (lastHand && lastHand.length === hand.length) { hand.splice(0, hand.length, ...lastHand); }
      const lt = lights(im, dx).slice(16 - hand.length, 16);
      const lit = hand.filter((_, i) => lt[i] > 200);
      const cnt = {}; for (const x of lit) cnt[x] = (cnt[x] ?? 0) + 1;
      let label = null, from = 1;
      if (bar.chow === 'lit') {
        // 亮的牌推出可能是哪張：兩張相連 a,a+1 → a-1 或 a+2；差一 a,a+2 → a+1
        const ks = [...new Set(lit.map(kindFromLabel))].filter((k) => k < 27).sort((a, b) => a - b);
        const cand = new Set();
        for (const a of ks) for (const b of ks) if (Math.floor(a / 9) === Math.floor(b / 9)) {
          if (b - a === 1) { if (a % 9 >= 1) cand.add(a - 1); if (b % 9 <= 7) cand.add(b + 1); }
          if (b - a === 2) cand.add(a + 1);
        }
        const p = readPopLeft(im);
        const names = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4p 5p 6p 7p 8p 9p 1s 2s 3s 4s 5s 6s 7s 8s 9s'.split(' ');
        if (p.score > 0.93 && (!cand.size || cand.has(kindFromLabel(p.label)))) label = p.label;
        else if (cand.size === 1) label = names[[...cand][0]];
        else if (cand.size > 1) { const unk = [...cand].filter((c) => !T[names[c]]); if (unk.length === 1) label = names[unk[0]]; else if (cand.has(kindFromLabel(p.label))) label = p.label; }
        if (label) from = 3;
      }
      if (!label && bar.pong === 'lit') { const pairs = Object.keys(cnt).filter((k) => cnt[k] >= 2); if (pairs.length === 1) label = pairs[0]; }
      if (!label) { what = `不要（取消）［看不出是哪張］`; at = [CANCEL.x, CANCEL.y]; }
      else {
        while (melds.length < m) melds.push(['?', '?', '?']);
        const st = { hand, drawn: null, melds: [ownMelds(melds, m), sideMelds.R, sideMelds.T, sideMelds.L], flowers: [[], [], [], []], rivers: readRiversT(im), pop: null, minScore: 1, marks: badgeMarks(im, { counter: '50' }) };
        advisor.tracker.update(st);
        const obs0 = advisor.tracker.observation();
        const k = kindFromLabel(label);
        const used = new Set(obs0.seats[0].hand);
        const tile = [0, 1, 2, 3].map((i) => k * 4 + i).find((x) => !used.has(x));
        let req = claimRequest(obs0, from, tile);
        if (req) {
          // 畫面上沒亮的鈕不能按
          req = { ...req, options: req.options.filter((o) => o.type === 'pass' || (o.type === 'pong' && bar.pong === 'lit') || (o.type === 'kong' && bar.kong === 'lit') || (o.type === 'chow' && bar.chow === 'lit')) };
          const act = bot.decide(advisor.tracker.observation({ request: req }), req);
          const chows = req.options.filter((o) => o.type === 'chow');
          if (act.type === 'kong') { what = `槓 ${label}`; at = [bar.kongX, 550]; pendingClaim = null; }
          else if (act.type === 'pong') { what = `碰 ${label}`; at = [bar.pongX, 550]; pendingClaim = { kind: 'pong', claimed: k, base: k }; }
          else if (act.type === 'chow' && chows.length === 1) { what = `吃 ${label}`; at = [bar.chowX, 550]; pendingClaim = { kind: 'chow', claimed: k, base: act.base }; }
          else if (act.type === 'chow') { const bases = [...new Set(chows.map((o) => o.base))].sort((a, b) => a - b); chowPick = { idx: bases.indexOf(act.base), n: bases.length }; what = `吃 ${label}（${bases.length} 種，選第 ${chowPick.idx + 1} 種）`; at = [bar.chowX, 550]; pendingClaim = { kind: 'chow', claimed: k, base: act.base }; multiChow = Date.now(); }
          else { what = `不要（取消）［${label}］`; at = [CANCEL.x, CANCEL.y]; }
        } else { what = `不要（取消）［${label} 不合規則］`; at = [CANCEL.x, CANCEL.y]; }
      }
    }
    else if (bar && bar.layout === 'claim') { what = `不要（取消）［${['chow', 'pong', 'kong'].filter((k) => bar[k] === 'lit').join(',')}］`; at = [CANCEL.x, CANCEL.y]; }
    else if (drawn && Number.isInteger(m) && hand.length + 1 === 17 - 3 * m) {
      if (pendingClaim && m > 0 && !pendingClaim.noted) { pendingClaim.noted = true; const c = pendingClaim; knownMelds.push(c.kind === 'pong' ? [0, 0, 0].map(() => NAMES34[c.claimed]) : [0, 1, 2].map((d) => NAMES34[c.base + d])); }
      // 輪到你：交給電腦打法（牌河、別家都還看不到）
      while (melds.length < m) melds.push(['?', '?', '?']);
      const st = { hand, drawn, melds: [ownMelds(melds, m), sideMelds.R, sideMelds.T, sideMelds.L], flowers: [[], [], [], []], rivers: readRiversT(im), pop: null, minScore: 1, marks: badgeMarks(im, barMarks(bar)) };
      advisor.tracker.update(st);
      if (pendingClaim && m > 0) { advisor.tracker.myClaim = pendingClaim; }
      pendingClaim = null;
      const a = advisor.decide(st, { loose: true });
      if (a && a.action.type === 'discard') {
        const tile = a.action.tile; const lab = st.hand.concat(drawn);
        const kinds = lab.map((x) => x);
        const want = describe(a.action, a.request);
        // 找要點的那張：優先剛摸那張
        const target = a.state.drawn && advisor.tracker.observation().seats[0].drawn === tile ? 16 : null;
        let idx = target;
        if (idx == null) { const name = want.replace(/^打 /, '').replace(/，.*/, ''); idx = hand.findIndex((x) => describe({ type: 'discard', tile: advisor.tracker.observation().seats[0].hand.find((t) => true) }, a.request) && false); }
        // 用牌種比對
        const kind = tile >> 2;
        const obsHand = advisor.tracker.observation().seats[0];
        if (obsHand.drawn != null && (obsHand.drawn >> 2) === kind) idx = 16;
        else { const j = obsHand.hand.findIndex((t) => (t >> 2) === kind); idx = 16 - hand.length + j; }
        { const all = [...hand, drawn]; const j = all.findIndex((x) => kindFromLabel(x) === kind); if (j >= 0) all.splice(j, 1); lastHand = all.sort((a, b) => kindFromLabel(a) - kindFromLabel(b)); }
        what = want; at = idx === 16 ? [SLOTS[16] + 29, 668] : [SLOTS[idx] + dx + 29, 668];
        if (a.action.ready && bar?.ready === 'lit') preClick = [bar.readyX, 550];
        else if (a.action.ready) {
          // 要宣告聽牌，但動作列（聽鈕）還沒跳出來：最多等 1.5 秒
          for (let t = 0; t < 8 && !preClick; t++) { await new Promise((r) => setTimeout(r, 200)); const b2 = buttons((await s.captureWindow(h)).img); if (b2?.ready === 'lit') preClick = [b2.readyX, 550]; }
          if (!preClick) log('  要宣告聽牌，但一直沒看到亮著的聽鈕');
        }
      } else if (a && /kong/i.test(a.action.type) && bar?.kong === 'lit') { what = describe(a.action, a.request); at = [bar.kongX, 550]; }
      else if (a) { what = `（${describe(a.action, a.request)}，第一版不做）`; }
    } else if (!bar && !drawn && hand.length && (17 - hand.length) % 3 === 0 && pendingClaim) {
      // 吃碰之後輪到你（沒有剛摸的牌）
      const m2 = (17 - hand.length) / 3;
      const ms2 = readMelds(TM, im).slice(0, m2).map((g) => g.map((x) => x.label));
      const st = { hand, drawn: null, melds: [ms2, sideMelds.R, sideMelds.T, sideMelds.L], flowers: [[], [], [], []], rivers: readRiversT(im), pop: null, minScore: 1, marks: badgeMarks(im, { counter: '50' }) };
      advisor.tracker.update(st);
      advisor.tracker.myClaim = pendingClaim;
      const a = advisor.decide(st, { loose: true });
      if (a && a.action.type === 'discard') {
        const kind = a.action.tile >> 2;
        const j = advisor.tracker.observation().seats[0].hand.findIndex((t) => (t >> 2) === kind);
        what = describe(a.action, a.request); at = [SLOTS[16 - hand.length + j] + dx + 29, 668];
        { const all = [...hand]; const jj = all.findIndex((x) => kindFromLabel(x) === kind); if (jj >= 0) all.splice(jj, 1); lastHand = all; }
        pendingClaim = null;
      }
    } else if (bar && bar.layout === 'turn') { what = '（輪到你、有聽／槓可選，先不按，直接等打牌）'; }
    if (!what && (drawn || bar)) log(`（沒做事）手 ${hand.join(' ')}${drawn ? ` 摸 ${drawn}` : ''} 副露 ${m}${bar ? ` 鈕 ${bar.layout} ${['chow','pong','kong','ready','win'].filter((k) => bar[k] === 'lit').join(',')}` : ''}`);
    if (what) {
      log(`手 ${hand.join(' ')}${drawn ? ` 摸 ${drawn}` : ''} 副露 ${m}${bar ? ` 鈕 ${bar.layout}` : ''} 聽[${readyB(im).map((b) => (b ? 1 : 0)).join('')}] 河[${readRiversT(im).map((r) => r.length).join(',')}] 副露 上[${sideMelds.L.map((g) => g.join('')).join(' ')}] 對[${sideMelds.T.map((g) => g.join('')).join(' ')}] 下[${sideMelds.R.map((g) => g.join('')).join(' ')}] → ${what}${at ? ` @${at}` : ''}`);
      if (Date.now() - lastShot > 2000) { writeFileSync(`output/real/play/${Date.now()}.png`, encodePng(im)); lastShot = Date.now(); }
      if (at) {
        const tile = what.startsWith('打');
        const box = tile ? { x: at[0] - 30, y: 612, w: 60, h: 106 } : { x: at[0] - 45, y: at[1] - 45, w: 90, h: 90 };
        await overlay.show({ x: cap.client.x + box.x, y: cap.client.y + box.y, w: box.w, h: box.h }, `${clickOn() ? '［自動］' : '［建議］'}${what}`);
      } else await overlay.show(null, what);
      if (clickOn() && at && preClick) { await s.click(h, preClick[0], preClick[1]); await new Promise((r) => setTimeout(r, 500)); }
      preClick = null;
      if (clickOn() && at) {
        await s.click(h, at[0], at[1]);
        // 手牌裡的牌點一下只會選起來，要再點一下才打出（剛摸那張本來就是選起來的）
        if (what.startsWith('打')) {
          await new Promise((r) => setTimeout(r, 300)); await s.click(h, at[0], at[1] - 10);
          await new Promise((r) => setTimeout(r, 300));
          await new Promise((r) => setTimeout(r, 200)); await overlay.clear();
        } else {
          // 動作鈕：剛出現時可能還在動畫，按了沒反應 → 0.6 秒後鈕還在就再按一次
          await new Promise((r) => setTimeout(r, 600));
          const b2 = buttons((await s.captureWindow(h)).img);
          if (b2 && !multiChow) { log(`  ${what} 沒反應，再按一次`); await s.click(h, at[0], at[1]); await new Promise((r) => setTimeout(r, 400)); }
          await overlay.clear();
        } // 吃、碰、槓、胡、取消按完也收起紅框
      }
      acted = key;
      if (multiChow && chowPick && clickOn()) {
        for (let t = 0; t < 10; t++) { await new Promise((r) => setTimeout(r, 200)); const im2 = (await s.captureWindow(h)).img; const bx = pickBoxes(im2);
          if (bx.length === chowPick.n && chowPick.idx >= 0) { await s.click(h, bx[chowPick.idx], 550); log(`  選吃法 第 ${chowPick.idx + 1}／${bx.length} @${bx[chowPick.idx]},550`); break; }
          if (t === 9) { log(`  找不到吃法選框（看到 ${bx.length} 個）`); writeFileSync(`output/real/play/chowpick-${Date.now()}.png`, encodePng(im2)); } }
        multiChow = 0; chowPick = null;
      }
      if (multiChow && Date.now() - multiChow < 2000) { for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 300)); writeFileSync(`output/real/play/chowpick-${Date.now()}.png`, encodePng(await (await s.captureWindow(h)).img)); } multiChow = 0; }
    }
  }
  await new Promise((r) => setTimeout(r, 150));
}
