// @ts-check
/** 神來也的轉接層：一張截圖 → TableState；意圖 → 要點哪裡。不記得上一張截圖，也不替主控做決定。 */
import { MISSING, dealerFromSeatWind, litButton, meldOf, seen, tableFor, tablesOf, windIndex } from '../../src/live/table-state.js';
import { FRAME, layout } from './layout.js';
import { openInline, openPool } from './pool.js';
import * as R from './readers/index.js';
import { defaults, rules } from './rules.js';

/** @typedef {import('../../src/vision/color.js').Image} Image */
/** @typedef {import('../../src/live/table-state.js').TableState} TableState */
/** @typedef {import('../../src/live/table-state.js').Field} Field */
/** @typedef {import('../../src/live/table-state.js').Button} Button */
/** @typedef {import('../../src/live/table-state.js').Intent} Intent */
/** @typedef {import('../../src/live/table-state.js').Click} Click */
/** @typedef {import('../../src/live/table-state.js').SiteAdapter} SiteAdapter */
/** @typedef {import('./readers/hand.js').HandRead} HandRead */
/** @typedef {import('./readers/buttons.js').Bar} Bar */

const { hand: H, bar: B } = layout, DRAWN = 16;
/** 手牌每格要多像才算認得出來（實測：真的牌 0.65 以上，認錯的 0.55 以下） */
const TILE = 0.6;
/** 手牌牌面上緣亮到這樣就是能用來吃碰的牌 */
const LIT = 200;
/** 不靠固定位置找到的槓鈕多可信（低於 SURE：只有報聽之後才參考） */
const LOOSE_SPOT = 0.6, LOOSE_BLOB = 0.5;
/** 選桌頁：不是的最高 0.44，是的 0.70 以上（上方活動橫幅會換，分數會低一點） */
const PICK = 0.57;
const TITLE = 0.3, LOBBY = 0.6, NOT_LOBBY = 0.5, HAND_ROW = 4;

/** 在牌桌上：三種認法有一種成立就算。只看到一排牌不夠：胡牌慶祝畫面也會攤開一副牌，所以還要讀得到下方的狀態列 @param {Image} im */
const onTable = (im) => R.titleScore(im) > TITLE || R.hasRedButtons(im) || (R.handRowTiles(im) >= HAND_ROW && R.lobbyScore(im) < NOT_LOBBY && (R.readStakes(im) ?? R.readCoins(im)) != null);

/** 不在牌桌：這是什麼畫面、有什麼可以按 @param {Image} im @returns {{screen: import('../../src/live/table-state.js').ScreenKind, buttons: () => Button[]}} */
function offTable(im) {
  // 寄幣不夠再打同一桌時只剩「返回」（神幣不足，將回到大廳）
  const again = R.findAgain(im), back = R.findBack(im);
  if (again || back) return { screen: 'matchEnd', buttons: () => {
    const bigger = again && R.findBigger(im, again);
    /** @type {Button[]} */
    const out = again ? [{ action: 'again', lit: true, ...again, what: '再玩一局' }] : [];
    if (back) out.push({ action: 'back', lit: true, ...back, what: '返回' });
    if (bigger) out.push({ action: 'bigger', lit: true, ...bigger, what: '玩大局' });
    return out;
  } };
  // 只有整頁像大廳還不夠：卡片會換位置，要真的看到「自選底台」四個字才有鈕
  const popup = R.findPopup(im), lobby = R.lobbyScore(im) > LOBBY, card = lobby && !popup?.close ? R.findPickCard(im) : null;
  // 兩顆鈕的字都認不出來、又看得到「自選底台」：是大廳（「單筆買一送一」泡泡兩邊的紅底很像兩顆鈕）。真的確認框後面的大廳是壓暗的，認不到那四個字
  if (popup && (popup.close || !card)) {
    const as = (/** @type {'close'|'buy'} */ action) => (/** @type {import('./readers/lobby.js').Spot} */ b) => ({ action, lit: true, score: 1, ...b });
    return { screen: 'popup', buttons: () => [...(popup.close ? [popup.close] : []).map(as('close')), ...popup.buys.map(as('buy'))] };
  }
  if (lobby) return { screen: 'lobby', buttons: () => (card ? [{ action: 'pickTable', lit: true, ...card, what: '自選底台' }] : []) };
  // 選桌清單有兩種認法：整頁的縮圖，或讀得到任何一列的底台（活動橫幅換了縮圖就不像）。能進的桌全部回報（打不起的是暗的，讀不到），要進哪一桌由主控決定
  const rows = R.stakesRows(im);
  if (rows.length || R.pickScore(im) > PICK) return { screen: 'pick', buttons: () => rows.map((row) => ({ action: 'pickTable', lit: true, ...row, what: `${row.stakes.base} 底 ${row.stakes.perTai} 台` })) };
  return { screen: 'unknown', buttons: () => [] };
}

/** 牌桌上的按鈕 @param {Image} im @param {string|null|undefined} drawn 剛摸的牌（知道的話）；有摸牌才找「自摸」兩個字 @returns {{buttons: Button[], prompt: 'claim'|'turn'|'none'}} */
function tableButtons(im, drawn) {
  // 吃法選擇框是橘色的，跟亮著的鈕同色，會被認成按鈕：框跳出來時只剩「取消」能按
  const cancel = R.findCancel(im), chosen = cancel && R.chosenBox(im), choosing = chosen != null || (cancel != null && R.choiceBoxes(im).length > 1), bar = choosing ? null : R.readBar(im, cancel), y = B.y;
  /** @type {Button[]} */
  const out = [];
  /** @type {'claim'|'turn'|'none'} */
  let prompt = 'none';
  if (bar) {
    // 能報聽、有「自摸」兩個字、手上有剛摸的牌：一定是輪到自己（這時按鈕可能用等別人出牌的排法）
    const tsumo = bar.lit.includes('win') && R.findTsumo(im) != null;
    prompt = bar.lit.includes('ready') || tsumo || R.hasDrawn(im) ? 'turn' : bar.layout;
    // 只有輪到自己那種排法看過「聽」按下去的樣子；別的排法不寫 pressed，報聽有沒有成功看自己頭上的標記
    for (const [name, x] of /** @type {[import('./readers/buttons.js').Action, number][]} */ (Object.entries(bar.x))) {
      // word：顏色認不出來、靠鈕上的字認到的
      const word = bar.words?.[name];
      out.push({ action: name, lit: bar.lit.includes(name), x, y: word?.y ?? y, score: word?.score ?? 1, ...(word || (name === 'win' && tsumo) ? { byText: true } : {}), ...(name === 'win' && bar.lit.includes(name) && R.isWinColor(im, x) ? { byColor: true } : {}), ...(name === 'ready' && !bar.late && bar.layout === 'turn' ? { pressed: word?.pressed ?? R.isReadyPressed(im) } : name !== 'ready' && bar.held.includes(name) ? { pressed: true } : {}) });
    }
  }
  if (choosing) prompt = 'claim';
  // 選過了、在等別家決定：是按下去的吃，再按「取消」會把自己的吃取消掉
  if (chosen != null) out.push({ action: 'chow', lit: false, x: chosen, y: layout.choices.clickY, score: 1, pressed: true });
  // 有一顆分不出能不能按（可能就是胡）：取消也不能算可以按，按了會把胡放掉
  const unsure = Object.values(bar?.words ?? {}).some((w) => !w.state);
  if (cancel && (bar || choosing)) out.push({ action: 'pass', ...cancel, ...(unsure ? { lit: false } : {}) });
  if (!choosing && !bar?.lit.includes('kong')) {
    // 兩種排法的位置會重疊：旁邊已經認出一顆亮著的鈕就不是槓
    const taken = (/** @type {number} */ x) => bar?.lit.some((a) => Math.abs(/** @type {number} */ (bar.x[a]) - x) < B.frame.w) ?? false;
    const k = B.names.indexOf('kong'), x = [B.xs.turn[k], B.xs.claim[k]].find((x) => R.litAt(im, x) && !taken(x)), found = x == null ? R.findLitBlob(im) : null, blob = found && !taken(found.x) ? found : null;
    if (x != null) out.push({ action: 'kong', lit: true, x, y, score: LOOSE_SPOT });
    else if (blob) out.push({ action: 'kong', lit: true, x: blob.x, y: blob.y, score: LOOSE_BLOB });
  }
  // 第二種認法：摸到牌時直接找「自摸」兩個字，不看按鈕顏色
  if (drawn && !bar?.lit.includes('win')) {
    const t = R.findTsumo(im);
    if (t) { out.push({ action: 'win', lit: true, x: t.x, y, score: t.score, byText: true }); if (!bar) prompt = 'turn'; }
  }
  const stop = R.findCancelAuto(im);
  if (stop) out.push({ action: 'cancelAuto', ...stop, what: '取消代打' });
  if (R.hasHint(im)) { const [x, cy] = layout.hint.click; out.push({ action: 'close', lit: true, x, y: cy, score: 1, what: '關掉胡牌提示' }); }
  return { buttons: out, prompt };
}

/** 不在牌桌上：牌桌才有的欄位都是讀不到（沒要求讀的不填） @param {readonly Field[]} want @returns {Partial<TableState>} */
function missing(want) {
  /** @type {Partial<TableState>} */
  const out = {};
  for (const f of want) {
    if (f === 'buttons') continue;
    if (f.startsWith('melds')) (out.melds ??= [])[Number(f.slice(-1))] = MISSING;
    else if (f === 'rivers' || f === 'flowers' || f === 'ready') out[f] = [MISSING, MISSING, MISSING, MISSING];
    else out[/** @type {'wall'} */ (f)] = MISSING;
    if (f === 'hand') out.drawn = MISSING;
  }
  return out;
}

/** 整排手牌 → 不含摸牌的手牌、摸牌；分數太低的記 '?' @param {HandRead} h */
function handOf({ hand, drawn, first, scores }) {
  const sure = (/** @type {string} */ label, /** @type {number} */ k) => (scores[k] >= TILE ? label : '?');
  const tiles = hand.map((t, i) => sure(t, first + i)), used = scores.slice(first < 0 ? DRAWN : first, DRAWN);
  return {
    // 一張都沒有：不是真的沒牌，是讀不到
    hand: tiles.length ? seen(tiles, Math.min(...used)) : MISSING,
    drawn: seen(drawn ? sure(drawn, DRAWN) : '', drawn ? scores[DRAWN] : 1),
  };
}

/**
 * @param {{cacheDir?: string|null, threads?: boolean, isTable?: (im:Image) => boolean}} [o] cacheDir：樣板快取放哪；threads：慢的欄位丟到背景執行緒（測試時不用）；
 *   isTable：怎麼算在牌桌上（測試用的裁切圖看不到上方場次時才換掉）
 * @returns {Promise<SiteAdapter>}
 */
export async function createAdapter({ cacheDir = null, threads = true, isTable = onTable } = {}) {
  const pool = threads ? await openPool({ cacheDir }) : openInline(cacheDir);
  /** 同一張截圖分兩次讀（先看按鈕、再讀手牌）時不重做 @type {WeakMap<Image, {table?:boolean, off?:ReturnType<typeof offTable>, hand?:Promise<HandRead>}>} */
  const memo = new WeakMap();
  const about = (/** @type {Image} */ im) => { let m = memo.get(im); if (!m) memo.set(im, (m = {})); return m; };
  /** 整排手牌偏幾像素：換牌桌才會變 @type {number|null} */
  let dx = null;
  /** 手牌那一帶的畫面沒變就用同一個結果（同樣的像素，讀出來一定一樣） @type {{key:string, read:Promise<HandRead>}|null} */
  let same = null;
  const handRead = (/** @type {Image} */ im) => {
    const m = about(im);
    if (!m.hand) {
      const key = R.stripKey(im);
      if (same?.key !== key) { const read = R.readHandWith(pool.compare, im); same = { key, read }; read.catch(() => { same = null; }); }
      m.hand = same?.read;
    }
    return /** @type {Promise<HandRead>} */ (m.hand);
  };

  /** 每個欄位怎麼讀：把讀到的填進 out @type {Record<Exclude<Field, 'buttons'>, (im:Image, out:TableState) => void|Promise<void>>} */
  const readers = {
    async hand(im, out) { const h = await handRead(im); if (h.hand.length) dx = h.dx; Object.assign(out, handOf(h)); out.site = { dx: h.dx }; },
    ...Object.fromEntries([0, 1, 2, 3].map((seat) => [`melds${seat}`, async (/** @type {Image} */ im, /** @type {TableState} */ out) => {
      const groups = /** @type {{tiles:string[]}[]|null} */ (await pool.field(/** @type {'melds0'} */ (`melds${seat}`), im));
      (out.melds ??= [])[seat] = seen(groups?.map((g) => meldOf(g.tiles)));
    }])),
    async rivers(im, out) {
      const rivers = /** @type {{tiles:string[], cut:number}[]} */ (await pool.field('rivers', im));
      // 第一格就被蓋住（按鈕列、放大圈、結算面板）：有沒有牌都不知道
      out.rivers = rivers.map((r) => (r.cut && !r.tiles.length ? MISSING : seen(r.tiles)));
      out.riverCut = rivers.map((r) => r.cut);
    },
    flowers(im, out) {
      // 剩餘張數讀得到（上方沒有浮層）時才數別家的花
      const others = R.readWall(im) != null ? R.countOppFlowers(im) : null;
      out.flowers = [seen(R.readOwnFlowers(im)), ...[0, 1, 2].map((i) => { const n = others?.[i]; return n == null ? MISSING : seen(/** @type {string[]} */ (Array(n).fill('?'))); })];
    },
    async lastDiscard(im, out) {
      const pop = await pool.field('pop', im), circle = pop ? seen({ seat: pop.seat, tile: pop.tile, floating: true }, pop.score) : seen(/** @type {const} */ (false));
      // 圈收起來了但牌還在上家前面：能吃的一定是上家打的
      if ((pop && pop.seat !== 0 && pop.tile !== '?') || !R.readBar(im)?.lit.includes('chow')) { out.lastDiscard = circle; return; }
      const spot = await pool.field('popSpot', im);
      out.lastDiscard = seen({ seat: layout.pop.loose.seat, tile: spot.tile, floating: false }, spot.score);
    },
    wall(im, out) { out.wall = seen(R.readWall(im)); },
    roundWind(im, out) { const w = R.readRoundWind(im); out.roundWind = seen(windIndex(w?.wind), w?.score); },
    seatWind(im, out) { const w = R.readSeatWind(im); out.seatWind = seen(windIndex(w?.wind), w?.score); },
    dealer(im, out) {
      // 以紅色莊家方塊為準；方塊被蓋住才用門風推（這時不知道連幾）
      const d = R.readDealer(im);
      if (d?.seat != null) { out.dealer = seen({ seat: d.seat, streak: d.streak }); return; }
      const seat = dealerFromSeatWind(windIndex(R.readSeatWind(im)?.wind));
      out.dealer = seat == null ? MISSING : seen({ seat, streak: null }, 0.5);
    },
    ready(im, out) { const s = R.badgeScores(im); out.ready = R.readyFrom(im, s).map((on, i) => seen(on, Math.abs(s[i]))); },
    stakes(im, out) { out.stakes = seen(R.readStakes(im)); },
    coins(im, out) { out.coins = seen(R.readCoins(im)); },
    choices(im, out) { out.choices = seen(R.choiceBoxes(im).map((x) => ({ x, y: layout.choices.clickY }))); },
    // 吃碰時要搶時間：不為了這個重讀手牌
    async litTiles(im, out) { out.litTiles = seen(R.edgeLights(im, dx ?? (await handRead(im)).dx).slice(0, DRAWN).map((v) => v > LIT)); },
  };

  return {
    id: 'godcome',
    window: { title: '神來也麻將', ...FRAME },
    overlay: layout.overlay,
    rules, defaults,
    async read(im, want) {
      const m = about(im);
      m.table ??= isTable(im);
      if (!m.table) {
        m.off ??= offTable(im);
        /** @type {TableState} */
        const out = { at: 0, screen: m.off.screen, ...missing(want) };
        if (want.includes('buttons')) { out.buttons = m.off.buttons(); out.prompt = seen(/** @type {const} */ ('none')); }
        if (want.includes('stakes')) readers.stakes(im, out);
        if (want.includes('coins')) out.coins = seen(R.readCoinsAway(im));
        return out;
      }
      /** @type {TableState} */
      const out = { at: 0, screen: 'table' };
      await Promise.all(want.map((f) => (f === 'buttons' ? undefined : readers[f](im, out))));
      if (want.includes('buttons')) { const b = tableButtons(im, out.drawn?.value); out.buttons = b.buttons; out.prompt = seen(b.prompt); }
      return out;
    },
    locate,
    close: () => pool.close(),
  };
}

/** @param {{action:string, x:number, y:number}|null} b @returns {Click[]|null} */
const press = (b) => (b ? [{ x: b.x, y: b.y, box: { x: b.x - B.frame.w / 2, y: b.y - B.frame.h / 2, ...B.frame } }] : null);

/**
 * 意圖 → 點哪裡；這張畫面上找不到就回 null。
 * @param {Intent} intent @param {TableState} state 手牌以 state.hand、state.drawn 為準（主控補過的也可以） @returns {Click[]|null}
 */
export function locate(intent, state) {
  if (intent.type === 'discard') {
    const hand = state.hand?.value, drawn = state.drawn?.value, i = hand ? hand.indexOf(intent.tile) : -1;
    const slot = drawn && (intent.fromDrawn || drawn === intent.tile) ? DRAWN : hand && i >= 0 ? DRAWN - hand.length + i : -1;
    if (slot < 0) return null;
    // 手牌靠右排；換牌桌時整排會左右偏幾像素（摸牌那格不會）
    const x = H.slots[slot] + (slot < DRAWN ? state.site?.dx ?? 0 : 0) + H.click.dx, box = { x: x + H.frame.dx - H.click.dx, y: H.frame.y, w: H.frame.w, h: H.frame.h };
    // 手牌裡的牌點一下只會選起來，再點一下才打出（剛摸的那張本來就選起來了，多點一下沒關係）
    return [{ x, y: H.click.y, box }, { x, y: H.click.liftedY, after: H.click.after }];
  }
  if (intent.type === 'chow' && intent.choice.of > 1 && state.choices?.value?.length) {
    const spots = state.choices.value;
    return spots.length === intent.choice.of ? press({ action: 'chow', ...spots[intent.choice.index] }) : null;
  }
  if (intent.type === 'wait') return null;
  if (intent.type === 'scroll') { const [x, y] = layout.lobby.wheel; return state.screen === 'pick' ? [{ x, y, wheel: intent.down ? -1 : 1 }] : null; }
  // 選桌頁一定要說是哪一桌：不能隨便進一列
  if (intent.type === 'pickTable' && state.screen === 'pick') return press(tableFor(tablesOf(state), intent.stakes ?? { base: 0, perTai: 0 }));
  const action = intent.type === 'concealedKong' || intent.type === 'addedKong' ? 'kong' : intent.type;
  return press(litButton(state, action));
}
