// @ts-check
/** 影片量到的節奏與動畫公式：一般牌局的特效、聲音、劇本重播共用，跟哪一種麻將無關 */
import { wallStacks } from '../core/wall-view.js';

/** @typedef {import('../core/contracts.js').Observation} Observation */
/** @typedef {import('../core/contracts.js').GameEvent} GameEvent */
/** @typedef {import('../core/contracts.js').UiState} UiState */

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
export const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * 倒數：shake 是翻成 2 之後幾秒（你的鬧鐘搖），還沒到就不帶。
 * @param {number} seat @param {number} seconds @param {number|null} shake
 */
export function countdownOf(seat, seconds, shake) {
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
export const pathAt = (path, age) => {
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
