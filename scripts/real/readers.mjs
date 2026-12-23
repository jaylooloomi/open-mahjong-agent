// 舊主控 play.mjs 用的讀取介面：全部轉給 sites/godcome/readers，只把名稱、形狀換成 play.mjs 慣用的樣子。
// play.mjs 在重構階段 7 刪掉時，這個檔一起刪
import * as R from '../../sites/godcome/readers/index.js';
import { openPool } from '../../sites/godcome/pool.js';
import { layout } from '../../sites/godcome/layout.js';
import { DATA } from './paths.mjs';
const { bar } = layout, NAMES = bar.names;
export const SLOTS = layout.hand.slots, LAYOUTS = bar.xs, CANCEL = { x: bar.cancel.x, y: bar.cancel.y };
export const PLAY_NOW = { x: layout.lobby.pickTable[0], y: layout.lobby.pickTable[1] };
export const { litAt, findLitBlob, findAgain, findClose, lobbyScore, pickScore, readStakes, readCoins, handRowTiles, hasRedButtons, hasHint, hasCancelAuto } = R;
export const readWallCount = R.readWall, tableScore = R.titleScore, readStreak = R.readDealer, pickBoxes = R.choiceBoxes, lights = R.edgeLights, dealerSeat = R.dealerFromSeatWind;
export const readRoundWind = (im) => R.readRoundWind(im)?.wind ?? null, readSeatWind = (im) => R.readSeatWind(im)?.wind ?? null;
export const readyBadges = (im) => R.readyFrom(R.badgeScores(im));
export const findTsumo = (im) => { const t = R.findTsumo(im); return t && { x: t.x, y: t.y, j: t.score }; };
export function buttons(im) { const b = R.readBar(im); if (!b) return null; const o = { layout: b.layout, fit: b.fit }; for (const n of NAMES) { o[n] = b.lit.includes(n) ? 'lit' : 'dark'; o[`${n}X`] = b.x[n]; } return o; }
export function find100x50(im) { const p = R.stakesRows(im).find((r) => r.stakes.base === 100 && r.stakes.perTai === 50); return p ? { x: p.x, y: p.y, j: p.score } : { j: 0 }; }
export function readFlowers(im) { const [r, t, l] = R.readWall(im) != null ? R.countOppFlowers(im) : [0, 0, 0], q = (n) => Array(n).fill('?'); return [R.readOwnFlowers(im), q(r), q(t), q(l)]; }
export async function openReaders() {
  const ctx = R.makeContext(`${DATA}/cache`), pool = await openPool({ cacheDir: `${DATA}/cache`, compare: 6, fields: 4 });
  const tiles = (ms) => ms.map((m) => m.tiles);
  return {
    readHand: async (im) => { const h = await R.readHandWith(pool.compare, im); return { hand: h.hand, drawn: h.drawn, dx: h.dx, firstHand: h.first, scores: h.scores }; },
    readHandNow: (im) => R.SLOW.hand(ctx, im),
    readRivers: (im) => ctx.rivers(im).map((r) => r.tiles),
    readPop: (im) => { const p = R.SLOW.pop(ctx, im); return p && { position: p.seat, label: p.tile, score: p.score }; },
    readPopLeft: (im) => { const p = R.SLOW.popSpot(ctx, im); return { label: p.tile, score: p.score }; },
    // 副露：背景執行緒讀（seat：O 自己、R 下家、T 對家、L 上家）
    readMelds: async (seat, im) => tiles(await pool.field({ O: 'melds0', R: 'melds1', T: 'melds2', L: 'melds3' }[seat], im)),
    close: pool.close,
  };
}
