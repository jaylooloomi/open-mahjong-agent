// @ts-check
/**
 * 什麼時候響什麼聲音（純資料，Node 可以測）：
 *   eventCues(events)  牌局事件 → 相對於這一格畫面的聲音（一般牌局與重播共用）
 *   LiveCues           一般牌局：事件加上介面變化（提示列出現、結算面板出現）
 *   replayCues(model)  劇本重播整局的聲音時間表（影片秒數）：開場、出牌、提示列、貼圖、自摸之後各段
 *
 * 時間點量自參考影片第一局的音軌（docs/video-hand1.md 的「聲音」）；聲音本身是自己合成的（audio/sfx.js），
 * 報牌與喊聲用瀏覽器內建的語音合成念（audio/engine.js）。
 */
import { kindOf, NAMES } from '../core/tiles.js';
import { REPLAY_TIMING, introTimingOf, winStageStart } from '../runtime/timing.js';
import { fullSecondsOf } from './music.js';
import { INTRO } from '../view/intro-scenes.js';
import { RON_RING } from '../view/win-scenes.js';

/** @typedef {import('../core/contracts.js').GameEvent} GameEvent */
/** @typedef {import('../core/contracts.js').Frame} Frame */
/** @typedef {import('../core/contracts.js').UiState} UiState */
/** @typedef {import('./sfx.js').SoundName} SoundName */

/**
 * @typedef {Object} Cue
 * @property {number} at            秒：eventCues／LiveCues 是相對於這一格畫面，replayCues 是影片秒數
 * @property {SoundName} [sound]    音效
 * @property {string} [voice]       要念的字
 * @property {number} [seat]        哪一家（語音的聲線）
 * @property {number} [pan]         聲像：−1 左 … 1 右
 * @property {number} [gain]
 */

export const AUDIO_TIMING = Object.freeze({
  /**
   * 報牌：牌落桌（喀一聲）後 0.1 秒開口。影片 25 次出牌的平均：喀聲在倒數消失後 0.435 秒（放大圈飛回牌河落下），
   * 報牌在 0.68 秒；語音合成約再晚 0.1–0.2 秒出聲，合起來接近影片的間隔 0.245 秒。
   */
  voiceDelay: 0.1,
  /** 吃碰槓的喊聲：金字出現後 0.2 秒（影片碰 44.8→45.0、61.7→62.0，槓 30.7→31.1） */
  callDelay: 0.2,
  /**
   * 你摸牌後的「叮」：影片六次摸牌（26.5、35.2、58.6、68.3、78.8、96.6）後 +0.28–0.36 秒響起、平均 0.32 秒。
   * 輪到你、出現要不要聽或胡的提示列時，提示鈴跟「叮」同時響（影片 45.11、58.95、96.95）。
   */
  dingDelay: 0.32,
  /** 別人打牌後你可以吃碰胡：出牌（倒數消失）後 0.35 秒響提示鈴（影片 43.469 → 43.83、95.119 → 95.45） */
  alertDelay: 0.35,
  /** 重播：放大圈起飛後 0.1 秒喀一聲（量自影片的聲音包絡，不跟著畫面的飛行時間變） */
  clickAfterOut: 0.1,
  /** 重播：放大圈停 0.335 秒、起飛後 0.1 秒喀一聲（影片 25 次出牌平均 0.435 秒） */
  replayLanding: REPLAY_TIMING.popHold + 0.1,
  /** 一般牌局的飛牌約 0.18 秒（先快後慢），牌落桌時才喀一聲 */
  liveLanding: 0.15,
  /** 自摸：大字出現後 0.05 秒喊「自摸」（語音合成再晚約 0.15 秒出聲，對上影片 98.2 秒開口） */
  winVoice: 0.05,
  /** 過場橫幅出現後 0.276 秒放鞭炮與掌聲（影片第 5982 格 100.17 起橫幅，100.45 起一片連續的歡呼噪音到 104.6） */
  fanfareLead: 0.276,
  /** 結算面板出現後 0.33 秒錢幣聲（影片第 6134 格 102.72 起面板，103.05 起輸家的幣），錢幣聲壓在掌聲底下 */
  coinsLead: 0.33,
  /** 最後一輪配牌落下後 0.2 秒，配樂從頭以完整編制開始（影片 19.97 → 20.17、第二局 118.3） */
  musicAfterDeal: 0.2,
});

/** 一般牌局開局：兩下配牌聲、理牌聲的時間（相對 handStart 那一格） */
const LIVE_OPENING = Object.freeze({ deals: Object.freeze([0, 0.22]), sortAt: 0.5 });

/** 一般牌局開新的一局：配樂從第 −LIVE_MUSIC_LEAD 秒開始播（循環尾段），最後一輪配牌後 0.2 秒剛好接到第 0 秒 */
export const LIVE_MUSIC_LEAD = LIVE_OPENING.deals[LIVE_OPENING.deals.length - 1] + AUDIO_TIMING.musicAfterDeal;

/**
 * 一局的配樂段落：配樂位置 [fullFrom, fullTo) 是完整編制，其他時候只放旋律層。
 * @typedef {{fullFrom: number, fullTo: number}} MusicForm
 */

/** 新的一局的配樂段落（配樂從頭開始的那一刻起 114 拍完整編制） @returns {MusicForm} */
export function handMusicForm() {
  return { fullFrom: 0, fullTo: fullSecondsOf() };
}

/**
 * 劇本重播的配樂安排：start = 配樂第 0 秒對到影片第幾秒，其餘同 MusicForm。
 * @typedef {MusicForm & {start: number}} MusicPlan
 */

/** 字牌報牌的說法 */
const SPOKEN = /** @type {Record<string, string>} */ ({ 東: '東風', 南: '南風', 西: '西風', 北: '北風', 中: '紅中', 發: '發財', 白: '白板' });

/** 報牌：五萬、三筒、東風、紅中…… @param {number} tile 牌 id */
export function spokenTile(tile) {
  const name = NAMES[kindOf(tile)];
  return SPOKEN[name] ?? name;
}

/** 喊聲 */
export const CALL_WORDS = Object.freeze({
  pong: '碰', chow: '吃', kong: '槓', concealedKong: '槓', addedKong: '槓', robKong: '搶槓',
  ready: '聽', tsumo: '自摸', ron: '胡', flower: '補花', exhaustiveDraw: '流局',
});

/** 聲像：右邊那家偏右、左邊那家偏左 @param {number} seat @param {number} viewer */
export function panOf(seat, viewer) {
  if (seat < 0 || viewer < 0) return 0;
  return [0, 0.5, 0.08, -0.5][(seat - viewer + 4) % 4];
}

/**
 * 牌局事件 → 聲音（at 是相對於這一格畫面的秒數）。
 * @param {GameEvent[]} events
 * @param {{viewer?: number, landing?: number, win?: boolean}} [options]
 *   landing：出牌的喀聲晚多少（一般牌局等飛牌落桌）；win：要不要處理胡牌（重播另外照自摸動畫排）
 * @returns {Cue[]}
 */
export function eventCues(events, { viewer = 0, landing = 0, win = true } = {}) {
  /** @type {Cue[]} */
  const cues = [];
  const T = AUDIO_TIMING;
  const opening = events.some((e) => e.type === 'handStart');
  let flowers = 0;
  if (opening) {
    for (const at of LIVE_OPENING.deals) cues.push({ at, sound: 'deal' });
    cues.push({ at: LIVE_OPENING.sortAt, sound: 'sort' });
  }
  for (const e of events) {
    const seat = e.seat ?? -1;
    const pan = panOf(seat, viewer);
    const data = /** @type {Record<string, any>} */ (e.data ?? {});
    switch (e.type) {
      case 'discard':
        cues.push({ at: landing, sound: 'discard', seat, pan });
        if (data.ready) {
          // 聽的大字跟出牌同時出現：鈴聲與喊「聽」跟著大字，報牌等喊完
          cues.push({ at: 0, sound: 'ready', seat, pan }, { at: T.callDelay, voice: CALL_WORDS.ready, seat, pan });
          cues.push({ at: landing + T.voiceDelay + 0.35, voice: spokenTile(/** @type {number} */ (e.tile)), seat, pan });
        } else {
          cues.push({ at: landing + T.voiceDelay, voice: spokenTile(/** @type {number} */ (e.tile)), seat, pan });
        }
        break;
      case 'draw':
        if (seat === viewer && !opening && !data.opening) cues.push({ at: 0, sound: 'draw', seat, pan }, { at: T.dingDelay, sound: 'ding', seat, pan });
        break;
      case 'flower': {
        // 一次補好幾張花：每張隔 0.15 秒放一下，只喊一聲「補花」
        if (opening) break;
        const k = flowers++;
        cues.push({ at: k * 0.15, sound: 'place', seat, pan });
        if (k === 0) cues.push({ at: T.callDelay, voice: CALL_WORDS.flower, seat, pan });
        break;
      }
      case 'pong':
      case 'chow':
      case 'robKong':
        cues.push({ at: 0, sound: 'callout', seat, pan }, { at: T.callDelay, voice: CALL_WORDS[e.type], seat, pan });
        break;
      case 'kong':
      case 'concealedKong':
      case 'addedKong':
        cues.push({ at: 0, sound: 'kong', seat, pan }, { at: T.callDelay, voice: CALL_WORDS[e.type], seat, pan });
        break;
      case 'win':
        if (win) {
          cues.push({ at: 0, sound: 'tsumo', seat, pan }, { at: T.winVoice, voice: data.winType === 'tsumo' ? CALL_WORDS.tsumo : CALL_WORDS.ron, seat, pan });
        }
        break;
      case 'exhaustiveDraw':
        cues.push({ at: 0, sound: 'drawGame' }, { at: T.callDelay, voice: CALL_WORDS.exhaustiveDraw });
        break;
      default:
        break;
    }
  }
  return cues;
}

/**
 * 提示列這一刻要不要響鈴：新出現的提示列可以吃碰槓胡，或可以宣告聽牌
 * （補聽、補槓的小提示列不響；影片 68.3、78.8 沒有鈴聲）。
 * changed：這一格牌局有新事件（例如你碰了之後馬上換成要不要聽的提示列，中間沒有收起來）。
 * @param {UiState|null} prev @param {UiState} ui @param {boolean} [changed]
 */
export function promptAlert(prev, ui, changed = false) {
  if (ui.promptMode !== 'main' || (prev?.promptMode === 'main' && !changed)) return false;
  // 重播打完牌往右滑走的提示列（promptKind = 上一個請求）不是新的提示列
  if (ui.promptKind) return false;
  if (ui.readyStyle === 'lateReady') return false;
  const b = ui.buttons;
  return Boolean(b && (b.win || b.pong || b.chow || b.kong || b.ready));
}

/** 一般牌局：每一格畫面（與這一格的事件）要響的聲音，at 是相對秒數 */
export class LiveCues {
  constructor() {
    /** @type {UiState|null} */
    this.prev = null;
  }

  /** @param {Frame} frame @param {GameEvent[]} events @returns {Cue[]} */
  next(frame, events) {
    const viewer = frame.observation?.viewer ?? 0;
    const ui = frame.ui;
    const cues = eventCues(events, { viewer, landing: AUDIO_TIMING.liveLanding });
    if (promptAlert(this.prev, ui, events.length > 0)) {
      const turn = frame.observation?.request?.kind === 'turn';
      cues.push({ at: turn ? AUDIO_TIMING.dingDelay : AUDIO_TIMING.alertDelay, sound: 'alert' });
    }
    if (ui.settlement && !this.prev?.settlement) cues.push({ at: 0.1, sound: 'coins' });
    this.prev = ui;
    return cues;
  }

  reset() {
    this.prev = null;
  }
}

/** 開場各段在畫面上的位置 → 聲像 */
const POSITION_PAN = /** @type {Record<string, number>} */ ({ bottom: 0, right: 0.5, top: 0.08, left: -0.5 });

/**
 * 劇本重播整局的聲音時間表（影片秒數，依時間排序）。
 * @param {import('../runtime/taiwan/replay.js').ReplayModel} model
 * @returns {Cue[]}
 */
export function replayCues(model) {
  const script = /** @type {Record<string, any>} */ (model.script);
  const viewer = model.viewer;
  const deal = script.dealAt;
  /** @type {Cue[]} */
  const cues = [];
  const add = (/** @type {number} */ base, /** @type {Cue[]} */ list) => {
    for (const c of list) cues.push({ ...c, at: base + c.at });
  };

  // 開場：抓位（骰子、擺風牌、風牌飛向各家、換座位、牌牆長出來）或擲骰（牌牆長出來、骰子落進骰盤）、四輪配牌、補花理牌
  const opening = introTimingOf(script);
  if (opening.kind === 'dice') {
    const I = { ...INTRO, ...opening };
    cues.push({ at: deal + I.wallAt, sound: 'wall' });
    if (I.roll) cues.push({ at: deal + I.roll.at[0], sound: 'dice' });
  } else if (script.seatDraw) {
    cues.push({ at: deal + INTRO.diceFall, sound: 'dice' });
    for (const w of INTRO.winds) {
      cues.push({ at: deal + w.at, sound: 'place', pan: POSITION_PAN[w.key] });
      cues.push({ at: deal + w.fly, sound: 'swish', pan: POSITION_PAN[w.key] });
    }
    cues.push({ at: deal + INTRO.swapAt, sound: 'whoosh' });
    cues.push({ at: deal + INTRO.wallAt, sound: 'wall' });
  }
  for (const at of opening.dealRounds) cues.push({ at: deal + at, sound: 'deal' });
  cues.push({ at: deal + opening.sortAt, sound: 'sort' });

  // 牌局：每一批事件（第一批是配牌，開場已經處理）
  model.snapshots.forEach((snap, i) => {
    if (i === 0) return;
    // 出牌的喀聲在放大圈落進牌河那一刻（劇本寫了 out 的那幾次早一兩格）
    const out = snap.steps?.find((s) => s.motion?.out !== undefined)?.motion?.out;
    const landing = out !== undefined ? out - snap.at + AUDIO_TIMING.clickAfterOut : AUDIO_TIMING.replayLanding;
    add(snap.at, eventCues(snap.events, { viewer, win: false, landing }));
  });

  // 提示列出現的鈴聲：吃碰胡在提示列出現後 0.12 秒，你的回合（摸牌後）跟「叮」同時
  /** @type {UiState|null} */
  let prevUi = null;
  model.snapshots.forEach((snap, i) => {
    if (i === 0) return;
    // 提示偶爾晚一兩格才出現（劇本 prompts），在出現那一刻看；鈴聲時間還是從出牌算（影片量的）
    const asked = snap.obs.request?.seat === viewer;
    const ui = model.frameAt((asked ? model.promptStart(snap.at) : snap.at) + 1e-3).ui;
    if (promptAlert(prevUi, ui, snap.events.length > 0)) {
      const turn = snap.obs.request?.kind === 'turn';
      cues.push({ at: snap.at + (turn ? AUDIO_TIMING.dingDelay : AUDIO_TIMING.alertDelay), sound: 'alert' });
    }
    prevUi = ui;
  });

  // 貼圖（quiet：同一組貼圖收起後又閃出來一下，不是新傳的，不出聲）
  for (const [start, , seat, , options] of /** @type {Array<[number, number, number, string[], {quiet?: boolean}?]>} */ (script.stickers ?? [])) {
    if (options?.quiet) continue;
    cues.push({ at: start, sound: 'sticker', seat, pan: panOf(seat, viewer) });
  }

  // 胡牌之後：按下的瞬間、大字（刷聲＋定格重擊）與喊聲、過場鞭炮與掌聲、結算錢幣
  // （影片推倒整排 99.6、全開看牌 105.3 都沒有明顯的音效，這裡也不放）
  if (model.winAt != null) {
    const w = model.winAt;
    const winEvent = model.snapshots.flatMap((s) => s.events).find((e) => e.type === 'win');
    const data = /** @type {Record<string, any>} */ (winEvent?.data ?? {});
    const seat = winEvent?.seat ?? viewer;
    const pan = panOf(seat, viewer);
    // 各段的開始照這一局的分段（自摸、別家胡不一樣）；大字：自摸是「自摸」大字那段，別家胡是圓環裡的「胡」字冒出來
    const start = (/** @type {string} */ stage) => w + (winStageStart(model.winStages, stage) ?? 0);
    const text = model.winKind === 'tsumo' ? start('winText') : w + RON_RING.wordAt;
    const cutIn = start('winCutIn');
    const settlement = start('settlement');
    cues.push({ at: w, sound: 'tap', seat, pan });
    cues.push({ at: text, sound: 'tsumo', seat, pan });
    cues.push({ at: text + AUDIO_TIMING.winVoice, voice: data.winType === 'tsumo' ? CALL_WORDS.tsumo : CALL_WORDS.ron, seat, pan });
    cues.push({ at: cutIn + AUDIO_TIMING.fanfareLead, sound: 'fanfare' });
    cues.push({ at: settlement + AUDIO_TIMING.coinsLead, sound: 'coins', gain: 0.6 });
  }

  return cues.filter((c) => c.at >= model.start && c.at <= model.end).sort((a, b) => a.at - b.at);
}

/**
 * 劇本重播的配樂安排：最後一輪配牌落下後 0.2 秒配樂從頭開始（影片 20.17 秒），完整編制 114 拍後退成輕柔段
 * （影片 74.45 秒）；開場動畫時配樂位置是負的，播的是循環尾段的旋律層（含刮奏），正好接進第 0 秒。
 * @param {import('../runtime/taiwan/replay.js').ReplayModel} model
 * @returns {MusicPlan}
 */
export function replayMusic(model) {
  const script = /** @type {Record<string, any>} */ (model.script);
  const lastDeal = Math.max(...introTimingOf(script).dealRounds);
  return { start: script.dealAt + lastDeal + AUDIO_TIMING.musicAfterDeal, ...handMusicForm() };
}

/**
 * 時間表裡 from < at ≤ to 的聲音（cues 已依時間排序）。
 * @param {Cue[]} cues @param {number} from @param {number} to
 */
export function cuesBetween(cues, from, to) {
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].at <= from) lo = mid + 1;
    else hi = mid;
  }
  const out = [];
  for (let i = lo; i < cues.length && cues[i].at <= to; i++) out.push(cues[i]);
  return out;
}
