// 確認沒有接錯：實際打幾場，在 AlphaJong 每次決定的時候
//   1. 用共用的 TableView（另外一套、已經和引擎核對過的場面）擺出它的除錯字串，和它自己印出來的比
//   2. 比對除錯字串沒有的東西：點數、每家張數、吃碰的來源、手切摸切
//   3. 立直的人之後不會再換牌，所以他立直以後大家打的牌，AlphaJong 都應該記成「從那之後手牌沒變過」（安全）
//   4. 把那個字串交給它自己的測試環境（test/test_api.js），看切的牌、要不要吃碰一不一樣。
//      測試環境只吃除錯字串，少了點數、切牌先後等資訊，所以另外比兩次：補上場況、再補上切牌先後的紀錄
//   node scripts/riichi-lab/bench/adapters/alphajong/compare.js 種子 [場數] [印幾個局面] [只比場面：state]
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createBot } from '../../../../../src/ai/riichi/bots.js';
import { EXT } from '../../entrants.js';
import { Feed, paiOf, possibleActions, toAction } from '../../mjai.js';
import { playMatch } from '../../play.js';
import { TableView } from '../../table-view.js';
import { askTestHarness, load } from './script.js';
import { OPS, Table, answer, nameOf } from './table.js';

const ORDER = 'mpsz', sort = (names) => names.slice().sort((a, b) => ORDER.indexOf(a[1]) - ORDER.indexOf(b[1]) || Number(a[0] === '0' ? 5 : a[0]) - Number(b[0] === '0' ? 5 : b[0]) || (a < b ? -1 : 1));
/** ['1m','2m','3p'] → '12m3p' */
const pack = (names) => names.map((n, i) => (names[i + 1]?.[1] === n[1] ? n[0] : n)).join('');
const unpack = (text) => { const out = [], wait = []; for (const c of text) if ('mpsz'.includes(c)) out.push(...wait.splice(0).map((n) => n + c)); else wait.push(c); return out; };

/** TableView 的場面 → 除錯字串 */
export function describe(view) {
  const o = view.obs(), local = [0, 1, 2, 3].map((i) => o.seats[(view.id + i) % 4]), name = (id) => nameOf(paiOf(id)), me = local[0];
  return [o.dora.map(name), [...sort(me.hand.map(name)), ...(me.drawn === null ? [] : [name(me.drawn)])], ...local.map((s) => s.melds.flatMap((m) => m.tiles.map(name))), ...local.map((s) => s.discards.filter((d) => !d.claimed).map((d) => name(d.tile)))]
    .map(pack).concat([local.map((s) => Number(s.ready.declared || view.players[s.seat].reaching)).join(), me.wind + 1, o.match.roundWind + 1, o.wall.drawable]).join('|');
}
/** 副露裡的牌順序不同沒有關係，其他都要一樣 */
const loose = (text) => text.split('|').map((x, i) => (i >= 2 && i <= 5 ? pack(sort(unpack(x))) : x)).join('|');

const rivers = (p) => [...p.container_qipai.pais, ...(p.container_qipai.last_pai ? [p.container_qipai.last_pai] : [])].map((h) => h.val);

/** 除錯字串沒有的資訊 */
const extra = (table) => table.desk.players.map((p) => [p.seat, p.score, p.hand.length, p.container_ming.mings.map((m) => m.from.slice(-1)[0]).join()]);
const extraOf = (view) => [0, 1, 2, 3].map((i) => view.players[(view.id + i) % 4]).map((p) => [p.seat, view.scores[p.seat], p.count, p.melds.map((m) => (m.kong === 'exposed' || !m.kong ? m.fromSeat : p.seat)).join()]);

/** 讓 AlphaJong 打一場，每次決定都交給 check(紀錄) @param {any} o */
export async function drive({ dir, seed, seat = 0, foe = 'basic', check }) {
  // 牌局引擎是同步的、它是 async 的：先只跑到需要它決定的地方，用已經知道的答案重放
  const known = []; let table, script = null, view, text = null, turn = 0;
  for (;;) {
    let ask = null; let n = 0; const feed = new Feed(seat), all = [];
    const mine = { decide(obs, req, match) {
      const fresh = feed.take(match), can = possibleActions(match.hand, req); all.push(fresh);
      if (n < known.length) { const a = known[n++]; if (a.ready) feed.markReach(); return a.of(match.hand, req); }
      ask = { fresh, can, req, hand: match.hand };
      throw STOP;
    } };
    try { playMatch({ agents: [0, 1, 2, 3].map((s) => (s === seat ? mine : createBot(foe))), seed }); return; } catch (e) { if (e !== STOP) throw e; }
    if (!table) { view = new TableView(); }
    for (const e of ask.fresh) { if (e.type === 'start_game') { table = new Table(e.id, (a) => { table.got = a; }); script = null; } else { table.on(e); if (e.type === 'dahai') { const t = table.at(e.actor).container_qipai.last_pai.val; t.turn = turn++; if (view.players[e.actor].reaching) table.reachAt[e.actor] = t.turn; } else if (e.type === 'start_kyoku') table.reachAt = [NaN, NaN, NaN, NaN]; } view.on(e); }
    const me = view.players[seat], quiet = me.ready.declared && ask.can.length === 1;
    let reply;
    if (quiet) reply = ask.can.slice();
    else {
      table.offer(ask.can); table.got = null; script ??= load(dir, table, (t) => { const m = /^Debug String: (.*)$/.exec(t); if (m) text = m[1]; });
      const ops = table.desk.oplist, want = describe(view), before = script.state().strategy;
      await script.run(); table.withdraw();
      reply = table.got ? answer(table.got, ask.can) : [ask.can.find((a) => a.type === 'none') ?? ask.can.filter((a) => a.type === 'dahai').pop()];
      await check({ got: loose(text), want: loose(want), text, extra: extra(table), extraOf: extraOf(view), reply, can: ask.can, ops, table, view, before, state: script.state() });
    }
    if (reply[0].type === 'reach') { table.on({ type: 'reach', actor: seat }); view.on({ type: 'reach', actor: seat }); }
    const last = reply[reply.length - 1], ready = reply.length === 2;
    known.push({ ready, of: (hand, req) => toAction(hand, req, last, ready) });
  }
}
const STOP = Symbol('stop');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , seed = 'compare', matches = '1', show = '8', only] = process.argv, dir = join(EXT, 'alphajong');
  const n = { 決定: 0, 場面不同: 0, 切牌: 0, 吃碰機會: 0, 有吃碰: 0, 原樣相同: 0, 補上場況相同: 0, 再補上先後相同: 0, 立直後的安全牌: 0, 安全牌記錯: 0 }, shown = [];
  for (let i = 0; i < Number(matches); i++) await drive({ dir, seed: `${seed}/${i}`, seat: i % 4, async check(c) {
    n.決定++;
    if (c.got !== c.want || JSON.stringify(c.extra) !== JSON.stringify(c.extraOf)) { n.場面不同++; if (n.場面不同 < 4) console.log('場面不同', c.got, c.want, JSON.stringify(c.extra), JSON.stringify(c.extraOf)); }
    for (const [p, player] of c.table.desk.players.entries()) if (p && c.table.reachAt[player.seat] >= 0) for (const q of c.table.desk.players) for (const t of rivers(q)) if (t.turn > c.table.reachAt[player.seat]) { n.立直後的安全牌++; if (t.numberOfPlayerHandChanges?.[p] !== 0) n.安全牌記錯++; }
    const claim = c.can.some((a) => a.type === 'chi' || a.type === 'pon') && !c.can.some((a) => a.type === 'hora' || a.type === 'daiminkan');
    if (only === 'state' || (!claim && c.reply[0].type !== 'dahai')) return;
    if (claim) n.吃碰機會++; else n.切牌++;
    // 測試環境寫死的東西（點數 25,000、東風戰東三局、房間 4、別家的自風、吃碰來源），第二次換成這一局真正的值
    const { desk } = c.table, score = JSON.stringify(desk.players.map((p) => p.score)), from = JSON.stringify(desk.players.map((p) => p.container_ming.mings.flatMap((m) => m.from.map((s) => (s - c.view.id + 4) % 4))));
    const over = `getPlayerScore = (p) => ${score}[p]; isEastRound = () => false; getRound = () => ${desk.index_ju + 1}; getRoundWind = () => ${desk.index_change + 1}; getCurrentRoom = () => 0; getSeatWind = (p) => ((4 + p - ${(desk.index_ju - c.view.id + 4) % 4}) % 4) + 1; getCurrentPlayer = () => ${(desk.index_player - c.view.id + 4) % 4}; const readOld = readDebugString; readDebugString = (t) => { readOld(t); ${from}.forEach((l, p) => { l.forEach((s, i) => { calls[p][i].from = s; }); testPlayerHand[p] = ${JSON.stringify(desk.players.map((p) => p.hand.length))}[p]; }); isClosed = calls[0].every((t) => t.from === 0); };`;
    const name = (t) => (claim ? JSON.stringify(t) : `${t.dora ? 0 : t.index}${'pmsz'[t.type]}`), [r] = c.reply;
    const call = claim ? { tile: nameOf(c.can[0].pai), ops: c.ops } : null, mine = !claim ? nameOf(r.pai) : r.type === 'none' ? 'null' : JSON.stringify([r.type === 'chi' ? OPS.eat : OPS.peng, r.type === 'chi' ? c.can.filter((a) => a.type === 'chi').indexOf(r) : 0]);
    const track = { strategy: c.before, riichiTiles: c.state.riichiTiles, pushing: c.state.playerDiscardSafetyList, changes: desk.players.map((p) => rivers(p).map((t) => t.numberOfPlayerHandChanges)) };
    const [plain, full, exact] = (await Promise.all([askTestHarness(dir, c.text, { call }), askTestHarness(dir, c.text, { over, call }), askTestHarness(dir, c.text, { over, track, call })])).map(name);
    if (claim && mine !== 'null') n.有吃碰++;
    if (plain === mine) n.原樣相同++;
    if (full === mine) n.補上場況相同++;
    if (exact === mine) n.再補上先後相同++;
    if (shown.length < Number(show) && (claim ? mine !== 'null' : n.切牌 % 9 === 5)) shown.push({ 局面: c.text, 轉接: mine, 測試環境: plain, 補上場況: full, 再補上先後: exact, 策略: c.state.strategy });
    else if (exact !== mine) console.log('不同', c.text, mine, plain, full, exact, c.state.strategy);
  } });
  for (const s of shown) console.log(JSON.stringify(s));
  console.log(JSON.stringify({ seed, matches: Number(matches), 檔案: fileURLToPath(import.meta.url).split('/').pop(), ...n }));
}
