// 真實截圖回歸測試：node scripts/real/regress.mjs（任何一張錯就 exit 1）。npm test 也跑同一套（test/sites/godcome.test.js），但不量速度
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { loadPng, placeAt } from '../../platform/png.js';
import { train, readMelds } from './hand.mjs';
import { makeReader } from './reader.mjs';
import { findTsumo } from './tsumo.mjs';
import { buttons } from './buttons.mjs';
import { findClose, lobbyScore } from './ads.mjs';
import { readyBadges } from './badges.mjs';
import { tableScore } from './table.mjs';
import { readLeftMelds, readRightMelds3 } from './sidemelds.mjs';
import { findAgain } from './again.mjs';
import { readStreak } from './streak.mjs';
import { readPop } from './pop.mjs';
import { readWallCount } from './counter.mjs';
import { readFlowers } from './flowers.mjs';
import { readStakes } from './stakes.mjs';
const T = train(); const R = makeReader(T);
const SITE = new URL('../../sites/godcome/', import.meta.url);
export const cases = JSON.parse(readFileSync(new URL('regress.json', SITE), 'utf8'));
const load = (c) => placeAt(loadPng(new URL(`regress/${c.file}`, SITE)), c.at, 1053, 812);
/** 一筆案例哪裡不對（空的＝通過）。speed：自己副露超過 150 毫秒也算錯（取三次最快，電腦忙的時候單次會變慢） */
export function check(c, { speed = false } = {}) {
  const im = load(c); const errs = [];
  if (c.hand) { const r = R.readHand(im); const got = r.hand.join(' '); if (got !== c.hand) errs.push(`手牌 ${got} ≠ ${c.hand}`); if ('drawn' in c && (r.drawn ?? null) !== c.drawn) errs.push(`摸 ${r.drawn} ≠ ${c.drawn}`); }
  if ('tsumoText' in c) { const got = !!findTsumo(im); if (got !== c.tsumoText) errs.push(`自摸字形 ${got} ≠ ${c.tsumoText}`); }
  if ('lit' in c) { const b = buttons(im); const got = b ? ['chow', 'pong', 'kong', 'ready', 'win'].filter((k) => b[k] === 'lit').join(',') : null; if (got !== c.lit) errs.push(`亮鈕 ${got} ≠ ${c.lit}`); }
  if ('ad' in c) { const a = findClose(im); const ok = c.ad ? a && Math.abs(a.x - c.ad[0]) < 15 && Math.abs(a.y - c.ad[1]) < 15 : !a; if (!ok) errs.push(`廣告 ${a ? `${a.x},${a.y}` : '無'} ≠ ${c.ad}`); }
  if ('rivers' in c) { const got = R.readRivers(im).map((r) => r.join(' ')); c.rivers.forEach((want, i) => { if (want != null && got[i] !== want) errs.push(`牌河${i} ${got[i]} ≠ ${want}`); }); }
  if ('topMelds' in c) { const got = R.readTopMelds(im).map((g) => g.join(' ')).join('|'); if (got !== c.topMelds) errs.push(`對家副露 ${got} ≠ ${c.topMelds}`); }
  for (const [k, fn] of [['leftMelds', readLeftMelds], ['rightMelds', readRightMelds3]]) if (c[k] != null) { const got = fn(T, im).groups.map((g) => g.join(' ')).join('|'); if (got !== c[k]) errs.push(`${k} ${got} ≠ ${c[k]}`); }
  if ('melds' in c) { let ms = Infinity, got = ''; for (let i = 0; i < (speed ? 3 : 1) && ms > 150; i++) { const t = performance.now(); got = readMelds(T, im).map((g) => g.map((x) => x.label).join(' ')).join('|'); ms = Math.min(ms, performance.now() - t); } if (got !== c.melds) errs.push(`自己副露 ${got} ≠ ${c.melds}`); if (speed && ms > 150) errs.push(`自己副露太慢 ${ms.toFixed(0)}ms`); }
  if ('table' in c && (tableScore(im) > 0.3) !== c.table) errs.push(`牌桌 ${tableScore(im).toFixed(2)}`);
  if ('badges' in c) { const got = readyBadges(im); if (JSON.stringify(got) !== JSON.stringify(c.badges)) errs.push(`聽標記 ${got} ≠ ${c.badges}`); }
  if ('lobby' in c && (lobbyScore(im) > 0.6) !== c.lobby) errs.push(`大廳 ${lobbyScore(im).toFixed(2)}`);
  if ('again' in c) { const a = findAgain(im); const ok = c.again ? a && Math.abs(a.x - c.again[0]) < 15 && Math.abs(a.y - c.again[1]) < 15 : !a; if (!ok) errs.push(`再玩一局 ${a ? `${a.x},${a.y}` : '無'} ≠ ${c.again}`); }
  if ('wallCount' in c) { const got = readWallCount(im); if (got !== c.wallCount) errs.push(`剩餘張數 ${got} ≠ ${c.wallCount}`); }
  if ('flowers' in c) { const got = readFlowers(im); c.flowers.forEach((want, i) => { if (want != null && got[i].join(' ') !== want.join(' ')) errs.push(`花${i} ${got[i].join(' ')} ≠ ${want.join(' ')}`); }); }
  if ('streak' in c) { const r = readStreak(im); const got = r ? { seat: r.seat, streak: r.streak } : null; if (JSON.stringify(got) !== JSON.stringify(c.streak)) errs.push(`連莊 ${JSON.stringify(got)} ≠ ${JSON.stringify(c.streak)}`); }
  if ('pop' in c) { const r = readPop(im, T); const got = r ? { position: r.position, label: r.label } : null; if (JSON.stringify(got) !== JSON.stringify(c.pop)) errs.push(`放大圈 ${JSON.stringify(got)} ≠ ${JSON.stringify(c.pop)}`); }
  if ('stakes' in c) { const got = readStakes(im); if (JSON.stringify(got) !== JSON.stringify(c.stakes)) errs.push(`底台 ${JSON.stringify(got)} ≠ ${JSON.stringify(c.stakes)}`); }
  return errs;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let bad = 0;
  for (const c of cases) { const errs = check(c, { speed: true }); console.log(`${errs.length ? '✖' : '✔'} ${c.name}${errs.length ? '：' + errs.join('；') : ''}`); bad += errs.length > 0 ? 1 : 0; }
  console.log(`${cases.length - bad}/${cases.length} 通過`); process.exit(bad ? 1 : 0);
}
