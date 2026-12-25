// @ts-check
/**
 * 統一的桌面狀態：每個網站的轉接層都回這個格式，主控只認這個格式。
 * 座位一律 0 自己、1 下家、2 對家、3 上家；牌用 1m…9s、E S W N C F P，赤五 0m 0p 0s，花 f1…f8，認不出來 '?'，牌背 'back'。
 *
 * 「沒有」和「讀不到」要分開：沒有副露是 []，讀不到是 null。沒要求讀的欄位是 undefined。
 */
import { LABELS } from '../core/tiles.js';

/** @typedef {import('../vision/color.js').Image} Image */
/** 讀到的值；讀不到是 { value: null, score: 0 }，不可以猜一個值，也不可以拿舊值充數 @template T @typedef {{value: T|null, score: number}} Read */

/** @typedef {'chow'|'pong'|'kong'|'concealedKong'} MeldType  加槓跟明槓從畫面上分不出來，都是 kong */
/** called：拿別人的那張排第幾；from：跟誰拿的（看得出來的網站才給） @typedef {{type:MeldType, tiles:string[], called?:number, from?:number}} Meld */
/** result：一局打完的結算面板（按 close 繼續）；matchEnd：整場打完 @typedef {'lobby'|'pick'|'table'|'result'|'matchEnd'|'popup'|'unknown'} ScreenKind */
/** @typedef {'chow'|'pong'|'kong'|'ready'|'win'|'pass'|'again'|'back'|'bigger'|'close'|'pickTable'|'cancelAuto'|'buy'|'abort'} ButtonAction  abort：喊流局（九種九牌）；back：結算頁回去重新選桌；bigger：結算頁直接換到更大的桌；buy：要付錢的鈕，回報出來只是為了避開 */
/** @typedef {{base:number, perTai:number}} Stakes */
/** 要打多大：固定的底台，'max'＝打得起的最大桌，'min'＝最小的桌 @typedef {Stakes|'max'|'min'} StakesRule */
/**
 * @typedef {Object} Button
 * @property {ButtonAction} action
 * @property {boolean} lit                能不能按
 * @property {number} x
 * @property {number} y
 * @property {number} score               多確定（1 最確定）；低於 SURE 的只在聽牌後拿來參考
 * @property {boolean} [pressed]          按下去的狀態：報聽鈕按過變成「取消聽」；吃碰槓胡按過變暗（lit 是 false），在等別家決定
 * @property {boolean} [byText]           是靠字形認出來的（不是顏色）
 * @property {boolean} [byColor]          胡鈕：顏色是胡專用的（別顆鈕沒有這種顏色），不會是把槓看成胡
 * @property {Stakes} [stakes]            選桌：這一列是多少底台
 * @property {number|null} [rounds]       選桌：這一列打幾圈（1/4 圈是 0.25）；null 是讀不出來，沒寫是這個網站不分圈數
 * @property {string} [what]              給人看的說明
 * @property {{w:number, h:number}} [size]  付費鈕：以中心算，多大的範圍內都不能點
 */

/**
 * @typedef {Object} TableState
 * @property {number} at                            截圖時間（毫秒）
 * @property {ScreenKind} screen
 * @property {Read<string[]>} [hand]                不含剛摸的牌
 * @property {Read<string>} [drawn]                 剛摸的牌；沒有是 value ''
 * @property {(Read<Meld[]>|undefined)[]} [melds]   四家
 * @property {number[]} [riverCut]         四家牌河最後面有幾格被蓋住、看不出有沒有牌（rivers 裡沒算進去）
 * @property {(Read<string[]>|undefined)[]} [rivers]  四家
 * @property {(Read<string[]>|undefined)[]} [flowers] 四家；別家看不清是哪張記 '?'
 * @property {Read<{seat:number, tile:string, floating:boolean}|false>} [lastDiscard]  剛打出的那張；floating：還在放大圈裡。沒有是 false
 * @property {Read<number>} [wall]                  還能摸幾張
 * @property {Read<number>} [roundWind]             0 東～3 北
 * @property {Read<number>} [roundHand]             第幾局（0 是一局）
 * @property {Read<number>} [seatWind]
 * @property {Read<{seat:number, streak:number|null}>} [dealer]
 * @property {Read<boolean>[]} [ready]              四家是否報聽
 * @property {Read<Stakes>} [stakes]
 * @property {Read<number>} [coins]
 * @property {Button[]} [buttons]
 * @property {Read<'claim'|'turn'|'none'>} [prompt] 動作列：claim 等你要不要吃碰槓胡、turn 輪到你、none 沒有
 * @property {Read<{x:number, y:number}[]>} [choices] 多種吃法的選擇框，由左到右（順子由小到大）
 * @property {Read<boolean[]>} [litTiles]           16 格手牌哪幾格亮著（吃碰時能用的牌），靠右對齊
 * @property {Read<string[]>} [dora]                翻開的寶牌指示牌
 * @property {Read<number[]>} [points]              四家的點數
 * @property {Read<number>} [honba]                 本場
 * @property {Read<number>} [deposits]              場上的立直棒
 * @property {(number|null)[]} [riverSide]          四家牌河裡第幾張是橫放的（立直宣言牌）；沒有是 null
 * @property {Read<string[]>} [banned]              輪到自己時，手牌裡變暗、不能打的
 * @property {any} [site]                           轉接層自己要用的（例如整排手牌偏幾像素），主控不看
 */

/** @typedef {'hand'|'melds0'|'melds1'|'melds2'|'melds3'|'rivers'|'flowers'|'lastDiscard'|'wall'|'roundWind'|'seatWind'|'dealer'|'ready'|'stakes'|'coins'|'buttons'|'choices'|'litTiles'|'dora'|'points'|'honba'|'deposits'} Field  screen 一定會讀；hand 含 drawn、buttons 含 prompt */

/** @type {readonly Field[]} */
export const FIELDS = Object.freeze(['hand', 'melds0', 'melds1', 'melds2', 'melds3', 'rivers', 'flowers', 'lastDiscard', 'wall', 'roundWind', 'seatWind', 'dealer', 'ready', 'stakes', 'coins', 'buttons', 'choices', 'litTiles']);
/** 日麻才有的欄位 @type {readonly Field[]} */
export const RIICHI_FIELDS = Object.freeze(['dora', 'points', 'honba', 'deposits']);

/**
 * 主控的意圖：只說要做什麼，不說點哪裡。
 * @typedef {{type:'discard', tile:string, ready:boolean, fromDrawn:boolean}
 *  | {type:'chow', tiles:string[], claimed:string, choice:{index:number, of:number}}
 *  | {type:'pong'|'kong', tile:string}
 *  | {type:'concealedKong'|'addedKong', tile:string|null}
 *  | {type:'win'|'abort'|'ready'|'again'|'back'|'bigger'|'close'|'cancelAuto'}
 *  | {type:'pickTable', stakes?:Stakes}
 *  | {type:'scroll', down:boolean, fast?:boolean}
 *  | {type:'pass', reason?:string}
 *  | {type:'wait', reason:string, key?:string, broke?:boolean}} Intent  pickTable 在大廳沒有 stakes；scroll：選桌清單往下／往上捲一格（fast：一次多捲幾格）；key：從什麼時候開始等，記在 memory.waits；broke：寄幣不夠，沒有能進的桌
 */
/** 一次點擊：after 是跟前一下隔幾毫秒；wheel 是在這裡轉滾輪、不是點（負的往下）；box 是提示框 @typedef {{x:number, y:number, after?:number, wheel?:number, box?:{x:number, y:number, w:number, h:number}}} Click */

/**
 * 畫面反應要多久（毫秒）：poll 每隔多久截圖、retry 至少隔多久才再按一次、discard 打牌隔多久才再按一次（沒寫就跟 retry 一樣）、readyWait 等報聽鈕、choiceWait 等吃法選擇框、lobby 大廳類動作的間隔、fast 底多少以上的桌想牌時間比較短（各種等待乘上 pace）
 * @typedef {{poll:number, retry:number, discard?:number, readyWait:number, choiceWait:number, lobby:number, fast?:{base:number, pace:number}}} Timing
 */
/**
 * 網站轉接層：主控只透過它看畫面、找位置。
 * @typedef {Object} SiteAdapter
 * @property {string} id
 * @property {{title:string, width?:number, height?:number, canvas?:{top:number, bottom:number, gray:number}}} window  canvas：遊戲畫面應該在視窗的哪個高度，差一點會自己對準；沒寫大小：跟著視窗縮放的畫面，不調視窗
 * @property {{x:number, y:number, w:number, h:number}} [overlay]  浮層蓋住的範圍（沒寫就是整個視窗）
 * @property {string} [game]  哪一種麻將（live/games.js 登記的）；不寫就是台灣麻將
 * @property {Partial<Omit<import('../core/taiwan/rules.js').Rules, 'tai'>> & {tai?: Partial<import('../core/taiwan/rules.js').Rules['tai']>}} rules  交給 createRules()（見 site-rules.js）。底台、留牌、圈數、最後幾張不能吃碰、能不能槓上家的牌、吃碰後能不能槓、吃碰後不能打哪張、能不能報聽會影響合法動作；feePercent 只寫進紀錄；過水看畫面上亮哪些鈕就知道，台數電腦打法不看
 * @property {{autoClick:boolean, timing:Timing, stableFrames:{claim:number, turn:number}, minCoins:number, watch?:boolean, readyMin?:number, foldDraws?:number, low?:number, autoDrop?:boolean}} defaults  autoDrop：報聽之後網站會自己把摸到的打掉；watch：整張牌桌一次讀完、不費時的網站，每張截圖都讀全部並交給電腦記牌（誰吃了誰的牌、哪張是報聽時打的）；readyMin：聽的牌剩幾張以上才按聽；foldDraws：剩下能摸的次數 × 此值不夠摸到聽牌，就不吃碰、只打安全牌（沒寫就照電腦打法）；low：寄幣比這個少就不能玩，直接當作沒錢（沒寫就是 0 才算）
 * @property {(im:Image, want:readonly Field[]) => Promise<TableState>} read  只讀 want 指定的欄位；at 由主控填
 * @property {(intent:Intent, state:TableState) => Click[]|null} locate  找不到回 null，不可以回猜的位置
 * @property {() => Promise<void>|void} close
 */

/** 認得多準才算數：低於這個分數的按鈕只在報聽之後拿來參考 */
export const SURE = 0.8;

/** 讀不到 @type {Read<any>} */
export const MISSING = Object.freeze({ value: null, score: 0 });
/** null／undefined 當成讀不到 @template T @param {T|null|undefined} value @param {number} [score] @returns {Read<T>} */
export const seen = (value, score = 1) => (value == null ? MISSING : { value, score });
/** 不在牌桌、找不到畫面：牌桌才有的欄位都是讀不到（沒要求讀的不填） @param {readonly Field[]} want @returns {Partial<TableState>} */
export function missing(want) {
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

/** 某個動作的鈕（亮著、最確定的那顆） @param {{buttons?: Button[]}} state @param {ButtonAction} action @param {number} [min] 至少多確定 @returns {Button|null} */
export function litButton(state, action, min = 0) {
  /** @type {Button|null} */
  let best = null;
  for (const b of state.buttons ?? []) if (b.action === action && b.lit && b.score >= min && (!best || b.score > best.score)) best = b;
  return best;
}

/** @param {Stakes|null|undefined} a @param {Stakes|null|undefined} b */
export const sameStakes = (a, b) => a != null && b != null && a.base === b.base && a.perTai === b.perTai;
/** 選桌頁現在能進的桌（打不起的是暗的，不會在裡面） @param {{buttons?: Button[]}} state @returns {(Button & {stakes:Stakes})[]} */
export const tablesOf = (state) => /** @type {(Button & {stakes:Stakes})[]} */ ((state.buttons ?? []).filter((b) => b.action === 'pickTable' && b.lit && b.stakes != null));
/** 至少打幾圈的桌才進：1/4 圈（只打一手）的不打 */
export const MIN_ROUNDS = 1;
/** 照設定該進哪一桌；沒有回 null。不到一圈的、圈數讀不出來的都不進。輸贏多半看每台多少，一樣才比底 @param {(Button & {stakes:Stakes})[]} tables @param {StakesRule} rule */
export function tableFor(tables, rule) {
  const full = tables.filter((t) => t.rounds === undefined || (t.rounds ?? 0) >= MIN_ROUNDS);
  if (typeof rule !== 'string') return full.find((t) => sameStakes(t.stakes, rule)) ?? null;
  const sign = rule === 'max' ? 1 : -1;
  return full.reduce((/** @type {(Button & {stakes:Stakes})|null} */ best, t) => (best && sign * (best.stakes.perTai - t.stakes.perTai || best.stakes.base - t.stakes.base) >= 0 ? best : t), null);
}

/** 吃碰槓胡已經按下去、在等別家決定：這時再按、或按「不要」，都會把自己的取消掉 @param {{buttons?: Button[]}} state @param {ButtonAction} [action] 沒寫就是任何一顆 */
export const isHeld = (state, action) => (state.buttons ?? []).some((b) => !b.lit && b.pressed === true && b.action !== 'ready' && (action == null || b.action === action));

/** 赤五當成普通的五：記牌、比對牌種時用 @param {string} label */
export const plain = (label) => (label[0] === '0' ? `5${label[1]}` : label);
/** 是不是同一種牌（赤五跟五一樣） @param {string} a @param {string} b */
export const alike = (a, b) => plain(a) === plain(b);
/** 牌種 0～33；花、認不出的回 -1 @param {string|null|undefined} label */
export const kindOfLabel = (label) => { const k = label ? LABELS.indexOf(plain(label)) : -1; return k < 34 ? k : -1; };
/** 依牌種排好；同一種時赤五在前面 @param {string[]} tiles */
export const sorted = (tiles) => [...tiles].sort((a, b) => kindOfLabel(a) - kindOfLabel(b) || Number(b[0] === '0') - Number(a[0] === '0'));
/** 拿掉一張；沒有這張回 null @param {string[]} tiles @param {string} tile @returns {string[]|null} */
export function without(tiles, tile) {
  const i = tiles.indexOf(tile);
  return i < 0 ? null : [...tiles.slice(0, i), ...tiles.slice(i + 1)];
}
/** 拿掉一張：沒有一模一樣的，就拿同一種的（赤五、普通五） @param {string[]} tiles @param {string} tile @returns {string[]|null} */
export function takeOne(tiles, tile) {
  const other = tiles.find((t) => alike(t, tile));
  return without(tiles, tile) ?? (other == null ? null : without(tiles, other));
}
/** 每種牌幾張；有認不出的回 null @param {string[]} tiles @returns {number[]|null} */
export function countsOf(tiles) {
  const c = new Array(34).fill(0);
  for (const t of tiles) { const k = kindOfLabel(t); if (k < 0) return null; c[k]++; }
  return c;
}

/** 一組牌是哪一種 @param {string[]} tiles @returns {Meld} */
export function meldOf(tiles) {
  if (tiles.includes('back')) return { type: 'concealedKong', tiles };
  if (tiles.length === 4) return { type: 'kong', tiles };
  return { type: tiles[0] === tiles[1] ? 'pong' : 'chow', tiles };
}

/** 風：東南西北 → 0～3，讀不到 null @param {string|null|undefined} ch */
export const windIndex = (ch) => { const w = ch ? '東南西北'.indexOf(ch) : -1; return w < 0 ? null : w; };
/** 自己的門風 → 莊家在哪一家：東＝自己是莊、南＝上家… @param {number|null|undefined} seatWind */
export const dealerFromSeatWind = (seatWind) => (seatWind == null ? null : (4 - seatWind) % 4);
