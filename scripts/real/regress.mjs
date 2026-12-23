// 真實截圖回歸測試：node scripts/real/regress.mjs（任何一張錯就 exit 1）
import { readFileSync } from 'node:fs';
import { load, train, readMelds } from './hand.mjs';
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
const L = JSON.parse(readFileSync('output/real/labels.json', 'utf8'));
const T = train(L, 'output/real/shots'); const R = makeReader(T);
const cases = JSON.parse(readFileSync(new URL('./regress.json', import.meta.url), 'utf8'));
let bad = 0;
for (const c of cases) {
  const im = load(c.file); const errs = [];
  if (c.hand) { const r = R.readHand(im); const got = r.hand.join(' '); if (got !== c.hand) errs.push(`手牌 ${got} ≠ ${c.hand}`); if ('drawn' in c && (r.drawn ?? null) !== c.drawn) errs.push(`摸 ${r.drawn} ≠ ${c.drawn}`); }
  if ('tsumoText' in c) { const got = !!findTsumo(im); if (got !== c.tsumoText) errs.push(`自摸字形 ${got} ≠ ${c.tsumoText}`); }
  if ('lit' in c) { const b = buttons(im); const got = b ? ['chow', 'pong', 'kong', 'ready', 'win'].filter((k) => b[k] === 'lit').join(',') : null; if (got !== c.lit) errs.push(`亮鈕 ${got} ≠ ${c.lit}`); }
  if ('ad' in c) { const a = findClose(im); const ok = c.ad ? a && Math.abs(a.x - c.ad[0]) < 15 && Math.abs(a.y - c.ad[1]) < 15 : !a; if (!ok) errs.push(`廣告 ${a ? `${a.x},${a.y}` : '無'} ≠ ${c.ad}`); }
  if ('rivers' in c) { const got = R.readRivers(im).map((r) => r.join(' ')); c.rivers.forEach((want, i) => { if (want != null && got[i] !== want) errs.push(`牌河${i} ${got[i]} ≠ ${want}`); }); }
  if ('topMelds' in c) { const got = R.readTopMelds(im).map((g) => g.join(' ')).join('|'); if (got !== c.topMelds) errs.push(`對家副露 ${got} ≠ ${c.topMelds}`); }
  for (const [k, fn] of [['leftMelds', readLeftMelds], ['rightMelds', readRightMelds3]]) if (c[k] != null) { const got = fn(T, im).groups.map((g) => g.join(' ')).join('|'); if (got !== c[k]) errs.push(`${k} ${got} ≠ ${c[k]}`); }
  if ('melds' in c) { const t = performance.now(); const got = readMelds(T, im).map((g) => g.map((x) => x.label).join(' ')).join('|'); const ms = performance.now() - t; if (got !== c.melds) errs.push(`自己副露 ${got} ≠ ${c.melds}`); if (ms > 150) errs.push(`自己副露太慢 ${ms.toFixed(0)}ms`); }
  if ('table' in c && (tableScore(im) > 0.3) !== c.table) errs.push(`牌桌 ${tableScore(im).toFixed(2)}`);
  if ('badges' in c) { const got = readyBadges(im); if (JSON.stringify(got) !== JSON.stringify(c.badges)) errs.push(`聽標記 ${got} ≠ ${c.badges}`); }
  if ('lobby' in c && (lobbyScore(im) > 0.6) !== c.lobby) errs.push(`大廳 ${lobbyScore(im).toFixed(2)}`);
  if ('again' in c) { const a = findAgain(im); const ok = c.again ? a && Math.abs(a.x - c.again[0]) < 15 && Math.abs(a.y - c.again[1]) < 15 : !a; if (!ok) errs.push(`再玩一局 ${a ? `${a.x},${a.y}` : '無'} ≠ ${c.again}`); }
  if ('wallCount' in c) { const got = readWallCount(im); if (got !== c.wallCount) errs.push(`剩餘張數 ${got} ≠ ${c.wallCount}`); }
  if ('flowers' in c) { const got = readFlowers(im); c.flowers.forEach((want, i) => { if (want != null && got[i].join(' ') !== want.join(' ')) errs.push(`花${i} ${got[i].join(' ')} ≠ ${want.join(' ')}`); }); }
  if ('streak' in c) { const r = readStreak(im); const got = r ? { seat: r.seat, streak: r.streak } : null; if (JSON.stringify(got) !== JSON.stringify(c.streak)) errs.push(`連莊 ${JSON.stringify(got)} ≠ ${JSON.stringify(c.streak)}`); }
  if ('pop' in c) { const r = readPop(im, T); const got = r ? { position: r.position, label: r.label } : null; if (JSON.stringify(got) !== JSON.stringify(c.pop)) errs.push(`放大圈 ${JSON.stringify(got)} ≠ ${JSON.stringify(c.pop)}`); }
  if ('stakes' in c) { const got = readStakes(im); if (JSON.stringify(got) !== JSON.stringify(c.stakes)) errs.push(`底台 ${JSON.stringify(got)} ≠ ${JSON.stringify(c.stakes)}`); }
  console.log(`${errs.length ? '✖' : '✔'} ${c.name}${errs.length ? '：' + errs.join('；') : ''}`); bad += errs.length > 0;
}
console.log(`${cases.length - bad}/${cases.length} 通過`); process.exit(bad ? 1 : 0);
