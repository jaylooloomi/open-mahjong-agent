// @ts-check
/**
 * 劇本：把一局牌（例如從參考影片逐格抄下來的）寫成資料，讓引擎照著走、讓重播照時間走。
 *
 * 劇本內容（見 src/core/taiwan/scripts/）：
 *   - 座位資料、固定門風、莊家、圈風、開門骰子
 *   - 配牌（依發牌順序）、從牌頭依序摸到的牌、從牌尾依序補到的牌 → buildWall 排出整副牌牆
 *   - 時間軸 steps：[秒, 座位, 動作, 參數, 動畫]
 *       draw          摸牌（參數 = 預期摸到的牌，補花時依序列出，例如 'f2 f3 3p'）
 *       discard       打牌（參數 = 牌）；discardReady 打牌並宣告聽牌
 *                     動畫（只影響畫面）：from 出牌放大圈出現的位置、pick 你把那張牌從手牌拖起來的時間、
 *                     out 放大圈開始飛回牌河的時間（沒寫就是打出後固定那麼久）
 *       pong / kong / chow（參數 = 順子最小那張）/ ron / pass   對別人打出的牌
 *       tsumo / concealedKong / addedKong（參數 = 牌）
 *       cancel        只影響畫面：玩家按「取消」收起提示列（之後再出牌）
 *   - 預期結果（測試比對用）
 *
 * 這裡只有純函式與資料，不等時間；照時間走由 runtime 的重播負責。
 */
import { buildWall } from './wall.js';
import { kindFromLabel, kindOf, nameOf, parseKinds } from '../tiles.js';

/** @typedef {import('../contracts.js').Action} Action */
/** @typedef {import('../contracts.js').DecisionRequest} DecisionRequest */

/** 引擎動作（cancel 只影響畫面，不送進引擎） */
export const ENGINE_VERBS = Object.freeze(['draw', 'discard', 'discardReady', 'pong', 'chow', 'kong', 'ron', 'pass', 'tsumo', 'concealedKong', 'addedKong']);
const CLAIM_VERBS = new Set(['pong', 'chow', 'kong', 'ron', 'pass']);
const TURN_VERBS = new Set(['discard', 'discardReady', 'tsumo', 'concealedKong', 'addedKong']);

/**
 * 打牌的畫面動畫（量自參考影片；引擎用不到）。
 * @typedef {Object} StepMotion
 * @property {[number, number]} [from]  出牌放大圈出現的位置（別家：牌架上那張牌；你：拖著的牌放開的地方）
 * @property {number} [pick]            你把那張牌從手牌拖起來的時間（之後到打出前，手牌留一個空位）
 * @property {number} [hold]            拖起後停在原位上方的秒數（影片是真的用滑鼠拖，每次不太一樣；預設 0.05）
 * @property {number} [lift]            拖起後停住時牌中心的 y（跟著手指，每次不太一樣；預設 HAND_DRAG.liftY）
 * @property {number} [liftX]           拖起後停住時牌中心的 x（手指按在牌上哪裡就偏哪邊，常比原位偏右幾 px；預設原位中心）
 * @property {number} [move]            從原位上方移到放開位置的秒數（預設 0.1）
 * @property {Array<[number, number, number]>} [dragPath]  你逐格拖著那張牌的中心：[時間, x, y]…（時間遞增、都在打出之前；
 *                                      兩點之間照直線走，最後一點之後停在那裡到打出。寫了這個就不用 pick／hold／move：
 *                                      拖起的時間是第一點，放大圈從最後一點出現（影片第五局起逐格追拖著的那張）
 * @property {number} [out]             放大圈開始飛回牌河的時間（影片少數幾次比平常早；可以寫到兩格之間）
 * @property {number[]} [outPath]      飛回牌河逐格走到幾成（out 之後第 0、1、2…格；影片少數幾次一頓一頓地飛，照影片逐格量的寫），列完的下一格落進牌河
 * @property {number[]} [inPath]       從出牌處飛到放大圈逐格走到幾成（打出那一格是第 0 格；影片少數幾次一大一小地飛）
 * @property {number} [copy]            手上同種牌有好幾張時打第幾張（由左數、從 0 起；預設摸到的那張，沒有就最左邊那張）
 * @property {number} [press]           你按下提示列那顆鈕的時間（之後到提示列滑出，那顆鈕暗著）：
 *                                      discardReady 按「聽」（補聽）、chow／pong／kong 按吃碰槓、concealedKong／addedKong 按「補槓」
 * @property {number} [toggle]          discardReady：按下聽之後那顆鈕換成「取消聽」的時間（又亮起來，到提示列滑出；影片第八局第 49761 格按、第 49766 格換字）
 * @property {number} [choose]          chow：有好幾種吃法時跳出吃法框的時間（按下吃之後；影片第七局第 39409 格按吃、第 39412 格三個橘框）
 * @property {number} [chosen]          chow：在吃法框裡點下吃法的時間（點的那框先暗、5 格後三框都暗，到吃進來為止）
 * @property {number} [draw]            concealedKong／addedKong：槓完過一下才從牌尾補到牌的時間（影片暗槓七筒晚 6 格；
 *                                      這段時間剩餘張數只少 1、手上沒有摸進來的牌、倒數還沒開始；沒寫就是槓的那一格補到）
 * @property {[number, number]} [calloutFrom]  吃碰槓：喊聲大字從這裡飛到定位（見 CALLOUT.fly；沒寫就在定位放大）
 * @property {number[]} [slidePath]     你吃碰槓之後手牌逐格滑到新位置走到幾成（喊的那一格是第 0 格，最後一格是 1；
 *                                      沒寫照 REPLAY_TIMING.claimSlide，影片少數幾次中間那一格走得不一樣）
 * @property {number[]} [closePath]     你打牌之後手牌合攏、摸到的那張插回去逐格走到幾成（打出那一格是第 0 格，最後一格是 1；
 *                                      沒寫照 REPLAY_TIMING 的 closeFrom–closeTo 等速，影片少數幾次一大一小地走）
 * @property {PutBack} [putBack]        打這張之前先拿起另一張、拖一下又放回手牌（影片第六局打東風之前先拿起南風）
 */

/**
 * 你先拿起來又放回去的那張牌（量自影片第六局第 34782–34839 格）。
 * @typedef {Object} PutBack
 * @property {string} tile                         那張牌（手上只有一張那種牌）
 * @property {Array<[number, number, number]>} path  逐格追到的牌中心 [時間, x, y]：第一點拿起，之後照直線走；
 *                                                最後幾點是放開之後飛回手牌的路，最後一點的下一格牌回到手牌裡
 * @property {number} release                      放開的時間（牌河裡同種牌的淺青色這一格消失，手牌的空位從這時開始合攏）
 */

/**
 * @typedef {Object} ScriptStep
 * @property {number} t        影片時間（秒）
 * @property {number} seat
 * @property {string} verb
 * @property {string} arg
 * @property {number} index    在時間軸的序號
 * @property {StepMotion} [motion]
 */

/**
 * @typedef {Object} HandScript
 * @property {string} id
 * @property {string} [room]          頂列「場次」後面顯示的編號（沒有就顯示 id）
 * @property {number} dealer
 * @property {number} [roundWind]
 * @property {number} [roundHand]     這一圈的第幾局（0 東局、1 南局…；影片第二局是東風南局）
 * @property {number} [dealerStreak]  連莊數
 * @property {number} [handNumber]    這一將的第幾局（從 1 起；狀態列與戰況用）
 * @property {number[]} seatWinds
 * @property {number[]} dice
 * @property {string[]} hands
 * @property {string} draws
 * @property {string} back
 * @property {Record<string, unknown>} [rules]
 * @property {Array<{name:string}>} players
 * @property {number} dealAt
 * @property {Array<[number, number, string, string?, StepMotion?]>} steps
 * @property {number} [fps]  參考影片的格率：時間軸的秒數（含 pick）對齊到最近的一格開始（第 k 格 = k / fps 秒）；
 *   out 不對齊：放大圈飛回是照時間走的動畫，起飛常落在兩格之間（上家 34.619 的二萬在第 2086.1 格起飛）
 */

/**
 * 劇本的秒數對齊到影片最近的一格開始（沒有 fps 就不動）。
 * 逐格量的時間有幾毫秒的誤差；對齊之後，第 k 格畫面的狀態就是第 k 格開始那一刻的狀態。
 * @param {{fps?: number}} script @param {number} t
 */
export function snapToFrame(script, t) {
  const fps = script.fps;
  return fps ? Math.round(t * fps) / fps : t;
}

/**
 * 時間軸整理成物件並檢查格式。
 * @param {HandScript} script
 * @returns {ScriptStep[]}
 */
export function scriptSteps(script) {
  const snap = (/** @type {number} */ v) => snapToFrame(script, v);
  let last = -Infinity;
  return script.steps.map(([raw, seat, verb, arg = '', rawMotion], index) => {
    const t = snap(raw);
    if (!(t >= last)) throw new RangeError(`劇本第 ${index} 步時間倒退：${raw}`);
    last = t;
    if (!Number.isInteger(seat) || seat < 0 || seat > 3) throw new RangeError(`劇本第 ${index} 步座位錯誤`);
    if (verb !== 'cancel' && !ENGINE_VERBS.includes(verb)) throw new RangeError(`劇本第 ${index} 步動作未知：${verb}`);
    if (arg) parseKinds(arg);
    /** @type {StepMotion|undefined} */
    const motion = rawMotion && {
      ...rawMotion,
      ...(rawMotion.pick !== undefined ? { pick: snap(rawMotion.pick) } : {}),
      ...(rawMotion.press !== undefined ? { press: snap(rawMotion.press) } : {}),
      ...(rawMotion.draw !== undefined ? { draw: snap(rawMotion.draw) } : {}),
      ...(rawMotion.toggle !== undefined ? { toggle: snap(rawMotion.toggle) } : {}),
      ...(rawMotion.choose !== undefined ? { choose: snap(rawMotion.choose) } : {}),
      ...(rawMotion.chosen !== undefined ? { chosen: snap(rawMotion.chosen) } : {}),
      ...(Array.isArray(rawMotion.dragPath)
        ? { dragPath: rawMotion.dragPath.map((/** @type {any} */ p) => (Array.isArray(p) ? [snap(p[0]), p[1], p[2]] : p)) }
        : {}),
      ...(rawMotion.putBack && Array.isArray(rawMotion.putBack.path)
        ? {
          putBack: {
            ...rawMotion.putBack,
            path: rawMotion.putBack.path.map((/** @type {any} */ p) => (Array.isArray(p) ? [snap(p[0]), p[1], p[2]] : p)),
            release: Number.isFinite(rawMotion.putBack.release) ? snap(rawMotion.putBack.release) : rawMotion.putBack.release,
          },
        }
        : {}),
    };
    if (motion?.dragPath !== undefined) {
      const path = /** @type {any} */ (motion.dragPath);
      if (verb !== 'discard' && verb !== 'discardReady') throw new RangeError(`劇本第 ${index} 步只有打牌才有拖牌的逐格位置`);
      const ok = Array.isArray(path) && path.length > 0
        && path.every((/** @type {any} */ p, /** @type {number} */ k) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) && (k === 0 || p[0] > path[k - 1][0]))
        && path[path.length - 1][0] < t;
      if (!ok) throw new RangeError(`劇本第 ${index} 步拖牌的逐格位置要寫 [時間, x, y]，時間遞增、都在打出之前`);
    }
    if (motion?.putBack !== undefined) {
      const back = /** @type {any} */ (motion.putBack);
      if (verb !== 'discard' && verb !== 'discardReady') throw new RangeError(`劇本第 ${index} 步只有打牌之前才能拿起又放回`);
      const path = back?.path;
      const ok = typeof back?.tile === 'string' && Array.isArray(path) && path.length > 1
        && path.every((/** @type {any} */ p, /** @type {number} */ k) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) && (k === 0 || p[0] > path[k - 1][0]))
        && Number.isFinite(back.release) && back.release > path[0][0] && back.release <= path[path.length - 1][0];
      if (!ok) throw new RangeError(`劇本第 ${index} 步拿起又放回要寫 tile、path（[時間, x, y]，時間遞增）與 path 範圍內的 release`);
      parseKinds(back.tile);
      const first = motion.dragPath?.[0]?.[0] ?? motion.pick ?? t;
      if (!(path[path.length - 1][0] < first)) throw new RangeError(`劇本第 ${index} 步拿起又放回要在拿起要打的那張之前放回去`);
    }
    if (motion && (motion.pick !== undefined && !(motion.pick < t))) throw new RangeError(`劇本第 ${index} 步拖牌時間要在打出之前`);
    if (motion && (motion.press !== undefined && !(motion.press < t))) throw new RangeError(`劇本第 ${index} 步按聽的時間要在打出之前`);
    if (motion?.toggle !== undefined && !(verb === 'discardReady' && motion.press !== undefined && motion.press < motion.toggle && motion.toggle < t)) {
      throw new RangeError(`劇本第 ${index} 步換成「取消聽」要寫在喊聽（discardReady）、按下聽之後、打出之前`);
    }
    if (motion && (motion.choose !== undefined || motion.chosen !== undefined)) {
      const ok = verb === 'chow' && motion.choose !== undefined && motion.chosen !== undefined
        && (motion.press === undefined || motion.press < motion.choose) && motion.choose < motion.chosen && motion.chosen < t;
      if (!ok) throw new RangeError(`劇本第 ${index} 步選吃法要寫 choose 與 chosen，順序是按吃、跳出吃法框、點吃法、吃進來`);
    }
    if (motion && (motion.out !== undefined && !(motion.out > t))) throw new RangeError(`劇本第 ${index} 步放大圈飛回的時間要在打出之後`);
    if (motion?.outPath !== undefined && (motion.out === undefined || !Array.isArray(motion.outPath) || !motion.outPath.every((v) => v >= 0 && v <= 1))) {
      throw new RangeError(`劇本第 ${index} 步飛回牌河的逐格進度要寫 out，而且每格在 0..1 之間`);
    }
    if (motion?.inPath !== undefined && (!Array.isArray(motion.inPath) || !motion.inPath.every((v) => v >= 0 && v <= 1))) {
      throw new RangeError(`劇本第 ${index} 步飛進放大圈的逐格進度每格要在 0..1 之間`);
    }
    if (motion?.slidePath !== undefined) {
      const path = motion.slidePath;
      if (!['pong', 'chow', 'kong', 'concealedKong'].includes(verb)) throw new RangeError(`劇本第 ${index} 步只有吃碰槓才有手牌滑動的逐格進度`);
      if (!Array.isArray(path) || path.length < 2 || !path.every((v) => v >= 0 && v <= 1) || path[path.length - 1] !== 1) {
        throw new RangeError(`劇本第 ${index} 步手牌滑動的逐格進度每格要在 0..1 之間，最後一格是 1`);
      }
    }
    if (motion?.closePath !== undefined) {
      const path = motion.closePath;
      if (verb !== 'discard' && verb !== 'discardReady') throw new RangeError(`劇本第 ${index} 步只有打牌才有手牌合攏的逐格進度`);
      if (!Array.isArray(path) || path.length < 2 || !path.every((v) => v >= 0 && v <= 1) || path[path.length - 1] !== 1) {
        throw new RangeError(`劇本第 ${index} 步手牌合攏的逐格進度每格要在 0..1 之間，最後一格是 1`);
      }
    }
    if (motion?.draw !== undefined) {
      if (!['kong', 'concealedKong', 'addedKong'].includes(verb)) throw new RangeError(`劇本第 ${index} 步只有槓才有補牌時間`);
      if (!(motion.draw > t)) throw new RangeError(`劇本第 ${index} 步補牌時間要在槓之後`);
      last = motion.draw;
    }
    return motion ? { t, seat, verb, arg, index, motion } : { t, seat, verb, arg, index };
  });
}

/**
 * 依劇本開一將需要的參數（交給 Match / Session.newMatch 的 scenario）。
 * @param {HandScript} script
 */
export function scriptMatchOptions(script) {
  return {
    startingDealer: script.dealer,
    wallOrders: [buildWall({ dealer: script.dealer, hands: script.hands, draws: script.draws, back: script.back, seed: script.id })],
    diceOrders: [script.dice.slice()],
    seatWinds: script.seatWinds.slice(),
    drawStep: true,
    names: script.players.map((p) => p.name),
    // 輸家最多付到 0（劇本玩家資料上的幣）
    bankrolls: script.players.map((p) => Number(p.coins ?? 0)),
    // 一將中途的局（影片第二局起）：局序、連莊照劇本；分數不帶進來（重播的幣、分照劇本的玩家資料）
    resume: { roundWind: script.roundWind ?? 0, roundHand: script.roundHand ?? 0, dealerStreak: script.dealerStreak ?? 0, handsPlayed: (script.handNumber ?? 1) - 1 },
  };
}

/**
 * 把一步劇本換成引擎動作；找不到對應的合法動作時丟出錯誤（劇本與牌局對不上）。
 * @param {ScriptStep} step
 * @param {DecisionRequest} req
 * @param {number|null} [drawn]  那家剛摸的牌（同種牌優先打這張，摸打）
 * @returns {Action}
 */
export function stepAction(step, req, drawn = null) {
  const fail = () => new Error(`劇本第 ${step.index} 步（${step.t}s 座位${step.seat} ${step.verb} ${step.arg}）在牌局裡不合法`);
  const options = req.options;
  switch (step.verb) {
    case 'draw': {
      const option = options.find((o) => o.type === 'draw');
      if (!option) throw fail();
      return option;
    }
    case 'discard':
    case 'discardReady': {
      const kind = kindFromLabel(step.arg);
      const ready = step.verb === 'discardReady';
      const legal = options.filter((o) => o.type === 'discard' && kindOf(o.tile) === kind && !!o.ready === ready);
      if (!legal.length) throw fail();
      // 選項照手牌由左到右的順序（同種牌依編號），摸到的那張在最後
      const copy = step.motion?.copy;
      if (copy !== undefined) return legal[copy] ?? (() => { throw fail(); })();
      return legal.find((o) => /** @type {{tile:number}} */ (o).tile === drawn) ?? legal[0];
    }
    case 'chow': {
      const base = kindFromLabel(step.arg);
      const option = options.find((o) => o.type === 'chow' && o.base === base);
      if (!option) throw fail();
      return option;
    }
    case 'concealedKong':
    case 'addedKong': {
      const kind = kindFromLabel(step.arg);
      const option = options.find((o) => o.type === step.verb && /** @type {{kind:number}} */ (o).kind === kind);
      if (!option) throw fail();
      return option;
    }
    default: {
      const option = options.find((o) => o.type === step.verb);
      if (!option) throw fail();
      return option;
    }
  }
}

/**
 * 依序把引擎的請求對到劇本。每一批請求（同一時間要決定的座位）交給 resolve：
 *   - 摸牌、自己的回合：下一步劇本必須是那家的對應動作
 *   - 別人打牌後（吃碰胡）：劇本接下來寫到的那家照寫的做；沒寫到的座位視為放棄，
 *     放棄的時間 = 下一個不屬於這次吃碰的步驟的時間（影片裡下一家開始摸牌的那一刻）
 */
export class ScriptCursor {
  /** @param {HandScript} script */
  constructor(script) {
    this.script = script;
    this.steps = scriptSteps(script);
    /** 下一步引擎動作的序號 */
    this.position = 0;
  }

  /** 還沒走到的引擎動作 @returns {ScriptStep[]} */
  remaining() {
    return this.steps.slice(this.position).filter((s) => s.verb !== 'cancel');
  }

  /** @private @returns {ScriptStep|null} */
  peek() {
    while (this.position < this.steps.length && this.steps[this.position].verb === 'cancel') this.position++;
    return this.steps[this.position] ?? null;
  }

  /** 劇本是否已經走完 */
  get done() {
    return this.peek() === null;
  }

  /**
   * @param {DecisionRequest[]} requests
   * @param {(seat: number) => number|null} [drawnOf]  各家剛摸的牌（摸打優先）
   * @returns {Array<{seat:number, action:Action, at:number, step:ScriptStep|null}>}
   */
  resolve(requests, drawnOf = () => null) {
    if (!requests.length) return [];
    const first = this.peek();
    if (!first) throw new Error(`劇本已經走完，牌局卻還在等座位 ${requests.map((r) => r.seat).join(',')}`);
    const kind = requests[0].kind;
    if (kind === 'draw' || kind === 'turn') {
      const req = requests[0];
      const verbOk = kind === 'draw' ? first.verb === 'draw' : TURN_VERBS.has(first.verb);
      if (first.seat !== req.seat || !verbOk) {
        throw new Error(`劇本第 ${first.index} 步是座位${first.seat} ${first.verb}，牌局卻輪到座位${req.seat}（${kind}）`);
      }
      this.position = first.index + 1;
      return [{ seat: req.seat, action: stepAction(first, req, drawnOf(req.seat)), at: first.t, step: first }];
    }
    // 吃碰胡、搶槓：收集緊接著的吃碰步驟
    /** @type {ScriptStep[]} */
    const claims = [];
    let i = first.index;
    for (; i < this.steps.length; i++) {
      const s = this.steps[i];
      if (s.verb === 'cancel') continue;
      if (!CLAIM_VERBS.has(s.verb) || !requests.some((r) => r.seat === s.seat) || claims.some((c) => c.seat === s.seat)) break;
      claims.push(s);
    }
    const after = this.steps.slice(i).find((s) => s.verb !== 'cancel') ?? null;
    const passAt = claims.length ? Math.max(...claims.map((c) => c.t)) : (after ? after.t : first.t);
    const out = requests.map((req) => {
      const step = claims.find((c) => c.seat === req.seat) ?? null;
      if (step) return { seat: req.seat, action: stepAction(step, req), at: step.t, step };
      const pass = req.options.find((o) => o.type === 'pass');
      if (!pass) throw new Error(`座位${req.seat} 不能放棄，劇本卻沒寫它的動作`);
      return { seat: req.seat, action: pass, at: passAt, step: null };
    });
    if (claims.length) this.position = claims[claims.length - 1].index + 1;
    return out;
  }
}

/**
 * 兩個動作在牌局上是否等價：打牌只比牌種與是否宣告聽牌（同種牌打哪一張都一樣），吃比順子，槓比牌種。
 * @param {Action} a @param {Action} b
 */
export function sameMove(a, b) {
  if (a.type !== b.type) return false;
  const other = /** @type {any} */ (b);
  switch (a.type) {
    case 'discard': return kindOf(a.tile) === kindOf(other.tile) && !!a.ready === !!other.ready;
    case 'chow': return a.base === other.base;
    case 'concealedKong':
    case 'addedKong': return a.kind === other.kind;
    default: return true;
  }
}

/**
 * 照劇本「自己打」：用劇本同一副牌牆開局，別家照劇本打；你每一步跟劇本一樣（sameMove）就繼續照劇本，
 * 一不一樣就離開劇本，之後別家交回電腦自己判斷（牌牆不變，摸到的牌還是同一副的順序）。
 * 這裡只決定「照劇本該怎麼做」與「有沒有跟上」，不等時間；誰照劇本、誰自己決定由執行環境（Session）處理。
 */
export class ScriptGuide {
  /** @param {HandScript} script */
  constructor(script) {
    this.script = script;
    this.cursor = new ScriptCursor(script);
    /** 還照著劇本走 */
    this.onTrack = true;
    /** @type {{t:number|null, seat:number|null, expected:string|null, reason:string}|null} 離開劇本的那一步 */
    this.left = null;
    /** @private @type {Map<number, {action: Action, step: ScriptStep|null}>|null} 這一批照劇本的動作 */
    this.planned = null;
    /** @private 這一批照劇本之前劇本走到哪（這一批沒做完就停下、再問一次時從這裡重來） */
    this.plannedFrom = 0;
    /** 上一個真的動作（摸、打、吃碰槓胡；不算放棄）在劇本裡的時間；開打前是開場播完、輪到莊家的時間 @type {number|null} */
    this.lastAt = /** @type {any} */ (script).playAt ?? script.dealAt ?? null;
    /** 走過幾個真的動作（執行環境靠它知道 lastAt 什麼時候更新） */
    this.moves = 0;
  }

  /**
   * 這一批照劇本的那一家，劇本裡離上一個動作隔幾秒（別家想牌、下一家摸牌照影片的節奏）；
   * 劇本沒寫這一家的動作（放棄）或還沒有上一個動作時為 null。
   * @param {number} seat
   */
  gapOf(seat) {
    const step = this.planned?.get(seat)?.step;
    if (!this.onTrack || !step || this.lastAt == null) return null;
    return Math.max(0, step.t - this.lastAt);
  }

  /** 劇本是否已經照著走完 */
  get done() {
    return this.onTrack && this.cursor.done;
  }

  /**
   * 這一批請求照劇本該怎麼做（座位 → 動作）；已經離開劇本、或劇本跟牌局對不上時回傳 null（並離開劇本）。
   * @param {DecisionRequest[]} requests
   * @param {(seat: number) => number|null} [drawnOf]  各家剛摸的牌（同種牌優先打這張）
   * @returns {Map<number, Action>|null}
   */
  plan(requests, drawnOf = () => null) {
    // 上一批還沒做（牌局中途停下、接著打）：同一批請求再問一次，劇本退回那一批之前
    if (this.planned) this.cursor.position = this.plannedFrom;
    this.planned = null;
    if (!this.onTrack || !requests.length) return null;
    this.plannedFrom = this.cursor.position;
    try {
      const resolved = this.cursor.resolve(requests, drawnOf);
      this.planned = new Map(resolved.map((r) => [r.seat, { action: r.action, step: r.step }]));
    } catch (error) {
      this.leave(null, null, error instanceof Error ? error.message : String(error));
      return null;
    }
    return new Map([...this.planned].map(([seat, p]) => [seat, p.action]));
  }

  /**
   * 這一批實際做了什麼：有一家跟劇本不一樣就離開劇本。
   * @param {DecisionRequest[]} requests @param {Action[]} actions
   */
  follow(requests, actions) {
    const planned = this.planned;
    this.planned = null;
    if (!this.onTrack || !planned) return;
    requests.forEach((req, i) => {
      const p = planned.get(req.seat);
      if (!this.onTrack || !p || sameMove(p.action, actions[i])) return;
      this.leave(p.step, req.seat, `座位${req.seat} 做的是 ${describe(actions[i])}，劇本是 ${describe(p.action)}`);
    });
    if (!this.onTrack) return;
    const times = [...planned.values()].filter((p) => p.step && p.action.type !== 'pass').map((p) => /** @type {ScriptStep} */ (p.step).t);
    if (times.length) {
      this.lastAt = Math.max(...times);
      this.moves++;
    }
  }

  /** @private @param {ScriptStep|null} step @param {number|null} seat @param {string} reason */
  leave(step, seat, reason) {
    this.onTrack = false;
    this.left = { t: step?.t ?? null, seat: seat ?? step?.seat ?? null, expected: step ? `${step.verb} ${step.arg ?? ''}`.trim() : null, reason };
  }
}

/** @param {Action} a */
function describe(a) {
  const x = /** @type {any} */ (a);
  if (a.type === 'discard') return `打 ${x.tile != null ? nameOf(kindOf(x.tile)) : '?'}${x.ready ? '（聽）' : ''}`;
  if (a.type === 'chow') return `吃 ${nameOf(x.base)}`;
  if (a.type === 'concealedKong' || a.type === 'addedKong') return `${a.type} ${nameOf(x.kind)}`;
  return a.type;
}

/**
 * 劇本裡「玩家按取消收起提示列」的時間點（重播時由畫面那一側照時間按）。
 * @param {HandScript} script @param {number} seat
 */
export function cancelTimes(script, seat) {
  return scriptSteps(script).filter((s) => s.verb === 'cancel' && s.seat === seat).map((s) => s.t);
}

/**
 * 劇本裡這一家放棄吃碰的時間點（重播時「取消」鈕先按下、放開那一格收起提示列）。
 * @param {HandScript} script @param {number} seat
 */
export function passTimes(script, seat) {
  return scriptSteps(script).filter((s) => s.verb === 'pass' && s.seat === seat).map((s) => s.t);
}
