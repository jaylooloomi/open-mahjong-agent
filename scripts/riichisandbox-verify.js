#!/usr/bin/env node
// @ts-check
/**
 * 日麻沙盒端到端驗證：看畫面的主控（sites/riichisandbox ＋ src/live）自己打整場、按確認、按再來一場，一路打完 N 場。
 *
 *   node scripts/riichisandbox-verify.js --games 5 --seed a          可以同時跑好幾支（--seed、--cdp 不同）
 *
 * 選項：--rounds 1 東風戰、2 半莊（預設）；--speed N 沙盒速度（預設 1；想牌的時間限制不會跟著變）；--width N 視窗多寬；--scores 1,2,3,4 四家一開始多幾點（負很多就很快打完，用來看整場結束之後）；--advice 開著打牌建議（視窗加寬 300，牌桌一樣大）；--cdp N 瀏覽器連接埠；--minutes N 最多跑多久（預設不限；時間到就照目前的結果算）
 *
 * 主控只看得到截圖。頁面裡的真實牌局只在事後拿來核對：
 *   認錯  它以為的手牌、副露、牌河、寶牌、點數…跟真的不一樣
 *   點錯  它想做的跟牌局真的收到的不一樣
 *   不同  看得到全部公開資訊的同一種電腦會做別的決定
 *   卡住  超過時間被系統代打，或同一個問題、同一個結算面板停太久
 * 紀錄在 output/live/riichisandbox-verify/，出問題的那一刻會存截圖。用看不見的瀏覽器，不會蓋到別的視窗。
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { encodePng } from '../platform/png.js';
import { createAdapter } from '../sites/riichisandbox/index.js';
import { createBot } from '../src/ai/riichi/bots.js';
import { labelOfId } from '../src/assist/riichi/tracker.js';
import { decodePng } from '../src/assist/image.js';
import { LABELS } from '../src/core/tiles.js';
import { createController } from '../src/live/controller.js';
import { lineOf } from '../src/live/describe.js';
import { createBrain } from '../src/live/riichi/brain.js';
import { rulesOf } from '../src/live/site-rules.js';
import { Browser } from './assist/cdp.js';
import { dataDir } from './live-options.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), argv = process.argv.slice(2);
const opt = (/** @type {string} */ k, /** @type {string} */ d) => { const i = argv.indexOf(k); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const sleep = (/** @type {number} */ ms) => /** @type {Promise<void>} */ (new Promise((r) => { setTimeout(r, ms); }));
const at = dataDir(ROOT, 'riichisandbox-verify', process.env.MAJ_DATA && path.join(process.env.MAJ_DATA, 'riichisandbox-verify'));
if ('error' in at) { console.error(at.error); process.exit(1); }
const games = Number(opt('--games', '1')), seed = opt('--seed', `verify-${Date.now()}`), width = Number(opt('--width', '1280')), port = Number(opt('--cdp', '9541')), DIR = at.dir;
mkdirSync(DIR, { recursive: true });
const LOG = path.join(DIR, `${seed}.ndjson`), write = (/** @type {object} */ x) => appendFileSync(LOG, `${JSON.stringify(x)}\n`);
writeFileSync(LOG, '');
/** 同一個問題、同一個面板停這麼久就是卡住 */
const STALL = 15000;

// 連接埠被佔用時會接到別人的瀏覽器：兩個主控搶同一個頁面
if (await fetch(`http://127.0.0.1:${port}/json/version`).then(() => true, () => false)) { console.error(`連接埠 ${port} 已經有瀏覽器在用：換一個 --cdp`); process.exit(1); }
const browser = await Browser.launch({ url: pathToFileURL(path.join(ROOT, 'riichi.html')).href, port, profile: path.join(DIR, `profile-${port}`), headless: true, args: ['--disable-gpu'] });
await browser.call('Emulation.setDeviceMetricsOverride', { width: width + (argv.includes('--advice') ? 300 : 0), height: Math.round((width * 9) / 16) + 60, deviceScaleFactor: 1, mobile: false });
while (!await browser.eval('!!(window.riichi && riichi.scene())').catch(() => false)) await sleep(100);
// 頁面收到的每個決定、每個結算面板都記下來；主控看不到
await browser.eval(`(() => {
  const t = riichi.table; window.told = []; window.shows = [];
  const send = t.send.bind(t), timeout = t.timeout.bind(t), show = t.show.bind(t); let late = false;
  t.timeout = () => { late = true; try { timeout(); } finally { late = false; } };
  t.send = (act) => { if (t.answer) told.push({ at: Date.now(), late, act, req: t.ask.req, obs: t.match.observe(0) }); send(act); };
  t.show = (id, s) => { const h = t.match.hand; shows.push({ at: Date.now(), type: s.type, reason: s.reason ?? null, placement: s.placement ?? null, deltas: s.deltas ?? null, result: s.type === 'scores' ? { type: h.result.type, winType: h.result.winType, loser: h.result.loser, wins: h.result.wins.map((w) => ({ seat: w.seat, han: w.score.han, points: w.points })) } : null }); return show(id, s); };
  t.set({ speed: ${Number(opt('--speed', '1'))}, timer: true });
  if (${argv.includes('--advice')}) document.getElementById('advise').click();
  riichi.start({ seed: ${JSON.stringify(seed)}, rounds: ${Number(opt('--rounds', '2'))}, scores: [${opt('--scores', '')}].length ? [${opt('--scores', '')}] : undefined });
})(), 0`);

const site = await createAdapter();
/** 最近一次從截圖讀到的整張牌桌（沒有經過記牌） @type {any} */
let onScreen = null;
const adapter = { ...site, /** @type {typeof site.read} */ async read(im, want) { const s = await site.read(im, want); if (s.rivers) onScreen = s; return s; } };
/** 截圖超過這麼久（毫秒）就記一筆：電腦太忙，點下去時畫面可能已經變了 */
const SLOW = 2000;
let slow = 0;
/** 截圖看不出手切還是摸切：對照的那個也不給它看 @param {any} obs */
const blurred = (obs) => ({ ...obs, seats: obs.seats.map((/** @type {any} */ s) => ({ ...s, discards: s.discards.map((/** @type {any} */ d) => ({ ...d, fromDrawn: null })) })) });
const rules = rulesOf(adapter.rules, adapter.game), brain = createBrain({ rules }), judge = createBot('standard', { rules });
/** @type {{at:number, intent:any, believed:any, state:any}[]} 主控的決定 */
let decisions = [];
/** @type {any} */
let image = null;
let stopped = false, frames = 0;
const tally = { games: 0, hands: 0, asked: 0, misread: 0, misclick: 0, different: 0, late: 0, stuck: 0, errors: 0, win: 0, tsumo: 0, dealIn: 0, han: 0, points: 0, /** @type {number[]} */ places: [] };
/** @param {string} name @param {any} info */
function dump(name, info) {
  const base = path.join(DIR, `${seed}-${String(tally.asked).padStart(4, '0')}-${name}`);
  if (image) writeFileSync(`${base}.png`, encodePng(image));
  writeFileSync(`${base}.json`, JSON.stringify({ ...info, memory: controller.memory }, null, 1));
}
const controller = createController({
  adapter, rules, brain,
  io: {
    async capture() {
      const from = Date.now(), png = await browser.screenshot(), ms = Date.now() - from;
      frames++;
      if (ms > SLOW) { slow++; write({ t: 'slow', at: from, ms }); }
      return (image = decodePng(png, (b) => inflateSync(b)));
    },
    click: (x, y) => browser.click(x, y),
    now: Date.now, sleep, enabled: () => true,
    record(e) {
      const x = /** @type {any} */ (e);
      write(e);
      if (e.t === 'decision' && x.state) decisions = [...decisions.slice(-20), { at: e.at, intent: x.intent, believed: brain.tracker.observation(), state: x.state, screen: onScreen }];
      if (e.t === 'error') { tally.errors++; console.log(`  出錯：${x.text}`); }
      if (e.t === 'stuck' || e.t === 'missing' || (e.t === 'confirm' && !x.ok)) console.log(`  ${lineOf(e)}`);
    },
  },
});
const looking = controller.run(() => stopped);

const label = (/** @type {number|null} */ id) => (id === null ? '' : labelOfId(id));
/** 牌局收到的動作、主控的意圖換成同一種寫法 @param {any} a */
const keyOfAction = (a) => (a.type === 'discard' ? `打 ${label(a.tile)}${a.ready ? ' 立直' : ''}` : a.type === 'chow' ? `吃 ${LABELS[a.base]}${a.tiles ? ` ${a.tiles.map(label).sort().join(' ')}` : ''}` : /tsumo|ron/.test(a.type) ? '和' : a.type.endsWith('edKong') ? `槓 ${LABELS[a.kind]}` : a.type);
/** @param {any} i @param {any} req */
function keyOfIntent(i, req) {
  if (i.type === 'discard') return `打 ${i.tile}${i.ready ? ' 立直' : ''}`;
  if (i.type === 'win') return '和';
  if (i.type === 'concealedKong' || i.type === 'addedKong') return `槓 ${i.tile}`;
  if (i.type !== 'chow') return i.type;
  const used = [...i.tiles], base = Math.min(...i.tiles.map((/** @type {string} */ t) => LABELS.indexOf(t[0] === '0' ? `5${t[1]}` : t)));
  used.splice(used.indexOf(label(req.tile)), 1);
  return `吃 ${LABELS[base]}${i.choice.of > 1 ? ` ${used.sort().join(' ')}` : ''}`;
}
/** 它以為的牌桌跟真的哪裡不一樣 @param {any} mine @param {any} real @returns {string[]} */
function wrong(mine, real) {
  const out = [], same = (/** @type {string} */ what, /** @type {any} */ a, /** @type {any} */ b) => { if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`${what}：以為 ${JSON.stringify(a)}，其實 ${JSON.stringify(b)}`); };
  const all = (/** @type {any} */ o) => [...o.seats[0].hand, ...(o.seats[0].drawn === null ? [] : [o.seats[0].drawn])].map(label).sort().join(' ');
  same('手牌', all(mine), all(real));
  same('寶牌', mine.dora.map(label), real.dora.map(label));
  same('剩餘', mine.wall.drawable, real.wall.drawable);
  for (const k of ['roundWind', 'roundHand', 'dealer', 'honba', 'deposits', 'points']) same(k, mine.match[k], real.match[k]);
  for (const s of [0, 1, 2, 3]) {
    const [a, b] = [mine.seats[s], real.seats[s]], tiles = (/** @type {any} */ x) => x.melds.map((/** @type {any} */ m) => m.tiles.map(label).sort().join(' ')), river = (/** @type {any} */ x) => x.discards.map((/** @type {any} */ d) => label(d.tile) + (d.claimed ? '*' : '')).join(' ');
    same(`座位 ${s} 副露`, tiles(a), tiles(b));
    same(`座位 ${s} 牌河`, river(a), river(b));
    same(`座位 ${s} 立直`, a.ready.declared, b.ready.declared);
  }
  return out;
}

/** 按「和」不用問電腦，那一刻記牌還沒更新：直接比畫面讀到的 @param {any} s 決定時的牌面 @param {any} screen 截圖讀到的 @param {any} real @returns {string[]} */
function wrongScreen(s, screen, real) {
  const me = real.seats[0], out = [], same = (/** @type {string} */ what, /** @type {any} */ a, /** @type {any} */ b) => { if (a !== b) out.push(`${what}：以為 ${a}，其實 ${b}`); };
  same('手牌', `${s.hand} ${s.drawn}`.trim().split(' ').sort().join(' '), [...me.hand, ...(me.drawn === null ? [] : [me.drawn])].map(label).sort().join(' '));
  same('剩餘', s.wall, real.wall.drawable);
  for (const i of [0, 1, 2, 3]) same(`座位 ${i} 牌河`, screen.rivers[i].value?.length, real.seats[i].discards.filter((/** @type {any} */ d) => !d.claimed).length);
  return out;
}

/** 牌局收到一個決定：跟主控那時候想的比 @param {any} t */
function check(t) {
  const did = decisions.filter((d) => d.at <= t.at && t.at - d.at < 12000).at(-1), act = keyOfAction(t.act), want = keyOfAction(judge.decide(blurred(t.obs), t.req)), riichi = t.obs.seats[0].ready.declared;
  const intent = did && keyOfIntent(did.intent, t.req), bad = did && !riichi ? (did.intent.type === 'win' ? wrongScreen(did.state, did.screen, t.obs) : wrong(did.believed, t.obs)) : [], plain = (/** @type {string} */ s) => s.replace(/ .*/, '');
  // 只有一種吃法時牌局收到的沒寫用哪兩張
  const same = (/** @type {string|undefined} */ a, /** @type {string} */ b) => a === b || (a != null && a.startsWith('吃') && b.startsWith('吃') && a.split(' ')[1] === b.split(' ')[1] && (a.split(' ').length < 3 || b.split(' ').length < 3));
  tally.asked++;
  const line = { t: 'check', n: tally.asked, at: t.at, kind: t.req.kind, act, intent, want, late: t.late, bad };
  write(line);
  const told = (/** @type {string} */ why) => { console.log(`  ✗ 第 ${tally.asked} 次 ${why}　主控：${intent ?? '（沒有決定）'}｜牌局收到：${act}｜標準：${want}${bad.length ? `　${bad.join('；')}` : ''}`); dump(plain(why), { ...line, believed: did?.believed, obs: t.obs, req: t.req }); };
  if (t.late) { tally.late++; told('超時'); return; }
  if (bad.length) { tally.misread++; told('認錯'); }
  if (!same(intent ?? undefined, act)) { tally.misclick++; told('點錯'); } else if (!same(act, want) && !riichi) { tally.different++; told('不同'); }
}

/** 一局、一場的結果 @param {any} s */
function result(s) {
  if (s.type === 'final') {
    const me = s.placement.find((/** @type {any} */ p) => p.seat === 0);
    tally.games++;
    tally.places.push(me?.place ?? me?.rank ?? s.placement.indexOf(me) + 1);
    write({ t: 'game', n: tally.games, placement: s.placement });
    console.log(`第 ${tally.games}/${games} 場打完：第 ${tally.places.at(-1)} 名；到現在問了 ${tally.asked} 次，認錯 ${tally.misread}、點錯 ${tally.misclick}、不同 ${tally.different}、超時 ${tally.late}、卡住 ${tally.stuck}`);
    return;
  }
  if (s.type !== 'scores') return;
  tally.hands++;
  tally.points += s.deltas[0];
  const won = s.result.wins.find((/** @type {any} */ w) => w.seat === 0);
  if (won) { tally.win++; tally.han += won.han; if (s.result.winType === 'tsumo') tally.tsumo++; }
  if (s.result.type === 'win' && s.result.winType !== 'tsumo' && s.result.loser === 0) tally.dealIn++;
}

const began = Date.now();
let same = { key: '', at: Date.now(), told: false }, told = 0, shown = 0;
const until = began + Number(opt('--minutes', 'Infinity')) * 60000;
while (tally.games < games && Date.now() < until) {
  await sleep(250);
  const got = await browser.eval(`({ told: told.slice(${told}), shows: shows.slice(${shown}), key: riichi.table.screen ? 'screen' + shows.length : riichi.table.ask ? 'ask' + told.length : 'move' + riichi.table.match.hand.seq, error: document.getElementById('error').hidden ? '' : document.getElementById('error').textContent })`);
  told += got.told.length; shown += got.shows.length;
  for (const t of got.told) check(t);
  for (const s of got.shows) result(s);
  if (got.error) { console.log(got.error); tally.errors++; break; }
  if (got.key !== same.key) same = { key: got.key, at: Date.now(), told: false };
  else if (!same.told && Date.now() - same.at > STALL) { same.told = true; tally.stuck++; console.log(`  卡住：${got.key} 停了 ${STALL / 1000} 秒`); dump('stuck', { key: got.key, decisions }); }
}
stopped = true;
await Promise.race([looking, sleep(2000)]);
browser.close();
const pct = (/** @type {number} */ n) => `${((100 * n) / Math.max(1, tally.hands)).toFixed(1)}%`;
write({ t: 'total', ...tally, frames, seconds: Math.round((Date.now() - began) / 1000) });
console.log(`${seed}：${tally.games} 場 ${tally.hands} 局、${tally.asked} 次決定；認錯 ${tally.misread}、點錯 ${tally.misclick}、跟標準不同 ${tally.different}、超時 ${tally.late}、卡住 ${tally.stuck}、出錯 ${tally.errors}`);
console.log(`每局 ${(tally.points / Math.max(1, tally.hands)).toFixed(0)} 點、胡 ${pct(tally.win)}、自摸 ${pct(tally.tsumo)}、放槍 ${pct(tally.dealIn)}、平均 ${(tally.han / Math.max(1, tally.win)).toFixed(2)} 翻；名次 ${tally.places.join(' ')}；看了 ${frames} 張（超過 ${SLOW / 1000} 秒的 ${slow} 張）、${Math.round((Date.now() - began) / 60000)} 分鐘`);
process.exit(tally.misread + tally.misclick + tally.late + tally.stuck + tally.errors + (until === Infinity ? games - tally.games : 0) ? 1 : 0);
