// @ts-check
/**
 * 劇本重播：畫面是時間的純函式。frameAt(t) 回傳劇本（影片）第 t 秒的牌局與介面狀態，
 * 可以任意跳轉、暫停、逐格截圖比對。
 *
 * 牌局部分：引擎照劇本走（core/taiwan/script.js），每一批動作後記下觀察狀態（以你的座位觀看）。
 * 介面部分由劇本的時間算出：
 *   - 出牌倒數：每一回合從摸牌（或吃碰槓）那一刻起算，四家都有；你有提示列時改成正中的鬧鐘
 *   - 出牌放大圈：從出牌處飛到出牌那家旁邊、停一下、再飛回牌河；輪到你決定要不要吃碰時一直留著
 *   - 你出牌：先把那張牌從手牌拖出來（手牌留空位），放開才打出，手牌再合攏、摸到的牌插進去
 *   - 你的提示列：用 HumanController 算按鈕（跟真的打牌同一套），從右邊滑進來，打牌、放棄或取消後往右滑出
 *   - 吃碰槓聽的金字、自摸動畫、結算面板、全開看牌：依時間分段
 */
import { HandEngine } from '../core/taiwan/engine.js';
import { Match } from '../core/taiwan/match.js';
import { opponentsOf } from '../core/opponents.js';
import { createRules } from '../core/taiwan/rules.js';
import { ScriptCursor, cancelTimes, passTimes, scriptMatchOptions, scriptSteps, snapToFrame } from '../core/taiwan/script.js';
import { kindFromLabel, kindOf } from '../core/tiles.js';
import { wallStacks } from '../core/taiwan/wall.js';
import { HumanController, idleHumanUi } from './human.js';

/** @typedef {import('../core/contracts.js').Frame} Frame */
/** @typedef {import('../core/contracts.js').Observation} Observation */
/** @typedef {import('../core/contracts.js').GameEvent} GameEvent */
/** @typedef {import('../core/contracts.js').UiState} UiState */
/** @typedef {import('../core/taiwan/script.js').HandScript} HandScript */

/** 影片量到的節奏（秒） */
export const REPLAY_TIMING = Object.freeze({
  turnSeconds: 5,        // 四家出牌倒數
  /**
   * 倒數的第一秒比較長：影片多數在倒數出現後第 62 格才從 5 變 4（26 個回合逐格量，60–64 格都有，62 格最多），
   * 之後大約每 59.7 格翻一次；跟這個不一樣的回合，劇本 clocks 寫影片量到的第一次翻頁時間。
   */
  firstTick: 61.5 / 59.711,
  /**
   * 出牌放大圈（26 次出牌逐格量，每次都一樣）：倒數消失那一格出現在出牌處（縮成 0.6）停一格，
   * 再 0.1 秒直線飛到放大圈位置、放大到全尺寸；打出後第 20 格（0.335 秒）是最後一格全尺寸，
   * 之後 6 格（0.1 秒）飛回牌河並縮小，第 7 格（0.117 秒）放大圈消失、牌落進牌河、指標出現
   * （影片有六次早一兩格起飛，劇本那一步用 out 寫實際時間）。
   * 輪到你決定吃碰時一直停著；你放棄之後等下一家摸牌才飛回牌河（影片 96.44 放棄、96.62 摸牌、96.64 起飛）。
   */
  popAppear: 0.017,
  popFlyIn: 0.1,
  popHold: 0.335,
  // 影片飛回牌河剛好 6 格：你打南 60.06 逐格走了 0.18/0.335/0.49/0.66/0.82/1.0（第 3612 格到定位、下一格落進牌河）；
  // 左家二萬 35.0 第 3 格走了 48%（寬 52.5、中心 x 331.6）
  popFlyOut: 0.1,
  popLand: 0.117,
  /**
   * 你出牌是把牌從手牌拖出來放開（六次逐格量）：拿起後牌停在原位上方 0.05 秒，再 0.1 秒移到放開的地方；
   * 手牌留下空位，兩邊 0.1 秒內往外讓開。放開後手牌合攏、摸到的那張（另放在右邊）在手牌底下往左滑到它的位置，
   * 兩件事都是打出後第 1 格起動、第 7 格到位，中間等速（第一局 29.169、81.402，第二局 130.395、138.450
   * 逐格量每張牌頂的左緣：第 2 格起看得出移動，例如讓位的那排 +15/+27/+39/+51/+63/+75；
   * 不管插到多遠都是這麼久，中途被上面的牌蓋住，只從讓開的空隙看得到）。
   */
  dragHold: 0.05,
  dragMove: 0.1,
  gapSpread: 0.1,
  /**
   * 按住要打的牌：牌河裡一樣的牌染成淺青色，比牌被拿起早 2 格出現、打出那一格消失
   * （第二局逐格量牌面顏色：拿白板 138.132 → 第 8246–8266 格、拿西風 148.716 → 第 8878–8920 格、拿八萬 179.615）。
   */
  sameKindLead: 2 / 59.711,
  closeFrom: 1 / 59.711,
  closeTo: 7 / 59.711,
  insertFrom: 1 / 59.711,
  insertTo: 7 / 59.711,
  /**
   * 別家手切（從牌架中間打出）：打出那一格那張就不見、留下空格；之後空格到剛摸那張之間的牌往空格挪一格、
   * 剛摸的那張滑進牌架，照直線走（影片第一局對家 40.719 手切發財，第 2431 格起：第 24.5 格起動、第 37.5 格到位）。
   * 摸切時剛摸的那張直接飛出，牌架不動。
   */
  rackCloseFrom: 24.5 / 59.711,
  rackCloseTo: 37.5 / 59.711,
  /**
   * 你碰（吃、明槓、暗槓）：喊的那一格副露就出現在最後的位置、拿去碰的那兩張不見、放大圈收掉、手牌不再變暗；
   * 剩下的手牌（連要另放的那張）停一格，之後逐格滑到新的位置，第 7 格到位。這是喊之後第 0、1、2…格走了幾成：
   * 原動畫約 30 fps，每兩格走一大步（第 3、5、7 格在 1/3、2/3、1），中間那一格只多走一點。
   * 逐格追一張牌的位置：第三局碰 226.993 是 0.11、0.33、0.44、0.67、0.78、1，第四局吃 350.991 是 0.11、0.34、0.45、0.66、0.77、1；
   * 第二局碰 120.296 是 0.09、0.34、0.43、0.67、0.77、0.99（差不到 0.02）。走得不一樣的寫在劇本那一步的 slidePath：
   * 第一局碰 44.78 中間那一格少走（0.04、0.33、0.37、0.67、0.71、1），第四局暗槓 387.282 第 6 格先到 0.86、第 13 格才到位。
   */
  claimSlide: Object.freeze([0, 0, 0.11, 0.33, 0.45, 0.67, 0.77, 1]),
  /** 你吃碰之後的提示列：喊之後 0.024 秒起滑（「取消」鈕第 2 格右移 80–100 px：第二局 120.296、第三局 226.993） */
  claimBandOutDelay: 0.024,
  /** 你吃碰（之後沒有新的提示列）：正中的鬧鐘 0.03 秒後起 0.19 秒淡掉（第三局 226.993 之後第 2–13 格逐格量鐘面的紅） */
  claimTimerFadeFrom: 0.03,
  /**
   * 提示列從右邊滑進來：出現的那一格就已經露出左邊 252 px（位移 898 px），停一格，之後每格約 149 px 等速滑到定位；
   * 吃碰的第 7.03 格到位，摸牌後的（聽、自摸）慢一點，第 7.13 格到位（影片逐格量提示列的水平位移：
   * 第一局 43.509、58.62、95.119、96.62，第二局 118.940，第三局 225.587、260.371、264.340、268.845；
   * 第三局兩次摸牌後的聽，影片是每兩格一大一小步，第 7 格都還差 20 px）。
   * 第四局不一樣：吃與摸牌後的提示列逐格量八次，第 6 格還差 146–173 px、第 7 格都到位（劇本 bandIn: 7），
   * 383.748 那次一大一小地走、第 6 格就到位（那一次的 prompts 寫 bandIn: 6）。
   * 打牌後 0.03 秒起 0.12 秒往右滑出（影片 45.88–45.99）。
   * 放棄吃碰是當格就滑（影片 96.44 放棄：第 5759.2 格起每格約 150 px），中間的鬧鐘不是馬上消失，
   * 而是 0.012 秒後起 0.19 秒內淡掉、留在桌面正中（第 5760–5768 格逐格量顏色）。
   */
  bandInFrom: 898 / 1150,
  bandInHold: 1 / 59.711,
  bandIn: 7.03 / 59.711,
  bandInTurn: 7.13 / 59.711,
  bandOutDelay: 0.03,
  bandOut: 0.12,
  passTimerFadeFrom: 0.012,
  passTimerFade: 0.19,
  /**
   * 你的倒數走完（歸零）還沒出手：正中的鬧鐘換成 0，0.022 秒後起 0.19 秒淡掉，提示列留著
   * （影片第四局三次：第 20380、20933、23095 格歸零，之後 1–2 格起淡、第 12–13 格消失）。
   * 別家的圓盤也一樣（影片前五局五次：第一局第 3059 格、第五局第 28396、28720、29098、29576 格前後歸零，
   * 逐格量圓盤的不透明度：歸零後第 1、6、11 格約 0.93、0.53、0.09，第 12 格消失；那家先出手的話當格收掉）。
   */
  zeroFadeFrom: 0.022,
  zeroFade: 0.19,
  /**
   * 劇本 prompts 寫 alarmFade 的提示（每局第一手、吃碰、第四局 369.027 摸西風、第六局 568.103 摸八條）：
   * 正中的鬧鐘不是當格出現，而是等速淡入：提示出現後第 1.13 格起、第 12.9 格全亮（第 13 格那一格已經全亮）（[提示出現後第幾格, 不透明度]）。
   * 逐格量整個鬧鐘（變化大的每個像素 (f−A)/(B−A) 取中位數，跟整塊最小平方一樣）：第一局 95.119、第二局 118.940、
   * 第四局 325.886、347.557、369.027、第五局 411.03、第六局 525.163、550.351、568.103 都是第 2–12 格
   * 約 0.07、0.16、0.22、0.30、0.39、0.48、0.57、0.65、0.74、0.82、0.90，第 13 格全亮（以前只量鐘面的紅，前段多了約 0.1）。
   */
  alarmFadeIn: Object.freeze([[1.13, 0], [12.9, 1]].map(([k, v]) => Object.freeze([k / 59.711, v]))),
  /**
   * 你的倒數走完（鬧鐘淡掉）之後才吃、槓：新回合的鬧鐘不是當格出現，而是喊之後晚 2 格照 claimAlarmFadeIn 淡入
   * （影片第四局吃一筒第 20958 格、暗槓第 23125 格，逐格量鬧鐘頂端的鈴：喊之後第 4、5、6、11、12、14 格 0.11、0.30、0.36、0.75、0.82、0.97；
   * 那時桌面同時變亮，整個鬧鐘量不準，所以照鈴量的另用一條）。
   * 暗槓晚補到牌的，鬧鐘從槓的那一格就開始淡入（還是 3），倒數照樣從補到牌那一格算。
   * 倒數還沒走完就喊（第二局 120.296、第三局 226.993 碰）是當格整個出現。
   */
  claimAlarmDelay: 2 / 59.711,
  claimAlarmFadeIn: Object.freeze([[1.5, 0], [2, 0.12], [3, 0.23], [5, 0.37], [6, 0.48], [8, 0.68], [10, 0.84], [12, 0.96], [12.5, 1]]
    .map(([k, v]) => Object.freeze([k / 59.711, v]))),
  /**
   * 別家圓盤的黃箭頭每秒往內收再推出去（逐格量箭頭黃色的重心，幅度 4.3 px）：一輪從收在最內開始，
   * 0.29 秒等速推到最外、停 0.32 秒、0.2 秒等速收回、停到滿一秒。這個擺動照影片時間走、跟回合無關：
   * 第三到六局（同一個房間）每一次都在影片秒數的小數 .923 前後開始往外推（phase）；
   * 第一、二局是另一個房間，在 .18 前後（劇本的 arrowBob 覆寫）。
   */
  arrowBob: Object.freeze({ phase: 0.923, out: 0.29, hold: 0.32, back: 0.2 }),
  /**
   * 放棄吃碰：放棄前 7 格「取消」鈕被按下（亮度剩 0.6），放棄那一格放開、手牌變亮，提示列 0.6 格後才開始滑
   * （第一局第 5753–5758 格按下、5759 放開、5759.2 起滑；第三局第 15939–15946 格按下、15947 放開、15947.6 起滑）。
   */
  cancelPress: 7 / 59.711,
  passBandDelay: 0.6 / 59.711,
  calloutDelay: 0.03,    // 吃碰槓聽的大字：喊的那一刻後 0.03 秒出現（影片碰 44.78→44.81、61.69→61.72）
  /**
   * 出現後到淡完（影片碰 44.81、61.72 出現；0.977 秒起整個字等速淡掉，1.142 秒淡完，見 view/layout.js 的 CALLOUT.fadeOut：
   * 第五局才量到，原本寫 1 秒當格收掉）
   */
  calloutSeconds: 1.142,
  /** 聽的大字（含背後的筆刷）：打出那一格起算，第 55 格收起（影片第二局對家 174.340 → 第 10465 格；動畫細節見 READY_CALLOUT） */
  readyCalloutSeconds: 54.5 / 59.711,
  /** 補花的粉紅大字（打牌中摸到花）：摸牌那一格起算，第 56 格（0.938 秒）消失（影片上家 91.39 → 92.33） */
  flowerCalloutSeconds: 0.93,
  // 自摸的各段（第一局逐格量：推倒第 5942 格、橫幅第 5982 格、結算面板第 6134 格、全開看牌第 6286 格，
  // 各段的界線放在切換那一格的前半格）
  winGrab: 0.28,         // 自摸：按下（倒數消失 97.72）後的綠光，到 98.0 大字出現
  winText: 1.504,        // 自摸：「自摸」大字與拿牌（98.0–99.50）
  winPush: 0.669,        // 自摸：推倒整排牌（99.50–100.17，40 格；第 5947 格起畫面才再暗下去）
  winCutIn: 2.546,       // 自摸：橫幅過場（100.17–102.72，152 格；第 6045 格白光一閃後贏家人物出現）
  settlementSeconds: 2.546,// 結算面板（102.72–105.27，152 格，之後全開看牌）
  /** 別家的手牌在自摸後還蓋著，按下後第 56 格（0.938 秒，影片 98.66）三家一起翻開 */
  winRevealHands: 0.938,
  /** 流局：最後一張打出去到「流局」字樣（影片第十局第 68567 → 68654 格）、字樣到全開看牌（第 68654 → 68858 格） */
  drawDelay: 1.457,
  drawSeconds: 3.416,
  /** 全開看牌一開始，結算面板 0.23 秒內淡掉（兩局一樣：第 6286–6300 格、第 11496–11509 格） */
  settlementFade: 0.23,
});


/** 你打牌前從手牌拿起那張的提前秒數（第一到八局逐格量的 69 次的中位數 0.318 秒）；沒有逐格量過的那幾局照這個 */
export const DEFAULT_PICK_LEAD = 0.318;
/** 沒有逐格量過的打牌：拖到放開的地方的 y（第一到八局 72 次放開位置的中位數 390.5；x 幾乎不變，中位數 +2.5） */
export const DEFAULT_DROP_Y = 390.5;

/**
 * 沒有量過的打牌：打出前 DEFAULT_PICK_LEAD 秒拿起，但不早於上一個動作（摸牌、吃碰）的下一格。
 * @param {number} at 打出的時間 @param {number|undefined} prev 上一個動作的時間
 */
export function defaultPick(at, prev) {
  const earliest = prev == null ? -Infinity : prev + 1 / 59.711;
  return Math.min(at, Math.max(at - DEFAULT_PICK_LEAD, earliest));
}
/**
 * 開場的牌局資料（時間從配牌完成 dealAt 起算，量自參考影片第一局 15.5–20.6 秒）。
 * 骰盤、風牌、玩家資訊面板由 view/intro-scenes.js 依同一個相對時間畫；這裡決定的是牌局：
 *   infoAt 之前是抓位（桌上還沒有牌牆），之後是玩家資訊面板，面板後面四輪配牌（每輪每家 4 張，128 → 64），
 *   counterAt 起剩餘張數從上方滑入，sortAt 補花理牌（64 → 60）：花牌那一格消失、補到的牌出現在手牌右邊另放的位置，
 *   sortSeconds 內每張牌從配牌的位置滑到理好的位置（影片第 1210–1217 格），劇本的 playAt 莊家摸第 17 張、頂列按鈕出現。
 *
 * 第二局起的開場不一樣（劇本 intro 寫 kind: 'dice' 與自己的時間，覆寫這裡的預設）：
 *   空桌（狀態列還是上一局開局的讀數、沒有門風鈕）→ 玩家資訊面板（沒有門風標籤）→ 面板淡出時骰子落進骰盤，
 *   面板後面牌牆從靠骰盤那一端長出來 → statusAt 狀態列換成這一局 → 四輪配牌、骰盤連骰子淡掉 → 補花理牌。
 */
export const INTRO_TIMING = Object.freeze({
  kind: 'seatDraw',
  infoAt: -1.9,
  infoEnd: -0.25,
  dealRounds: Object.freeze([-0.95, -0.6, -0.3, -0.03]),
  counterAt: -0.15,
  counterSeconds: 0.12,
  sortAt: 0.264,
  sortSeconds: 0.117,
  /** 花牌消失那一格之後，下一格牌才開始滑（影片兩局都是；之後大致等速） */
  sortDelay: 1 / 59.711,
  /** 狀態列換成這一局的讀數（null：配牌前沒有狀態列，第一輪配牌才出現） */
  statusAt: /** @type {number|null} */ (null),
});

/**
 * 這個劇本的開場時間：劇本 intro 有寫的覆寫預設（INTRO_TIMING）。
 * @param {Record<string, any>} script
 * @returns {typeof INTRO_TIMING & Record<string, any>}
 */
export function introTimingOf(script) {
  return { ...INTRO_TIMING, ...(script.intro ?? {}) };
}

/**
 * @typedef {'winGrab'|'winText'|'winShow'|'winPush'|'winCutIn'|'settlement'|'reveal'} WinStage
 * @typedef {ReadonlyArray<readonly [WinStage, number]>} WinStages
 */

/**
 * 胡牌之後的分段（每段的秒數，最後一段之後是全開看牌）：
 *   tsumo：你自摸（影片第一局 97.72 起）→ 綠光、拿牌、「自摸」大字、推倒、過場、結算。
 *   ron：別家胡（影片第二局對家胡上家打的五條，185.527 起，逐格量）：
 *     winShow   四家當格一起攤牌（畫面不變暗），贏家位置繞一圈綠光（0.084 秒起），0.301 秒起圈裡出「胡」字，到 0.938 秒；
 *     winPush   你的整排躺平（第 11128 格），0.021–0.219 秒畫面轉暗到 0.08 倍，躺平的牌蓋在暗的上面；
 *               最後 0.11 秒（第 11162 格起）贏家的整排與放射光從底下浮現；
 *     winCutIn  過場（第 11168 格）：版面同第一局，但贏家人物一開始就淡入、沒有載入小圈；
 *     settlement 結算面板（第 11323 格）；第 11496 格起全開看牌。
 *   每段的邊界都放在兩格之間（影片換段那一格的前半格）。
 */
export const WIN_STAGES = Object.freeze({
  tsumo: /** @type {WinStages} */ (Object.freeze([
    ['winGrab', REPLAY_TIMING.winGrab], ['winText', REPLAY_TIMING.winText], ['winPush', REPLAY_TIMING.winPush],
    ['winCutIn', REPLAY_TIMING.winCutIn], ['settlement', REPLAY_TIMING.settlementSeconds],
  ])),
  ron: /** @type {WinStages} */ (Object.freeze([['winShow', 0.828], ['winPush', 0.67], ['winCutIn', 2.596], ['settlement', 2.897]])),
});

/**
 * 這一段從胡牌那一刻起算的開始時間（沒有這一段回傳 null）。
 * @param {WinStages} stages @param {WinStage} stage
 */
export function winStageStart(stages, stage) {
  let start = 0;
  for (const [name, length] of stages) {
    if (name === stage) return start;
    start += length;
  }
  return stage === 'reveal' ? start : null;
}

/**
 * 胡牌後的分段：第 age 秒在哪一段、進入這一段多久。
 * @param {number} age 從胡牌那一刻起算的秒數
 * @param {WinStages} [stages] 預設是你自摸的分段
 * @returns {{stage: WinStage, stageAge: number}}
 */
export function winPhase(age, stages = WIN_STAGES.tsumo) {
  let start = 0;
  for (const [stage, length] of stages) {
    if (age < start + length) return { stage, stageAge: age - start };
    start += length;
  }
  return { stage: 'reveal', stageAge: age - start };
}

/**
 * @typedef {Object} Snapshot
 * @property {number} at
 * @property {Observation} obs
 * @property {GameEvent[]} events
 * @property {import('../core/taiwan/script.js').ScriptStep[]} [steps]  造成這一批事件的劇本步驟
 */

/**
 * 一張捨牌的放大圈從出現到落進牌河（或被吃碰拿走）。
 * @typedef {Object} PopLife
 * @property {number} at       打出（放大圈出現）
 * @property {[number, number]|null} from  出現的位置
 * @property {number} outAt    開始飛回牌河
 * @property {number[]|null} outPath  飛回牌河逐格走到幾成（null = 0.1 秒等速）；列完的下一格落進牌河
 * @property {number[]|null} inPath   從出牌處飛到放大圈逐格走到幾成（打出那一格是第 0 格；null = 停一格後 0.1 秒等速）
 * @property {number} endAt    落進牌河（或被拿走）
 * @property {boolean} claimed 被吃碰槓胡拿走（不飛回牌河）
 * @property {number|null} pick  你從手牌拖起這張牌的時間
 * @property {number} hold  拖起後停在原位上方的秒數
 * @property {number|null} lift  拖起後停住時牌中心的 y（null = 預設）
 * @property {number|null} liftX  拖起後停住時牌中心的 x（null = 原位中心）
 * @property {number} move  移到放開位置的秒數
 * @property {Array<[number, number, number]>|null} dragPath  逐格拖著那張牌的中心 [時間, x, y]（劇本有寫的才有）
 * @property {import('../core/taiwan/script.js').PutBack|null} putBack  打這張之前先拿起又放回的那張（劇本有寫的才有）
 */

/**
 * 某個快照時你的提示列。
 * @typedef {Object} PromptState
 * @property {boolean} shown  有沒有顯示提示列（吃碰槓聽胡或吃槓的選項）
 * @property {UiState['promptMode']} promptMode
 * @property {UiState['buttons']} buttons
 * @property {number[]} selectableTiles
 * @property {'ready'|'lateReady'} readyStyle
 * @property {string|null} kind  那時的請求種類（turn、claim……）
 */

/** @param {number} v */
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * 倒數：shake 是翻成 2 之後幾秒（你的鬧鐘搖），還沒到就不帶。
 * @param {number} seat @param {number} seconds @param {number|null} shake
 */
function countdownOf(seat, seconds, shake) {
  return shake == null ? { seat, seconds } : { seat, seconds, shake };
}

/**
 * 第 t 秒（影片時間）別家圓盤的箭頭推出去多少：0 = 收到最內、1 = 推到最外（REPLAY_TIMING.arrowBob）。
 * @param {number} t @param {number} [phase] 影片秒數的小數部分，箭頭從這裡開始往外推
 */
export function arrowBobAt(t, phase = REPLAY_TIMING.arrowBob.phase) {
  const { out, hold, back } = REPLAY_TIMING.arrowBob;
  const p = (((t - phase) % 1) + 1) % 1;
  if (p < out) return p / out;
  if (p < out + hold) return 1;
  if (p < out + hold + back) return 1 - (p - out - hold) / back;
  return 0;
}

/**
 * 提示出現後 age 秒，正中鬧鐘的不透明度（照 REPLAY_TIMING.alarmFadeIn 內插；倒數走完才喊的用 claimAlarmFadeIn）。
 * @param {number} age
 * @param {ReadonlyArray<ReadonlyArray<number>>} [keys]
 */
export function alarmAppear(age, keys = REPLAY_TIMING.alarmFadeIn) {
  if (!(age > keys[0][0])) return 0;
  for (let j = 1; j < keys.length; j++) {
    const [x1, y1] = keys[j];
    if (age <= x1) {
      const [x0, y0] = keys[j - 1];
      return y0 + ((y1 - y0) * (age - x0)) / (x1 - x0);
    }
  }
  return 1;
}

/**
 * 逐格拖牌在第 t 秒的牌中心：兩點之間照直線走，第一點之前在第一點、最後一點之後停在最後一點。
 * @param {Array<[number, number, number]>} path [時間, x, y]… @param {number} t
 * @returns {[number, number]}
 */
export function dragPointAt(path, t) {
  if (t <= path[0][0]) return [path[0][1], path[0][2]];
  for (let k = 1; k < path.length; k++) {
    const [t1, x1, y1] = path[k];
    if (t < t1) {
      const [t0, x0, y0] = path[k - 1];
      const u = (t - t0) / (t1 - t0);
      return [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u];
    }
  }
  const last = path[path.length - 1];
  return [last[1], last[2]];
}

/**
 * 先拿起又放回去的那張牌（劇本 putBack）在第 t 秒的樣子，不在那段時間回傳 null：
 *   held = 還拿著（放開之前；牌河裡同種牌染淺青色），spread = 手牌的空位讓開幾成
 *   （拿起後 gapSpread 秒讓開；放開之後到牌回到手牌那一格等速合攏：影片第 34838 格只剩 2 px）。
 * 牌照 path 走，最後一點的下一格回到手牌裡。
 * @param {import('../core/taiwan/script.js').PutBack} back @param {number} t
 * @returns {{x:number, y:number, held:boolean, spread:number}|null}
 */
export function putBackAt(back, t) {
  const path = back.path;
  const start = path[0][0];
  const end = path[path.length - 1][0] + 1 / 59.711;
  if (t < start || t >= end) return null;
  const [x, y] = dragPointAt(path, t);
  const held = t < back.release;
  const spread = held ? clamp01((t - start) / REPLAY_TIMING.gapSpread) : clamp01((end - t) / (end - back.release));
  return { x, y, held, spread };
}

/**
 * 逐格的進度表：第 age 秒是第幾格（從 0 起），列完之後是 1。
 * @param {number[]} path @param {number} age
 */
const pathAt = (path, age) => {
  const j = Math.floor(age * 59.711 + 1e-6);
  return j < 0 ? 0 : j < path.length ? clamp01(path[j]) : 1;
};

/**
 * 放大圈開始飛回牌河 age 秒後走到幾成：劇本有 outPath 就照影片逐格量的（out 之後第 0、1、2…格），否則 0.1 秒等速。
 * @param {{outPath: number[]|null}} life
 * @param {number} age
 */
export function flyOutAt(life, age) {
  return life.outPath ? pathAt(life.outPath, age) : clamp01(age / REPLAY_TIMING.popFlyOut);
}

/**
 * 打出 age 秒後放大圈從出牌處飛了幾成：劇本有 inPath 就照影片逐格量的（打出那一格是第 0 格），否則停一格後 0.1 秒等速。
 * 影片多數是等速；少數幾次一大一小地走（例如 0.22、0.33、0.56、0.66、0.89、1），那幾次劇本寫 inPath。
 * @param {{inPath: number[]|null}} life
 * @param {number} age
 */
export function flyInAt(life, age) {
  const T = REPLAY_TIMING;
  return life.inPath ? pathAt(life.inPath, age) : clamp01((age - T.popAppear) / T.popFlyIn);
}

/**
 * 提示列滑進來的位移（畫面寬的幾成）：出現那一格起停在 bandInFrom 一格，之後等速滑到定位（見 REPLAY_TIMING.bandIn）。
 * @param {number} age 提示列出現後幾秒 @param {boolean} turn 摸牌後的提示（聽、自摸）
 * @param {number} [frames] 出現後第幾格到位（劇本寫的 bandIn；不寫照 REPLAY_TIMING 的 bandIn、bandInTurn）
 */
export function bandInOffset(age, turn, frames) {
  const T = REPLAY_TIMING;
  if (age <= T.bandInHold) return T.bandInFrom;
  const end = frames !== undefined ? frames / 59.711 : turn ? T.bandInTurn : T.bandIn;
  return T.bandInFrom * (1 - clamp01((age - T.bandInHold) / (end - T.bandInHold)));
}
/**
 * 全開看牌時剩下的牌牆：依座位、每家 18 墩的 [上層, 下層] 牌 id（摸掉的是 null）；牌牆資料不齊時回傳 null。
 * 牌牆第 i 張偶數在上層。兩頭只剩一張的那墩都是下層（從哪一頭拿都先拿上面那張）：
 * 牌頭那墩剩的本來就是奇數號；牌尾補牌在引擎裡先拿奇數號，剩下的偶數號照影片（第五局下家牌牆外側那一欄）畫成下層。
 * @param {import('../core/contracts.js').WallView & {breakSeat?:number|null, breakStack?:number|null}} w
 * @param {ArrayLike<number>} tiles 牌牆上每個位置的牌 id
 * @returns {Array<Array<[number|null, number|null]>>|null}
 */
export function revealWallOf(w, tiles) {
  if (!w || w.head == null || w.tail == null || w.breakSeat == null || w.breakStack == null) return null;
  return wallStacks(/** @type {any} */ (w)).map((side) => side.map((st) => {
    /** @type {[number|null, number|null]} */
    const pair = [null, null];
    for (const x of st.tiles) pair[st.tiles.length === 1 && x.wallIndex + 1 >= w.tail ? 1 : x.wallIndex % 2] = tiles[x.wallIndex];
    return pair;
  }));
}

/** 會出大字的事件：吃碰槓聽是金字（聽是藍字），補花是粉紅字 */
const CALLOUT_EVENTS = new Set(['pong', 'chow', 'kong', 'concealedKong', 'addedKong', 'ready', 'flower']);
/**
 * 你喊了之後手牌有碰牌動畫（見 REPLAY_TIMING.claimSlide）、提示列照吃碰的節奏滑出：吃碰明槓別家打出的牌，
 * 還有自己暗槓（影片第四局 387.282：四張七筒變成副露，摸進來的那張併進手牌一起滑）
 */
const OWN_CLAIMS = new Set(['pong', 'chow', 'kong', 'concealedKong']);
/** 提示列上按下去會暗著的鈕：劇本那一步的動作 → 鈕（補槓列的「補槓」跟吃碰槓列的「槓」同一個鈕） */
const PRESS_BUTTONS = /** @type {Readonly<Record<string, 'ready'|'chow'|'pong'|'kong'|'win'>>} */ (Object.freeze({
  discardReady: 'ready', chow: 'chow', pong: 'pong', kong: 'kong', concealedKong: 'kong', addedKong: 'kong', ron: 'win', tsumo: 'win',
}));
/** 貼圖出現、消失的淡入淡出（秒；劇本可以逐次覆寫） */
const STICKER_FADE = 0.1;
/** 聽牌後自動摸牌：手拿著的那張在倒數走完前一格放回去 */
const AUTO_DRAW_RELEASE = 1 / 59.711;

/**
 * 別家的暗手蓋回背面（自摸之後、翻開之前；張數不變，畫面照樣畫牌背）。
 * @param {Observation} obs @param {number} viewer
 * @returns {Observation}
 */
function coverOthers(obs, viewer) {
  return {
    ...obs,
    seats: obs.seats.map((s) => (s.seat === viewer ? s : {
      ...s,
      hand: null,
      drawn: null,
      melds: s.melds.map((m) => (m.kong === 'concealed' ? { ...m, tiles: m.tiles.map(() => null) } : m)),
    })),
  };
}

/**
 * 牌桌整個被蓋住的時段 [起, 迄]（影片比對不比這幾秒）：戰況面板從開始淡入到消失。
 * 面板上是四家的名字、稱號、公會與頭像（原創，跟影片不同），牌桌上的計分元素都在面板底下。
 * @param {{statusPanels?: ReadonlyArray<readonly [number, number, number, number]>}} script
 * @returns {Array<[number, number]>}
 */
export function coveredSpans(script) {
  return (script.statusPanels ?? []).map(([from, , , gone]) => /** @type {[number, number]} */ ([from, gone]));
}

/** 不會自己走的時鐘：HumanController 只用來算按鈕，計時由重播依時間算 */
const frozenClock = Object.freeze({
  now: () => 0,
  setTimeout: () => 0,
  clearTimeout: () => {},
});

export class ReplayModel {
  /**
   * @param {HandScript & Record<string, any>} script
   * @param {{turnSeconds?: number, viewer?: number}} [options]  turnSeconds 沒給就照劇本（影片第三局起每手 3 秒）
   */
  constructor(script, { turnSeconds = Number(script.turnSeconds ?? REPLAY_TIMING.turnSeconds), viewer = 0 } = {}) {
    this.script = script;
    this.turnSeconds = turnSeconds;
    this.viewer = viewer;
    this.start = script.source?.start ?? script.dealAt;
    this.end = script.source?.end ?? script.dealAt + 60;
    /** @type {Snapshot[]} */
    this.snapshots = [];
    /** 你按「取消」收起提示列的時間 */
    this.cancels = cancelTimes(script, viewer);
    /** 你放棄吃碰的時間 */
    this.passes = passTimes(script, viewer);
    /**
     * 你按下提示列鈕的時間、那一步生效的時間（打出、吃碰、槓）與那顆鈕；claim：之後提示列照吃碰的節奏滑出
     * toggle：按下聽之後那顆鈕換成「取消聽」的時間（影片第八局；沒寫就一直暗著，同第三局的補聽）
     * @type {Array<{button:'ready'|'chow'|'pong'|'kong'|'win', press:number, at:number, claim:boolean, toggle?:number}>}
     */
    this.presses = scriptSteps(script)
      .filter((s) => s.seat === viewer && s.motion?.press !== undefined && PRESS_BUTTONS[s.verb] !== undefined)
      .map((s) => ({ button: PRESS_BUTTONS[s.verb], press: /** @type {number} */ (s.motion?.press), at: s.t, claim: OWN_CLAIMS.has(s.verb), toggle: s.motion?.toggle }));
    /** @type {Array<{avatar:string, outfit:string, location:string, title:string}|null>|null} 配過桌的新一桌：三家的人物（劇本 table） */
    const table = opponentsOf(Number(script.table ?? 0));
    this.looks = table ? [null, ...table.map((o) => ({ avatar: o.avatar, outfit: o.outfit, location: o.location, title: o.title }))] : null;
    /**
     * 你選吃法：跳出吃法框、點下吃法的時間、吃進來的時間與吃的是哪一組（最小那張）
     * @type {Array<{choose:number, chosen:number, at:number, base:number}>}
     */
    this.chooses = scriptSteps(script)
      .filter((s) => s.seat === viewer && s.verb === 'chow' && s.motion?.choose !== undefined)
      .map((s) => ({ choose: /** @type {number} */ (s.motion?.choose), chosen: /** @type {number} */ (s.motion?.chosen), at: s.t, base: kindFromLabel(s.arg.trim()) }));
    /** @type {Map<number, Observation>} 槓完還沒補到牌的桌面（依快照序號） */
    this.beforeLate = new Map();
    /** @type {Observation|null} 配牌前（抓位、玩家資訊）的桌面 */
    this.preDeal = null;
    /** @type {number|null} 自摸／胡牌那一刻 */
    this.winAt = null;
    /** @type {Array<Array<[number|null, number|null]>>|null} 牌局結束時剩下的牌牆（全開看牌用）：依座位、每家 18 墩的 [上層, 下層]，摸掉的是 null */
    this.revealWall = null;
    /** @type {number[]} 你的配牌照影片配牌當下的順序（還沒理牌） */
    this.dealOrder = [];
    /** @type {Observation|null} 補花理牌之後、莊家摸第 17 張之前 */
    this.sorted = null;
    /** @type {Map<number, Observation>} 第 k 輪配牌後的桌面 */
    this.dealt = new Map();
    /** @type {Map<number, PromptState>} 每個快照你的提示列（算過就記住） */
    this.prompts = new Map();
    this.build();
  }

  /** @private */
  build() {
    const script = this.script;
    const rules = createRules(script.rules ?? {});
    const options = scriptMatchOptions(script);
    const match = new Match({ rules, seed: script.id, ...options });
    // 配牌前：同一副牌牆、還沒開始的牌局
    const idle = new HandEngine({
      rules, dealer: script.dealer, roundWind: script.roundWind ?? 0, seed: `${script.id}/pre`,
      wallOrder: options.wallOrders[0], dice: options.diceOrders[0], seatWinds: options.seatWinds,
    });
    const pre = idle.observe(this.viewer);
    const matchView = match.view();
    this.preDeal = {
      ...pre,
      seats: pre.seats.map((s) => ({ ...s, name: matchView.names[s.seat] ?? '', score: 0 })),
      match: { ...matchView, handNumber: script.handNumber ?? 1, dealer: script.dealer },
    };
    const hand = match.startHand();
    const cursor = new ScriptCursor(script);
    const opening = hand.drainEvents();
    this.snapshots.push({ at: script.playAt ?? script.dealAt, obs: match.observe(this.viewer), events: opening });
    this.dealOrder = dealOrderOf(script, this.viewer, opening);
    this.sorted = beforeDealerDraw(this.snapshots[0].obs, script.dealer);
    /** @type {Record<number, number>} 理牌前你每張牌在哪個槽位：配牌的順序，補花補到的牌是 16、17…（手牌右邊另放的位置） */
    this.sortFrom = {};
    let replaced = 0;
    for (const id of this.sorted.seats[this.viewer]?.hand ?? []) {
      const at = this.dealOrder.indexOf(id);
      this.sortFrom[id] = at >= 0 ? at : 16 + replaced++;
    }
    for (let guard = 0; hand.phase !== 'end'; guard++) {
      if (guard > 1000) throw new Error('劇本跑不完');
      const resolved = cursor.resolve(hand.pending(), (seat) => hand.players[seat].drawn);
      for (const r of resolved) hand.submit(r.seat, r.action);
      const at = Math.max(...resolved.map((r) => r.at));
      const events = hand.drainEvents();
      if (events.some((e) => e.type === 'win')) this.winAt = at;
      const steps = resolved.flatMap((r) => (r.step ? [r.step] : []));
      this.snapshots.push({ at, obs: match.observe(this.viewer), events, steps });
    }
    this.match = match;
    // 胡牌之後的分段：你自摸一套、別家胡一套（劇本 win.stages 可以覆寫）；別家的手牌何時翻開。
    // 別家自摸（影片第八局下家）跟別家胡同一套：贏家位置的綠圈與「自摸」字、你的整排躺平、過場
    const result = this.snapshots[this.snapshots.length - 1].obs.result;
    /** @type {'tsumo'|'ron'} */
    this.winKind = result?.winType === 'tsumo' && result.winner === this.viewer ? 'tsumo' : 'ron';
    const win = /** @type {{stages?: WinStages, revealHands?: number}|undefined} */ (script.win);
    /** @type {WinStages} */
    this.winStages = win?.stages ?? WIN_STAGES[this.winKind];
    /** @type {Record<string, number>} 每一段從胡牌起算的開始時間（畫面跨段的動畫用，例如綠字淡出跨過推倒那一格） */
    this.winStarts = Object.freeze(Object.fromEntries([...this.winStages.map(([stage]) => stage), 'reveal'].map((stage) => [stage, /** @type {number} */ (winStageStart(this.winStages, /** @type {WinStage} */ (stage)))])));
    this.revealHandsAt = win?.revealHands ?? (this.winKind === 'tsumo' ? REPLAY_TIMING.winRevealHands : 0);
    /** @type {Map<number, PopLife>} 每張捨牌（事件序號）的放大圈 */
    this.pops = this.popLives();
    /** @type {Map<number, number>} 每家宣告聽牌的時間（聽牌圓章的彈出與跳動從這裡算） */
    this.readyAt = new Map();
    for (const s of this.snapshots) {
      for (const e of s.events) if (e.type === 'ready' && e.seat != null && !this.readyAt.has(e.seat)) this.readyAt.set(e.seat, s.at);
    }
    // 流局（影片第十局）：最後一張打出去沒人要，過一下桌面變暗出「流局」字樣，3.4 秒後全開看牌（劇本 draw 可以覆寫時間）
    const last = this.snapshots[this.snapshots.length - 1];
    const drawSpec = /** @type {{at?:number, reveal?:number}|undefined} */ (script.draw);
    /** @type {number|null} */
    this.drawAt = result?.type === 'draw' ? (drawSpec?.at ?? last.at + REPLAY_TIMING.drawDelay) : null;
    /** @type {number|null} */
    this.drawRevealAt = this.drawAt === null ? null : (drawSpec?.reveal ?? this.drawAt + REPLAY_TIMING.drawSeconds);
    const w = this.snapshots[this.snapshots.length - 1].obs.wall;
    if (w && w.head != null && w.tail != null && w.breakSeat != null && w.breakStack != null) {
      this.revealWall = revealWallOf(w, hand.wall.tiles);
    }
  }

  /** 第 t 秒時最後一個已發生的快照序號；配牌前回傳 -1 @param {number} t */
  indexAt(t) {
    let lo = 0;
    let hi = this.snapshots.length - 1;
    if (t < this.snapshots[0].at) return -1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.snapshots[mid].at <= t) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /**
   * 第 t 秒的畫面資料。
   * @param {number} t
   * @returns {Frame}
   */
  frameAt(t) {
    const i = this.indexAt(t);
    if (i < 0) return this.introFrame(t);
    const T = REPLAY_TIMING;
    const snap = this.snapshots[i];
    // 槓完過一下才補到牌（劇本 motion.draw）：之前照還沒補的桌面畫（剩餘張數多 1、沒有摸進來的牌、沒有提示與倒數）
    const late = lateDrawOf(snap);
    const obs = late !== null && t < late ? this.beforeLateDraw(i) : snap.obs;
    const phase = this.winAt !== null && t >= this.winAt ? winPhase(t - this.winAt, this.winStages) : null;
    const drawFx = this.drawAt !== null && t >= this.drawAt
      ? (t < /** @type {number} */ (this.drawRevealAt) ? { stage: 'draw', age: t - this.drawAt, stageAge: t - this.drawAt } : { stage: 'reveal', age: t - this.drawAt, stageAge: t - /** @type {number} */ (this.drawRevealAt) })
      : null;
    const ui = this.baseUi(t, { stage: phase ? phase.stage : drawFx ? drawFx.stage : 'play' });
    const playing = ui.stage === 'play';
    if (i === 0) this.sortMotion(ui, t);
    // 第十五局：莊家摸了第 17 張、開始打牌時資訊面板還蓋著，照開場的時間淡掉
    const IT = introTimingOf(this.script);
    const introRel = t - this.script.dealAt;
    if (IT.kind === 'dice' && introRel >= IT.infoIn && introRel < IT.infoGone) ui.introPanel = { rel: introRel };

    // 回合起點：這一批動作讓某家進入出牌回合
    const turnStart = this.turnStartOf(i);
    const asked = obs.request && obs.request.seat === this.viewer ? obs.request : null;
    // 影片偶爾晚一兩格才出現你的提示（劇本 prompts 寫實際出現的時間）：之前照別家回合畫，沒有提示、倒數與變暗；
    // 槓完晚補到牌的，倒數從補到牌那一刻算
    const promptAt = asked ? this.promptStart(late ?? snap.at) : snap.at;
    // 你放棄吃碰：別家還在決定要不要吃碰時（整批要等最後一家才定），提示列照你放棄的那一格收（影片第三局 267.070）
    const passAt = this.earlyPass(i);
    const gone = passAt !== null && t >= passAt;
    const human = asked && t >= promptAt && !gone ? asked : null;

    let prompted = false;
    if (human && playing) {
      const cancelled = this.cancels.some((c) => c >= snap.at && c <= t);
      const p = this.promptOf(i, cancelled);
      Object.assign(ui, { promptMode: p.promptMode, buttons: { ...p.buttons }, selectableTiles: p.selectableTiles.slice(), readyStyle: p.readyStyle });
      prompted = p.shown;
      // 提示列從右邊滑進來（接著上一個提示列換內容的不再滑）
      if (prompted && !this.promptOf(i - 1).shown) ui.promptOffset = bandInOffset(t - promptAt, human.kind === 'turn', this.bandInFrames(snap.at));
      // 倒數從提示列出現算起；有些提示的鬧鐘是淡入的（劇本 prompts 的 alarmFade），淡入前手牌上方也沒有倒數
      const left = this.secondsLeft(t, promptAt);
      const shake = this.shakeAgeOf(t, promptAt);
      const appear = this.alarmFades(snap.at) ? alarmAppear(t - promptAt) : this.claimAlarmAppear(i, t) ?? 1;
      const clock = () => ({ ...countdownOf(this.viewer, left, shake), ...(appear < 1 ? { appear } : {}) });
      if (left > 0 && appear > 0) ui.timer = clock();
      ui.turnTimer = left > 0 && appear > 0 ? clock() : null;
      // 倒數走完還沒出手：鬧鐘換成 0 淡掉，提示列留著（影片第四局打三萬、吃一筒、暗槓七筒之前）；
      // 沒有提示列的摸牌回合也一樣（影片第六局第 33560 格歸零、第 33573 格淡完，之後才打三筒）
      if (left <= 0 && (prompted || human.kind === 'turn')) {
        const fade = (t - this.zeroAt(promptAt) - T.zeroFadeFrom) / T.zeroFade;
        if (fade < 1) ui.timer = { seat: this.viewer, seconds: 0, fade: clamp01(fade) };
      }
    } else if (late !== null && t < late && playing && this.claimAlarmAppear(i, t) !== null) {
      // 倒數走完之後才暗槓：補到牌之前鬧鐘（3）就從槓的那一格開始淡入（影片第四局第 23125–23131 格）
      const appear = /** @type {number} */ (this.claimAlarmAppear(i, t));
      const clock = () => ({ seat: this.viewer, seconds: this.turnSeconds, ...(appear < 1 ? { appear } : {}) });
      if (appear > 0) Object.assign(ui, { timer: clock(), turnTimer: clock() });
    } else if (obs.phase === 'turn' && playing && turnStart !== null && t >= turnStart) {
      const left = this.secondsLeft(t, turnStart);
      // 只有你的鬧鐘會搖（別家的圓盤翻成 2 也不動：影片第三局下家 217.447）
      const shake = obs.turnSeat === this.viewer ? this.shakeAgeOf(t, turnStart) : null;
      // 少數幾次別家的圓盤是淡進來的（劇本 timerFades，第五局）
      const appear = this.timerAppear(turnStart, t);
      ui.turnTimer = left > 0 && appear > 0 ? { ...countdownOf(obs.turnSeat, left, shake), ...(appear < 1 ? { appear } : {}) } : null;
      // 別家倒數走完還沒出手：圓盤換成 0，跟你的鬧鐘一樣 0.022 秒後起 0.19 秒淡掉；那家出手就收掉（第五局才量到，見 zeroFade）
      if (left <= 0 && obs.turnSeat !== this.viewer && appear > 0) {
        const fade = (t - this.zeroAt(turnStart) - T.zeroFadeFrom) / T.zeroFade;
        if (fade < 1) ui.turnTimer = { seat: obs.turnSeat, seconds: 0, fade: clamp01(fade) };
      }
    }
    // 打牌、放棄之後，上一個提示列往右滑出（放棄是放開取消鈕後 0.6 格就滑；
    // 打牌後提示列換回五顆鈕平均排開的樣子再滑，「喊聽牌可增加一台」的說明不跟著滑：影片第三局 269.967）
    const prev = i > 0 ? this.snapshots[i - 1].obs.request : null;
    const passed = snap.events.length === 0 && prev != null && prev.seat === this.viewer && prev.kind !== 'turn';
    const before = this.promptOf(i - 1);
    // 上一批裡已經先放棄（提示列那時就收了），這一批不再滑一次
    const earlier = i > 0 && this.earlyPass(i - 1) !== null;
    const outAge = t - snap.at - (passed ? T.passBandDelay : this.ownClaim(snap) ? T.claimBandOutDelay : T.bandOutDelay);
    if (!prompted && playing && before.shown && !earlier && outAge < T.bandOut) {
      Object.assign(ui, { promptMode: before.promptMode, buttons: { ...before.buttons }, readyStyle: before.readyStyle, promptKind: before.kind });
      ui.promptOffset = clamp01(outAge / T.bandOut);
      if (!passed) ui.promptLeaving = true;
    }
    if (gone && playing) {
      const p = this.promptOf(i);
      const age = t - /** @type {number} */ (passAt) - T.passBandDelay;
      if (p.shown && age < T.bandOut) {
        Object.assign(ui, { promptMode: p.promptMode, buttons: { ...p.buttons }, readyStyle: p.readyStyle, promptKind: p.kind });
        ui.promptOffset = clamp01(age / T.bandOut);
      }
    }
    // 放棄之後，桌面正中的鬧鐘停在當時的秒數淡掉
    const passedAt = passed ? snap.at : gone ? /** @type {number} */ (passAt) : null;
    if (passedAt !== null && playing && !prompted) {
      const fade = (t - passedAt - T.passTimerFadeFrom) / T.passTimerFade;
      const left = this.secondsLeft(passedAt, this.promptStart(passed ? this.snapshots[i - 1].at : snap.at));
      if (fade < 1 && left > 0) ui.timer = { seat: this.viewer, seconds: left, fade: clamp01(fade) };
    }
    // 你吃碰之後沒有新的提示列：吃碰時正中的鬧鐘停在當時的秒數淡掉，跟放棄一樣（REPLAY_TIMING.claimTimerFadeFrom），
    // 新回合的鬧鐘（ui.turnTimer）從喊的那一格起就在你手牌上方。有新的提示列（第一局碰完可以聽）就直接換成新的倒數
    if (playing && i > 0 && !prompted && this.ownClaim(snap)) {
      const fade = (t - snap.at - T.claimTimerFadeFrom) / T.passTimerFade;
      const left = this.secondsLeft(snap.at, this.promptStart(this.snapshots[i - 1].at));
      if (fade < 1 && left > 0) ui.timer = { seat: this.viewer, seconds: left, fade: clamp01(fade) };
    }
    // 放棄前「取消」鈕被按下的那幾格
    if (prompted && this.passes.some((p) => t >= p - T.cancelPress && t < p)) ui.pressed = 'cancel';
    // 按下聽（補聽）、吃、補槓之後那顆鈕一直暗著，打出牌（吃進來、槓下去）、提示列滑出時也是
    // （影片第三局 277.219 按下補聽、278.089 打出發；第四局 350.639 按下吃、350.991 吃進一筒，387.115 按下補槓、387.282 槓）
    const press = (prompted || ui.promptLeaving)
      ? this.presses.find((r) => t >= r.press && t < r.at + (r.claim ? T.claimBandOutDelay : T.bandOutDelay) + T.bandOut)
      : undefined;
    if (press) ui.pressed = press.button;
    // 喊聽之後那顆鈕換成「取消聽」（又亮起來），同一格手牌裡打了不能聽的牌暗下來，到打出（影片第八局第 49761 格按下、第 49766 格換字）
    if (press?.toggle !== undefined && t >= press.toggle) {
      ui.pressed = null;
      ui.readyToggle = true;
      if (asked?.kind === 'turn') ui.selectableTiles = asked.options.filter((o) => o.type === 'discard' && o.ready).map((o) => /** @type {number} */ (o.tile));
    }
    // 有好幾種吃法：按下吃之後吃法框取代整排圓鈕（取消留著），點下的那框先暗、之後三框都暗，到吃進來為止（影片第七局第 39412–39504 格）
    const choice = prompted && asked?.kind === 'claim' ? this.chooses.find((c) => t >= c.choose && t < c.at) : undefined;
    if (choice && asked) {
      const chows = /** @type {Array<{type:'chow', base:number}>} */ (asked.options.filter((o) => o.type === 'chow'));
      ui.promptMode = 'variants';
      ui.variants = chows.map((o) => ({ id: `chow-${o.base}`, label: '吃', kinds: [o.base, o.base + 1, o.base + 2], action: o }));
      if (t >= choice.chosen) ui.variantChosen = { index: chows.findIndex((o) => o.base === choice.base), age: t - choice.chosen };
    }

    // 你放棄吃碰之後、摸牌之前，手牌維持亮的（影片 96.5、第三局 267.070）
    if (passedAt !== null) ui.handIdle = false;
    // 槓完還沒從牌尾補到牌：手牌維持亮的（影片第四局第 23125–23130 格牌面亮度 254，不是別家回合的灰 207）
    if (late !== null && t < late) ui.handIdle = false;

    if (playing) this.handMotionAt(ui, i, t);
    if (playing) this.meldInAt(ui, i, t);

    // 聽牌之後你摸牌：一隻手拿著摸到的那張，倒數走完前一格放回右邊另放的位置
    // （影片第三局：摸七條 284.102 → 287.083 放回、287.250 自動打出；摸八筒 292.090 → 295.088 放回、295.105 自摸提示）
    const me = obs.seats[this.viewer];
    if (playing && asked && asked.kind === 'turn' && me?.ready?.declared && me.drawn != null && turnStart !== null) {
      const age = t - turnStart;
      if (age >= 0 && age < this.turnSeconds - AUTO_DRAW_RELEASE) {
        ui.autoDraw = { tile: me.drawn, age, win: asked.options.some((o) => o.type === 'tsumo') };
      }
    }

    // 出牌放大圈；落進牌河之後最新那張的指標開始上下跳
    const lastDiscard = this.lastEvent(i, (e) => e.type === 'discard');
    const life = lastDiscard ? this.pops.get(lastDiscard.event.seq) : undefined;
    if (lastDiscard && life && playing) {
      const { event } = lastDiscard;
      if (t < life.endAt) {
        const age = t - life.at;
        ui.discardPop = {
          seat: /** @type {number} */ (event.seat), tile: /** @type {number} */ (event.tile), age, from: life.from,
          flyIn: flyInAt(life, age),
          flyOut: !life.claimed && t >= life.outAt ? flyOutAt(life, t - life.outAt) : null,
        };
      } else if (!life.claimed) {
        ui.pointerAge = t - life.endAt;
      }
    }
    // 別家手切：牌架那一格留空，之後空格合攏、剛摸的那張滑進去（摸切時沒有東西要動；時間見 REPLAY_TIMING.rackCloseFrom）
    if (lastDiscard && playing && lastDiscard.event.seat !== this.viewer) {
      const motion = this.rackMotionAt(lastDiscard, t);
      if (motion) ui.rackMotion = motion;
    }

    // 吃碰槓聽的金字；打牌中摸到花是粉紅的「補花」（開場配牌那一批的補花沒有）。
    // 不同家的同時在畫面上：最新的那個是 callout，別家還沒收的放 otherCallouts（影片第四局上家 337.777 聽、你 338.279 補花）
    if (playing) {
      const [latest, ...others] = this.calloutsAt(i, t);
      if (latest) ui.callout = latest;
      if (others.length) ui.otherCallouts = others.reverse();
    }

    // 聽牌圓章：各家宣告後過了幾秒
    /** @type {Record<number, number>} */
    const readyAges = {};
    for (const [seat, at] of this.readyAt) if (t >= at) readyAges[seat] = t - at;
    if (Object.keys(readyAges).length) ui.readyAges = readyAges;

    // 貼圖
    const stickers = this.stickersAt(t);
    if (stickers) ui.stickers = stickers;

    // 牌局中途按「戰況」打開的四家資料面板
    const panel = playing ? this.statusPanelAt(t) : null;
    if (panel !== null) ui.statusPanel = { alpha: panel };

    // 自摸之後
    if (phase && obs.result) {
      ui.winSequence = { kind: this.winKind, age: t - /** @type {number} */ (this.winAt), stage: phase.stage, stageAge: phase.stageAge, starts: this.winStarts };
      if (phase.stage === 'settlement') ui.settlement = { result: obs.result, countdown: null };
      if (phase.stage === 'reveal') {
        // 全開看牌之後你按左上的鈕在結算面板與全開看牌之間切換（劇本 win.views：[時間, 'settlement'|'reveal']，
        // 影片第十八局第 140588 格切回結算、第 140713 格又切到全開看牌）：每次切換都交叉淡換
        const view = this.viewAt(t);
        const shown = view ? view[1] : 'reveal';
        const age = view ? t - view[0] : phase.stageAge;
        if (shown === 'settlement' && age >= T.settlementFade) {
          ui.winSequence.stage = 'settlement';
          ui.settlement = { result: obs.result, countdown: null };
        } else {
          ui.revealWall = this.revealWall;
          const fade = shown === 'settlement' ? age / T.settlementFade : 1 - age / T.settlementFade;
          if (fade > 0) ui.settlement = { result: obs.result, countdown: null, fade };
        }
      }
    }
    // 流局：先是變暗與「流局」字樣（四家的牌還蓋著），之後全開看牌（同胡牌的全開看牌，沒有贏家）
    if (drawFx && obs.result) {
      if (drawFx.stage === 'draw') ui.drawSequence = { age: drawFx.age };
      else {
        ui.winSequence = { kind: 'ron', age: drawFx.age, stage: 'reveal', stageAge: drawFx.stageAge, starts: {} };
        ui.revealWall = this.revealWall;
      }
    }
    // 全開看牌之後整桌淡成空桌（劇本 outro：clearAt 起 clearSeconds 秒交叉淡化，之後只剩桌子、人物與狀態列）
    const outro = /** @type {{clearAt:number, clearSeconds:number}|undefined} */ (this.script.outro);
    if (outro && t >= outro.clearAt) ui.clear = clamp01((t - outro.clearAt) / outro.clearSeconds);
    // 別家的手牌到翻開那一刻之前維持背面（別家胡是當格四家一起攤牌）
    const covered = (phase && obs.result && t - /** @type {number} */ (this.winAt) < this.revealHandsAt) || drawFx?.stage === 'draw';
    // 別家自摸：攤牌之前你的手牌照常立著（影片第九局第 56082–56132 格），攤牌那一格才換成整排
    if (covered && this.winKind === 'ron') ui.winHandsCovered = true;
    // 別家自摸到攤牌之前，你的手牌還是別家回合的樣子：灰，聽了牌再暗一層（影片第十七局第 134238–134291 格）
    if (covered && obs.result?.type === 'win' && obs.result.winType === 'tsumo' && obs.result.winner !== this.viewer) ui.winStanding = true;
    const shown = asked && !human ? { ...obs, request: null } : obs;
    return { observation: covered ? coverOthers(shown, this.viewer) : shown, ui };
  }

  /**
   * 第 i 個快照裡你放棄吃碰的時間：別家也在決定吃碰時，整批要等最後一家才定，你的放棄先收提示列（沒有就是 null）。
   * @private @param {number} i
   * @returns {number|null}
   */
  earlyPass(i) {
    const snap = this.snapshots[i];
    const req = snap?.obs.request;
    if (!snap || !req || req.seat !== this.viewer || req.kind === 'turn') return null;
    const nextAt = this.snapshots[i + 1]?.at ?? Infinity;
    return this.passes.find((p) => p >= snap.at && p < nextAt) ?? null;
  }

  /**
   * 第 i 個快照時你的提示列（跟真的打牌同一套 HumanController 算按鈕）。cancelled：按了取消之後。
   * @private @param {number} i @param {boolean} [cancelled]
   * @returns {PromptState}
   */
  promptOf(i, cancelled = false) {
    const key = cancelled ? -2 - i : i;
    const hit = this.prompts.get(key);
    if (hit) return hit;
    const snap = this.snapshots[i];
    const req = snap?.obs.request;
    const h = idleHumanUi();
    /** @type {PromptState} */
    let out = { shown: false, promptMode: 'none', buttons: { ...h.buttons }, selectableTiles: [], readyStyle: 'ready', kind: null };
    if (snap && req && req.seat === this.viewer && !(this.winAt !== null && snap.at >= this.winAt)) {
      const controller = new HumanController({ seat: this.viewer, clock: frozenClock, turnSeconds: 0, claimSeconds: 0 });
      controller.begin(snap.obs, req, () => {});
      if (cancelled) controller.handleHit({ kind: 'button', button: 'cancel' });
      const u = controller.ui;
      const readyStyle = this.readyStyleAt(snap.at);
      let selectableTiles = u.selectableTiles.slice();
      // 摸到能槓的牌、提示列是「槓 聽 胡」那種（不是補聽／補槓列）：沒按槓或取消之前，只有能槓的那幾張亮著，其他手牌變暗
      // （影片第十一局第 73783–73896 格摸到第四張九條；第四局補槓列手牌照樣亮著）
      if (req.kind === 'turn' && u.promptMode === 'main' && u.buttons.kong && readyStyle !== 'lateReady' && !cancelled) {
        const kinds = new Set(req.options.filter((o) => o.type === 'addedKong' || o.type === 'concealedKong')
          .map((o) => /** @type {{kind:number}} */ (o).kind));
        selectableTiles = selectableTiles.filter((id) => kinds.has(kindOf(id)));
      }
      out = {
        shown: u.promptMode === 'main' || u.promptMode === 'variants', promptMode: u.promptMode, buttons: { ...u.buttons },
        selectableTiles, readyStyle, kind: req.kind,
      };
    }
    this.prompts.set(key, out);
    return out;
  }

  /**
   * 你出牌的手牌動畫：拖起那張（手牌留空位、兩邊讓開，牌移到放開的地方）→ 放開後手牌合攏、摸到的那張插進去。
   * @private @param {UiState & Record<string, any>} ui @param {number} i @param {number} t
   */
  handMotionAt(ui, i, t) {
    const T = REPLAY_TIMING;
    // 拖著：下一批事件是你打牌，而且已經過了拿起的時間
    const next = this.snapshots[i + 1];
    const mine = next?.events.find((e) => e.type === 'discard' && e.seat === this.viewer);
    const coming = mine ? this.pops.get(mine.seq) : undefined;
    // 打這張之前先拿起另一張、拖一下又放回去（劇本 putBack，影片第六局第 34782–34839 格拿起手上的南風；
    // 第 33449–33485 格拿起的是剛摸到、另放的那張南風：先找暗手，沒有再找摸到的那張）
    const back = coming?.putBack ? putBackAt(coming.putBack, t) : null;
    if (coming?.putBack && back) {
      const me = this.snapshots[i].obs.seats[this.viewer];
      const kind = kindFromLabel(coming.putBack.tile);
      const pool = [...(Array.isArray(me?.hand) ? me.hand : []), ...(me?.drawn != null ? [me.drawn] : [])];
      const id = pool.find((x) => kindOf(x) === kind);
      if (id !== undefined) {
        // 拿起的那一格牌河裡的南就染成淺青色（不像要打的那張早 2 格），放開那一格消失
        if (back.held) ui.sameKind = kind;
        ui.handMotion = { lifted: id, spread: back.spread };
        ui.drag = { tile: id, move: 1, to: [back.x, back.y], lift: back.y, liftX: back.x };
        return;
      }
    }
    if (mine && coming && coming.pick != null && t >= coming.pick - T.sameKindLead) {
      const tile = /** @type {number} */ (mine.tile);
      // 按住要打的牌時，牌河裡跟它一樣的牌染成淺青色（拿起前 2 格起，到打出那一格為止）
      ui.sameKind = kindOf(tile);
      if (t < coming.pick) return;
      const age = t - coming.pick;
      ui.handMotion = { lifted: tile, spread: clamp01(age / T.gapSpread) };
      if (coming.dragPath) {
        // 逐格拖牌：照劇本的點走（兩點之間照直線），最後一點之後停在那裡
        const [x, y] = dragPointAt(coming.dragPath, t);
        ui.drag = { tile, move: 1, to: [x, y], lift: y, liftX: x };
      } else if (coming.from) {
        ui.drag = { tile, move: clamp01((age - coming.hold) / coming.move), to: coming.from, lift: coming.lift, liftX: coming.liftX };
      } else {
        // 沒有逐格量過的（第九局起）：拿起來，再照第一到八局的中位數往上拖到 y = DEFAULT_DROP_Y（x 不變）停到打出
        ui.drag = { tile, move: clamp01((age - coming.hold) / coming.move), to: null, toY: DEFAULT_DROP_Y, lift: coming.lift, liftX: coming.liftX };
      }
      return;
    }
    // 剛放開：手牌從留空位的樣子合攏，摸到的那張從另放的位置在手牌底下滑進去
    // （劇本那一步有 closePath 就照寫的逐格進度，打出那一格是第 0 格）
    const snap = this.snapshots[i];
    const done = snap.events.find((e) => e.type === 'discard' && e.seat === this.viewer);
    const age = t - snap.at;
    const step = snap.steps?.find((s) => (s.verb === 'discard' || s.verb === 'discardReady') && s.seat === this.viewer);
    const path = step?.motion?.closePath ?? null;
    if (!done || i === 0 || age >= (path ? path.length / 59.711 : Math.max(T.closeTo, T.insertTo))) return;
    const before = this.snapshots[i - 1].obs.seats[this.viewer];
    if (!Array.isArray(before.hand)) return;
    ui.handMotion = {
      closing: path ? pathAt(path, age) : clamp01((age - T.closeFrom) / (T.closeTo - T.closeFrom)),
      prevMain: before.hand.slice(), prevExtra: before.drawn ?? null, removed: /** @type {number} */ (done.tile),
      insert: path ? pathAt(path, age) : clamp01((age - T.insertFrom) / (T.insertTo - T.insertFrom)),
    };
  }

  /** @private @param {Snapshot} snap 這一批是不是你吃碰（明槓） */
  ownClaim(snap) {
    return snap.events.some((e) => OWN_CLAIMS.has(e.type) && e.seat === this.viewer);
  }

  /**
   * 你吃碰（明槓、暗槓）之後手牌滑到新的位置（ui.meldIn；喊之前的手牌從上一個快照拿）。
   * @private @param {UiState & Record<string, any>} ui @param {number} i @param {number} t
   */
  meldInAt(ui, i, t) {
    const snap = this.snapshots[i];
    if (i === 0 || !this.ownClaim(snap)) return;
    // 劇本那一步有 slidePath 就照寫的（喊的那一格是第 0 格），沒有就照 REPLAY_TIMING.claimSlide；走到 1 就不再是動畫
    const step = snap.steps?.find((s) => s.seat === this.viewer && OWN_CLAIMS.has(s.verb));
    const path = step?.motion?.slidePath ?? REPLAY_TIMING.claimSlide;
    const j = Math.floor((t - snap.at) * 59.711 + 1e-6);
    if (j >= path.length - 1) return;
    const before = this.snapshots[i - 1].obs.seats[this.viewer];
    if (!Array.isArray(before.hand)) return;
    const slide = clamp01(path[Math.max(0, j)]);
    ui.meldIn = { prevMain: before.hand.slice(), prevExtra: before.drawn ?? null, prevMelds: before.melds.length, slide };
  }

  /**
   * 每張捨牌的放大圈從出現到落進牌河。還沒落進牌河就被吃碰拿走的，拿走的那一刻消失。
   * @private @returns {Map<number, PopLife>}
   */
  popLives() {
    const T = REPLAY_TIMING;
    const claims = new Set(['pong', 'chow', 'kong', 'win']);
    /** @type {Map<number, PopLife>} */
    const out = new Map();
    this.snapshots.forEach((snap, j) => {
      for (const e of snap.events) {
        if (e.type !== 'discard') continue;
        const step = snap.steps?.find((s) => (s.verb === 'discard' || s.verb === 'discardReady') && s.seat === e.seat);
        const at = snap.at;
        // 逐格拖牌的：拖起的時間是第一點，放大圈從最後一點出現
        const drag = step?.motion?.dragPath ?? null;
        const dropAt = drag ? /** @type {[number, number]} */ ([drag[drag.length - 1][1], drag[drag.length - 1][2]]) : null;
        let outAt = step?.motion?.out ?? at + T.popHold;
        const req = snap.obs.request;
        if (req && req.seat === this.viewer && req.kind !== 'turn' && req.kind !== 'draw') {
          // 輪到你決定吃碰：一直停著；放棄的話等下一家摸牌才飛回牌河
          const drawn = this.snapshots.slice(j + 1).find((s) => s.events.some((ev) => ev.type === 'draw'));
          outAt = Math.max(outAt, drawn ? drawn.at : Infinity);
        }
        // 有逐格的飛回進度時，列完的下一格落進牌河
        const outPath = step?.motion?.outPath ?? null;
        let endAt = outPath ? outAt + outPath.length / 59.711 - 1e-6 : outAt + T.popLand;
        let claimed = false;
        const after = this.snapshots[j + 1];
        if (after && after.at < endAt && after.events.some((ev) => claims.has(ev.type))) {
          endAt = after.at;
          claimed = true;
        }
        out.set(/** @type {number} */ (e.seq), {
          at, from: step?.motion?.from ?? dropAt, outAt, outPath, inPath: step?.motion?.inPath ?? null, endAt, claimed,
          pick: step?.motion?.pick ?? (drag ? drag[0][0] : e.seat === this.viewer && !this.snapshots[j - 1]?.obs.seats[this.viewer]?.ready?.declared ? defaultPick(at, this.snapshots[j - 1]?.at) : null),
          hold: step?.motion?.hold ?? T.dragHold, lift: step?.motion?.lift ?? null, liftX: step?.motion?.liftX ?? null, move: step?.motion?.move ?? T.dragMove,
          dragPath: drag, putBack: step?.motion?.putBack ?? null,
        });
      }
    });
    return out;
  }

  /**
   * 開場：抓位、玩家資訊（面板後面配牌）、配牌與補花理牌。
   * @private @param {number} t @returns {Frame}
   */
  introFrame(t) {
    const T = introTimingOf(this.script);
    const rel = t - this.script.dealAt;
    const dealt = T.dealRounds.filter((at) => rel >= at).length;
    const stage = T.kind === 'dice'
      ? (rel < T.infoIn ? 'empty' : rel < T.infoGone ? 'info' : dealt === 0 ? 'dice' : 'deal')
      : (rel < T.infoAt ? 'seatDraw' : rel < T.infoEnd ? 'info' : 'deal');
    const counter = rel >= T.counterAt ? Math.min(1, (rel - T.counterAt) / T.counterSeconds) : null;
    const ui = this.baseUi(t, { stage: 'intro' });
    const sorting = rel >= T.sortAt && this.sorted != null;
    ui.intro = { kind: T.kind, stage, rel, dealt, counter, status: T.statusAt != null && rel < T.statusAt ? 'previous' : 'current' };
    this.sortMotion(ui, t);
    // 理好牌、莊家還沒摸第 17 張時也能按「戰況」（影片第七局 612.8–617.8 秒）
    const panel = this.statusPanelAt(t);
    if (panel !== null) ui.statusPanel = { alpha: panel };
    const observation = sorting ? /** @type {Observation} */ (this.sorted) : this.dealtObservation(dealt);
    return { observation, ui };
  }

  /**
   * 補花理牌的動畫（ui.sort）：每張牌從配牌的位置（from：槽位序號，16 起是手牌右邊另放的位置）滑到理好的位置。
   * 花牌消失後下一格才開始滑、之後等速（影片第二局第 6922–6929 格逐張追牌的左緣）。第二局理牌還沒完莊家就開始第一手
   * （第 6924 格），所以打牌段的前幾格也要接著畫。
   * @private @param {UiState & Record<string, any>} ui @param {number} t
   */
  sortMotion(ui, t) {
    const T = introTimingOf(this.script);
    const rel = t - this.script.dealAt;
    if (this.sorted == null || rel < T.sortAt || rel >= T.sortAt + T.sortSeconds) return;
    ui.sort = { k: clamp01((rel - T.sortAt - T.sortDelay) / (T.sortSeconds - T.sortDelay)), from: this.sortFrom };
  }

  /**
   * 第 k 輪配牌後的桌面：牌頭往前 16k 張，你看得到自己還沒理的牌，別家只看得到張數。
   * @private @param {number} k
   */
  dealtObservation(k) {
    const pre = /** @type {Observation} */ (this.preDeal);
    if (k <= 0) return pre;
    const cached = this.dealt.get(k);
    if (cached) return cached;
    const n = 4 * k;
    const w = pre.wall;
    /** @type {Observation} */
    const obs = {
      ...pre,
      phase: 'deal',
      wall: { ...w, head: w.head + 16 * k, remaining: w.remaining - 16 * k, drawable: w.drawable - 16 * k },
      seats: pre.seats.map((s) => ({ ...s, concealedCount: n, hand: s.seat === this.viewer ? this.dealOrder.slice(0, n) : null, drawn: null, hasDrawnTile: false })),
      request: null,
    };
    this.dealt.set(k, obs);
    return obs;
  }

  /**
   * 全開看牌之後最近一次切換（劇本 win.views 的 [時間, 'settlement'|'reveal']）；還沒切換過回傳 null。
   * @param {number} t @returns {[number, 'settlement'|'reveal']|null}
   */
  viewAt(t) {
    const views = /** @type {Array<[number, 'settlement'|'reveal']>|undefined} */ (this.script.win?.views) ?? [];
    let out = null;
    for (const v of views) if (t >= v[0]) out = v;
    return out;
  }

  /**
   * 第 t 秒畫面上的貼圖（劇本的 stickers：[開始, 結束, 座位, 種類們]）。
   * @private @param {number} t
   */
  stickersAt(t) {
    const list = /** @type {Array<[number, number, number, string[], {fadeIn?: number, fadeOut?: number, ghost?: boolean}?]>|undefined} */ (this.script.stickers) ?? [];
    for (const [from, to, seat, kinds, options] of list) {
      if (t >= from && t < to) {
        const out = { seat, kinds: kinds.slice(), age: t - from, left: to - t, fadeIn: options?.fadeIn ?? STICKER_FADE, fadeOut: options?.fadeOut ?? STICKER_FADE };
        // 收起之後留下的半透明殘影（影片第四局 375.877–378.825）
        return options?.ghost ? { ...out, ghost: true } : out;
      }
    }
    return null;
  }

  /**
   * 第 t 秒戰況面板的不透明度（劇本 statusPanels：[開始淡入, 全亮, 開始淡出, 消失]；淡入先快後慢、淡出先慢後快，
   * 同第二局起開場的玩家資訊面板）；面板不在是 null。
   * @private @param {number} t
   */
  statusPanelAt(t) {
    const list = /** @type {Array<[number, number, number, number]>|undefined} */ (this.script.statusPanels) ?? [];
    for (const [from, full, out, gone] of list) {
      // 面板淡入淡出的起訖量到格子之間（第 24857.2 格），不對齊格子
      if (t < from || t >= gone) continue;
      if (t < full) {
        const u = clamp01((t - from) / (full - from));
        return 1 - (1 - u) * (1 - u);
      }
      if (t >= out) {
        const u = clamp01((t - out) / (gone - out));
        return 1 - u * u;
      }
      return 1;
    }
    return null;
  }

  /**
   * 別家回合的圓盤在第 t 秒的不透明度：劇本 timerFades 有寫這個回合的（[回合開始, 開始畫, 那時的不透明度, 全亮]）
   * 照寫的淡進來，其他都是當格整個出現（1）。
   * @private @param {number} turnStart @param {number} t
   */
  timerAppear(turnStart, t) {
    const list = /** @type {Array<[number, number, number, number]>|undefined} */ (this.script.timerFades) ?? [];
    const hit = list.find(([at]) => Math.abs(at - turnStart) < 0.05);
    if (!hit) return 1;
    // 開始畫、全亮都對齊到格子（同時間軸）
    const from = snapToFrame(this.script, hit[1]);
    const full = snapToFrame(this.script, hit[3]);
    if (t < from) return 0;
    return t >= full ? 1 : hit[2] + (1 - hit[2]) * clamp01((t - from) / (full - from));
  }

  /**
   * 倒數剩幾秒：回合從 start 開始，第一次翻頁在 firstTickOf(start) 秒後，之後每秒一次。
   * @private @param {number} t @param {number} start
   */
  secondsLeft(t, start) {
    const age = t - start;
    const first = this.firstTickOf(start);
    return this.turnSeconds - (age < first ? 0 : 1 + Math.floor(age - first));
  }

  /**
   * 回合從 start 開始，倒數在第幾秒歸零（最後一次翻頁）。
   * @private @param {number} start
   */
  zeroAt(start) {
    return start + this.firstTickOf(start) + this.turnSeconds - 1;
  }

  /**
   * 第 i 個快照槓完、還沒從牌尾補到牌時的桌面：剩餘張數多 1（牌尾退一張）、槓的那家沒有摸進來的牌、沒有提示。
   * @private @param {number} i
   * @returns {Observation}
   */
  beforeLateDraw(i) {
    const hit = this.beforeLate.get(i);
    if (hit) return hit;
    const snap = this.snapshots[i];
    const seat = snap.steps?.find((s) => s.motion?.draw !== undefined)?.seat ?? snap.obs.turnSeat;
    const w = snap.obs.wall;
    /** @type {Observation} */
    const obs = {
      ...snap.obs,
      wall: { ...w, tail: w.tail + 1, remaining: w.remaining + 1, drawable: w.drawable + 1 },
      seats: snap.obs.seats.map((s) => (s.seat === seat ? { ...s, concealedCount: s.concealedCount - 1, drawn: null, hasDrawnTile: false } : s)),
      request: null,
    };
    this.beforeLate.set(i, obs);
    return obs;
  }

  /**
   * 倒數翻成 2 之後幾秒（你的鬧鐘從這時起左右搖，見 L.ALARM_SHAKE）；還沒到 2 是 null。
   * @private @param {number} t @param {number} start
   */
  shakeAgeOf(t, start) {
    const age = t - (start + this.firstTickOf(start) + this.turnSeconds - 3);
    return age >= 0 ? age : null;
  }

  /**
   * 這一回合倒數第一次翻頁在開始後幾秒：劇本 clocks（[回合開始, 第一次翻頁]，影片逐回合量的）有寫就照寫。
   * @private @param {number} start
   */
  firstTickOf(start) {
    const clocks = /** @type {Array<[number, number]>|undefined} */ (this.script.clocks);
    const hit = clocks?.find(([at]) => Math.abs(at - start) < 0.05);
    return hit ? hit[1] - start : REPLAY_TIMING.firstTick;
  }

  /**
   * 第 i 個快照時正在出牌的那家，回合是從哪一刻開始的（第一手照劇本的 firstTurnAt）。
   * @private @param {number} i
   */
  turnStartOf(i) {
    const obs = this.snapshots[i].obs;
    if (obs.phase !== 'turn') return null;
    for (let j = i; j >= 0; j--) {
      const s = this.snapshots[j];
      if (s.obs.phase !== 'turn' || s.obs.turnSeat !== obs.turnSeat) break;
      const began = j === 0 || s.events.some((e) => (e.type === 'draw' && e.seat === obs.turnSeat) || ((e.type === 'pong' || e.type === 'chow') && e.seat === obs.turnSeat));
      // 槓完晚補到牌的，回合從補到牌那一刻算
      if (began) return j === 0 ? (this.script.firstTurnAt ?? s.at) : (lateDrawOf(s) ?? s.at);
    }
    return this.snapshots[i].at;
  }

  /**
   * 你的提示在第幾秒出現：劇本 prompts 寫的時間比這一批事件晚就照寫（影片 43.469 上家打牌，第 2 格後才出現碰的提示）。
   * @param {number} at
   */
  promptStart(at) {
    const hit = this.promptEntry(at);
    return hit ? Math.max(at, snapToFrame(this.script, hit[0])) : at;
  }

  /**
   * 劇本 prompts 裡屬於這一批事件（時間 at）的那一筆：時間差 0.35 秒以內；
   * 第四欄寫 after 的是那一次摸牌的時間（第三局摸到自摸的牌，倒數走完 3 秒才出現提示列）。
   * @private @param {number} at
   * @returns {[number, string, string, {alarmFade?: boolean, after?: number, bandIn?: number}?]|undefined}
   */
  promptEntry(at) {
    const prompts = /** @type {Array<[number, string, string, {alarmFade?: boolean, after?: number, bandIn?: number}?]>|undefined} */ (this.script.prompts);
    return prompts?.find(([pt, , , options]) => Math.abs((options?.after ?? pt) - at) < 0.35);
  }

  /**
   * 這一次提示的鬧鐘是不是淡入的：劇本 prompts 第四欄寫 alarmFade（沒寫就跟提示列同一格整個出現）。
   * 影片的倒數照樣從提示列出現算（第一局吃 95.119、第二局碰 118.940：5 變 4 仍在提示列出現後第 62 格）。
   * @private @param {number} at 那一批事件的時間
   */
  alarmFades(at) {
    return this.promptEntry(at)?.[3]?.alarmFade === true;
  }

  /**
   * 你倒數走完（鬧鐘淡掉）之後才吃碰槓：新回合的鬧鐘照 claimAlarmFadeIn 淡入，從喊的那一格晚 claimAlarmDelay 起算；
   * 不是這種情形回傳 null（鬧鐘當格整個出現）。
   * @private @param {number} i @param {number} t
   * @returns {number|null}
   */
  claimAlarmAppear(i, t) {
    const snap = this.snapshots[i];
    if (i === 0 || !this.ownClaim(snap)) return null;
    if (snap.at < this.zeroAt(this.promptStart(this.snapshots[i - 1].at))) return null;
    return alarmAppear(t - snap.at - REPLAY_TIMING.claimAlarmDelay, REPLAY_TIMING.claimAlarmFadeIn);
  }

  /**
   * 這一次提示列出現後第幾格到位：劇本 prompts 第四欄寫的 bandIn，沒寫就用整局的 bandIn（第四局每一次都在第 7 格），
   * 都沒寫照 REPLAY_TIMING（吃碰 7.03、摸牌後 7.13 格）。
   * @private @param {number} at 那一批事件的時間
   * @returns {number|undefined}
   */
  bandInFrames(at) {
    return this.promptEntry(at)?.[3]?.bandIn ?? /** @type {number|undefined} */ (this.script.bandIn);
  }

  /**
   * 你的「聽」提示列樣式：劇本有寫就照寫（影片前兩次是吃碰槓聽胡列、之後是補聽／補槓列）。
   * @private @param {number} at
   */
  readyStyleAt(at) {
    return this.promptEntry(at)?.[2] === 'lateReady' ? 'lateReady' : 'ready';
  }

  /**
   * 第 t 秒還在畫面上的喊聲大字，由新到舊、每家只留最新的一個（只看第 1 個快照以後的，開場配牌那一批的補花沒有）。
   * @private @param {number} i @param {number} t
   * @returns {Array<{seat:number, kind:string, age:number, from?:[number, number]}>}
   */
  calloutsAt(i, t) {
    const T = REPLAY_TIMING;
    const longest = Math.max(T.calloutSeconds + T.calloutDelay, T.flowerCalloutSeconds, T.readyCalloutSeconds);
    /** @type {Array<{seat:number, kind:string, age:number, from?:[number, number]}>} */
    const out = [];
    const seen = new Set();
    for (let j = i; j >= 1; j--) {
      const snap = this.snapshots[j];
      if (t - snap.at > longest) break;
      for (let k = snap.events.length - 1; k >= 0; k--) {
        const event = snap.events[k];
        if (!CALLOUT_EVENTS.has(event.type)) continue;
        const seat = /** @type {number} */ (event.seat);
        if (seen.has(seat)) continue;
        seen.add(seat);
        const kind = event.type;
        // 補花、聽從那一格就開始（動畫自己的時間軸在畫面那邊），吃碰槓晚 0.03 秒出現
        const own = kind === 'flower' || kind === 'ready';
        const age = t - snap.at - (own ? 0 : T.calloutDelay);
        const seconds = kind === 'flower' ? T.flowerCalloutSeconds : kind === 'ready' ? T.readyCalloutSeconds : T.calloutSeconds;
        if (!(age >= 0 && age < seconds)) continue;
        /** @type {[number, number]|undefined} */
        const from = snap.steps?.find((s) => s.verb === kind && s.seat === seat)?.motion?.calloutFrom;
        out.push(from ? { seat, kind, age, from } : { seat, kind, age });
      }
    }
    return out;
  }

  /**
   * 第 i 個快照以前（含）最後一個符合條件的事件（只看第 from 個快照以後的）。
   * @private @param {number} i @param {(e: GameEvent) => boolean} test @param {number} [from]
   */
  /**
   * 別家打出後的牌架動畫（同一般牌局的 LiveEffects）：打之前那一格的牌架、打出的位置與合攏進度。
   * @private @param {{event: GameEvent, at: number, snap: any}} found @param {number} t
   */
  rackMotionAt(found, t) {
    const T = REPLAY_TIMING;
    const { event, snap, at } = found;
    const slot = /** @type {any} */ (event.data)?.slot;
    const age = t - at;
    if (typeof slot !== 'number' || age < 0 || age >= T.rackCloseTo) return null;
    const j = this.snapshots.indexOf(snap);
    const prev = j > 0 ? this.snapshots[j - 1].obs.seats[/** @type {number} */ (event.seat)] : null;
    if (!prev) return null;
    const before = { hand: prev.hand ? prev.hand.slice() : null, drawn: prev.drawn ?? null, concealedCount: prev.concealedCount, hasDrawnTile: prev.hasDrawnTile, meldCount: prev.melds.length };
    const progress = Math.min(1, Math.max(0, (age - T.rackCloseFrom) / (T.rackCloseTo - T.rackCloseFrom)));
    // 重播的別家暗手是推回來的，打的是哪一格照劇本量的起飛位置（畫面找最近的那一格）；沒有量就照引擎
    const from = this.pops.get(event.seq)?.from ?? null;
    return { seat: /** @type {number} */ (event.seat), slot, before, progress, ...(from ? { from: [from[0], from[1]] } : {}) };
  }

  lastEvent(i, test, from = 0) {
    for (let j = i; j >= from; j--) {
      const events = this.snapshots[j].events;
      for (let k = events.length - 1; k >= 0; k--) if (test(events[k])) return { event: events[k], at: this.snapshots[j].at, snap: this.snapshots[j] };
    }
    return null;
  }

  /** @private @param {number} t @param {{stage:string}} extra @returns {UiState & Record<string, any>} */
  baseUi(t, extra) {
    const h = idleHumanUi();
    return {
      mode: 'rendered',
      selectedTile: null,
      hoverTile: null,
      promptMode: 'none',
      buttons: { ...h.buttons },
      variants: [],
      readyCandidates: [],
      selectableTiles: [],
      timer: null,
      autoPlay: false,
      showScoreboard: false,
      showSettings: false,
      settlement: null,
      toast: null,
      paused: false,
      speedLabel: '1×',
      discardAnimation: null,
      chat: { open: false, bubbles: [] },
      time: t,
      turnTimer: null,
      arrowBob: arrowBobAt(t, this.script.arrowBob ?? REPLAY_TIMING.arrowBob.phase),
      discardPop: null,
      callout: null,
      winSequence: null,
      readyStyle: 'ready',
      // 配過桌的新一桌（劇本 table）：三家換成那一桌的人物、衣服與地區
      ...(this.looks ? { looks: this.looks } : {}),
      replay: {
        id: this.script.id, room: this.script.room ?? null, players: this.script.players, seatDraw: this.script.seatDraw ?? null, reward: Number(this.script.reward ?? 0),
        turnSeconds: this.turnSeconds,
        // 開場的畫面時間（劇本 intro 覆寫 view 的預設）、換局前狀態列的讀數
        intro: this.script.intro ?? null, previous: this.script.previous ?? null, dice: this.script.dice ?? null,
      },
      ...extra,
    };
  }
}

/**
 * 你的配牌照劇本寫的順序（影片配牌當下由左到右）換成實體 id；對不上時照引擎理好的順序。
 * @param {HandScript & Record<string, any>} script @param {number} viewer @param {GameEvent[]} events
 */
function dealOrderOf(script, viewer, events) {
  const deal = events.find((e) => e.type === 'deal' && e.seat === viewer);
  const sorted = /** @type {number[]} */ (deal?.data?.tiles ?? []);
  const pool = sorted.slice();
  const labels = String(script.hands?.[viewer] ?? '').split(/\s+/).filter(Boolean);
  /** @type {number[]} */
  const out = [];
  for (const label of labels) {
    const kind = kindFromLabel(label);
    const at = pool.findIndex((id) => kindOf(id) === kind);
    if (at < 0) return sorted.slice();
    out.push(pool.splice(at, 1)[0]);
  }
  return out.concat(pool);
}

/**
 * 這一批動作裡槓完晚補到牌的時間（劇本 motion.draw；沒有就是 null）。
 * @param {Snapshot} snap
 * @returns {number|null}
 */
function lateDrawOf(snap) {
  const step = snap.steps?.find((s) => s.motion?.draw !== undefined);
  return step ? /** @type {number} */ (step.motion?.draw) : null;
}

/**
 * 莊家摸第 17 張之前的桌面（補花理牌完）：莊家少那一張，牌頭退一張。
 * @param {Observation} obs @param {number} dealer
 * @returns {Observation}
 */
function beforeDealerDraw(obs, dealer) {
  const w = obs.wall;
  return {
    ...obs,
    phase: 'deal',
    wall: { ...w, head: w.head - 1, remaining: w.remaining + 1, drawable: w.drawable + 1 },
    seats: obs.seats.map((s) => (s.seat === dealer ? { ...s, concealedCount: s.concealedCount - 1, drawn: null, hasDrawnTile: false } : s)),
    request: null,
  };
}

/**
 * @typedef {Object} ReplayClock
 * @property {() => number} now                              毫秒
 * @property {(fn: () => void, ms: number) => unknown} setTimeout
 * @property {(handle: unknown) => void} clearTimeout
 */

/**
 * 照時間播放 ReplayModel：播放、暫停、跳轉、倍速。每一格都是 frameAt(目前秒數)，
 * 所以暫停在任何一秒、往回拖、逐格截圖，畫面都一樣。
 */
export class ReplayPlayer {
  /**
   * @param {{model: ReplayModel, view: {present: (frame: Frame, events?: GameEvent[]) => unknown}, clock: ReplayClock, fps?: number}} deps
   */
  constructor({ model, view, clock, fps = 30 }) {
    this.model = model;
    this.view = view;
    this.clock = clock;
    this.frameMs = 1000 / fps;
    this.time = model.start;
    this.rate = 1;
    this.playing = false;
    /** @type {{wall:number, time:number}|null} 開始播放那一刻的牆鐘與影片秒數 */
    this.anchor = null;
    /** @type {unknown} */
    this.handle = null;
    /** @type {Set<(player: ReplayPlayer) => void>} */
    this.listeners = new Set();
    this.disposed = false;
  }

  get start() { return this.model.start; }

  get end() { return this.model.end; }

  /** 目前秒數的畫面資料 */
  frame() {
    return this.model.frameAt(this.time);
  }

  play() {
    if (this.playing || this.disposed) return;
    if (this.time >= this.end) this.time = this.start;
    this.playing = true;
    this.anchor = { wall: this.clock.now(), time: this.time };
    this.render();
    this.schedule();
    this.notify();
  }

  pause() {
    if (!this.playing) return;
    this.advance();
    this.playing = false;
    this.anchor = null;
    this.cancel();
    this.render();
    this.notify();
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  /** 跳到第 t 秒（影片時間） @param {number} t */
  seek(t) {
    if (!Number.isFinite(t)) throw new RangeError('seek 需要秒數');
    this.time = Math.min(this.end, Math.max(this.start, t));
    if (this.playing) this.anchor = { wall: this.clock.now(), time: this.time };
    this.render();
    this.notify();
  }

  /** @param {number} rate */
  setRate(rate) {
    if (!(rate > 0)) throw new RangeError('倍速必須大於 0');
    this.advance();
    this.rate = rate;
    if (this.playing) this.anchor = { wall: this.clock.now(), time: this.time };
    this.notify();
  }

  /** @param {(player: ReplayPlayer) => void} cb @returns {() => void} */
  onChange(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  dispose() {
    this.playing = false;
    this.cancel();
    this.disposed = true;
    this.listeners.clear();
  }

  /** 牆鐘前進多少就把影片秒數往前推 @private */
  advance() {
    if (!this.playing || !this.anchor) return;
    const t = this.anchor.time + ((this.clock.now() - this.anchor.wall) / 1000) * this.rate;
    this.time = Math.min(this.end, t);
  }

  /** @private */
  tick() {
    this.handle = null;
    if (!this.playing || this.disposed) return;
    this.advance();
    this.render();
    if (this.time >= this.end) {
      this.playing = false;
      this.anchor = null;
      this.notify();
      return;
    }
    this.schedule();
    this.notify();
  }

  /** @private */
  schedule() {
    this.cancel();
    this.handle = this.clock.setTimeout(() => this.tick(), this.frameMs);
  }

  /** @private */
  cancel() {
    if (this.handle !== null) this.clock.clearTimeout(this.handle);
    this.handle = null;
  }

  /** @private */
  render() {
    if (this.disposed) return;
    this.view.present(this.frameAt(), []);
  }

  /** @private */
  frameAt() {
    return this.model.frameAt(this.time);
  }

  /** @private */
  notify() {
    for (const cb of [...this.listeners]) cb(this);
  }
}
