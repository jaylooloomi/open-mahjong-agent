// 神來也：看畫面打牌（第一版）。預設只看不點；加 --click 才真的點。
import { readFileSync, appendFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Screen } from '../../scripts/assist/screen.js';
import { encodePng } from '../../scripts/assist/png.js';
import { Advisor, describe } from '../../src/assist/advisor.js';
import { train, trainMelds, readMelds, classify, vec, SLOTS } from './hand.mjs';
import { buttons, CANCEL, LAYOUTS, litAt } from './buttons.mjs';
import { lights } from './hl.mjs';
import { makeReader } from './reader.mjs';
import { readyBadges } from './badges.mjs';
import { tableScore } from './table.mjs';
import { findAgain } from './again.mjs';
import { findTsumo } from './tsumo.mjs';
import { readLeftMelds, readRightMelds3 as readRightMelds } from './sidemelds.mjs';
// 上家／下家副露讀一次要 1 秒多：不在輪到你的時候、每 5 秒更新一次，做決定時用存著的
let sideMelds = { L: [], R: [], T: [], at: 0 };
// 副露同一局只會增加、不會消失：這次沒讀到的（被擋住、變暗）沿用之前讀到的；碰變槓就換成槓。新的一局（牌河清空）才清掉。
let meldGen = 0;
// 誤認防護：同一組要連續兩次讀到才算數（只讀到一次的多半是認錯）
let seenOnce = {};
function stick(prev, now) {
  const key = (g) => g.join(','); const cnt = (gs) => { const c = new Map(); for (const g of gs) c.set(key(g), (c.get(key(g)) ?? 0) + 1); return c; };
  const a = cnt(prev), b = cnt(now), out = [];
  for (const [k, n] of new Map([...a, ...b])) { const g = k.split(','); if (g.length === 3 && g[0] === g[1] && b.has([...g, g[0]].join(','))) continue; for (let i = 0; i < Math.max(a.get(k) ?? 0, b.get(k) ?? 0); i++) out.push(g); }
  return out;
}
function newHand() { meldGen++; readyHand = null; ownBg = { sig: null, v: [] }; lastHand = null; lastHandWall = null; seenOnce = {}; sideMelds = { L: [], R: [], T: [], at: 0 }; }
import { Worker } from 'node:worker_threads';
// 三家副露各一條執行緒同時讀（對家最慢，約 1.4 秒；上下家各約 0.2 秒）
const meldWorkers = ['L', 'R', 'T', 'O'].map((seat) => { const w = new Worker(new URL('./meldworker.mjs', import.meta.url), { workerData: { seat } }); w.idle = false; w.seat = seat;
  w.on('message', (m) => { if (m.ready) { w.idle = true; return; } if (seat === 'O') { if (m.O) ownBg = { sig: m.sig, v: m.O.map((g) => g.map((label) => ({ label, score: 1 }))) }; w.idle = true; return; } if (!m.error && m.gen === meldGen && m[seat]) { const now = m[seat]; const ok = now.filter((g) => (seenOnce[seat] ?? []).some((x) => x.join() === g.join())); seenOnce[seat] = now; sideMelds = { ...sideMelds, [seat]: stick(sideMelds[seat], ok), at: Date.now() }; } w.idle = true; });
  w.on('error', (e) => { log(`副露執行緒（${seat}）出錯：${e.message}`); }); return w; });
// 別家頭上有「聽」標記就告訴電腦打法（防守靠這個）
const readyB = (im) => readyBadgesM(im);
// 圈風、莊家：左下「東風X局」、右下「門風X」（讀不到就沿用上次）
import { readRoundWind, readSeatWind, dealerSeat } from './wind.mjs';
import { EMPTY as EMPTY_MARK } from '../../src/assist/recognize.js';
// 連莊數：streak.mjs 有就用，只取數字；莊家是誰以門風推算為準（方塊位置對應哪一家跟門風對不上，先不採用）。數字被蓋住（null）就不填、沿用
let readStreakFn = null;
try { if (existsSync(new URL('./streak.mjs', import.meta.url))) readStreakFn = (await import('./streak.mjs')).readStreak; } catch (e) { console.log(`連莊模組載入失敗：${e.message}`); }
function streakOf(im) { try { return readStreakFn ? readStreakFn(im) : null; } catch { return null; } }
let lastRound = null, lastSeatW = null, lastWindIm = null, lastDealer = null, lastStakes = null;
// 底台：左下狀態列「X底Y台」（stakes.mjs），讀到就交給 tracker 算分
import { readStakes } from './stakes.mjs';
import { readCoins } from './coins.mjs';
import { findLitBlob } from './litblob.mjs';
let lastCoins = null, coinSeen = null, lastHuClick = 0, kongWait = 0;
const hasTriplet = (h) => h.some((x) => h.filter((y) => y === x).length >= 3);
const kongLitX = (im) => [LAYOUTS.turn[2], LAYOUTS.claim[2]].find((x) => litAt(im, x)) ?? null;
// 莊家：以牌桌上紅色莊家方塊的位置為準（跟遊戲底部「莊」徽章一致）；門風不跟著莊家轉，只在讀不到方塊時備用
function windMarks(im, m) { if (im !== lastWindIm) { lastWindIm = im; lastRound = readRoundWind(im) ?? lastRound; lastStakes = readStakes(im) ?? lastStakes; lastSeatW = readSeatWind(im) ?? lastSeatW; } if (lastStakes) { m['rules.base'] = String(lastStakes.base); m['rules.perTai'] = String(lastStakes.perTai); } if (lastRound) m['round.wind'] = lastRound; if (lastSeatW) m['seat.wind'] = lastSeatW; const st0 = streakOf(im); if (st0 && st0.seat != null) lastDealer = st0.seat; const d = lastDealer ?? dealerSeat(lastSeatW); if (d != null) { m[`dealer${d}`] = '莊'; const st = streakOf(im); if (st && typeof st.streak === 'number') m[`streak${d}`] = st.streak > 0 ? String(st.streak) : EMPTY_MARK; } return m; }
const badgeMarks = (im, m0) => { const m = windMarks(im, m0); readyB(im).forEach((on, p) => { if (on) m[`badge${p}`] = '聽'; }); return m; };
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
import { trainCached } from './tcache.mjs';
const T = trainCached(), TM = trainMelds(L, 'output/real/shots');
const s = new Screen(); const h = await s.findWindow('神來也麻將');
// 截圖失敗（視窗被縮小等）不要整個當掉：每 2 秒再試，第一次失敗記一筆
{ const orig = s.captureWindow.bind(s); s.captureWindow = async (hh) => { let warned = false; for (;;) { try { const r = await orig(hh); if (warned) log('視窗恢復，繼續打'); return r; } catch (e) { if (!warned) { warned = true; log(`截圖失敗（${e.message}），2 秒後再試；請不要把遊戲視窗縮小`); } await new Promise((r) => setTimeout(r, 2000)); } } }; }
// 首次啟動：把視窗內容區調成 1053×812，畫面才對得上所有位置設定
import { fitWindow } from './resize.mjs';
await fitWindow(s, h, (m) => console.log(m));
const log = (m) => { const line = `${new Date().toISOString().slice(11, 23)} ${m}`; console.log(line); appendFileSync('output/real/play.log', line + '\n'); };
mkdirSync('output/real/play', { recursive: true });

/** 讀手牌：整排可能左右偏幾像素，找最好的偏移 */
const R0 = makeReader(T);
// 手牌平行辨識：6 條比對執行緒同時算，結果跟單執行緒完全一樣（25 張截圖對照 0 差異；1.5 秒 → 約 0.3 秒）
import { makePool, makeAsyncHand } from './handpool.mjs';
const handPool = await makePool(6); const readHand = makeAsyncHand(handPool, R0); let readRiversT = null;

const advisor = new Advisor(/** @type {any} */ (null));
let prevKey = '', acted = '', lastShot = 0, lastArea = '';
import { findClose, lobbyScore, PLAY_NOW, pickScore, PICK_100_50, find100x50 } from './ads.mjs';
let lastAd = 0, lastEnd = 0, lastHint = 0;
let readyBadgesM = null; 
let afterClaim = null, lastStuckShot = 0, lastFbMsg = '';
// 宣告聽牌後的手牌（聽牌模式）與當時的副露組數；換局清掉
let readyHand = null, readyMelds = 0;
// 聽牌手拿掉三張 k 當暗槓後，聽的牌是否和原本一樣
function sameWaits(hand, k, melds) {
  const waits = (h, m) => { const out = []; for (let t = 0; t < 34; t++) { const c = new Array(34).fill(0); for (const x of h) { const q = kindFromLabel(x); if (q == null || q < 0) return null; c[q]++; } c[t]++; if (c[t] <= 4 && isComplete(c, 5 - m)) out.push(t); } return out.join(','); };
  const before = waits(hand, melds), after = waits(hand.filter((x) => x !== k), melds + 1);
  return before != null && before !== '' && before === after;
}
let preClick = null, lastHand = null, lastHandWall = null, lastSig = '', lastPre = null;
// 同一張截圖只讀一次牌河、聽標記
const memo = (f) => { let k = null, v = null; return (im) => (im === k ? v : (k = im, v = f(im))); };
// 牌河：動作列、出牌放大圈會蓋住，讀到的比上次少就沿用上次的（牌河只會變長，一局重來才會變短）
let lastRivers = [[], [], [], []];
const readRiversRaw = memo(R0.readRivers);
readRiversT = (im) => { const r = readRiversRaw(im); const total = r.reduce((a, x) => a + x.length, 0), lastTotal = lastRivers.reduce((a, x) => a + x.length, 0);
  // 全部加起來少了一半以上＝新的一局，直接換；否則只是某家被蓋住，那家沿用上次的
  if (total * 2 < lastTotal) newHand(); const out = total * 2 < lastTotal ? r : r.map((x, i) => (x.length < lastRivers[i].length ? lastRivers[i] : x)); lastRivers = out; return out; }; var topMeldsM = memo(R0.readTopMelds); readyBadgesM = memo(readyBadges);
// 牌牆剩餘張數：畫面中間上方偏右藍框裡的數字（= 還能摸的張數）。讀不到就沿用上次讀到的
import { readWallCount } from './counter.mjs';
let lastWall = null, lastWallIm = null;
function wallStr(im) { if (im && im !== lastWallIm) { lastWallIm = im; const n = readWallCount(im); if (n != null) lastWall = n; } return String(lastWall ?? 50); }
// 花牌：四家 [自己, 下家, 對家, 上家]，標籤 f1..f8。flowers.mjs 還沒好或讀失敗就當作沒有（tracker 會保留讀過的最多張）
let readFlowersFn = null;
try { if (existsSync(new URL('./flowers.mjs', import.meta.url))) readFlowersFn = (await import('./flowers.mjs')).readFlowers; } catch (e) { log(`花牌模組載入失敗：${e.message}`); }
// 看不清的花記成「?」：換成一張跟那家門風無關、也沒出現過的花，張數算得到、又不會多算門風花的台
function flowersOf(im) {
  if (!readFlowersFn) return [[], [], [], []];
  try {
    const f = readFlowersFn(im); const raw = [0, 1, 2, 3].map((p) => (f?.[p] ?? []).filter((x) => x === '?' || /^f[1-8]$/.test(x)));
    const used = new Set(raw.flat().filter((x) => x !== '?')); const d = dealerSeat(lastSeatW) ?? 0;
    return raw.map((fs, p) => { const w = (p - d + 4) % 4; const own = new Set([`f${w + 1}`, `f${w + 5}`]); return fs.map((x) => { if (x !== '?') return x; const sub = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'].find((c) => !own.has(c) && !used.has(c)); if (sub) used.add(sub); return sub; }).filter(Boolean); });
  } catch { return [[], [], [], []]; }
}
// 吃碰之後手上剩的牌（依牌種排序）：碰拿掉兩張同種；吃拿掉 base..base+2 裡不是吃進來那張的兩張
function claimRest(hand, kind, k, base) {
  const rest = [...hand]; const take = kind === 'pong' ? [k, k] : [base, base + 1, base + 2].filter((x) => x !== k);
  for (const t of take) { const j = rest.findIndex((x) => kindFromLabel(x) === t); if (j < 0) return null; rest.splice(j, 1); }
  return { tiles: rest.sort((a, b) => kindFromLabel(a) - kindFromLabel(b)), at: Date.now() };
}
// 放大圈：剛打出的那張（哪一家、什麼牌），交給 tracker 當「最新一張捨牌」
import { readPop } from './pop.mjs';
function popOf(im) { try { const p = readPop(im, T); return p && p.position !== 0 ? { position: p.position, label: p.label } : null; } catch { return null; } }
// 自己副露：手牌那一排的畫面沒變就沿用上次讀到的（一次要 0.15~0.3 秒）；沒有副露就不讀
let meldCache = { sig: null, v: [] };
// 自己副露改在背景執行緒讀：畫面一變就丟給它，主程式不等，先用最近一次讀到的（剛吃碰完還沒讀好時，ownMelds 會用記得的補）
let ownBg = { sig: null, v: [] };
function readMeldsC(im, sig) { return ownBg.v; }
function barMarks(bar, im) { const m = { counter: wallStr(im) }; if (bar?.layout === 'turn') { if (bar.ready === 'lit') m['btn.ready'] = '聽'; if (bar.kong === 'lit') m['btn.kong'] = '槓'; if (bar.win === 'lit') m['btn.win'] = '胡'; } return m; }
let pendingClaim = null, multiChow = 0, chowPick = null;
// 多種吃法時跳出的選擇框：y=520 一排橘色框，由左到右是順子由小到大
function pickBoxes(im) { const y = 520, out = []; let run = null; for (let x = 0; x < im.width; x++) { const i = 4 * (y * im.width + x); const o = im.data[i] > 200 && im.data[i + 1] > 90 && im.data[i + 1] < 180 && im.data[i + 2] < 80; if (o && run == null) run = x; if (!o && run != null) { if (x - run > 100) out.push((run + x) >> 1); run = null; } } return out; }
// 自己的副露：畫面讀不全（剛吃碰完、牌還在動）時，用自己記得的吃碰補上。
// 17:12 碰 3 條後副露只讀到 1 組，電腦打法以為只有 1 組副露，把聽牌拆了打 3 筒
let knownMelds = [];
// 紅框只顯示精簡的動作（完整說明照樣寫進 log）：打 七條／聽 七條／吃／碰／槓／胡／自摸／不要
const CN = { m: '萬', p: '筒', s: '條' }, NUM = '一二三四五六七八九', HONOR = { E: '東', S: '南', W: '西', N: '北', C: '中', F: '發', P: '白' };
const cnTile = (t) => (/^[1-9][mps]$/.test(t) ? NUM[+t[0] - 1] + CN[t[1]] : HONOR[t] ?? t);
function shortLabel(what) {
  const w = String(what ?? '');
  const tile = (w.match(/^打 (\S+?)(?:，|（|$)/) || [])[1];
  if (w.startsWith('打 ')) return (w.includes('宣告聽牌') ? '聽 ' : '打 ') + cnTile(tile);
  if (w.startsWith('不要')) return '不要';
  if (w.startsWith('自摸')) return '自摸';
  if (w.startsWith('胡')) return '胡';
  if (w.startsWith('吃')) return '吃';
  if (w.startsWith('碰')) return '碰';
  if (w.startsWith('（')) return '';
  if (w.includes('槓')) return '槓';
  return w;
}
const NAMES34 = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4p 5p 6p 7p 8p 9p 1s 2s 3s 4s 5s 6s 7s 8s 9s E S W N C F P'.split(' ');
function ownMelds(melds, m) {
  if (m === 0) knownMelds = [];
  // 自己的組全是牌背（暗槓、看不到牌種）不能直接給 tracker（牌會變成空的）：當作沒讀到，改用記得的補
  const ok = melds.filter((g) => !g.includes('?') && !g.every((x) => x === 'back'));
  if (ok.length >= m) return ok;
  if (knownMelds.length >= m) return knownMelds.slice(0, m);
  // 讀到的組數不夠：讀到的放前面，記得的補後面（記得的通常是剛吃碰的那組）
  const out = [...ok]; for (const g of knownMelds.slice(-(m - ok.length))) out.push(g); return out;
}
for (;;) {
  const cap = await s.captureWindow(h); const im = await cap.img;
  // 視窗大小被改了（使用者拖動、最大化）：調回 1053×812 再繼續，不拿錯大小的畫面判斷
  if (cap.client.w !== 1053 || cap.client.h !== 812) { await fitWindow(s, h, log); continue; }
  // 不在牌桌（大廳、廣告）：把紅框收起來，回到牌桌再出現
  // 牌桌：左上角兩顆紅鈕（代打、戰況）中間是天空藍。只靠手牌判斷會把大廳、廣告當成牌桌亂點
  const P = (x, y) => { const i = 4 * (y * im.width + x); return [im.data[i], im.data[i + 1], im.data[i + 2]]; };
  const redBtn = ([r, g, b]) => r > 200 && g < 100 && b < 60;
  // 另一個依據（紅鈕有時會被選單蓋掉）：手牌那一排最右邊 6 格至少 4 格像牌面（紙色、有墨跡）。桌面換色也不影響
  const paperAt = (x0, y0) => { let n = 0, p = 0, a = 0, a2 = 0; for (let y = y0; y < y0 + 60; y += 3) for (let x = x0; x < x0 + 42; x += 3) { const c = P(x, y); const mx = Math.max(...c), mn = Math.min(...c); n++; if (mn > 120 && mx - mn < 50) p++; const l = (c[0] + c[1] + c[2]) / 3; a += l; a2 += l * l; } return p / n > 0.35 && Math.sqrt(Math.max(0, a2 / n - (a / n) ** 2)) > 22; };
  const handRow = [668, 728, 788, 848, 908, 985].filter((x) => paperAt(x, 645)).length;
  // 三個依據任一個成立就是在牌桌：中間上方「場次」兩個字、左上角紅鈕、手牌排
  const onTable = tableScore(im) > 0.3 || (redBtn(P(62, 188)) && redBtn(P(152, 188))) || (handRow >= 4 && lobbyScore(im) < 0.5);
  // 寄幣一變就記一筆（每局輸贏）：連續兩次讀到同一個新數字才算，避免轉場讀錯
  if (onTable) { const c = readCoins(im); if (c != null && c !== lastCoins) { if (c === coinSeen) { if (lastCoins != null) { const d = c - lastCoins; log(`寄幣 ${lastCoins} → ${c}（${d > 0 ? '+' : ''}${d}）［${d > 0 ? '我贏' : '我輸'}，${readyHand ? '已報聽' : '未報聽'}，${lastStakes ? lastStakes.base + '底' + lastStakes.perTai + '台' : '底台?'}］`); } lastCoins = c; } coinSeen = c; } }
  if (!onTable) { if (lastArea !== 'hidden') { await overlay.clear(); await overlay.area({ x: -20, y: -20, w: 1, h: 1 }); lastArea = 'hidden'; } // 一將結束的結算畫面：找「再玩一局」四個字（只看字形，不看顏色）→ 按它
    { const ag = findAgain(im); const stk = readStakes(im) ?? lastStakes; if (ag && stk && (stk.base !== 100 || stk.perTai !== 50)) { if (Date.now() - lastAd > 30000) { lastAd = Date.now(); log(`結算畫面：這桌是 ${stk.base}底${stk.perTai}台，不是 100底50台 → 不按「再玩一局」，請手動換桌`); } await new Promise((r) => setTimeout(r, 500)); continue; } if (ag && Date.now() - lastAd > 3000) { lastAd = Date.now(); log(`結算畫面 → 按「再玩一局」 @${ag.x},${ag.y}`); await s.click(h, ag.x, ag.y); await new Promise((r) => setTimeout(r, 800)); continue; } }
    const ad = findClose(im); if (ad && Date.now() - lastAd > 1500) { lastAd = Date.now(); log(`${ad.what} @${ad.x},${ad.y}`); writeFileSync(`output/real/play/ad-${Date.now()}.png`, encodePng(im)); await s.click(h, ad.x, ad.y); }
    else if (!ad && Date.now() - lastAd > 15000) { lastAd = Date.now(); writeFileSync(`output/real/play/unknown-${Date.now()}.png`, encodePng(im)); }
    else if (!ad && Date.now() - lastAd > 4000 && pickScore(im) > 0.7) { lastAd = Date.now(); const p = find100x50(im); if (p.x) { log(`自選底台 → 選 100 底 50 台 @${p.x},${p.y}（字形 ${p.j.toFixed(2)}）`); await s.click(h, p.x, p.y); } else { log(`自選底台：找不到 100 底 50 台那一列（最像 ${p.j.toFixed(2)}），不點`); writeFileSync(`output/real/play/pick-${Date.now()}.png`, encodePng(im)); } }
    else if (!ad && Date.now() - lastAd > 4000 && lobbyScore(im) > 0.6) { lastAd = Date.now(); log('大廳 → 按「自選底台」'); await s.click(h, PLAY_NOW.x, PLAY_NOW.y); }
    await new Promise((r) => setTimeout(r, 500)); continue; }
  // 手牌那一排沒變就沿用上一次讀到的（讀一次要 0.7 秒；畫面穩定時第二張截圖就能馬上動作）
  let sig = ''; for (let y = 600; y < 716; y += 6) for (let x = 4; x < 1050; x += 9) { const i = 4 * (y * im.width + x); sig += (im.data[i] >> 3) + ',' + (im.data[i + 2] >> 3) + ';'; }
  // 吃碰槓選單出現時要搶時間：手牌變暗本來就讀不準，直接用記住的手牌，不讀（省 0.7 秒）
  // 換局了（牌牆張數變多）：上一局記下的手牌作廢。17:43 新局還拿上局剩的 [3p] 去判斷吃碰，9 條、6 條都沒吃
  if (lastHand && lastHandWall != null) { const w = readWallCount(im); if (w != null && w > lastHandWall + 2) { lastHand = null; lastHandWall = null; readyHand = null; } }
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
  if (meldWorkers.some((w) => w.idle) && !buttons(im)) for (const w of meldWorkers) if (w.idle && !(w.seat === 'O' && (ownBg.sig === sig || hand.length >= 16))) { w.idle = false; const buf = new Uint8Array(im.data); w.postMessage({ width: im.width, height: im.height, data: buf.buffer, gen: meldGen, sig }, [buf.buffer]); }
  // 在牌桌上卻讀不到手牌：多半是一局結束的結算畫面（「再玩一局」）。先存截圖，之後拿來做自動按
  if (hand.length < 4 && !drawn && Date.now() - lastEnd > 3000) { lastEnd = Date.now(); writeFileSync(`output/real/play/end-${Date.now()}.png`, encodePng(im)); }
  let bar = buttons(im);
  // 第二種認法：輪到自己（有摸牌）時，不看按鈕顏色，直接找「自摸」兩個字；找到就當作胡鈕亮著（避免官方換按鈕顏色就認不出）
  if (drawn && bar?.win !== 'lit') { const t = findTsumo(im); if (t) { if (!bar || bar.win !== 'lit') log(`  認到「自摸」字形 @${t.x},${t.y}（${t.j.toFixed(2)}）`); bar = { ...(bar ?? { layout: 'claim', chow: 'dark', pong: 'dark', kong: 'dark', ready: 'dark' }), win: 'lit', winX: t.x }; } }
  // 等別人出牌（吃碰槓選單）時手牌會變暗，常讀不全：用自己上次打完牌記下的手牌
  if (bar?.layout === 'claim' && lastHand && hand.length !== lastHand.length) hand = [...lastHand];
  // 吃碰完輪到自己打：畫面上手牌常讀不全（牌在移動、間距變了），17:46 吃 8 筒後只讀到「6s C 摸 C」卡住被系統代打掉紅中。
  // 吃碰前的手牌扣掉用掉的兩張就是現在的手牌（最右邊那張在摸牌位置）
  if (afterClaim && Date.now() - afterClaim.at < 15000 && bar?.layout !== 'claim' && (16 - hand.length) % 3 !== 0 && hand.length + (drawn ? 1 : 0) !== afterClaim.tiles.length) {
    if (Date.now() - lastStuckShot > 5000) { lastStuckShot = Date.now(); writeFileSync(`output/real/play/stuck-${Date.now()}.png`, encodePng(im)); }
    log(`  吃碰後手牌讀成 ${hand.join(' ')}${drawn ? ` 摸 ${drawn}` : ''}，改用吃碰前手牌推算：${afterClaim.tiles.join(' ')}`);
    hand = afterClaim.tiles.slice(0, -1); drawn = afterClaim.tiles[afterClaim.tiles.length - 1];
  }
  // 宣告聽牌後手牌會變暗、鎖住，常只讀到右邊幾張（18:44 摸到 2 萬自摸卻讀成「9p 2s 2s 摸 2m」沒按胡）。
  // 輪到自己、手牌張數不合理、又有上次打完牌記下的手牌：用記下的手牌＋這張摸牌
  if (drawn && (16 - hand.length) % 3 !== 0 && lastHand && (16 - lastHand.length) % 3 === 0 && bar?.layout !== 'claim') {
    { const msg = `  手牌讀成 ${hand.join(' ')}，改用上次記下的手牌：${lastHand.join(' ')} 摸 ${drawn}`; if (msg !== lastFbMsg) { lastFbMsg = msg; log(msg); } }
    hand = [...lastHand];
  }
  const m = (16 - hand.length) / 3;
  const melds = Number.isInteger(m) && m > 0 ? readMeldsC(im, sig).slice(0, m).map((g) => g.map((x) => x.label)) : [];
  const key = JSON.stringify([hand, drawn, bar && Object.fromEntries(Object.entries(bar).filter(([k]) => !k.endsWith('X')))]);
  const stable = key === prevKey; prevKey = key;
  if (stable && key !== acted && !(bar || drawn)) await overlay.clear();
  if ((stable || bar?.layout === 'claim') && key !== acted) {
    let what = null, at = null;
    // 聽牌模式：宣告聽牌後手牌固定，只剩「胡」或「摸什麼打什麼」（暗槓先不做）。不靠讀手牌（聽牌後手牌變暗常讀不全）
    if (readyHand) {
      const winOk = (extra) => { if (!extra) return true; const c = new Array(34).fill(0); for (const x of [...readyHand, extra]) { const k = kindFromLabel(x); if (k == null || k < 0) return true; c[k]++; } return isComplete(c, 5 - readyMelds); };
      if (bar && bar.win === 'lit' && (bar.layout === 'claim' || winOk(drawn))) { what = '胡（聽牌中）'; at = [bar.winX, 550]; }
      // 剛按過「胡」的 3 秒內不按「不要」：按下後按鈕列還會留一下，馬上按「不要」可能把胡取消掉（12/23 09:03 聽 9筒/1條 按了胡又按不要，結果沒胡到）
      else if (bar && bar.layout === 'claim' && Date.now() - lastHuClick < 3000) { prevKey = null; continue; }
      // 槓鈕亮、手上又有刻子：可能是輪到自己可以暗槓（按鈕列有時被認成吃碰選單），先等摸牌出現，1.5 秒內不按「不要」（12/23 09:56 聽牌中三張 7條，按了不要又把摸到的 7條 打掉）
      else if (!drawn && (kongLitX(im) != null || findLitBlob(im)) && hasTriplet(readyHand) && Date.now() - (kongWait ||= Date.now()) < 1500) { prevKey = null; continue; }
      // 聽牌後加槓：手上沒有刻子、卻有橘色槓鈕亮著（聽牌後不能吃碰，亮的只會是槓），就是摸到自己碰過的牌，加槓不影響聽牌（12/23 10:37 碰 5筒 後聽牌摸到 5筒，跳出右下角小框沒認出來）
      else if (!hasTriplet(readyHand) && findLitBlob(im)) { const lb = findLitBlob(im); what = '加槓（聽牌中）'; at = [lb.x, lb.y]; }
      else if (bar && bar.layout === 'claim') { what = '不要（取消）［聽牌中］'; at = [CANCEL.x, CANCEL.y]; }
      // 聽牌後摸到第四張：暗槓（槓完聽的牌不變才槓；12/23 09:46 聽 6萬/9萬 摸到第 4 張 6筒 直接打掉）
      else if (drawn && readyHand.filter((x) => x === drawn).length === 3 && (kongLitX(im) != null || findLitBlob(im)) && sameWaits(readyHand, drawn, readyMelds)) { what = `暗槓 ${drawn}（聽牌中）`; at = kongLitX(im) != null ? [kongLitX(im), 550] : [findLitBlob(im).x, findLitBlob(im).y]; readyHand = readyHand.filter((x) => x !== drawn); readyMelds++; }
      else if (drawn) { what = `打 ${drawn}（聽牌中，摸什麼打什麼）`; at = [SLOTS[16] + 29, 668]; }
      if (what) {
        kongWait = 0; log(`${what}${at ? ` @${at}` : ''}　聽牌手 ${readyHand.join(' ')}${drawn ? ` 摸 ${drawn}` : ''}`); acted = key;
        if (clickOn()) { await overlay.show({ x: cap.client.x + at[0] - 30, y: cap.client.y + at[1] - 40, w: 60, h: 80 }, shortLabel(what)); if (what.startsWith('胡')) lastHuClick = Date.now(); await s.click(h, at[0], at[1]); if (what.startsWith('打')) { await new Promise((r) => setTimeout(r, 300)); await s.click(h, at[0], at[1] - 10); } setTimeout(() => overlay.clear(), 500); }
        continue;
      }
    }
    // 自己摸牌時的「胡」：手牌要讀完整、而且真的湊成胡才按（17:06 手牌只讀到 5 張，把加槓當胡按下去，拆掉 789 筒）
    const turnWinOk = () => { if (!Number.isInteger(m) || !drawn) return false; const c = new Array(34).fill(0); for (const x of [...hand, drawn]) { const k = kindFromLabel(x); if (k == null || k < 0) return false; c[k]++; } return isComplete(c, 5 - m); };
    if (bar && bar.win === 'lit' && bar.layout === 'turn' && !turnWinOk()) { if (!Number.isInteger(m)) { prevKey = null; continue; } log(`胡鈕亮但手牌沒湊成胡，不按胡（手 ${hand.join(' ')} 摸 ${drawn}）`); bar.win = 'dark'; }
    // 別人打牌時的「胡」：手牌讀得完整、而且根本沒聽牌（沒有任何一張能湊成胡），就不是胡鈕，不按（12/23 10:05 手上 789筒＋碰 9筒，按「胡」的位置結果是槓，拆掉 789筒）
    const claimTenpai = () => { if (!Number.isInteger(m)) return null; const c = new Array(34).fill(0); for (const x of hand) { const k = kindFromLabel(x); if (k == null || k < 0) return null; c[k]++; } for (let t = 0; t < 34; t++) { if (c[t] >= 4) continue; c[t]++; const ok = isComplete(c, 5 - m); c[t]--; if (ok) return true; } return false; };
    if (bar && bar.win === 'lit' && bar.layout === 'claim' && claimTenpai() === false) { log(`胡鈕亮但手牌沒聽牌，不按胡（手 ${hand.join(' ')}）`); bar.win = 'dark'; }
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
        const st = { hand, drawn: null, melds: [ownMelds(melds, m), sideMelds.R, sideMelds.T, sideMelds.L], flowers: flowersOf(im), rivers: readRiversT(im), pop: popOf(im), minScore: 1, marks: badgeMarks(im, { counter: wallStr(im) }) };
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
          if (act.type === 'kong') { what = `槓 ${label}`; at = [bar.kongX, 550]; pendingClaim = null; knownMelds.push([0, 0, 0, 0].map(() => NAMES34[k])); }
          else if (act.type === 'pong') { what = `碰 ${label}`; at = [bar.pongX, 550]; pendingClaim = { kind: 'pong', claimed: k, base: k }; afterClaim = claimRest(hand, 'pong', k, act.base); }
          else if (act.type === 'chow' && chows.length === 1) { what = `吃 ${label}`; at = [bar.chowX, 550]; pendingClaim = { kind: 'chow', claimed: k, base: act.base }; afterClaim = claimRest(hand, 'chow', k, act.base); }
          else if (act.type === 'chow') { const bases = [...new Set(chows.map((o) => o.base))].sort((a, b) => a - b); chowPick = { idx: bases.indexOf(act.base), n: bases.length }; what = `吃 ${label}（${bases.length} 種，選第 ${chowPick.idx + 1} 種）`; at = [bar.chowX, 550]; pendingClaim = { kind: 'chow', claimed: k, base: act.base }; afterClaim = claimRest(hand, 'chow', k, act.base); multiChow = Date.now(); }
          else { what = `不要（取消）［${label}］`; at = [CANCEL.x, CANCEL.y]; }
        } else { what = `不要（取消）［${label} 不合規則］`; at = [CANCEL.x, CANCEL.y]; }
      }
    }
    else if (bar && bar.layout === 'claim') { what = `不要（取消）［${['chow', 'pong', 'kong'].filter((k) => bar[k] === 'lit').join(',')}］`; at = [CANCEL.x, CANCEL.y]; }
    else if (drawn && Number.isInteger(m) && hand.length + 1 === 17 - 3 * m) {
      if (pendingClaim && m > 0 && !pendingClaim.noted) { pendingClaim.noted = true; const c = pendingClaim; knownMelds.push(c.kind === 'pong' ? [0, 0, 0].map(() => NAMES34[c.claimed]) : [0, 1, 2].map((d) => NAMES34[c.base + d])); }
      // 輪到你：交給電腦打法（牌河、別家都還看不到）
      while (melds.length < m) melds.push(['?', '?', '?']);
      const st = { hand, drawn, melds: [ownMelds(melds, m), sideMelds.R, sideMelds.T, sideMelds.L], flowers: flowersOf(im), rivers: readRiversT(im), pop: popOf(im), minScore: 1, marks: badgeMarks(im, barMarks(bar, im)) };
      advisor.tracker.update(st);
      if (pendingClaim && m > 0) { advisor.tracker.myClaim = pendingClaim; }
      pendingClaim = null;
      const a = advisor.decide(st, { loose: true });
      // 輪到自己：電腦打法要暗槓／加槓，而且槓鈕亮著才按（槓完補一張，下一輪再決定打哪張）
      if (a && (a.action.type === 'concealedKong' || a.action.type === 'addedKong') && bar && bar.kong === 'lit') {
        const K = NAMES34[a.action.kind]; what = `${a.action.type === 'concealedKong' ? '暗槓' : '加槓'} ${K}`; at = [bar.kongX, 550];
        if (a.action.type === 'concealedKong') knownMelds.push([K, 'back', 'back', 'back']);
        else { const g = knownMelds.find((x) => x.length === 3 && x.every((y) => y === K)); if (g) g.push(K); }
        lastHand = null;
      } else if (a && a.action.type === 'discard') {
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
        { const all = [...hand, drawn]; const j = all.findIndex((x) => kindFromLabel(x) === kind); if (j >= 0) all.splice(j, 1); afterClaim = null; lastHand = all.sort((a, b) => kindFromLabel(a) - kindFromLabel(b)); lastHandWall = readWallCount(im) ?? lastHandWall; }
        what = want; at = idx === 16 ? [SLOTS[16] + 29, 668] : [SLOTS[idx] + dx + 29, 668];
        if (a.action.ready && bar?.ready === 'lit') preClick = [bar.readyX, 550];
        else if (a.action.ready) {
          // 要宣告聽牌，但動作列（聽鈕）還沒跳出來：最多等 1.5 秒
          for (let t = 0; t < 8 && !preClick; t++) { await new Promise((r) => setTimeout(r, 200)); const b2 = buttons((await s.captureWindow(h)).img); if (b2?.ready === 'lit') preClick = [b2.readyX, 550]; }
          if (!preClick) log('  要宣告聽牌，但一直沒看到亮著的聽鈕');
        }
        // 真的有按聽，才進聽牌模式（之後只胡或摸打）
        if (a.action.ready && preClick) { readyHand = [...lastHand]; readyMelds = m; log(`  進入聽牌模式：${readyHand.join(' ')}`); }
      } else if (a && /kong/i.test(a.action.type) && bar?.kong === 'lit') { what = describe(a.action, a.request); at = [bar.kongX, 550]; }
      else if (a) { what = `（${describe(a.action, a.request)}，第一版不做）`; }
    } else if (!bar && !drawn && hand.length && (17 - hand.length) % 3 === 0 && pendingClaim) {
      // 吃碰之後輪到你（沒有剛摸的牌）
      const m2 = (17 - hand.length) / 3;
      const ms2 = m2 > 0 ? readMeldsC(im, sig).slice(0, m2).map((g) => g.map((x) => x.label)) : [];
      const st = { hand, drawn: null, melds: [ms2, sideMelds.R, sideMelds.T, sideMelds.L], flowers: flowersOf(im), rivers: readRiversT(im), pop: popOf(im), minScore: 1, marks: badgeMarks(im, { counter: wallStr(im) }) };
      advisor.tracker.update(st);
      advisor.tracker.myClaim = pendingClaim;
      const a = advisor.decide(st, { loose: true });
      if (a && a.action.type === 'discard') {
        const kind = a.action.tile >> 2;
        const j = advisor.tracker.observation().seats[0].hand.findIndex((t) => (t >> 2) === kind);
        what = describe(a.action, a.request); at = [SLOTS[16 - hand.length + j] + dx + 29, 668];
        { const all = [...hand]; const jj = all.findIndex((x) => kindFromLabel(x) === kind); if (jj >= 0) all.splice(jj, 1); lastHand = all; lastHandWall = readWallCount(im) ?? lastHandWall; }
        pendingClaim = null;
      }
    } else if (bar && bar.layout === 'turn') { what = '（輪到你、有聽／槓可選，先不按，直接等打牌）'; }
    if (!what && (drawn || bar)) log(`（沒做事）手 ${hand.join(' ')}${drawn ? ` 摸 ${drawn}` : ''} 副露 ${m}${bar ? ` 鈕 ${bar.layout} ${['chow','pong','kong','ready','win'].filter((k) => bar[k] === 'lit').join(',')}` : ''}`);
    if (what) {
      log(`手 ${hand.join(' ')}${drawn ? ` 摸 ${drawn}` : ''} 副露 ${m}${bar ? ` 鈕 ${bar.layout}` : ''} 聽[${readyB(im).map((b) => (b ? 1 : 0)).join('')}] 河 自[${readRiversT(im)[0].join(' ')}] 下[${readRiversT(im)[1].join(' ')}] 對[${readRiversT(im)[2].join(' ')}] 上[${readRiversT(im)[3].join(' ')}] 剩${lastWall ?? '?'} 圈${lastRound ?? '?'} 門${lastSeatW ?? '?'} 副露 上[${sideMelds.L.map((g) => g.join('')).join(' ')}] 對[${sideMelds.T.map((g) => g.join('')).join(' ')}] 下[${sideMelds.R.map((g) => g.join('')).join(' ')}] → ${what}${at ? ` @${at}` : ''}`);
      if (Date.now() - lastShot > 2000) { writeFileSync(`output/real/play/${Date.now()}.png`, encodePng(im)); lastShot = Date.now(); }
      if (at) {
        const tile = what.startsWith('打');
        const box = tile ? { x: at[0] - 30, y: 612, w: 60, h: 106 } : { x: at[0] - 45, y: at[1] - 45, w: 90, h: 90 };
        await overlay.show({ x: cap.client.x + box.x, y: cap.client.y + box.y, w: box.w, h: box.h }, `${clickOn() ? '' : '建議 '}${shortLabel(what)}`);
      } else await overlay.show(null, shortLabel(what));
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
