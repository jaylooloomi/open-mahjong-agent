// @ts-check
/**
 * 沙盒的轉接層：畫布找位置、辨識用 src/assist（畫面辨識本來就在那裡），這裡只負責換成 TableState、把意圖換成要點哪裡。
 * 畫布會跟著視窗大小縮放，每次讀都把位置與縮放放在 state.site，locate() 用它換成截圖裡的座標。
 */
import { readFileSync } from 'node:fs';
import { locateCanvas } from '../../src/assist/locate.js';
import { EMPTY, HIDDEN, MARKS, PRESENT, Templates, recognize, sampleSlot } from '../../src/assist/recognize.js';
import { MISSING, litButton, meldOf, seen, windIndex } from '../../src/live/table-state.js';
import { CHOICE_GAP, CHOICE_Y, TITLE, choiceBoxes, drawnTile, handTile } from './layout.js';
import { defaults, rules } from './rules.js';

/** @typedef {import('../../src/vision/color.js').Image} Image */
/** @typedef {import('../../src/assist/recognize.js').ScreenState} ScreenState */
/** @typedef {import('../../src/live/table-state.js').TableState} TableState */
/** @typedef {import('../../src/live/table-state.js').Field} Field */
/** @typedef {import('../../src/live/table-state.js').Button} Button */
/** @typedef {import('../../src/live/table-state.js').ButtonAction} ButtonAction */
/** @typedef {import('../../src/live/table-state.js').Intent} Intent */
/** @typedef {import('../../src/live/table-state.js').Click} Click */
/** @typedef {import('../../src/live/table-state.js').SiteAdapter} SiteAdapter */
/** @typedef {{sx:number, sy:number, ox:number, oy:number}} Map2 畫布座標 × s + o = 截圖座標 */
/** @typedef {{x:number, y:number, tile:string}} Choice 選擇框的中心（畫布座標）、裡面是哪種牌（吃法不看） */

/** 按鈕上的字 → 動作（字後面加「-」是暗的） @type {Record<string, ButtonAction>} */
const NAMES = { 吃: 'chow', 碰: 'pong', 槓: 'kong', 聽: 'ready', 胡: 'win', 自摸: 'win', 補聽: 'ready', 補槓: 'kong' };
const DARK = '-', SEATS = [0, 1, 2, 3];
/** 連續這麼多張都看不到手牌：畫布多半找錯了，重找 */
const LOST = 12;
/**
 * 選擇框可能的排法：2～4 個、每框幾張牌（吃 3、槓 4），整排最寬的先比。
 * 窄的排法會剛好落在寬的裡面（兩個 4 張的框會被當成兩個 3 張的）；寬的左邊一定超出真的框，不會反過來認錯。
 */
const LAYOUTS = [3, 4].flatMap((tiles) => [2, 3, 4].map((n) => ({ tiles, boxes: choiceBoxes(n, tiles) }))).sort((a, b) => a.boxes[0].box.x - b.boxes[0].box.x);
/** 框裡的牌跟哪幾組樣板比 */
const FACES = ['hand', 'meld0', 'pop'];

const center = (/** @type {{x:number, y:number, w:number, h:number}} */ r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** 選吃法、選槓法的橘色框：框的位置要真的是橘色、框與框之間不是，裡面每張都要像牌 @param {Image} im @param {Map2} map @param {Templates} T @returns {{tiles:number, list:Choice[]}|null} */
function readChoices(im, map, T) {
  const orange = (/** @type {number} */ x) => {
    const px = Math.round(x * map.sx + map.ox), py = Math.round(CHOICE_Y * map.sy + map.oy), i = 4 * (py * im.width + px), [r, g, b] = im.data.subarray(i, i + 3);
    return r > 140 && g > 50 && g < 135 && b < 70 && r - g > 60;
  };
  for (const { tiles, boxes } of LAYOUTS) {
    if (!boxes.every((b) => b.rims.every(orange)) || boxes.some((b) => orange(b.box.x - CHOICE_GAP / 2) || orange(b.box.x + b.box.w + CHOICE_GAP / 2))) continue;
    const list = boxes.map((b) => {
      const labels = b.faces.map((slot) => {
        const vec = sampleSlot(im, slot, map), best = FACES.map((g) => T.classify(g, vec)).sort((p, q) => q.score - p.score)[0];
        return best.score >= PRESENT && best.label !== EMPTY ? best.label : null;
      });
      // 吃的那張會變暗：認不出來沒關係，其他幾張要像牌
      const known = labels.filter((l) => l != null), tile = known.sort((p, q) => labels.filter((l) => l === q).length - labels.filter((l) => l === p).length)[0];
      return known.length >= tiles - 1 ? { ...center(b.box), tile: /** @type {string} */ (tile) } : null;
    });
    if (list.every((c) => c != null)) return { tiles, list: /** @type {Choice[]} */ (list) };
  }
  return null;
}

/** 看不到牌桌：要讀的欄位都是讀不到（沒要求讀的不填） @param {readonly Field[]} want @returns {Partial<TableState>} */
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

/** 動作列 @param {ScreenState} s @param {{tiles:number, list:Choice[]}|null} choices @param {(p:{x:number, y:number}) => {x:number, y:number}} at @returns {{buttons:Button[], prompt:'claim'|'turn'|'none'}} */
export function barOf(s, choices, at) {
  // 結算面板蓋住整張牌桌：一張手牌都沒有，認到的鈕都不是真的
  if (!s.hand.length && !s.drawn) return { buttons: [], prompt: 'none' };
  const { marks } = s, cancel = marks.cancel !== EMPTY, others = s.pop != null && s.pop.position !== 0;
  /** @type {Button[]} */
  const out = [];
  if (choices) {
    // 選槓法：框裡是哪種牌，locate() 再挑；選吃法走 choices 欄位
    if (choices.tiles > 3) out.push({ action: 'kong', lit: true, ...at(choices.list[0]), score: 1 });
  } else {
    for (const [key, text] of Object.entries(marks)) {
      if (!/^(btn|hint|late)\./.test(key) || text === EMPTY) continue;
      const dark = text.endsWith(DARK), name = dark ? text.slice(0, -1) : text, action = NAMES[name];
      if (action) out.push({ action, lit: !dark, ...at(center(MARKS[key].rect)), score: 1, ...(action === 'ready' ? { pressed: false } : {}), ...(name === '自摸' ? { byText: true } : {}) });
    }
    // 搶槓的「胡」是發光的粉紅鈕，會認成暗的：別家的牌亮著大圖、又只有「取消」能按時，能做的只有胡
    if (cancel && others && !out.some((b) => b.lit)) { const win = out.find((b) => b.action === 'win'); if (win) win.lit = true; }
    // 按過「聽」、還沒選牌：五顆鈕都收起來，只剩「取消」
    if (cancel && !out.length && !others && s.drawn) out.push({ action: 'ready', lit: true, ...at(center(MARKS['btn.ready'].rect)), score: 1, pressed: true });
  }
  if (cancel) out.push({ action: 'pass', lit: true, ...at(center(MARKS.cancel.rect)), score: 1 });
  const lit = (/** @type {ButtonAction[]} */ ...names) => out.some((b) => b.lit && names.includes(b.action));
  const mine = s.drawn != null || lit('ready') || out.some((b) => b.byText || b.pressed);
  const prompt = !out.length ? 'none' : choices ? (choices.tiles === 3 || others ? 'claim' : 'turn') : lit('chow', 'pong') || (others && !mine) ? 'claim' : 'turn';
  return { buttons: out, prompt };
}

/**
 * @param {{templates?: Templates}} [o]
 * @returns {Promise<SiteAdapter>}
 */
export async function createAdapter({ templates } = {}) {
  const T = templates ?? Templates.fromJSON(JSON.parse(readFileSync(new URL('../../src/assist/templates.json', import.meta.url), 'utf8')));
  /** 畫布在截圖裡的位置：視窗大小變了、或一直看不到手牌才重找 @type {{key:string, map:Map2}|null} */
  let canvas = null;
  let lost = 0;
  /** 同一張截圖分幾次讀時不重做 @type {WeakMap<Image, {map:Map2, state:ScreenState, choices:ReturnType<typeof readChoices>}|null>} */
  const memo = new WeakMap();

  /** @param {Image} im */
  function look(im) {
    const got = memo.get(im);
    if (got !== undefined) return got;
    const key = `${im.width}x${im.height}`;
    if (canvas?.key !== key || lost >= LOST) {
      const c = locateCanvas(im);
      canvas = c && { key, map: { sx: c.sx, sy: c.sy, ox: c.x, oy: c.y } };
      lost = 0;
    }
    if (!canvas) { memo.set(im, null); return null; }
    const { map } = canvas, state = recognize(im, map, T);
    lost = state.hand.length || state.drawn ? 0 : lost + 1;
    const out = { map, state, choices: state.marks.cancel !== EMPTY ? readChoices(im, map, T) : null };
    memo.set(im, out);
    return out;
  }

  return {
    id: 'sandbox',
    window: { title: TITLE },
    rules, defaults,
    async read(im, want) {
      const got = look(im);
      if (!got) return { at: 0, screen: 'unknown', ...missing(want), ...(want.includes('buttons') ? { buttons: [], prompt: seen(/** @type {const} */ ('none')) } : {}) };
      const { map, state: s, choices } = got, at = (/** @type {{x:number, y:number}} */ p) => ({ x: Math.round(p.x * map.sx + map.ox), y: Math.round(p.y * map.sy + map.oy) });
      const { marks } = s, ask = new Set(want);
      /** @type {TableState} */
      const out = { at: 0, screen: 'table', site: { map, kongs: choices && choices.tiles > 3 ? choices.list : null } };
      const bar = barOf(s, choices, at);
      // 開局洗牌、發牌的動畫：牌牆經過牌河與副露的位置，會被當成一整排蓋著的牌。手牌發齊了才讀桌面上的牌
      // 被動作列、倒數、放大圈蓋住的牌河格子是 '?'（那裡不一定有牌）：最後面的不算，中間的留著給主控用記得的補
      const dealt = s.hand.length + 3 * s.melds[0].length >= 16;
      if (ask.has('buttons')) { out.buttons = bar.buttons; out.prompt = seen(bar.prompt); }
      if (ask.has('hand')) { out.hand = s.hand.length ? seen(s.hand, s.minScore) : MISSING; out.drawn = seen(s.drawn ?? ''); }
      for (const seat of SEATS) if (ask.has(/** @type {Field} */ (`melds${seat}`))) (out.melds ??= [])[seat] = dealt ? seen(s.melds[seat].map(meldOf)) : MISSING;
      if (ask.has('rivers')) {
        const ends = s.rivers.map((r) => r.findLastIndex((t) => t !== HIDDEN) + 1);
        out.rivers = s.rivers.map((r, p) => (dealt ? seen(r.slice(0, ends[p])) : MISSING));
        out.riverCut = s.rivers.map((r, p) => r.length - ends[p] + (s.riverCut?.[p] ?? 0));
      }
      if (ask.has('flowers')) out.flowers = s.flowers.map((f) => (dealt ? seen(f) : MISSING));
      if (ask.has('lastDiscard')) out.lastDiscard = s.pop ? seen({ seat: s.pop.position, tile: s.pop.label, floating: true }, s.pop.label === HIDDEN ? 0 : 1) : seen(/** @type {const} */ (false));
      if (ask.has('wall')) out.wall = seen(/^\d+$/.test(marks.counter) ? Number(marks.counter) : null);
      if (ask.has('roundWind')) out.roundWind = seen(windIndex(marks['round.wind']));
      // 沙盒的畫面沒有寫門風、底台、寄幣
      if (ask.has('seatWind')) out.seatWind = MISSING;
      if (ask.has('stakes')) out.stakes = MISSING;
      if (ask.has('coins')) out.coins = MISSING;
      // 莊家只會有一個：認到兩個就是認錯了
      if (ask.has('dealer')) { const at = SEATS.filter((p) => marks[`dealer${p}`] !== EMPTY); const text = marks[`streak${at[0]}`]; out.dealer = at.length === 1 ? seen({ seat: at[0], streak: text === HIDDEN ? null : Number(text) || 0 }) : MISSING; }
      // 你的聽牌圓章會被動作列蓋住：這時看不到，不是沒有
      if (ask.has('ready')) out.ready = SEATS.map((p) => (p === 0 && bar.prompt !== 'none' ? MISSING : seen(marks[`badge${p}`] !== EMPTY)));
      if (ask.has('choices')) out.choices = seen(choices?.tiles === 3 ? choices.list.map(at) : []);
      // 沙盒吃碰時手牌不會變亮變暗：拿哪張看放大圈就知道
      if (ask.has('litTiles')) out.litTiles = MISSING;
      return out;
    },
    locate,
    close() {},
  };
}

/** 意圖 → 點哪裡；這張畫面上找不到就回 null @param {Intent} intent @param {TableState} state @returns {Click[]|null} */
export function locate(intent, state) {
  const map = /** @type {Map2|undefined} */ (state.site?.map);
  if (!map || intent.type === 'wait' || intent.type === 'scroll') return null;
  /** @param {{x:number, y:number}} p @param {{w:number, h:number}} size @returns {Click[]} */
  const press = (p, { w, h }) => [{ x: Math.round(p.x), y: Math.round(p.y), box: { x: Math.round(p.x - w / 2), y: Math.round(p.y - h / 2), w: Math.round(w), h: Math.round(h) } }];
  const scaled = (/** @type {{x:number, y:number, w:number, h:number}} */ r) => press({ x: (r.x + r.w / 2) * map.sx + map.ox, y: (r.y + r.h / 2) * map.sy + map.oy }, { w: r.w * map.sx, h: r.h * map.sy });
  if (intent.type === 'discard') {
    const hand = state.hand?.value, drawn = state.drawn?.value;
    if (drawn && (intent.fromDrawn || drawn === intent.tile)) return scaled(drawnTile());
    const i = hand ? hand.lastIndexOf(intent.tile) : -1;
    return hand && i >= 0 ? scaled(handTile(hand.length, i)) : null;
  }
  const button = { w: MARKS['btn.win'].rect.w * map.sx, h: MARKS['btn.win'].rect.h * map.sy };
  if (intent.type === 'chow' && intent.choice.of > 1 && state.choices?.value?.length) {
    const spots = state.choices.value;
    return spots.length === intent.choice.of ? press(spots[intent.choice.index], button) : null;
  }
  const kong = intent.type === 'kong' || intent.type === 'concealedKong' || intent.type === 'addedKong', kongs = /** @type {Choice[]|null} */ (state.site?.kongs);
  if (kong && kongs) {
    const c = kongs.find((k) => k.tile === intent.tile);
    return c ? press({ x: c.x * map.sx + map.ox, y: c.y * map.sy + map.oy }, button) : null;
  }
  const b = litButton(state, kong ? 'kong' : intent.type);
  return b ? press(b, button) : null;
}
