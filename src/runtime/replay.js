// @ts-check
/**
 * 劇本重播：畫面是時間的純函式。frameAt(t) 回傳劇本（影片）第 t 秒的牌局與介面狀態，
 * 可以任意跳轉、暫停、逐格截圖比對。
 *
 * 牌局部分：引擎照劇本走（core/script.js），每一批動作後記下觀察狀態（以你的座位觀看）。
 * 介面部分由劇本的時間算出：
 *   - 出牌倒數：每一回合從摸牌（或吃碰槓）那一刻起算，四家都有；你有提示列時改成正中的鬧鐘
 *   - 出牌放大圈：從出牌處飛到出牌那家旁邊、停一下、再飛回牌河；輪到你決定要不要吃碰時一直留著
 *   - 你出牌：先把那張牌從手牌拖出來（手牌留空位），放開才打出，手牌再合攏、摸到的牌插進去
 *   - 你的提示列：用 HumanController 算按鈕（跟真的打牌同一套），從右邊滑進來，打牌、放棄或取消後往右滑出
 *   - 吃碰槓聽的金字、自摸動畫、結算面板、全開看牌：依時間分段
 */
import { HandEngine } from '../core/engine.js';
import { Match } from '../core/match.js';
import { createRules } from '../core/rules.js';
import { ScriptCursor, cancelTimes, passTimes, scriptMatchOptions, scriptSteps, snapToFrame } from '../core/script.js';
import { kindFromLabel, kindOf } from '../core/tiles.js';
import { wallStacks } from '../core/wall.js';
import { HumanController, idleHumanUi } from './human.js';

/** @typedef {import('../core/contracts.js').Frame} Frame */
/** @typedef {import('../core/contracts.js').Observation} Observation */
/** @typedef {import('../core/contracts.js').GameEvent} GameEvent */
/** @typedef {import('../core/contracts.js').UiState} UiState */
/** @typedef {import('../core/script.js').HandScript} HandScript */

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
   * 你碰（吃、明槓）：喊的那一格副露就出現在最後的位置、拿去碰的那兩張不見、放大圈收掉、手牌不再變暗；
   * 剩下的手牌（連要另放的那張）停一格，第 1 格起 0.1 秒等速滑到新的位置，跟打牌後合攏一樣第 7 格到位
   * （逐格量牌的左緣，喊之後第 2–7 格：第一局 44.783 +0.05/0.34/0.38/0.68/0.71/1、第三局 226.993 +0.12/0.335/0.45/0.67/0.78/1，
   * 影片像是每兩格才動一次）。
   */
  claimSlideFrom: 1 / 59.711,
  claimSlideTo: 7 / 59.711,
  /** 你吃碰之後的提示列：喊之後 0.024 秒起滑（「取消」鈕第 2 格右移 80–100 px：第二局 120.296、第三局 226.993） */
  claimBandOutDelay: 0.024,
  /** 你吃碰（之後沒有新的提示列）：正中的鬧鐘 0.03 秒後起 0.19 秒淡掉（第三局 226.993 之後第 2–13 格逐格量鐘面的紅） */
  claimTimerFadeFrom: 0.03,
  /**
   * 提示列從右邊滑進來：出現的那一格就已經露出左邊 252 px（位移 898 px），停一格，之後每格約 149 px 等速滑到定位；
   * 吃碰的第 7.03 格到位，摸牌後的（聽、自摸）慢一點，第 7.13 格到位（影片逐格量提示列的水平位移：
   * 第一局 43.509、58.62、95.119、96.62，第二局 118.940，第三局 225.587、260.371、264.340、268.845；
   * 第三局兩次摸牌後的聽，影片是每兩格一大一小步，第 7 格都還差 20 px）。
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
   * 放棄吃碰：放棄前 7 格「取消」鈕被按下（亮度剩 0.6），放棄那一格放開、手牌變亮，提示列 0.6 格後才開始滑
   * （第一局第 5753–5758 格按下、5759 放開、5759.2 起滑；第三局第 15939–15946 格按下、15947 放開、15947.6 起滑）。
   */
  cancelPress: 7 / 59.711,
  passBandDelay: 0.6 / 59.711,
  calloutDelay: 0.03,    // 吃碰槓聽的大字：喊的那一刻後 0.03 秒出現（影片碰 44.78→44.81、61.69→61.72）
  calloutSeconds: 1.0,   // 出現 1 秒（影片碰 44.81–45.80、61.72–62.74）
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
  /** 全開看牌一開始，結算面板 0.23 秒內淡掉（兩局一樣：第 6286–6300 格、第 11496–11509 格） */
  settlementFade: 0.23,
});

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
 * @property {import('../core/script.js').ScriptStep[]} [steps]  造成這一批事件的劇本步驟
 */

/**
 * 一張捨牌的放大圈從出現到落進牌河（或被吃碰拿走）。
 * @typedef {Object} PopLife
 * @property {number} at       打出（放大圈出現）
 * @property {[number, number]|null} from  出現的位置
 * @property {number} outAt    開始飛回牌河
 * @property {number} endAt    落進牌河（或被拿走）
 * @property {boolean} claimed 被吃碰槓胡拿走（不飛回牌河）
 * @property {number|null} pick  你從手牌拖起這張牌的時間
 * @property {number} hold  拖起後停在原位上方的秒數
 * @property {number|null} lift  拖起後停住時牌中心的 y（null = 預設）
 * @property {number|null} liftX  拖起後停住時牌中心的 x（null = 原位中心）
 * @property {number} move  移到放開位置的秒數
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
 * 提示列滑進來的位移（畫面寬的幾成）：出現那一格起停在 bandInFrom 一格，之後等速滑到定位（見 REPLAY_TIMING.bandIn）。
 * @param {number} age 提示列出現後幾秒 @param {boolean} turn 摸牌後的提示（聽、自摸）
 */
export function bandInOffset(age, turn) {
  const T = REPLAY_TIMING;
  if (age <= T.bandInHold) return T.bandInFrom;
  const end = turn ? T.bandInTurn : T.bandIn;
  return T.bandInFrom * (1 - clamp01((age - T.bandInHold) / (end - T.bandInHold)));
}
/** 會出大字的事件：吃碰槓聽是金字（聽是藍字），補花是粉紅字 */
const CALLOUT_EVENTS = new Set(['pong', 'chow', 'kong', 'concealedKong', 'addedKong', 'ready', 'flower']);
/** 吃別家打出的牌（副露）：你喊的時候手牌有碰牌動畫（見 REPLAY_TIMING.claimSlideFrom） */
const OWN_CLAIMS = new Set(['pong', 'chow', 'kong']);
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
    /** @type {Array<{press:number, at:number}>} 你按下聽（補聽）的時間與打出那張牌的時間 */
    this.readyPresses = scriptSteps(script)
      .filter((s) => s.seat === viewer && s.verb === 'discardReady' && s.motion?.press !== undefined)
      .map((s) => ({ press: /** @type {number} */ (s.motion?.press), at: s.t }));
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
    // 胡牌之後的分段：自摸一套、別家胡一套（劇本 win.stages 可以覆寫）；別家的手牌何時翻開
    const result = this.snapshots[this.snapshots.length - 1].obs.result;
    /** @type {'tsumo'|'ron'} */
    this.winKind = result?.winType === 'tsumo' ? 'tsumo' : 'ron';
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
    const w = this.snapshots[this.snapshots.length - 1].obs.wall;
    if (w && w.head != null && w.tail != null && w.breakSeat != null && w.breakStack != null) {
      const tiles = hand.wall.tiles;
      // 牌牆第 i 張偶數在上層：牌頭那墩只剩下層、牌尾（補花從尾端先拿下層）那墩只剩上層
      this.revealWall = wallStacks(/** @type {Required<typeof w>} */ (w)).map((side) => side.map((st) => {
        /** @type {[number|null, number|null]} */
        const pair = [null, null];
        for (const x of st.tiles) pair[x.wallIndex % 2] = tiles[x.wallIndex];
        return pair;
      }));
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
    const obs = snap.obs;
    const phase = this.winAt !== null && t >= this.winAt ? winPhase(t - this.winAt, this.winStages) : null;
    const ui = this.baseUi(t, { stage: phase ? phase.stage : 'play' });
    const playing = ui.stage === 'play';
    if (i === 0) this.sortMotion(ui, t);

    // 回合起點：這一批動作讓某家進入出牌回合
    const turnStart = this.turnStartOf(i);
    const asked = obs.request && obs.request.seat === this.viewer ? obs.request : null;
    // 影片偶爾晚一兩格才出現你的提示（劇本 prompts 寫實際出現的時間）：之前照別家回合畫，沒有提示、倒數與變暗
    const promptAt = asked ? this.promptStart(snap.at) : snap.at;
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
      if (prompted && !this.promptOf(i - 1).shown) ui.promptOffset = bandInOffset(t - promptAt, human.kind === 'turn');
      // 倒數從提示列出現算起；正中的鬧鐘有時晚幾格才出現（劇本 prompts 的 alarm）
      const left = this.secondsLeft(t, promptAt);
      const shake = this.shakeAgeOf(t, promptAt);
      if (left > 0 && t >= this.alarmStart(snap.at, promptAt)) ui.timer = countdownOf(this.viewer, left, shake);
      ui.turnTimer = left > 0 ? countdownOf(this.viewer, left, shake) : null;
    } else if (obs.phase === 'turn' && playing && turnStart !== null) {
      const left = this.secondsLeft(t, turnStart);
      // 只有你的鬧鐘會搖（別家的圓盤翻成 2 也不動：影片第三局下家 217.447）
      const shake = obs.turnSeat === this.viewer ? this.shakeAgeOf(t, turnStart) : null;
      ui.turnTimer = left > 0 ? countdownOf(obs.turnSeat, left, shake) : null;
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
    // 按下聽（補聽）之後那顆鈕一直暗著，打出牌、提示列滑出時也是（影片第三局 277.219 按下補聽、278.089 打出發）
    if ((prompted || ui.promptLeaving) && this.readyPresses.some((r) => t >= r.press && t < r.at + T.bandOutDelay + T.bandOut)) ui.pressed = 'ready';

    // 你放棄吃碰之後、摸牌之前，手牌維持亮的（影片 96.5、第三局 267.070）
    if (passedAt !== null) ui.handIdle = false;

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
          flyIn: clamp01((age - T.popAppear) / T.popFlyIn),
          flyOut: !life.claimed && t >= life.outAt ? clamp01((t - life.outAt) / T.popFlyOut) : null,
        };
      } else if (!life.claimed) {
        ui.pointerAge = t - life.endAt;
      }
    }

    // 吃碰槓聽的金字；打牌中摸到花是粉紅的「補花」（開場配牌那一批的補花沒有）
    const callout = this.lastEvent(i, (e) => CALLOUT_EVENTS.has(e.type), 1);
    if (callout && playing) {
      const kind = callout.event.type;
      // 補花、聽從那一格就開始（動畫自己的時間軸在畫面那邊），吃碰槓晚 0.03 秒出現
      const own = kind === 'flower' || kind === 'ready';
      const age = t - callout.at - (own ? 0 : T.calloutDelay);
      const seconds = kind === 'flower' ? T.flowerCalloutSeconds : kind === 'ready' ? T.readyCalloutSeconds : T.calloutSeconds;
      if (age >= 0 && age < seconds) {
        const seat = /** @type {number} */ (callout.event.seat);
        const from = callout.snap.steps?.find((s) => s.verb === kind && s.seat === seat)?.motion?.calloutFrom;
        ui.callout = from ? { seat, kind, age, from } : { seat, kind, age };
      }
    }

    // 聽牌圓章：各家宣告後過了幾秒
    /** @type {Record<number, number>} */
    const readyAges = {};
    for (const [seat, at] of this.readyAt) if (t >= at) readyAges[seat] = t - at;
    if (Object.keys(readyAges).length) ui.readyAges = readyAges;

    // 貼圖
    const stickers = this.stickersAt(t);
    if (stickers) ui.stickers = stickers;

    // 自摸之後
    if (phase && obs.result) {
      ui.winSequence = { kind: this.winKind, age: t - /** @type {number} */ (this.winAt), stage: phase.stage, stageAge: phase.stageAge, starts: this.winStarts };
      if (phase.stage === 'settlement') ui.settlement = { result: obs.result, countdown: null };
      if (phase.stage === 'reveal') {
        ui.revealWall = this.revealWall;
        if (phase.stageAge < T.settlementFade) ui.settlement = { result: obs.result, countdown: null, fade: 1 - phase.stageAge / T.settlementFade };
      }
    }
    // 全開看牌之後整桌淡成空桌（劇本 outro：clearAt 起 clearSeconds 秒交叉淡化，之後只剩桌子、人物與狀態列）
    const outro = /** @type {{clearAt:number, clearSeconds:number}|undefined} */ (this.script.outro);
    if (outro && t >= outro.clearAt) ui.clear = clamp01((t - outro.clearAt) / outro.clearSeconds);
    // 別家的手牌到翻開那一刻之前維持背面（別家胡是當格四家一起攤牌）
    const covered = phase && obs.result && t - /** @type {number} */ (this.winAt) < this.revealHandsAt;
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
      out = {
        shown: u.promptMode === 'main' || u.promptMode === 'variants', promptMode: u.promptMode, buttons: { ...u.buttons },
        selectableTiles: u.selectableTiles.slice(), readyStyle: this.readyStyleAt(snap.at), kind: req.kind,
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
    if (mine && coming && coming.pick != null && t >= coming.pick - T.sameKindLead) {
      const tile = /** @type {number} */ (mine.tile);
      // 按住要打的牌時，牌河裡跟它一樣的牌染成淺青色（拿起前 2 格起，到打出那一格為止）
      ui.sameKind = kindOf(tile);
      if (t < coming.pick) return;
      const age = t - coming.pick;
      ui.handMotion = { lifted: tile, spread: clamp01(age / T.gapSpread) };
      if (coming.from) ui.drag = { tile, move: clamp01((age - coming.hold) / coming.move), to: coming.from, lift: coming.lift, liftX: coming.liftX };
      return;
    }
    // 剛放開：手牌從留空位的樣子合攏，摸到的那張從另放的位置在手牌底下滑進去
    const snap = this.snapshots[i];
    const done = snap.events.find((e) => e.type === 'discard' && e.seat === this.viewer);
    const age = t - snap.at;
    if (!done || i === 0 || age >= Math.max(T.closeTo, T.insertTo)) return;
    const before = this.snapshots[i - 1].obs.seats[this.viewer];
    if (!Array.isArray(before.hand)) return;
    ui.handMotion = {
      closing: clamp01((age - T.closeFrom) / (T.closeTo - T.closeFrom)),
      prevMain: before.hand.slice(), prevExtra: before.drawn ?? null, removed: /** @type {number} */ (done.tile),
      insert: clamp01((age - T.insertFrom) / (T.insertTo - T.insertFrom)),
    };
  }

  /** @private @param {Snapshot} snap 這一批是不是你吃碰（明槓） */
  ownClaim(snap) {
    return snap.events.some((e) => OWN_CLAIMS.has(e.type) && e.seat === this.viewer);
  }

  /**
   * 你吃碰（明槓）之後手牌滑到新的位置（ui.meldIn；喊之前的手牌從上一個快照拿）。
   * @private @param {UiState & Record<string, any>} ui @param {number} i @param {number} t
   */
  meldInAt(ui, i, t) {
    const T = REPLAY_TIMING;
    const snap = this.snapshots[i];
    const age = t - snap.at;
    if (i === 0 || age >= T.claimSlideTo || !this.ownClaim(snap)) return;
    const before = this.snapshots[i - 1].obs.seats[this.viewer];
    if (!Array.isArray(before.hand)) return;
    const slide = clamp01((age - T.claimSlideFrom) / (T.claimSlideTo - T.claimSlideFrom));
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
        let outAt = step?.motion?.out ?? at + T.popHold;
        const req = snap.obs.request;
        if (req && req.seat === this.viewer && req.kind !== 'turn' && req.kind !== 'draw') {
          // 輪到你決定吃碰：一直停著；放棄的話等下一家摸牌才飛回牌河
          const drawn = this.snapshots.slice(j + 1).find((s) => s.events.some((ev) => ev.type === 'draw'));
          outAt = Math.max(outAt, drawn ? drawn.at : Infinity);
        }
        let endAt = outAt + T.popLand;
        let claimed = false;
        const after = this.snapshots[j + 1];
        if (after && after.at < endAt && after.events.some((ev) => claims.has(ev.type))) {
          endAt = after.at;
          claimed = true;
        }
        out.set(/** @type {number} */ (e.seq), {
          at, from: step?.motion?.from ?? null, outAt, endAt, claimed, pick: step?.motion?.pick ?? null,
          hold: step?.motion?.hold ?? T.dragHold, lift: step?.motion?.lift ?? null, liftX: step?.motion?.liftX ?? null, move: step?.motion?.move ?? T.dragMove,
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
   * 第 t 秒畫面上的貼圖（劇本的 stickers：[開始, 結束, 座位, 種類們]）。
   * @private @param {number} t
   */
  stickersAt(t) {
    const list = /** @type {Array<[number, number, number, string[], {fadeIn?: number, fadeOut?: number}?]>|undefined} */ (this.script.stickers) ?? [];
    for (const [from, to, seat, kinds, options] of list) {
      if (t >= from && t < to) {
        return { seat, kinds: kinds.slice(), age: t - from, left: to - t, fadeIn: options?.fadeIn ?? STICKER_FADE, fadeOut: options?.fadeOut ?? STICKER_FADE };
      }
    }
    return null;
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
      if (began) return j === 0 ? (this.script.firstTurnAt ?? s.at) : s.at;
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
   * @returns {[number, string, string, {alarm?: number, after?: number}?]|undefined}
   */
  promptEntry(at) {
    const prompts = /** @type {Array<[number, string, string, {alarm?: number, after?: number}?]>|undefined} */ (this.script.prompts);
    return prompts?.find(([pt, , , options]) => Math.abs((options?.after ?? pt) - at) < 0.35);
  }

  /**
   * 你的提示列出現後，正中的鬧鐘什麼時候出現：劇本 prompts 第四欄有 alarm 就照寫，沒有就跟提示列同時。
   * 影片的倒數照樣從提示列出現算（第一局吃 95.119 的鬧鐘 95.276 才出現、第二局碰 118.940 的 119.090 才出現，
   * 5 變 4 仍在提示列出現後第 62 格）。
   * @private @param {number} at 那一批事件的時間 @param {number} promptAt 提示列出現的時間
   */
  alarmStart(at, promptAt) {
    const alarm = this.promptEntry(at)?.[3]?.alarm;
    return alarm === undefined ? promptAt : Math.max(promptAt, snapToFrame(this.script, alarm));
  }

  /**
   * 你的「聽」提示列樣式：劇本有寫就照寫（影片前兩次是吃碰槓聽胡列、之後是補聽／補槓列）。
   * @private @param {number} at
   */
  readyStyleAt(at) {
    return this.promptEntry(at)?.[2] === 'lateReady' ? 'lateReady' : 'ready';
  }

  /**
   * 第 i 個快照以前（含）最後一個符合條件的事件（只看第 from 個快照以後的）。
   * @private @param {number} i @param {(e: GameEvent) => boolean} test @param {number} [from]
   */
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
      discardPop: null,
      callout: null,
      winSequence: null,
      readyStyle: 'ready',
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
