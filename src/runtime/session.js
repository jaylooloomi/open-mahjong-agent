// @ts-check
/**
 * 牌局執行環境：把邏輯層（Match / HandEngine）、Agent、畫面（ViewPort）與節奏（Scheduler）接起來。
 *
 * Session 不 import 任何畫面或排程的具體實作，全部由建構參數注入（見 src/di/profiles.js）。
 * 模式切換時向 modeProvider 取得另一組 view / scheduler：
 *   rendered：畫布 + 真實停頓 + 人類可操作
 *   headless：不繪製 + 全速 + 人類座位由電腦代打
 * 牌局本身（Match、HandEngine）在切換前後是同一個物件，不會重開。
 */
import { CHAT_PHRASES, CHAT_STICKERS } from '../core/contracts.js';
import { idleHumanUi } from './human.js';
import { LiveEffects } from './live-fx.js';
import { opponentsOf } from '../core/opponents.js';
import { INTRO_TIMING, REPLAY_TIMING, WIN_STAGES, revealWallOf, winPhase, winStageStart } from './timing.js';
import { Gate, sleep } from './scheduler.js';
import { LOBBY_FADE_SECONDS, STAKE_ROWS_VISIBLE, stakeAffordable } from '../core/lobby.js';


/** 一般牌局開始時每家的戰力 */
export const START_RATING = 500;
/** 胡牌加的戰力 */
export const RATING_WIN = 30;
/** 有付錢的人扣的戰力 */
export const RATING_LOSS = 9;

/**
 * 一局之後的戰力：胡的人 +30、有付錢（放槍，或別家自摸）的人 −9，最低 0；流局不變。
 * @param {number[]} ratings @param {{type: string, winner: number|null, deltas: number[]}} result
 * @returns {number[]}
 */
export function ratingsAfter(ratings, result) {
  if (result.type !== 'win' || result.winner == null) return ratings.slice();
  return ratings.map((r, seat) => {
    if (seat === result.winner) return r + RATING_WIN;
    return (result.deltas[seat] ?? 0) < 0 ? Math.max(0, r - RATING_LOSS) : r;
  });
}
/** 別家吃碰槓聽時在頭像旁冒出的喊聲 */
const CALLOUTS = Object.freeze({ chow: '吃！', pong: '碰！', kong: '槓！', concealedKong: '槓！', addedKong: '槓！', ready: '聽！' });
/** 對話框停留時間（毫秒） */
const CHAT_BUBBLE_MS = 2600;
const CALLOUT_MS = 1500;
/** 影片特效開著時，結算面板收起後全開看牌停留的秒數 */
const REVEAL_SECONDS = 4;
/** 一將結束後等待配桌的讀取字、配桌畫面停留的秒數（影片 756 秒讀取、756.963–760.0 秒配桌，見 MATCH_END_LAYOUT.matching） */
/** 代打時結算面板與一將總結算只停這麼久（秒）就自動繼續 */
export const AUTO_PLAY_SETTLE_SECONDS = 1;
const MATCH_LOADING_SECONDS = 1.2;
const MATCH_MATCHING_SECONDS = 3.04;
/** 新對手出場字卡停留的秒數（影片 760.1–762.35） */
const OPPONENT_CARD_SECONDS = 2.25;
/** 一將第一局的開場從抓位的骰盤出現前一點起播（view/intro-scenes.js INTRO.trayAt = −4.4） */
const SEAT_DRAW_FROM = -4.5;
/** 流局字樣停留的秒數（影片 1149.78–1153.2） */
const DRAW_SECONDS = 3.4;
/** 全開看牌最後淡成空桌的秒數 */
const CLEAR_SECONDS = 0.8;

/** @typedef {import('../core/contracts.js').Action} Action */
/** @typedef {import('../core/contracts.js').DecisionRequest} DecisionRequest */
/** @typedef {import('../core/contracts.js').Frame} Frame */
/** @typedef {import('../core/contracts.js').GameEvent} GameEvent */
/** @typedef {import('../core/contracts.js').HandResult} HandResult */
/** @typedef {import('../core/contracts.js').HitTarget} HitTarget */
/** @typedef {import('../core/contracts.js').UiState} UiState */
/** @typedef {import('../core/contracts.js').ViewPort} ViewPort */
/** @typedef {import('../core/taiwan/match.js').Match} Match */
/** @typedef {import('../ai/taiwan/bots.js').Agent} Agent */
/** @typedef {import('./scheduler.js').Scheduler} Scheduler */
/** @typedef {import('./scheduler.js').Clock} Clock */
/** @typedef {import('./event-log.js').EventLog} EventLog */
/** @typedef {import('./human.js').HumanController} HumanController */
/** @typedef {import('./human.js').HumanSeatAgent} HumanSeatAgent */
/** @typedef {'rendered'|'headless'} Mode */

/**
 * @typedef {Object} Auditor
 * @property {(hand: import('../core/taiwan/engine.js').HandEngine) => void} afterStep
 * @property {(match: Match, result: HandResult) => void} afterHand
 */

/**
 * @typedef {Object} SessionConfig
 * @property {Mode} mode
 * @property {string} seed                 第一將的種子；之後依序加 #2、#3…
 * @property {number|null} humanSeat       人類座位；null = 四家都是電腦
 * @property {number} viewer               畫面以哪個座位的視角呈現；-1 = 旁觀（全部公開）
 * @property {number|null} matchLimit      跑幾將後停止；null = 一直跑
 * @property {number} settlementSeconds    有畫面時結算面板自動繼續的秒數；0 = 等點擊
 * @property {number} matchEndSeconds      有畫面時一將結束後自動開新將的秒數；0 = 等點擊
 * @property {boolean} autoPlay            人類座位是否由電腦代打
 * @property {number} speed                有畫面時的速度倍率
 * @property {readonly {base:number, perTai:number}[]} [stakes]  回大廳可以選的底台（規則包給）
 * @property {Record<string, any>} [diceIntro]  第二局起擲骰開場的時間（規則包給）
 * @property {Record<string, unknown>} [rules]  規則覆寫（例如 {rounds: 1}）
 * @property {boolean} [claimRaise]        實戰模式：吃碰選單出現時用得到的牌抬高；預設關
 * @property {number} [popupChance]        實戰模式：開新局前跳出廣告／確認框的機率（0–1）；預設 0
 * @property {() => number} [popupRandom]  彈窗用的亂數（測試可注入）
 * @property {boolean} [videoFx]           有畫面時照影片畫打牌特效（出牌放大圈、吃碰槓聽金字、聽牌圓章、別家倒數圓盤）；預設關（瀏覽器預設開）
 */

/**
 * @typedef {Object} MatchOptions
 * @property {string} seed
 * @property {Record<string, unknown>} [rules]
 * @property {number|null} [startingDealer]   固定起始莊家
 * @property {number[][]} [wallOrders]        固定前幾局的牌序
 * @property {number[][]} [diceOrders]        固定前幾局開門的骰子
 * @property {number[]|null} [seatWinds]      固定門風
 * @property {boolean} [drawStep]             打牌後先停在「等摸牌」
 * @property {string[]|null} [names]          這一將四家的名字
 * @property {Record<string, unknown>} [resume]  一將中途的局（劇本第二局起）：局序、連莊
 */

/**
 * 照影片播的一段：播完才 resolve；signal 中止時（停下牌局）要自己收掉。
 * @typedef {(script: import('../core/taiwan/script.js').HandScript, signal: AbortSignal) => Promise<void>} GuideScene
 */

class Aborted extends Error {
  constructor() {
    super('session aborted');
    this.name = 'Aborted';
  }
}

/** @returns {SessionStats} */
function emptyStats() {
  return {
    matches: 0, hands: 0, draws: 0, wins: [0, 0, 0, 0], selfDraws: [0, 0, 0, 0], dealIns: [0, 0, 0, 0],
    taiTotal: 0, maxTai: 0, totals: [0, 0, 0, 0], netTotals: [0, 0, 0, 0], decisions: 0, startedAt: 0, elapsedMs: 0,
  };
}

/**
 * @typedef {Object} SessionStats
 * @property {number} matches      已結束的將數
 * @property {number} hands        已結束的局數
 * @property {number} draws        流局數
 * @property {number[]} wins
 * @property {number[]} selfDraws
 * @property {number[]} dealIns    放槍（含被搶槓、被七搶一）
 * @property {number} taiTotal
 * @property {number} maxTai
 * @property {number[]} totals     跨將累計輸贏
 * @property {number} decisions
 * @property {number} startedAt
 * @property {number} elapsedMs
 */

/**
 * 把四家的暗手、剛摸的牌與暗槓填進某一家的觀察（座位、輪到誰、要做的決定照舊）。看四家手牌用。
 * @param {Match} match @param {import('../core/contracts.js').Observation} observation
 * @param {number|null} [only] 只翻開這一家（null = 全部）
 */
function openSeats(match, observation, only = null) {
  const open = match.observe(-1);
  observation.seats.forEach((s, i) => {
    if (only !== null && i !== only) return;
    s.hand = open.seats[i].hand;
    s.drawn = open.seats[i].drawn;
    s.melds = open.seats[i].melds;
  });
}

export class Session {
  /**
   * @param {Object} deps
   * @param {(options: MatchOptions) => Match} deps.createMatch
   * @param {Agent[]} deps.agents                      四個座位的 Agent（人類座位放 HumanSeatAgent）
   * @param {(mode: Mode) => {view: ViewPort, scheduler: Scheduler}} deps.modeProvider
   * @param {EventLog} deps.eventLog
   * @param {Clock} deps.clock
   * @param {SessionConfig} deps.config
   * @param {HumanController|null} [deps.human]
   * @param {HumanSeatAgent|null} [deps.humanAgent]
   * @param {Auditor|null} [deps.auditor]
   */
  constructor({ createMatch, agents, modeProvider, eventLog, clock, config, human = null, humanAgent = null, auditor = null }) {
    if (agents.length !== 4) throw new RangeError('需要四個座位的 Agent');
    this.createMatch = createMatch;
    this.agents = agents;
    this.modeProvider = modeProvider;
    this.eventLog = eventLog;
    this.clock = clock;
    this.config = { ...config };
    this.human = human;
    this.humanAgent = humanAgent;
    this.auditor = auditor;

    /** @type {Match|null} */
    this.match = null;
    this.matchSerial = 0;
    this.autoPlay = config.autoPlay;
    this.speed = config.speed;
    /** 看四家手牌：只有畫面翻開別家的暗手；電腦與代打照樣看不到 */
    this.peek = Boolean(/** @type {any} */ (config).peek);
    /**
     * 電腦也看牌（研究用，scripts/bot-eval.js --peek／--peek-next）：true = 電腦與代打出牌時看得到三家別家的暗手；
     * 'next' = 只看得到下家的暗手（其餘照看不到時推測） @type {boolean|'next'}
     */
    this.botsPeek = /** @type {any} */ (config).botsPeek === 'next' ? 'next' : Boolean(/** @type {any} */ (config).botsPeek);
    this.gate = new Gate();
    this.panels = { scoreboard: false, settings: false };
    /** @type {{result: HandResult, countdown: number|null}|null} */
    this.settlement = null;
    /**
     * 結算面板左上的看牌切換（影片特效開著、胡牌時）：'list' = 清單看牌（結算面板），'table' = 牌桌看牌（胡牌那一刻的牌桌），
     * 'reveal' = 全開看牌；後兩種按「返回」回清單
     * @type {'list'|'table'|'reveal'}
     */
    this.settlementView = 'list';
    /** 切到全開看牌那一刻（fxNow） */
    this.settlementViewAt = 0;
    /** 結算時剩下的牌牆（全開看牌用） @type {unknown} */
    this.settlementWall = null;
    /**
     * 四家的戰力（一般牌局；整個沙盒開著時累計，換將不歸零）。影片 31 局讀到的規則：胡的人 +30、有付錢的人 −9（最低 0）。
     * 結算面板上照影片往上數／往下扣，面板關掉才記進來。
     */
    this.ratings = [START_RATING, START_RATING, START_RATING, START_RATING];
    /** @type {string|null} */
    this.toastText = null;
    /** @type {unknown} */
    this.toastHandle = null;
    /** 快速聊天：短句選單是否打開、目前的對話框 */
    this.chatOpen = false;
    /** @type {Array<{id:number, seat:number, text:string}>} */
    this.bubbles = [];
    this.bubbleSerial = 0;
    /** @type {(() => void)|null} */
    this.continueWaiter = null;
    /** @type {Error|null} */
    this.error = null;
    this.stats = emptyStats();
    /** @type {GameEvent[]} */
    this.lastEvents = [];
    /** @type {Set<(type: string) => void>} */
    this.listeners = new Set();
    this.abort = new AbortController();
    /** 停止或切換模式時中止，叫醒所有停頓與倒數（每次中止後換新的） */
    this.interrupt = new AbortController();
    /** @type {'settlement'|'matchEnd'|'lobby'|'popup'|null} */
    this.waitingFor = null;
    /** 一將結束按了「回大廳」 */
    this.lobbyWanted = false;
    /** @type {{coins:number, current:number, seconds:number|null, scroll:number, chosen:number|null, chosenAt:number|null}|null} 大廳的狀態 */
    this.lobbyState = null;
    this.matchClosed = false;
    /** 下一將使用的固定牌序與起始莊家（只套用一次） @type {{startingDealer?: number|null, wallOrders?: number[][]}|null} */
    this.pendingScenario = null;
    /**
     * 照劇本「自己打」：這一將的第一局別家照劇本打、你自己打（見 core/taiwan/script.js 的 ScriptGuide）；
     * 畫面照影片顯示劇本的場次、四家資料與別家的倒數圓盤。第一局打完就收起來。
     * @type {import('../core/taiwan/script.js').ScriptGuide|null}
     */
    this.guide = null;
    /** @type {import('../core/taiwan/script.js').ScriptGuide|null} 下一將要用的（newMatch 設定，開局時套用） */
    this.pendingGuide = null;
    /** @type {import('../core/taiwan/engine.js').HandEngine|null} 劇本綁在哪一局 */
    this.guideHand = null;
    /** @type {{turn:number, claim:number}|null} 照劇本打時把你的出牌限時換成劇本的，打完換回來 */
    this.savedTimers = null;
    /** @type {{seat:number, seconds:number}|null} 照劇本打時別家想牌的倒數圓盤 */
    this.botTimer = null;
    /** 上一個照劇本的動作是什麼時候做的（clock 毫秒） */
    this.guideWall = 0;
    /**
     * 照劇本打時開場與結尾照影片播（有畫面時由瀏覽器端提供：重播劇本的那一段，播完才回傳）。
     * opening：開打前的抓位、擲骰、配牌；ending：你跟影片打完時的胡牌過場、結算、全開看牌（取代一般的結算面板）。
     * @type {{opening?: GuideScene, ending?: GuideScene}}
     */
    this.guideScenes = {};
    /** @type {Promise<void>|null} */
    this.loopPromise = null;
    /**
     * 影片特效（出牌放大圈、吃碰槓聽金字、聽牌圓章、別家倒數圓盤）：有畫面時照影片畫，取代「碰！」對話框。
     * fxTime 是特效用的牌局時間（秒）：跟著速度走、暫停時不動。
     */
    this.videoFx = config.videoFx ?? false;
    /** 實戰模式：吃碰選單時用得到的牌抬高 */
    this.claimRaise = config.claimRaise ?? false;
    /** 實戰模式：剩餘張數藍底白字 */
    this.realCounter = config.realCounter ?? false;
    /** 實戰模式：每局結算要按「再玩一局」才開下一局（自己操作時） */
    this.handAgain = config.handAgain ?? false;
    /** 實戰模式：開新局前跳出廣告／確認框的機率 */
    this.popupChance = config.popupChance ?? 0;
    this.popupRandom = config.popupRandom ?? Math.random;
    /** @type {{kind:'ad'|'confirm'}|null} 正在顯示的開局彈窗 */
    this.popup = null;
    this.fx = new LiveEffects();
    this.fxTime = 0;
    this.fxWall = clock.now();
    /**
     * 胡牌過場（影片特效開著時）：胡牌那一刻（特效時間）、自摸或別家胡、各段長度；結算面板收起時清掉。
     * @type {{kind:'tsumo'|'ron', at:number, stages:import('./timing.js').WinStages, starts:Record<string, number>}|null}
     */
    this.winFx = null;
    /** @type {{tile:number, x:number, y:number}|null} 你正用滑鼠拖著的牌（邏輯座標） */
    this.dragging = null;
    /** @type {Record<string, any>|null} 一將結束（影片特效）：總結算、等待配桌、配桌 */
    this.matchEndFx = null;
    /** 配過幾次桌（影片特效：一將結束後配桌，下一將換一批對手；0 = 一開始那桌） */
    this.tableNumber = 0;
    /** @type {string[]|null} 一開始那桌四家的名字（配桌後你的名字照這個） */
    this.baseNames = null;
    /** 這一桌第一局開場前要不要播新對手的出場字卡 */
    this.newTable = false;
    /** @type {{at:number, seat:number}|null} 新對手出場字卡（影片 760.1–762.35 秒） */
    this.cardFx = null;
    /** @type {{at:number}|null} 流局（影片特效）：「流局」字樣出現的時間 */
    this.drawFx = null;
    /** @type {{at:number, order?:number[]|null, from?:Record<number, number>}|null} 開場（影片特效）：玩家資訊面板、面板後面四輪配牌、剩餘張數滑入、補花理牌 */
    this.introFx = null;
    /** @type {{at:number, wall:Array<Array<[number|null, number|null]>>|null}|null} 結算後的全開看牌 */
    this.revealFx = null;

    /** @type {Mode} */
    this.mode = config.mode;
    const { view, scheduler } = modeProvider(config.mode);
    this.view = view;
    this.scheduler = scheduler;
    scheduler.setSpeed?.(this.speed);

    human?.onChange(() => this.refresh());
    human?.onToast((text) => this.toast(text));
  }

  // ------------------------------------------------------------ 生命週期

  /** 開始（或繼續）跑牌局迴圈；回傳迴圈結束的 promise */
  start() {
    if (!this.loopPromise) {
      const signal = this.abort.signal;
      this.loopPromise = this.loop(signal).finally(() => { this.loopPromise = null; });
    }
    return this.loopPromise;
  }

  /** 停止迴圈並等它結束 */
  async stop() {
    this.abort.abort();
    this.wake();
    this.continueWaiter?.();
    this.humanAgent?.cancel();
    this.human?.end();
    const running = this.loopPromise;
    if (running) await running.catch(() => {});
    this.abort = new AbortController();
  }

  /**
   * 重新開一將（可換種子、規則，或用固定牌序重現局面）。
   * guide：照劇本「自己打」（這一將第一局別家照劇本打，你打得跟劇本一樣就一直照劇本走）。
   * @param {{seed?: string, rules?: Record<string, unknown>, scenario?: {startingDealer?: number|null, wallOrders?: number[][], diceOrders?: number[][], seatWinds?: number[]|null, drawStep?: boolean, names?: string[]|null, resume?: Record<string, unknown>}, guide?: import('../core/taiwan/script.js').ScriptGuide|null}} [options]
   */
  async newMatch({ seed, rules, scenario, guide = null } = {}) {
    await this.stop();
    if (seed !== undefined) this.config.seed = String(seed);
    if (rules !== undefined) this.config.rules = { ...rules };
    this.pendingScenario = scenario ?? null;
    this.endGuide();
    this.pendingGuide = guide;
    this.match = null;
    this.matchSerial = 0;
    this.tableNumber = 0;
    this.newTable = false;
    this.baseNames = null;
    this.settlement = null;
    this.settlementView = 'list';
    // 上一將停在過場中途時留下的特效狀態一律清掉
    this.winFx = null;
    this.revealFx = null;
    this.drawFx = null;
    this.cardFx = null;
    this.introFx = null;
    this.matchEndFx = null;
    this.panels = { scoreboard: false, settings: false };
    this.error = null;
    this.gate.resume();
    this.human?.setTimerPaused(false);
    this.notify('newMatch');
    return this.start();
  }

  /** 清空統計 */
  resetStats() {
    this.stats = emptyStats();
    this.notify('stats');
  }

  // ------------------------------------------------------------ 模式與控制

  /** @param {Mode} mode */
  setMode(mode) {
    if (mode !== 'rendered' && mode !== 'headless') throw new RangeError(`未知的模式：${mode}`);
    if (mode === this.mode) return;
    const { view, scheduler } = this.modeProvider(mode);
    this.mode = mode;
    this.view = view;
    this.scheduler = scheduler;
    scheduler.setSpeed?.(this.speed);
    // 中斷目前的停頓／結算倒數，讓新模式的節奏立刻生效
    this.wake();
    if (mode === 'headless') {
      void this.humanAgent?.takeover();
      this.continueWaiter?.();
    }
    this.notify('mode');
    this.refresh();
  }

  /** @param {boolean} on */
  setAutoPlay(on) {
    this.autoPlay = !!on;
    if (this.autoPlay) void this.humanAgent?.takeover();
    // 結算面板或一將總結算正在倒數：開代打就直接跳過
    if (this.autoPlay && (this.waitingFor === 'settlement' || this.waitingFor === 'matchEnd' || this.waitingFor === 'popup')) this.continueWaiter?.();
    this.toast(this.autoPlay ? '已開啟代打' : '已關閉代打，下一步起由你操作');
    this.notify('autoPlay');
    this.refresh();
  }

  /** @param {number} speed */
  setSpeed(speed) {
    if (!(speed > 0)) throw new RangeError('速度必須大於 0');
    this.fxNow();
    this.speed = speed;
    this.scheduler.setSpeed?.(speed);
    this.notify('speed');
    this.refresh();
  }

  pause() {
    this.fxNow();
    this.gate.pause();
    this.human?.setTimerPaused(true);
    this.notify('pause');
    this.refresh();
  }

  resume() {
    this.fxNow();
    this.gate.resume();
    this.human?.setTimerPaused(false);
    this.notify('pause');
    this.refresh();
  }

  togglePause() {
    if (this.gate.paused) this.resume();
    else this.pause();
  }

  /** 暫停中前進一步 */
  step() {
    this.gate.step();
  }

  /** 人類座位是否由真人操作 */
  isManual() {
    return this.mode === 'rendered' && !this.autoPlay && this.config.humanSeat !== null;
  }

  /**
   * 畫面點擊。
   * @param {HitTarget} hit
   */
  handleHit(hit) {
    // 聊天選單打開時，點其他地方先把它收起來（點到的按鈕照常作用）
    if (this.chatOpen && hit?.kind !== 'chat' && hit?.kind !== 'chatPhrase') {
      this.chatOpen = false;
      this.refresh();
    }
    if (!hit) return;
    switch (hit.kind) {
      case 'top':
        if (hit.id === 'autoPlay') this.setAutoPlay(!this.autoPlay);
        else if (hit.id === 'scoreboard') this.togglePanel('scoreboard');
        else if (hit.id === 'settings') this.togglePanel('settings');
        else if (hit.id === 'mode') this.setMode(this.mode === 'rendered' ? 'headless' : 'rendered');
        else if (hit.id === 'pause') this.togglePause();
        return;
      case 'handAgain':
        if (this.waitingFor === 'settlement') this.continueWaiter?.();
        return;
      case 'settlementNext':
        // 實戰模式：只有「再玩一局」能開下一局
        if (this.handAgainOn()) return;
        this.continueWaiter?.();
        return;
      case 'settlementView':
        // 結算面板左上的「清單看牌」「全開看牌」，全開看牌左上的「返回」
        if (this.settlement && this.winFx && (hit.view === 'list' || hit.view === 'table' || hit.view === 'reveal') && hit.view !== this.settlementView) {
          this.settlementView = hit.view;
          this.settlementViewAt = this.fxNow();
          this.refresh();
        }
        return;
      case 'popup':
        // 開局彈窗：按 X、確定或取消都關掉，牌局繼續
        if (this.waitingFor === 'popup') this.continueWaiter?.();
        return;
      case 'matchEndNext':
        if (this.waitingFor === 'matchEnd') this.continueWaiter?.();
        return;
      case 'matchEndLobby':
        // 回大廳：先讀取，之後在大廳選底台再配桌
        if (this.waitingFor === 'matchEnd') {
          this.lobbyWanted = true;
          this.continueWaiter?.();
        }
        return;
      case 'lobbyTable':
      case 'lobbySeconds':
      case 'lobbyScroll':
      case 'lobbyBack':
        this.lobbyHit(hit);
        return;
      case 'dragMove':
        // 拖牌中：那張跟著滑鼠，手牌留空位（畫法照影片的拖牌，見 frame）
        if (this.isManual() && this.human?.ui.selectableTiles.includes(hit.tile)) {
          this.dragging = { tile: hit.tile, x: hit.x, y: hit.y };
          this.refresh();
        }
        return;
      case 'dropTile':
        this.dragging = null;
        if (!this.human?.dropTile(hit.tile)) this.refresh();
        return;
      case 'dragCancel':
        this.dragging = null;
        this.refresh();
        return;
      case 'closePanel':
        this.panels = { scoreboard: false, settings: false };
        if (this.waitingFor === 'matchEnd') this.continueWaiter?.();
        this.refresh();
        return;
      case 'chat':
        this.chatOpen = !this.chatOpen;
        this.refresh();
        return;
      case 'chatSticker': {
        this.chatOpen = false;
        const st = CHAT_STICKERS[hit.index];
        const seat = this.config.humanSeat ?? this.config.viewer;
        if (st && seat != null && seat >= 0) this.fx.send(seat, st.kinds.slice(), this.fxNow());
        this.refresh();
        return;
      }
      case 'chatPhrase': {
        this.chatOpen = false;
        const text = CHAT_PHRASES[hit.index];
        const seat = this.config.humanSeat ?? this.config.viewer;
        if (text && seat != null && seat >= 0) this.say(seat, text);
        else this.refresh();
        return;
      }
      default:
        if (hit.kind === 'button' && this.videoFxOn()) {
          this.fx.press(hit.button, this.fxNow());
          // 照影片：放棄吃碰前「取消」先暗下來幾格才收起（同一次請求還在才放棄）
          if (hit.button === 'cancel' && this.scheduler.realtime) {
            const key = JSON.stringify(this.frame()?.observation?.request ?? null);
            this.refresh();
            const ms = (REPLAY_TIMING.cancelPress * 1000) / this.speed;
            setTimeout(() => {
              if (JSON.stringify(this.frame()?.observation?.request ?? null) === key) this.human?.handleHit(hit);
            }, ms);
            return;
          }
        }
        this.human?.handleHit(hit);
    }
  }

  /** @param {HitTarget} hit */
  handleHover(hit) {
    this.human?.handleHover(hit);
  }

  /**
   * 以程式送出人類座位的動作（外部腳本、鍵盤）。
   * @param {Action} action
   */
  act(action) {
    if (!this.human) throw new Error('沒有人類座位');
    this.human.act(action);
  }

  /** @param {'scoreboard'|'settings'} panel */
  togglePanel(panel) {
    this.panels = { scoreboard: false, settings: false, [panel]: !this.panels[panel] };
    this.refresh();
  }

  /** @param {string} text @param {number} [ms] */
  toast(text, ms = 1800) {
    this.toastText = text;
    if (this.toastHandle !== null) this.clock.clearTimeout(this.toastHandle);
    this.toastHandle = this.clock.setTimeout(() => {
      this.toastHandle = null;
      this.toastText = null;
      this.refresh();
    }, ms);
    this.refresh();
  }

  /**
   * 在某家旁邊冒出對話框，ms 毫秒後消失（同一家的新對話框取代舊的）。
   * @param {number} seat @param {string} text @param {number} [ms] @param {boolean} [redraw] false = 由呼叫者畫
   */
  say(seat, text, ms = CHAT_BUBBLE_MS, redraw = true) {
    const id = ++this.bubbleSerial;
    this.bubbles = [...this.bubbles.filter((b) => b.seat !== seat), { id, seat, text }];
    this.clock.setTimeout(() => {
      const before = this.bubbles.length;
      this.bubbles = this.bubbles.filter((b) => b.id !== id);
      if (this.bubbles.length !== before) this.refresh();
    }, ms);
    if (redraw) this.refresh();
  }

  /** @param {(type: string) => void} fn */
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** @private @param {string} type */
  notify(type) {
    for (const fn of this.listeners) {
      try { fn(type); } catch { /* 監聽者的錯誤不影響牌局 */ }
    }
  }

  // ------------------------------------------------------------ 畫面資料

  /** @returns {UiState} */
  ui() {
    const h = this.human?.ui ?? idleHumanUi();
    return {
      mode: this.mode,
      selectedTile: h.selectedTile,
      hoverTile: h.hoverTile,
      promptMode: h.promptMode,
      buttons: { ...h.buttons },
      variants: h.variants.map((v) => ({ ...v, kinds: v.kinds.slice() })),
      readyCandidates: h.readyCandidates.map((c) => ({ tile: c.tile, waits: c.waits.map((w) => ({ ...w })) })),
      selectableTiles: h.selectableTiles.slice(),
      timer: h.timer ? { ...h.timer } : null,
      autoPlay: this.autoPlay,
      showScoreboard: this.panels.scoreboard,
      showSettings: this.panels.settings,
      ratings: this.ratings.slice(),
      settlement: this.settlement && this.settlementView === 'list' ? { result: this.settlement.result, countdown: this.settlement.countdown } : null,
      toast: this.toastText,
      paused: this.gate.paused,
      speedLabel: `${this.speed}×`,
      discardAnimation: null,
      chat: { open: this.chatOpen, bubbles: this.bubbles.map((b) => ({ seat: b.seat, text: b.text })) },
      claimRaise: this.claimRaise,
      realCounter: this.realCounter,
      handAgain: this.handAgainOn() && this.settlement != null,
      popup: this.popup ? { ...this.popup } : null,
      ...(this.guide ? { video: videoLook(this.guide.script), turnTimer: this.botTimer ? { ...this.botTimer } : null } : {}),
    };
  }

  /**
   * 開場這一格（影片特效）：玩家資訊面板淡入淡出，面板後面每輪每家 4 張配牌，剩餘張數從上方滑入。
   * 配牌中的手牌先照理好的順序一輪輪長出來（補花在開場之後才看得到）。
   * @private @param {import('../core/contracts.js').Observation} observation @param {UiState} ui @returns {Frame}
   */
  introFrame(observation, ui) {
    const T = this.introTiming();
    const rel = T.start + (this.fxNow() - /** @type {{at:number}} */ (this.introFx).at);
    const dealt = T.dealRounds.filter((/** @type {number} */ at) => rel >= at).length;
    const counter = rel >= T.counterAt ? Math.min(1, (rel - T.counterAt) / T.counterSeconds) : null;
    ui.fx = true;
    if (T.kind === 'dice') {
      // 第二局起照影片：空桌、玩家資訊、骰盤與三顆骰子落下、牌牆從骰盤那一端長出來、四輪配牌
      ui.introSpec = { ...T, panelDealer: observation.dealer };
      ui.intro = { kind: 'dice', stage: rel < T.infoIn ? 'empty' : rel < T.infoGone ? 'info' : dealt === 0 ? 'dice' : 'deal', rel, dealt, counter, status: 'current' };
    } else {
      // 一將的第一局照影片：骰盤、三顆骰子落下、東南西北風牌飛向各家（這一局真的門風），之後玩家資訊與配牌
      const v = this.config.viewer < 0 ? 0 : this.config.viewer;
      const windOf = (/** @type {number} */ k) => '東南西北'[observation.seats[(v + k) % 4]?.wind ?? k];
      // 抓位前三家坐的位置跟牌局不一樣（照開門骰子輪一輪），骰子落進骰盤那一格才換到牌局的座位；旁邊標著各自的所在地
      const turn = 1 + ((observation.wall?.dice ?? [1]).reduce((a, d) => a + d, 0) % 2);
      const others = [1, 2, 3].map((k) => (v + k) % 4);
      const at = (/** @type {number} */ k) => others[(k + turn) % 3];
      const seats = { right: at(0), top: at(1), left: at(2) };
      const pinOf = (/** @type {number} */ seat) => {
        const where = String(ui.looks?.[seat]?.location ?? ['台北市', '新北市', '台中市', '高雄市'][seat] ?? '');
        return { text: where, icon: true };
      };
      ui.seatDrawSpec = {
        dice: observation.wall?.dice, winds: { bottom: windOf(0), right: windOf(1), top: windOf(2), left: windOf(3) },
        seats, pins: { top: pinOf(seats.top), right: pinOf(seats.right), left: pinOf(seats.left) },
      };
      ui.intro = { kind: 'seatDraw', stage: rel < T.infoAt ? 'seatDraw' : rel < T.infoEnd ? 'info' : 'deal', rel, dealt, counter, status: 'current' };
    }
    ui.statusPlayers = this.statusPlayersOf(observation);
    const n = 4 * dealt;
    const fx = /** @type {{at:number, order?:number[]|null, from?:Record<number, number>}} */ (this.introFx);
    const sorting = rel >= T.sortAt && fx.order != null;
    if (sorting) {
      // 補花理牌：花牌收到花牌區，每張從配牌的槽位滑到理好的位置（補到的牌從右邊另放的位置；同重播 ui.sort）
      ui.sort = { k: Math.max(0, Math.min(1, (rel - T.sortAt - T.sortDelay) / (T.sortSeconds - T.sortDelay))), from: fx.from ?? {} };
    }
    const obs = {
      ...observation,
      phase: 'deal',
      request: null,
      seats: observation.seats.map((s) => {
        if (sorting) return { ...s, concealedCount: 16, drawn: null, hasDrawnTile: false, melds: [] };
        // 配牌中：你的牌照配到的順序一輪輪長出來（花牌還在手上），別家只看得到張數
        const mine = s.seat === this.config.viewer && fx.order ? fx.order.slice(0, n) : Array.isArray(s.hand) ? s.hand.slice(0, n) : null;
        return { ...s, concealedCount: n, hand: mine, drawn: null, hasDrawnTile: false, flowers: [], melds: [] };
      }),
    };
    return { observation: /** @type {any} */ (obs), ui };
  }

  /**
   * 等特效時間（跟著速度走、暫停時不算）從 from 起過了 seconds 秒：開場、胡牌過場、全開看牌用，暫停時停在那一格。
   * @private @param {number} from @param {number} seconds @param {AbortSignal} signal
   */
  async fxWait(from, seconds, signal) {
    for (;;) {
      await this.gate.wait(signal);
      this.check(signal);
      const left = seconds - (this.fxNow() - from);
      if (left <= 0) return;
      await sleep(this.clock, Math.max(5, Math.min(50, (left * 1000) / this.speed)), signal);
    }
  }

  /**
   * 補花理牌的計畫：你配到的順序（含花牌）與理好之後每張從哪裡滑過來（配牌的槽位；補到的牌 16 起）。
   * @private @param {GameEvent[]} events 開局的事件 @param {import('../core/taiwan/engine.js').HandEngine} hand
   * @returns {{order:number[]|null, from:Record<number, number>}}
   */
  sortPlanOf(events, hand) {
    const v = this.config.viewer;
    const deal = events.find((e) => e.type === 'deal' && e.seat === v);
    const order = /** @type {number[]|undefined} */ (deal?.data?.order);
    if (v < 0 || !order) return { order: null, from: {} };
    const extra = events.filter((e) => e.type === 'draw' && e.seat === v && e.data?.opening).map((e) => /** @type {number} */ (e.tile));
    /** @type {Record<number, number>} */
    const from = {};
    for (const id of hand.players[v].hand) {
      const at = order.indexOf(id);
      from[id] = at >= 0 ? at : 16 + Math.max(0, extra.indexOf(id));
    }
    return { order: order.slice(), from };
  }

  /**
   * 這一局開場的時間：一將的第一局照影片第一局（玩家資訊、四輪配牌），之後照影片第二局的擲骰開場
   * （骰子落點與時間沿用第二局量的，點數是這一局真的開門骰子）。start 是開場從哪一秒起播（rel）。
   * @private @returns {Record<string, any>}
   */
  introTiming() {
    const first = !this.match || this.match.handNumber <= 1;
    if (first) return { ...INTRO_TIMING, start: SEAT_DRAW_FROM };
    const T = { ...INTRO_TIMING, ...this.config.diceIntro };
    return { ...T, start: T.infoIn - 0.1 };
  }

  /**
   * 四家資料面板（開場、戰況）的讀數：名字、幣、這一將的分數與胡牌次數。
   * @private @param {import('../core/contracts.js').Observation} observation
   */
  statusPlayersOf(observation) {
    const m = /** @type {any} */ (observation.match ?? {});
    return [0, 1, 2, 3].map((seat) => ({
      name: observation.seats[seat]?.name ?? `座位${seat}`, level: 1,
      coins: Number(m.startingChips ?? 0) + Number(m.scores?.[seat] ?? 0), score: Number(m.scores?.[seat] ?? 0), rating: this.ratings[seat],
      wins: this.stats.wins[seat],
    }));
  }

  /**
   * 特效用的牌局時間（秒）：從上次呼叫起經過的時間乘上速度，暫停時不動。
   * @returns {number}
   */
  fxNow() {
    const now = this.clock.now();
    if (!this.gate.paused) this.fxTime += ((now - this.fxWall) / 1000) * this.speed;
    this.fxWall = now;
    return this.fxTime;
  }

  /** 這一格要不要照影片畫特效（有畫面、開著影片特效） */
  videoFxOn() {
    return this.videoFx && this.mode === 'rendered';
  }

  /** 開關「看四家手牌」：畫面上別家的暗手與暗槓翻開（只給你看；電腦與代打照樣看不到） @param {boolean} on */
  setPeek(on) {
    this.peek = Boolean(on);
    this.notify('peek');
    this.refresh();
  }

  /**
   * 實戰模式的幾個開關（有給的才改）。
   * @param {{claimRaise?: boolean, popupChance?: number, realCounter?: boolean, handAgain?: boolean}} options
   */
  setRealMode({ claimRaise, popupChance, realCounter, handAgain } = {}) {
    if (handAgain !== undefined) this.handAgain = Boolean(handAgain);
    if (realCounter !== undefined) this.realCounter = Boolean(realCounter);
    if (claimRaise !== undefined) this.claimRaise = Boolean(claimRaise);
    if (popupChance !== undefined) this.popupChance = Math.max(0, Math.min(1, Number(popupChance) || 0));
    this.notify('realMode');
    this.refresh();
  }

  /**
   * 實戰模式：上一局打完、開新局前可能跳出廣告／確認框，要關掉才繼續（只在有畫面、自己操作時）。
   * @private @param {Match} match @param {AbortSignal} signal
   */
  async maybePopup(match, signal) {
    if (!(this.popupChance > 0) || !match.hand || !this.scheduler.realtime || !this.isManual()) return;
    if (this.popupRandom() >= this.popupChance) return;
    this.popup = { kind: this.popupRandom() < 0.5 ? 'ad' : 'confirm' };
    this.refresh();
    this.waitingFor = 'popup';
    try {
      await this.waitForContinue(0, () => {}, signal);
    } finally {
      this.waitingFor = null;
      this.popup = null;
    }
    this.refresh();
  }

  /** 實戰模式的「再玩一局」現在要不要生效（有畫面、自己操作） */
  handAgainOn() {
    return this.handAgain && this.isManual();
  }

  /** 開關影片特效 @param {boolean} on */
  setVideoFx(on) {
    this.videoFx = Boolean(on);
    this.notify('videoFx');
    this.refresh();
  }

  /**
   * 現在有沒有在動的特效（瀏覽器端據此逐格重畫；暫停、無畫面、沒開特效時不用）。
   * @returns {boolean}
   */
  fxMoving() {
    if (!this.videoFxOn() || this.gate.paused || !this.match?.hand) return false;
    return this.fx.moving(this.fxNow()) || this.human?.ui.timer != null || this.winFx != null || this.introFx != null || this.drawFx != null || (this.matchEndFx != null && this.matchEndFx.stage !== 'summary') || this.cardFx != null;
  }

  /** 目前這一格畫面資料；尚未開局時為 null @returns {Frame|null} */
  frame() {
    if (!this.match?.hand) return null;
    const observation = this.match.observe(this.config.viewer);
    if (this.peek && this.config.viewer >= 0) openSeats(this.match, observation);
    const seat = this.config.humanSeat;
    if (seat !== null) observation.seats[seat].autoPlay = this.autoPlay || this.mode === 'headless';
    const ui = this.ui();
    const looks = this.videoFxOn() ? this.tableLooks() : null;
    if (looks) ui.looks = looks;
    if (this.introFx && this.videoFxOn()) return this.introFrame(observation, ui);
    if (this.videoFxOn()) this.fx.apply(ui, this.fxNow(), { viewer: this.config.viewer, observation, botTimer: this.botTimer });
    // 你正拖著要打的牌：跟著滑鼠，手牌留空位、兩邊讓開
    if (this.dragging && ui.selectableTiles.includes(this.dragging.tile)) {
      const d = this.dragging;
      ui.handMotion = { lifted: d.tile, spread: 1 };
      ui.drag = { tile: d.tile, move: 1, to: [d.x, d.y], lift: d.y, liftX: d.x };
    } else this.dragging = null;
    if (this.drawFx && this.videoFxOn()) ui.drawSequence = { age: this.fxNow() - this.drawFx.at };
    if (this.cardFx) {
      const seat = this.cardFx.seat;
      const o = looks?.[seat] ?? {};
      ui.opponentCard = { age: this.fxNow() - this.cardFx.at, seat, name: observation.seats[seat]?.name ?? '', location: o.location ?? '', title: o.title ?? '' };
    }
    if (this.matchEndFx) {
      const me = this.matchEndFx;
      const age = this.fxNow() - me.at;
      ui.matchEnd = { ...me, age };
      if (me.stage === 'lobby' && this.lobbyState) {
        const L = this.lobbyState;
        ui.matchEnd.lobby = { stakes: L.stakes, coins: L.coins, current: L.current, seconds: L.seconds, scroll: L.scroll, chosenAge: L.chosenAt == null ? null : this.fxNow() - L.chosenAt };
      }
    }
    // 戰況：影片的四家資料面板（名字、幣、這一將的分數與胡牌次數）
    if (this.videoFxOn() && this.panels.scoreboard) {
      ui.statusPanel = { alpha: 1 };
      ui.statusPlayers = this.statusPlayersOf(observation);
    }
    if (this.winFx && this.videoFxOn()) {
      const w = this.winFx;
      const age = this.fxNow() - w.at;
      let phase = winPhase(age, w.stages);
      // 結算面板等你按（或倒數）的時候一直停在結算這一段
      if (this.revealFx) phase = { stage: 'reveal', stageAge: this.fxNow() - this.revealFx.at };
      else if (phase.stage === 'reveal' || (this.settlement && phase.stage !== 'settlement')) phase = { stage: 'settlement', stageAge: Math.max(0, age - w.starts.settlement) };
      // 結算面板等你按的時候按了「全開看牌」：停在全開看牌，按「返回」回結算面板
      const peek = !this.revealFx && this.settlement != null && this.settlementView === 'reveal';
      if (peek) {
        phase = { stage: 'reveal', stageAge: this.fxNow() - this.settlementViewAt };
        if (this.settlementWall) ui.revealWall = /** @type {any} */ (this.settlementWall);
        ui.revealBack = true;
      }
      // 牌桌看牌：不蓋結算面板、不變暗，看胡牌那一刻的牌桌（你的整排、別家的副露與牌河），左上「返回」
      if (!this.revealFx && this.settlement != null && this.settlementView === 'table') phase = { stage: 'table', stageAge: this.fxNow() - this.settlementViewAt };
      if (this.revealFx?.wall) ui.revealWall = this.revealFx.wall;
      // 全開看牌最後一秒淡成空桌（影片全開看牌之後整桌淡掉，只剩桌子、人物與狀態列）
      if (this.revealFx) ui.clear = Math.min(1, Math.max(0, phase.stageAge - (REVEAL_SECONDS - CLEAR_SECONDS)) / CLEAR_SECONDS);
      ui.winSequence = { kind: w.kind, age, stage: phase.stage, stageAge: phase.stageAge, starts: w.starts };
    }
    return { observation, ui };
  }

  /** 不帶事件重畫目前狀態（操作回饋、模式切換） */
  refresh() {
    const frame = this.frame();
    if (!frame) return;
    try {
      const done = this.view.present(frame, []);
      if (done && typeof done.catch === 'function') done.catch((error) => this.fail(error));
    } catch (error) {
      this.fail(/** @type {Error} */ (error));
    }
  }

  /** 狀態摘要（工具列、外部 API） */
  status() {
    const stats = this.stats;
    const elapsed = stats.startedAt ? this.clock.now() - stats.startedAt : 0;
    return {
      mode: this.mode,
      paused: this.gate.paused,
      autoPlay: this.autoPlay,
      speed: this.speed,
      seed: this.config.seed,
      matchSeed: this.match?.seed ?? null,
      matchSerial: this.matchSerial,
      handNumber: this.match?.handNumber ?? 0,
      running: this.loopPromise !== null,
      waitingForHuman: this.human?.waiting ?? false,
      error: this.error ? this.error.message : null,
      stats: { ...stats, wins: stats.wins.slice(), selfDraws: stats.selfDraws.slice(), dealIns: stats.dealIns.slice(), totals: stats.totals.slice(), netTotals: stats.netTotals.slice(), elapsedMs: elapsed },
    };
  }

  // ------------------------------------------------------------ 迴圈

  /** @private @param {AbortSignal} signal */
  async loop(signal) {
    if (!this.stats.startedAt) this.stats.startedAt = this.clock.now();
    try {
      while (!signal.aborted) {
        if (this.match?.over) {
          if (!this.matchClosed) {
            this.matchClosed = true;
            await this.finishMatch(this.match, signal);
          }
          if (this.config.matchLimit !== null && this.stats.matches >= this.config.matchLimit) break;
          this.match = null;
        }
        if (!this.match) {
          this.matchSerial++;
          const seed = this.matchSerial === 1 ? this.config.seed : `${this.config.seed}#${this.matchSerial}`;
          const scenario = this.pendingScenario;
          this.pendingScenario = null;
          const names = !scenario?.names ? this.tableNames() : null;
          this.match = this.createMatch({ seed, rules: this.config.rules, ...(names ? { names } : {}), ...(scenario ?? {}) });
          this.endGuide();
          if (this.pendingGuide) this.beginGuide(this.pendingGuide);
          this.pendingGuide = null;
          this.matchClosed = false;
          this.notify('match');
        }
        await this.playHand(this.match, signal);
      }
    } catch (error) {
      if (error instanceof Aborted) return;
      this.fail(/** @type {Error} */ (error));
      throw error;
    } finally {
      this.stats.elapsedMs = this.clock.now() - this.stats.startedAt;
      this.eventLog.flush?.();
    }
  }

  /** @private @param {Error} error */
  fail(error) {
    if (this.error) return;
    this.error = error;
    this.notify('error');
  }

  /** @private @param {AbortSignal} signal */
  check(signal) {
    if (signal.aborted) throw new Aborted();
  }

  /** 叫醒目前所有停頓與倒數 @private */
  wake() {
    this.interrupt.abort();
    this.interrupt = new AbortController();
  }

  /** @private @param {import('./scheduler.js').PaceKind} kind @param {AbortSignal} signal */
  async pace(kind, signal, ms = null) {
    await this.scheduler.pace(kind, this.interrupt.signal, ms);
    this.check(signal);
  }

  /** @private @param {Match} match @param {AbortSignal} signal */
  async playHand(match, signal) {
    let hand = match.hand;
    if (!hand || match.handFinished) {
      // 照劇本打的那一局打完了：下一局起照常
      if (this.guide && this.guideHand) this.endGuide();
      await this.maybePopup(match, signal);
      hand = match.startHand();
      if (this.guide) this.guideHand = hand;
      const opening = await this.flush(match, signal);
      // 照劇本打：開場照影片播完才開打，之後的節奏從這裡算
      if (this.guide) {
        if (!(await this.guideScene('opening', signal))) await this.pace('deal', signal);
      } else if (this.videoFxOn() && this.scheduler.realtime) {
        // 新的一桌：先播新對手的出場字卡（對家），再開場
        if (this.newTable && this.tableNumber > 0) {
          this.newTable = false;
          const v = this.config.viewer < 0 ? 0 : this.config.viewer;
          this.cardFx = { at: this.fxNow(), seat: (v + 2) % 4 };
          try {
            this.refresh();
            await this.fxWait(this.cardFx.at, OPPONENT_CARD_SECONDS, signal);
          } finally {
            this.cardFx = null;
          }
        }
        // 照影片開場：玩家資訊面板、面板後面四輪配牌、剩餘張數滑入，之後才開打
        this.introFx = { at: this.fxNow(), ...this.sortPlanOf(opening, hand) };
        try {
          this.refresh();
          const T = this.introTiming();
          await this.fxWait(this.introFx.at, T.sortAt + T.sortSeconds - T.start, signal);
        } finally {
          this.introFx = null;
        }
        this.refresh();
      } else await this.pace('deal', signal);
      if (this.guide) this.guideWall = this.clock.now();
    }
    const drawnOf = (/** @type {number} */ seat) => hand.players[seat].drawn;
    while (hand.phase !== 'end') {
      await this.gate.wait(signal);
      this.check(signal);
      const requests = hand.pending();
      if (!requests.length) throw new Error(`牌局卡住：階段 ${hand.phase} 沒有待決定的座位`);
      if (requests[0].kind === 'draw') {
        // 劇本模式（drawStep）：打出後先停一下，下一家才摸牌；摸牌不用問電腦或玩家
        // 照劇本打時，打出到下一家摸牌照影片的間隔（最多 2 秒）
        const plannedDraw = this.guidePlan(requests, drawnOf);
        await this.pace('drawTile', signal, plannedDraw ? this.guideWait(requests[0].seat, 2000) : null);
        const draw = { type: /** @type {const} */ ('draw') };
        hand.submit(requests[0].seat, draw);
        this.guideFollow(requests, [draw]);
        this.auditor?.afterStep(hand);
        await this.flush(match, signal);
        continue;
      }
      const planned = this.guidePlan(requests, drawnOf);
      const actions = await Promise.all(requests.map((req) => this.decide(match, req, signal, planned?.get(req.seat) ?? null)));
      this.check(signal);
      this.guideFollow(requests, actions);
      requests.forEach((req, i) => {
        hand.submit(req.seat, actions[i]);
        this.stats.decisions++;
        this.eventLog.write({
          t: 'decision', match: this.matchSerial, hand: match.handNumber, seat: req.seat, kind: req.kind,
          action: actions[i], by: this.agents[req.seat].name,
        });
      });
      this.auditor?.afterStep(hand);
      const events = await this.flush(match, signal);
      if (events.some((e) => e.type === 'chow' || e.type === 'pong' || e.type === 'kong' || e.type === 'robKong')) {
        await this.pace('claim', signal);
      }
    }
    if (match.handFinished) return; // 停止後重新開始時，上一局已結算
    const result = match.finishHand();
    this.auditor?.afterHand(match, result);
    this.record(result);
    this.eventLog.write({ t: 'handEnd', match: this.matchSerial, hand: match.handNumber, seed: match.seed, result: summarize(result) });
    // 跟影片一樣打完：結尾照影片播（胡牌過場、結算、全開看牌），不再跳一般的結算面板
    const followed = this.guide?.done === true && this.guideHand === hand;
    if (followed && (await this.guideScene('ending', signal))) return;
    // 流局（影片特效）：桌面變暗、浪花與「流局」大字，之後全開看牌，不跳一般的流局面板
    if (result.type !== 'win' && this.videoFxOn() && this.scheduler.realtime) {
      try {
        this.drawFx = { at: this.fxNow() };
        this.refresh();
        await this.fxWait(this.drawFx.at, DRAW_SECONDS, signal);
        this.drawFx = null;
        const stages = WIN_STAGES.ron;
        this.winFx = { kind: 'ron', at: this.fxNow(), stages, starts: { reveal: 0 } };
        this.revealFx = { at: this.fxNow(), wall: revealWallOf(match.observe(this.config.viewer).wall, hand.wall.tiles) };
        this.refresh();
        await this.fxWait(this.revealFx.at, REVEAL_SECONDS, signal);
      } finally {
        this.drawFx = null;
        this.winFx = null;
        this.revealFx = null;
      }
      return;
    }
    const scene = result.type === 'win' && this.videoFxOn() && this.scheduler.realtime;
    try {
      // 胡牌過場也在 try 裡：過場中途換將（停止牌局）時 winFx 一樣會清掉，不會留到下一將把手牌畫成整排
      if (scene) await this.winScene(result, signal);
      this.settlementWall = scene ? revealWallOf(match.observe(this.config.viewer).wall, hand.wall.tiles) : null;
      await this.settle(result, signal);
      // 結算面板收起後照影片全開看牌一會兒（四家的牌、剩下的牌牆）
      if (scene && this.winFx && this.videoFxOn()) {
        this.revealFx = { at: this.fxNow(), wall: revealWallOf(match.observe(this.config.viewer).wall, hand.wall.tiles) };
        await this.flush(match, signal);
        await this.fxWait(this.revealFx.at, REVEAL_SECONDS, signal);
      }
    } finally {
      this.winFx = null;
      this.revealFx = null;
    }
  }

  /**
   * 胡牌過場照影片（影片特效開著時）：你自摸是拿牌、大字、推倒整排、橫幅過場；別家胡是亮牌、推倒、橫幅過場。
   * 播完才跳結算面板（面板的進場動畫也照影片）。
   * @private @param {HandResult} result @param {AbortSignal} signal
   */
  async winScene(result, signal) {
    /** @type {'tsumo'|'ron'} */
    const kind = result.winType === 'tsumo' && result.winner === this.config.viewer ? 'tsumo' : 'ron';
    const stages = WIN_STAGES[kind];
    const starts = Object.fromEntries([...stages.map(([stage]) => stage), 'reveal'].map((stage) => [stage, /** @type {number} */ (winStageStart(stages, /** @type {any} */ (stage)))]));
    this.winFx = { kind, at: this.fxNow(), stages, starts };
    this.refresh();
    await this.fxWait(this.winFx.at, starts.settlement, signal);
  }

  /**
   * 照影片播一段（開場或結尾）；有畫面、有提供這一段時播完才回傳 true，不然 false。停止牌局時不等它播完。
   * @private @param {'opening'|'ending'} kind @param {AbortSignal} signal
   */
  async guideScene(kind, signal) {
    const scene = this.guideScenes[kind];
    const guide = this.guide;
    if (!scene || !guide || this.mode !== 'rendered') return false;
    /** @type {Promise<void>} */
    const aborted = new Promise((resolve) => {
      if (signal.aborted) resolve();
      else signal.addEventListener('abort', () => resolve(), { once: true });
    });
    await Promise.race([scene(guide.script, signal), aborted]);
    this.check(signal);
    this.refresh();
    return true;
  }

  /**
   * 照劇本打時開場、結尾照影片播（瀏覽器端提供；沒提供就照一般牌局）。
   * @param {{opening?: GuideScene, ending?: GuideScene}} scenes
   */
  setGuideScenes(scenes) {
    this.guideScenes = { ...scenes };
  }

  /**
   * hint：照劇本打時這一家該怎麼做。電腦座位（與代打中的你）照 hint；你自己打時 hint 只在逾時、改成代打時用。
   * @private @param {Match} match @param {DecisionRequest} req @param {AbortSignal} signal @param {Action|null} [hint] @returns {Promise<Action>}
   */
  async decide(match, req, signal, hint = null) {
    const agent = this.agents[req.seat];
    const manual = agent === this.humanAgent && this.isManual();
    if (!manual && req.kind === 'turn') {
      if (this.guide) await this.guideThink(req.seat, signal);
      else await this.pace('think', signal);
    }
    this.check(signal);
    if (hint && !manual) return hint;
    const obs = match.observe(req.seat);
    // 只有研究用的 botsPeek 才讓電腦（含代打）看到別家的暗手；畫面上的「看四家手牌」只給你看
    if (this.botsPeek) openSeats(match, obs, this.botsPeek === 'next' ? (req.seat + 1) % 4 : null);
    return agent === this.humanAgent && this.humanAgent ? this.humanAgent.decide(obs, req, hint) : agent.decide(obs, req);
  }

  // ------------------------------------------------------------ 照劇本自己打

  /** 劇本每手的秒數（影片第一、二局 5 秒，第三局起 3 秒） @private */
  guideSeconds() {
    return Number(/** @type {any} */ (this.guide?.script)?.turnSeconds ?? 5);
  }

  /** @private @param {import('../core/taiwan/script.js').ScriptGuide} guide */
  beginGuide(guide) {
    this.guide = guide;
    this.guideHand = null;
    const seconds = this.guideSeconds();
    if (this.human && !this.savedTimers) {
      this.savedTimers = { turn: this.human.turnSeconds, claim: this.human.claimSeconds };
      this.human.turnSeconds = seconds;
      this.human.claimSeconds = seconds;
    }
    this.notify('guide');
  }

  /** 收起劇本（打完那一局、重開一將）；你的出牌限時換回來 @private */
  endGuide() {
    if (!this.guide && !this.savedTimers) return;
    this.guide = null;
    this.guideHand = null;
    this.botTimer = null;
    if (this.human && this.savedTimers) {
      this.human.turnSeconds = this.savedTimers.turn;
      this.human.claimSeconds = this.savedTimers.claim;
    }
    this.savedTimers = null;
    this.notify('guide');
  }

  /**
   * 這一批照劇本該怎麼做（座位 → 動作）；沒有在照劇本打、或已經離開劇本時為 null。
   * @private @param {DecisionRequest[]} requests @param {(seat: number) => number|null} drawnOf
   */
  guidePlan(requests, drawnOf) {
    const guide = this.guide;
    if (!guide?.onTrack) return null;
    const planned = guide.plan(requests, drawnOf);
    if (!guide.onTrack) this.leftGuide();
    return planned;
  }

  /**
   * 這一批實際做了什麼：還照劇本時對一下，有一家不一樣就離開劇本（之後別家交回電腦）。
   * @private @param {DecisionRequest[]} requests @param {Action[]} actions
   */
  guideFollow(requests, actions) {
    const guide = this.guide;
    if (!guide?.onTrack) return;
    const moves = guide.moves;
    guide.follow(requests, actions);
    if (guide.moves !== moves) this.guideWall = this.clock.now();
    if (!guide.onTrack) this.leftGuide();
    else if (guide.done) this.notify('guide');
  }

  /** @private */
  leftGuide() {
    this.toast('跟影片打的不一樣了，之後三家改由電腦判斷', 3000);
    this.notify('guide');
  }

  /**
   * 照劇本的這一步離上一個動作還要等多久（1 倍速毫秒）：劇本的間隔扣掉已經過的時間；劇本沒有間隔時為 null。
   * @private @param {number} seat @param {number} [cap]
   */
  guideWait(seat, cap = Infinity) {
    const gap = this.guide?.gapOf(seat);
    if (gap == null) return null;
    return Math.min(cap, Math.max(0, gap * 1000 - this.guideSince()));
  }

  /** 上一個照劇本的動作到現在過了多久（1 倍速毫秒） @private */
  guideSince() {
    return (this.clock.now() - this.guideWall) * (this.speed > 0 ? this.speed : 1);
  }

  /**
   * 照劇本打時別家（與代打中的你）想牌：倒數圓盤（你是鬧鐘）從摸牌起每秒少 1，照影片的間隔出手；
   * 離開劇本後照一般的停頓。
   * @private @param {number} seat @param {AbortSignal} signal
   */
  async guideThink(seat, signal) {
    const seconds = this.guideSeconds();
    const wait = this.guideWait(seat, Math.max(0, seconds * 1000 - 250));
    try {
      if (wait == null) {
        this.botTimer = { seat, seconds };
        this.refresh();
        await this.pace('think', signal);
        return;
      }
      const since = this.guideSince();
      for (let done = 0; ; ) {
        this.botTimer = { seat, seconds: Math.max(1, seconds - Math.floor((since + done) / 1000)) };
        this.refresh();
        if (done >= wait) break;
        const slice = Math.min(1000 - ((since + done) % 1000), wait - done);
        await this.pace('think', signal, slice);
        done += slice;
      }
    } finally {
      if (this.botTimer?.seat === seat) this.botTimer = null;
    }
  }

  /** 照劇本打的狀態（工具列顯示用）；沒有在照劇本打時為 null */
  guideState() {
    const guide = this.guide;
    if (!guide) return null;
    return { id: /** @type {any} */ (guide.script).id, title: String(/** @type {any} */ (guide.script).title ?? ''), onTrack: guide.onTrack, done: guide.done, left: guide.left ? { ...guide.left } : null };
  }

  /** @private @param {Match} match @param {AbortSignal} signal */
  async flush(match, signal) {
    const hand = /** @type {import('../core/taiwan/engine.js').HandEngine} */ (match.hand);
    const events = hand.drainEvents();
    for (const event of events) {
      this.eventLog.write({ t: 'event', match: this.matchSerial, hand: match.handNumber, ...event });
    }
    this.lastEvents = events;
    this.fx.observe(events, this.fxNow(), hand.phase);
    if (this.view.needsFrames !== false) {
      if (!this.videoFxOn()) this.callouts(events);
      const frame = /** @type {Frame} */ (this.frame());
      await this.view.present(frame, events);
    }
    this.check(signal);
    return events;
  }

  /**
   * 別家吃、碰、槓、聽時在頭像旁喊一聲（自己的動作不喊；跟這次事件同一格畫面畫出）。
   * @private @param {GameEvent[]} events
   */
  callouts(events) {
    if (this.mode !== 'rendered') return;
    const viewer = this.config.viewer;
    for (const e of events) {
      const text = CALLOUTS[/** @type {keyof typeof CALLOUTS} */ (e.type)];
      if (!text || e.seat == null || e.seat === viewer || (viewer < 0 && e.seat === 0)) continue;
      this.say(e.seat, text, CALLOUT_MS, false);
    }
  }

  /** @private @param {HandResult} result */
  record(result) {
    const s = this.stats;
    s.hands++;
    for (let i = 0; i < 4; i++) s.totals[i] += result.deltas[i];
    // 扣掉贏家抽成後的實得（rules.feePercent；沒有抽成時和 totals 一樣）
    for (let i = 0; i < 4; i++) s.netTotals[i] += (result.netDeltas ?? result.deltas)[i];
    if (result.type === 'draw' || result.winner === null) {
      s.draws++;
      return;
    }
    s.wins[result.winner]++;
    if (result.winType === 'tsumo') s.selfDraws[result.winner]++;
    if (result.loser !== null) s.dealIns[result.loser]++;
    s.taiTotal += result.tai;
    s.maxTai = Math.max(s.maxTai, result.tai);
  }

  /** @private @param {HandResult} result @param {AbortSignal} signal */
  async settle(result, signal) {
    const realtime = this.scheduler.realtime;
    // 代打時不用看結算：只停一下就進下一局
    // 實戰模式自己操作：不倒數，按「再玩一局」才走；代打照常自動繼續
    const seconds = this.autoPlay ? AUTO_PLAY_SETTLE_SECONDS : this.handAgainOn() ? 0 : this.config.settlementSeconds;
    this.settlement = { result, countdown: realtime && seconds > 0 ? seconds : null };
    this.settlementView = 'list';
    this.notify('settlement');
    await this.flush(/** @type {Match} */ (this.match), signal);
    if (realtime) {
      this.waitingFor = 'settlement';
      await this.waitForContinue(seconds, (left) => {
        if (this.settlement) this.settlement.countdown = left;
      }, signal).finally(() => { this.waitingFor = null; });
    }
    this.settlement = null;
    this.settlementView = 'list';
    this.ratings = ratingsAfter(this.ratings, result);
  }

  /** @private @param {Match} match @param {AbortSignal} signal */
  async finishMatch(match, signal) {
    this.stats.matches++;
    this.eventLog.write({ t: 'matchEnd', match: this.matchSerial, seed: match.seed, scores: match.scores.slice(), hands: match.handNumber });
    this.notify('matchEnd');
    if (!this.scheduler.realtime) return;
    if (this.videoFxOn()) {
      await this.matchEndScene(match, signal);
      return;
    }
    this.panels = { scoreboard: true, settings: false };
    this.toast('這一將結束，點畫面繼續下一將', 4000);
    this.refresh();
    this.waitingFor = 'matchEnd';
    await this.waitForContinue(this.autoPlay ? AUTO_PLAY_SETTLE_SECONDS : this.config.matchEndSeconds, () => {}, signal).finally(() => { this.waitingFor = null; });
    this.panels = { scoreboard: false, settings: false };
  }

  /**
   * 這一桌四家的名字：配過桌就換成新對手（你的名字不變），一開始那桌用設定的名字（null）。
   * @private @returns {string[]|null}
   */
  tableNames() {
    const table = opponentsOf(this.tableNumber);
    if (!table) return null;
    const v = this.config.viewer < 0 ? 0 : this.config.viewer;
    const names = (this.baseNames ?? ['你', '下家', '對家', '上家']).slice();
    table.forEach((o, k) => { names[(v + 1 + k) % 4] = o.name; });
    return names;
  }

  /**
   * 這一桌各座位的人物（ui.looks）：配過桌才有，你的座位維持預設。
   * @private @returns {Array<Record<string, any>|null>|null}
   */
  tableLooks() {
    const table = opponentsOf(this.tableNumber);
    if (!table) return null;
    const v = this.config.viewer < 0 ? 0 : this.config.viewer;
    /** @type {Array<Record<string, any>|null>} */
    const looks = [null, null, null, null];
    table.forEach((o, k) => { looks[(v + 1 + k) % 4] = { avatar: o.avatar, outfit: o.outfit, location: o.location, title: o.title }; });
    return looks;
  }

  /**
   * 一將結束（影片特效）：紅底總結算面板（倒數，按「再玩一局」或時間到就走）→ 等待配桌的讀取字 →
   * 配桌畫面（等的人數一個個減到 0）→ 下一將。時間量自參考影片 756–760 秒。
   * @private @param {Match} match @param {AbortSignal} signal
   */
  async matchEndScene(match, signal) {
    const observation = match.observe(this.config.viewer);
    const rules = /** @type {any} */ (match.rules ?? {});
    // 幣不夠下一將的門檻（影片第九局之後：974 寫「金額不足」、5,217 沒有）；規則沒給就用底的 4 倍
    const minCoins = Number(rules.minCoins ?? (rules.base ?? 100) * 4);
    const players = this.statusPlayersOf(observation).map((p) => ({ ...p, short: Number(p.coins ?? Infinity) < minCoins }));
    const best = Math.max(...match.scores);
    const winners = [0, 1, 2, 3].filter((s) => match.scores[s] === best && best > 0);
    const table = this.tableLine();
    const seconds = this.autoPlay ? AUTO_PLAY_SETTLE_SECONDS : this.config.matchEndSeconds;
    this.matchEndFx = { stage: 'summary', at: this.fxNow(), players, winners, table, countdown: seconds > 0 ? seconds : null };
    try {
      this.refresh();
      this.waitingFor = 'matchEnd';
      await this.waitForContinue(seconds, (left) => {
        if (this.matchEndFx) this.matchEndFx.countdown = left;
        this.refresh();
      }, signal).finally(() => { this.waitingFor = null; });
      const toLobby = this.lobbyWanted;
      this.lobbyWanted = false;
      this.matchEndFx = { ...this.matchEndFx, stage: 'loading', at: this.fxNow(), countdown: null };
      this.refresh();
      await this.fxWait(this.matchEndFx.at, MATCH_LOADING_SECONDS, signal);
      if (toLobby) {
        await this.lobbyScene(signal);
        this.matchEndFx = { ...this.matchEndFx, table: this.tableLine() };
      }
      this.matchEndFx = { ...this.matchEndFx, stage: 'matching', at: this.fxNow() };
      this.refresh();
      await this.fxWait(this.matchEndFx.at, MATCH_MATCHING_SECONDS, signal);
      // 配到新的一桌：下一將換一批對手，開場前播出場字卡（你的名字照舊）
      if (this.tableNumber === 0) this.baseNames = match.names.slice();
      this.tableNumber++;
      this.newTable = true;
    } finally {
      this.matchEndFx = null;
    }
    this.refresh();
  }

  /** 配桌畫面的桌況一行（底、台、圈、秒數） @private @returns {string} */
  tableLine() {
    const rules = /** @type {any} */ (this.config.rules ?? {});
    return `${rules.base ?? 100}底/${rules.perTai ?? 20}台 ${rules.rounds ?? 1}圈/${this.human?.turnSeconds ?? 5}秒 一般局`;
  }

  /**
   * 回大廳選底台（影片第八局之後 874.6–876 秒）：點一列就用那個底與台開下一將（幣不夠的列不能點），
   * 勾選框改出牌秒數（不指定＝維持原本），選好 0.25 秒淡成配桌。沒人點（代打、無畫面）就照原本的底台。
   * @private @param {AbortSignal} signal
   */
  async lobbyScene(signal) {
    const rules = /** @type {any} */ (this.config.rules ?? {});
    const stakes = this.config.stakes ?? [];
    if (!stakes.length) return; // 這種麻將沒有底台可選
    let current = stakes.findIndex((s) => s.base === Number(rules.base ?? 100) && s.perTai === Number(rules.perTai ?? 20));
    if (current < 0) current = stakes.length - 1;
    const seat = this.config.viewer < 0 ? 0 : this.config.viewer;
    const coins = Number(this.matchEndFx?.players?.[seat]?.coins ?? 0);
    const visible = STAKE_ROWS_VISIBLE;
    this.lobbyState = { stakes, coins, current, seconds: null, scroll: Math.max(0, Math.min(stakes.length - visible, current - visible + 1)), chosen: null, chosenAt: null };
    this.matchEndFx = { ...this.matchEndFx, stage: 'lobby', at: this.fxNow() };
    try {
      this.refresh();
      // 等點一列（回大廳是你點的，代打中也等你選）；切到無畫面就照原本的底台
      this.waitingFor = 'lobby';
      await this.waitForContinue(this.mode === 'rendered' ? 0 : 1, () => {}, signal).finally(() => { this.waitingFor = null; });
      const L = this.lobbyState;
      const pick = stakes[L.chosen ?? L.current];
      this.config.rules = { ...rules, base: pick.base, perTai: pick.perTai };
      if (L.seconds != null && this.human) this.human.turnSeconds = L.seconds;
      L.chosenAt = this.fxNow();
      this.refresh();
      await this.fxWait(L.chosenAt, LOBBY_FADE_SECONDS, signal);
    } finally {
      this.lobbyState = null;
    }
  }

  /** 大廳裡的點擊 @private @param {any} hit */
  lobbyHit(hit) {
    const L = this.lobbyState;
    if (!L || this.waitingFor !== 'lobby') return;
    const stakes = this.config.stakes ?? [];
    if (hit.kind === 'lobbyTable') {
      const stake = stakes[hit.index];
      if (!stake || !stakeAffordable(stake, L.coins)) return;
      L.chosen = hit.index;
      L.current = hit.index;
      this.continueWaiter?.();
    } else if (hit.kind === 'lobbySeconds') {
      L.seconds = hit.value ?? null;
    } else if (hit.kind === 'lobbyScroll') {
      L.scroll = Math.max(0, Math.min(stakes.length - STAKE_ROWS_VISIBLE, L.scroll + hit.delta));
    } else if (hit.kind === 'lobbyBack') {
      this.continueWaiter?.();
    }
    this.refresh();
  }

  /**
   * 等玩家點「繼續」、倒數結束、切到無畫面或中止。
   * @private @param {number} seconds @param {(left: number) => void} onTick @param {AbortSignal} signal
   */
  async waitForContinue(seconds, onTick, signal) {
    const stop = this.interrupt.signal;
    let resolved = false;
    /** @type {() => void} */
    let release = () => {};
    const clicked = new Promise((resolve) => {
      release = () => {
        if (resolved) return;
        resolved = true;
        stop.removeEventListener('abort', release);
        resolve(undefined);
      };
    });
    this.continueWaiter = release;
    stop.addEventListener('abort', release, { once: true });
    if (stop.aborted || signal.aborted) release();
    let left = seconds;
    const countdown = async () => {
      while (!resolved && seconds > 0) {
        await sleep(this.clock, 1000, stop);
        if (resolved) return;
        if (this.gate.paused) continue;
        left--;
        onTick(left);
        this.refresh();
        if (left <= 0) release();
      }
    };
    void countdown();
    await clicked;
    this.continueWaiter = null;
    this.check(signal);
  }
}

/**
 * 照劇本打時畫面照影片顯示的資料（場次、四家的名字與幣分戰、所在地、獎勵）：跟重播的 ui.replay 同樣的欄位，
 * 但不帶重播專用的時間軸（開場、換局前讀數），一般牌局的流程（結算面板點了進下一局）照常。
 * @param {any} script
 */
function videoLook(script) {
  return { id: String(script.id), room: script.room ?? null, players: script.players ?? [], reward: Number(script.reward ?? 0) };
}

/** 紀錄用的結果摘要（不含四家亮牌） @param {HandResult} result */
function summarize(result) {
  return {
    type: result.type, winner: result.winner, winType: result.winType, loser: result.loser, tile: result.tile,
    items: result.items, tai: result.tai, dealerTai: result.dealerTai, deltas: result.deltas,
  };
}
