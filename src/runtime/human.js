// @ts-check
/**
 * 人類玩家的操作狀態機。只處理「畫面點到什麼」→「送出哪個合法動作」，不碰畫布。
 * 畫面層把點擊轉成 HitTarget，runtime 交給這裡；這裡更新 UiState 的人類部分並通知重畫。
 */
import { unseenCounts } from '../ai/taiwan/bots.js';
import { waitingKinds } from '../core/analysis.js';
import { countsOfIds, kindOf, nameOf } from '../core/tiles.js';
import { systemClock } from './scheduler.js';

/** @typedef {import('../core/contracts.js').Action} Action */
/** @typedef {import('../core/contracts.js').Observation} Observation */
/** @typedef {import('../core/contracts.js').DecisionRequest} DecisionRequest */
/** @typedef {import('../core/contracts.js').HitTarget} HitTarget */
/** @typedef {import('./scheduler.js').Clock} Clock */

/**
 * UiState 中由人類控制器負責的欄位。
 * @typedef {Object} HumanUi
 * @property {number|null} selectedTile
 * @property {number|null} hoverTile
 * @property {'none'|'main'|'variants'|'ready'} promptMode
 * @property {{chow:boolean, pong:boolean, kong:boolean, ready:boolean, win:boolean, winLabel:'胡'|'自摸', cancel:boolean}} buttons
 * @property {Array<{id:string, label:string, kinds:number[], action:Action}>} variants
 * @property {Array<{tile:number, waits:Array<{kind:number, remaining:number}>}>} readyCandidates
 * @property {number[]} selectableTiles
 * @property {{seat:number, seconds:number}|null} timer
 */

const NO_BUTTONS = Object.freeze({ chow: false, pong: false, kong: false, ready: false, win: false, winLabel: /** @type {'胡'} */ ('胡'), cancel: false });

/** @returns {HumanUi} */
export function idleHumanUi() {
  return {
    selectedTile: null, hoverTile: null, promptMode: 'none', buttons: { ...NO_BUTTONS }, variants: [],
    readyCandidates: [], selectableTiles: [], timer: null,
  };
}

export class HumanController {
  /**
   * @param {Object} [options]
   * @param {number} [options.seat]
   * @param {Clock} [options.clock]
   * @param {number} [options.turnSeconds]   出牌限時，0 = 不限時
   * @param {number} [options.claimSeconds]  吃碰胡限時，0 = 不限時
   * @param {boolean} [options.oneClickDiscard]  單擊直接出牌（預設先點選再點一次才打出）
   * @param {number} [options.autoDiscardMs]   聽牌後自動摸打前的停頓
   * @param {number} [options.discardGapMs]    實戰模式：選起牌之後至少隔這麼久再點才打出（點太快不算）；0 = 不限
   */
  constructor({ seat = 0, clock = systemClock, turnSeconds = 15, claimSeconds = 8, oneClickDiscard = false, autoDiscardMs = 600, discardGapMs = 0 } = {}) {
    this.seat = seat;
    this.clock = clock;
    this.turnSeconds = turnSeconds;
    this.claimSeconds = claimSeconds;
    this.oneClickDiscard = oneClickDiscard;
    this.autoDiscardMs = autoDiscardMs;
    this.discardGapMs = discardGapMs;
    /** 選起牌的時間（clock 毫秒） */
    this.selectedAt = 0;
    /** @type {HumanUi} */
    this.ui = idleHumanUi();
    /** @type {{obs: Observation, req: DecisionRequest, done: (action: Action) => void, hint?: Action|null}|null} */
    this.active = null;
    /** @type {unknown} */
    this.tick = null;
    this.timerPaused = false;
    this.timersEnabled = true;
    /** @type {Set<() => void>} */
    this.changeListeners = new Set();
    /** @type {Set<(text: string) => void>} */
    this.toastListeners = new Set();
  }

  /** @param {() => void} fn */
  onChange(fn) { this.changeListeners.add(fn); return () => this.changeListeners.delete(fn); }
  /** @param {(text: string) => void} fn */
  onToast(fn) { this.toastListeners.add(fn); return () => this.toastListeners.delete(fn); }

  /** @private */
  changed() { for (const fn of this.changeListeners) fn(); }
  /** @private @param {string} text */
  toast(text) { for (const fn of this.toastListeners) fn(text); }

  /** 目前是否在等玩家決定 */
  get waiting() { return this.active !== null; }

  /**
   * 開始等待玩家決定。hint：照劇本打時這一步劇本怎麼做（逾時就照它）。
   * @param {Observation} obs @param {DecisionRequest} req @param {(action: Action) => void} done @param {Action|null} [hint]
   */
  begin(obs, req, done, hint = null) {
    this.end();
    this.active = { obs, req, done, hint };
    const ui = idleHumanUi();
    ui.hoverTile = this.ui.hoverTile;
    const options = req.options;
    if (req.kind === 'turn') {
      const plain = options.filter((o) => o.type === 'discard' && !o.ready);
      const ready = options.filter((o) => o.type === 'discard' && o.ready);
      const kongs = options.filter((o) => o.type === 'concealedKong' || o.type === 'addedKong');
      const tsumo = options.some((o) => o.type === 'tsumo');
      // 參考影片：可以自摸時「聽」不能按；不能自摸時第五顆鈕寫「胡」（灰的）
      ui.buttons = { ...NO_BUTTONS, kong: kongs.length > 0, ready: ready.length > 0 && !tsumo, win: tsumo, winLabel: tsumo ? '自摸' : '胡', cancel: tsumo || kongs.length > 0 || ready.length > 0 };
      ui.promptMode = ui.buttons.cancel ? 'main' : 'none';
      ui.selectableTiles = plain.map((o) => /** @type {{tile:number}} */ (o).tile);
      this.ui = ui;
      // 已聽牌且只能打剛摸的牌：稍等一下讓人看到摸了什麼，再自動摸打
      if (!ui.buttons.cancel && plain.length === 1 && obs.seats[this.seat]?.ready.declared) {
        ui.selectableTiles = [];
        this.tick = this.clock.setTimeout(() => this.finish(plain[0]), this.autoDiscardMs);
        this.changed();
        return;
      }
      this.startTimer(this.turnSeconds);
    } else {
      const has = (/** @type {string} */ type) => options.some((o) => o.type === type);
      ui.buttons = { ...NO_BUTTONS, chow: has('chow'), pong: has('pong'), kong: has('kong'), win: has('ron'), winLabel: '胡', cancel: true };
      ui.promptMode = 'main';
      this.ui = ui;
      this.startTimer(this.claimSeconds);
    }
    this.changed();
  }

  /** 放棄等待（不送出動作），清掉按鈕與計時 */
  end() {
    this.stopTimer();
    this.active = null;
    const hover = this.ui.hoverTile;
    this.ui = idleHumanUi();
    this.ui.hoverTile = hover;
  }

  /** @param {boolean} paused */
  setTimerPaused(paused) {
    this.timerPaused = paused;
  }

  /** @param {boolean} enabled  無畫面或沙盒研究時可關掉計時 */
  setTimersEnabled(enabled) {
    this.timersEnabled = enabled;
    if (!enabled) {
      this.stopTimer();
      if (this.ui.timer) { this.ui.timer = null; this.changed(); }
    }
  }

  /**
   * 處理畫面點擊。回傳 true 表示這個點擊屬於人類控制器。
   * @param {HitTarget} hit
   */
  handleHit(hit) {
    if (!hit || !this.active) return false;
    if (hit.kind === 'handTile') return this.clickTile(hit.tile);
    if (hit.kind === 'button') return this.clickButton(hit.button);
    if (hit.kind === 'variant') {
      const variant = this.ui.variants.find((v) => v.id === hit.id);
      if (variant) this.finish(variant.action);
      return true;
    }
    return false;
  }

  /**
   * 拖牌出牌：放開就直接打出那張（不用先選起）；不能打的照點擊的規則提示。
   * @param {number} tile @returns {boolean} 有沒有打出
   */
  dropTile(tile) {
    const active = this.active;
    if (!active || active.req.kind !== 'turn') return false;
    const ready = this.ui.promptMode === 'ready';
    const option = active.req.options.find((o) => o.type === 'discard' && o.tile === tile && !!o.ready === ready);
    if (!option) {
      this.clickTile(tile);
      return false;
    }
    this.finish(option);
    return true;
  }

  /** @param {HitTarget} hit */
  handleHover(hit) {
    const tile = hit && hit.kind === 'handTile' ? hit.tile : null;
    if (tile === this.ui.hoverTile) return;
    this.ui.hoverTile = tile;
    this.changed();
  }

  /**
   * 直接送出動作（外部程式或鍵盤用）。不合法時丟出錯誤。
   * @param {Action} action
   */
  act(action) {
    if (!this.active) throw new Error('現在不是你的回合');
    const option = this.active.req.options.find((o) => sameShape(o, action));
    if (!option) throw new Error(`不合法的動作：${JSON.stringify(action)}`);
    this.finish(option);
  }

  // ------------------------------------------------------------ 內部

  /** @private @param {number} tile */
  clickTile(tile) {
    const active = /** @type {NonNullable<typeof this.active>} */ (this.active);
    if (active.req.kind !== 'turn') return true;
    const ready = this.ui.promptMode === 'ready';
    const option = active.req.options.find((o) => o.type === 'discard' && o.tile === tile && !!o.ready === ready);
    if (!option) {
      if (ready) this.toast('打出這張不能聽牌');
      else if (active.req.forbiddenDiscards.includes(tile)) this.toast('吃碰後不能打出同一種牌');
      else if (active.obs.seats[this.seat]?.ready.declared) this.toast('聽牌後只能打出剛摸到的牌');
      return true;
    }
    if (this.oneClickDiscard) {
      this.finish(option);
      return true;
    }
    if (this.ui.selectedTile === tile) {
      // 實戰模式：第二下離選起太近不算（跟實戰一樣，連點兩下太快只會選起）
      if (this.discardGapMs > 0 && this.clock.now() - this.selectedAt < this.discardGapMs) return true;
      this.finish(option);
      return true;
    }
    this.ui.selectedTile = tile;
    this.selectedAt = this.clock.now();
    this.changed();
    return true;
  }

  /** @private @param {'chow'|'pong'|'kong'|'ready'|'win'|'cancel'} button */
  clickButton(button) {
    const active = /** @type {NonNullable<typeof this.active>} */ (this.active);
    const options = active.req.options;
    if (!this.ui.buttons[button] && button !== 'cancel') return true;
    switch (button) {
      case 'win': {
        const win = options.find((o) => o.type === 'tsumo' || o.type === 'ron');
        if (win) this.finish(win);
        return true;
      }
      case 'pong': {
        const pong = options.find((o) => o.type === 'pong');
        if (pong) this.finish(pong);
        return true;
      }
      case 'kong': {
        const kongs = options.filter((o) => o.type === 'kong' || o.type === 'concealedKong' || o.type === 'addedKong');
        if (kongs.length === 1) this.finish(kongs[0]);
        else this.showVariants(kongs.map((o) => this.kongVariant(o, active.req)));
        return true;
      }
      case 'chow': {
        const chows = options.filter((o) => o.type === 'chow');
        if (chows.length === 1) this.finish(chows[0]);
        else this.showVariants(chows.map((o) => chowVariant(/** @type {{type:'chow', base:number}} */ (o))));
        return true;
      }
      case 'ready':
        this.enterReady(active.obs, active.req);
        return true;
      case 'cancel':
        this.cancel();
        return true;
      default:
        return true;
    }
  }

  /** @private */
  cancel() {
    const active = /** @type {NonNullable<typeof this.active>} */ (this.active);
    if (this.ui.promptMode === 'variants' || this.ui.promptMode === 'ready') {
      this.ui.promptMode = 'main';
      this.ui.variants = [];
      this.ui.readyCandidates = [];
      this.ui.selectedTile = null;
      if (active.req.kind === 'turn') {
        this.ui.selectableTiles = active.req.options.filter((o) => o.type === 'discard' && !o.ready).map((o) => /** @type {{tile:number}} */ (o).tile);
      }
      this.changed();
      return;
    }
    if (active.req.kind !== 'turn') {
      this.finish({ type: 'pass' });
      return;
    }
    this.ui.promptMode = 'none';
    this.ui.buttons = { ...NO_BUTTONS, winLabel: this.ui.buttons.winLabel };
    this.changed();
  }

  /** @private @param {HumanUi['variants']} variants */
  showVariants(variants) {
    this.ui.promptMode = 'variants';
    this.ui.variants = variants;
    this.changed();
  }

  /** @private @param {Action} option @param {DecisionRequest} req */
  kongVariant(option, req) {
    const kind = option.type === 'kong' ? kindOf(/** @type {number} */ (req.tile)) : /** @type {{kind:number}} */ (option).kind;
    const prefix = option.type === 'concealedKong' ? '暗槓' : option.type === 'addedKong' ? '加槓' : '明槓';
    return { id: `${option.type}-${kind}`, label: `${prefix} ${nameOf(kind)}`, kinds: [kind, kind, kind, kind], action: option };
  }

  /** @private @param {Observation} obs @param {DecisionRequest} req */
  enterReady(obs, req) {
    const me = obs.seats[this.seat];
    const ids = [...(me.hand ?? [])];
    if (me.drawn !== null) ids.push(me.drawn);
    const counts = countsOfIds(ids);
    const need = 5 - me.melds.length;
    const unseen = unseenCounts(obs, this.seat);
    /** @type {Map<number, Array<{kind:number, remaining:number}>>} */
    const waitsByKind = new Map();
    /** @type {HumanUi['readyCandidates']} */
    const candidates = [];
    for (const o of req.options) {
      if (o.type !== 'discard' || !o.ready) continue;
      const k = kindOf(o.tile);
      if (!waitsByKind.has(k)) {
        counts[k]--;
        waitsByKind.set(k, waitingKinds(counts, need).map((w) => ({ kind: w, remaining: unseen[w] })));
        counts[k]++;
      }
      candidates.push({ tile: o.tile, waits: /** @type {Array<{kind:number, remaining:number}>} */ (waitsByKind.get(k)) });
    }
    this.ui.promptMode = 'ready';
    this.ui.readyCandidates = candidates;
    this.ui.selectableTiles = candidates.map((c) => c.tile);
    this.ui.selectedTile = null;
    this.toast('請選一張牌打出並宣告聽牌');
    this.changed();
  }

  /** @private @param {number} seconds */
  startTimer(seconds) {
    this.stopTimer();
    if (!seconds || !this.timersEnabled) {
      this.ui.timer = null;
      return;
    }
    this.ui.timer = { seat: this.seat, seconds };
    const loop = () => {
      this.tick = this.clock.setTimeout(() => {
        if (!this.active || !this.ui.timer) return;
        if (!this.timerPaused) {
          this.ui.timer = { seat: this.seat, seconds: this.ui.timer.seconds - 1 };
          if (this.ui.timer.seconds <= 0) {
            this.timeout();
            return;
          }
          this.changed();
        }
        loop();
      }, 1000);
    };
    loop();
  }

  /** @private */
  stopTimer() {
    if (this.tick !== null) this.clock.clearTimeout(this.tick);
    this.tick = null;
  }

  /** 逾時：照劇本打時照劇本（影片）那一步；不然不做判斷，出牌回合打剛摸的牌，吃碰回合放棄。 @private */
  timeout() {
    const active = this.active;
    if (!active) return;
    if (active.hint) {
      this.toast('逾時，照影片那一步');
      this.finish(active.hint);
      return;
    }
    if (active.req.kind !== 'turn') {
      this.toast('逾時，自動放棄');
      this.finish({ type: 'pass' });
      return;
    }
    const discards = active.req.options.filter((o) => o.type === 'discard' && !o.ready);
    const drawn = active.obs.seats[this.seat]?.drawn ?? null;
    const choice = discards.find((o) => /** @type {{tile:number}} */ (o).tile === this.ui.selectedTile)
      ?? discards.find((o) => /** @type {{tile:number}} */ (o).tile === drawn)
      ?? discards[discards.length - 1];
    this.toast('逾時，自動出牌');
    this.finish(choice);
  }

  /** @private @param {Action} action */
  finish(action) {
    const active = this.active;
    if (!active) return;
    this.end();
    this.changed();
    active.done(action);
  }
}

/** @param {{type:'chow', base:number}} option */
function chowVariant(option) {
  const kinds = [option.base, option.base + 1, option.base + 2];
  return { id: `chow-${option.base}`, label: kinds.map((k) => nameOf(k)).join(''), kinds, action: /** @type {Action} */ (option) };
}

/** 比對兩個動作是否相同（不在乎多餘欄位）。 @param {Action} a @param {Action} b */
function sameShape(a, b) {
  if (a.type !== b.type) return false;
  switch (a.type) {
    case 'discard': return a.tile === /** @type {any} */ (b).tile && !!a.ready === !!(/** @type {any} */ (b).ready);
    case 'concealedKong':
    case 'addedKong': return a.kind === /** @type {any} */ (b).kind;
    case 'chow': return a.base === /** @type {any} */ (b).base;
    default: return true;
  }
}

/**
 * 人類座位的 Agent：手動時等玩家點擊，代打或無畫面時交給電腦。
 * 等待中途改成代打（或切到無畫面）時，takeover() 讓電腦立刻接手這一步。
 */
export class HumanSeatAgent {
  /**
   * @param {Object} options
   * @param {HumanController} options.controller
   * @param {import('../ai/taiwan/bots.js').Agent} options.fallback
   * @param {() => boolean} options.isManual
   */
  constructor({ controller, fallback, isManual }) {
    this.name = '玩家';
    this.controller = controller;
    this.fallback = fallback;
    this.isManual = isManual;
    /** @type {{obs: Observation, req: DecisionRequest, resolve: (a: Action) => void, hint?: Action|null}|null} */
    this.pending = null;
  }

  /**
   * hint：照劇本打時這一步劇本怎麼做（逾時、改成代打時照它）。
   * @param {Observation} obs @param {DecisionRequest} req @param {Action|null} [hint] @returns {Promise<Action>|Action}
   */
  decide(obs, req, hint = null) {
    if (!this.isManual()) return hint ?? this.fallback.decide(obs, req);
    return new Promise((resolve) => {
      this.pending = { obs, req, resolve, hint };
      this.controller.begin(obs, req, (action) => {
        this.pending = null;
        resolve(action);
      }, hint);
    });
  }

  /** 正在等玩家時，改由電腦決定這一步（照劇本打時照劇本） */
  async takeover() {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    this.controller.end();
    pending.resolve(pending.hint ?? await this.fallback.decide(pending.obs, pending.req));
  }

  /** 放棄等待（重新開局時用），送出 pass 或第一個合法動作，呼叫端會丟棄結果 */
  cancel() {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    this.controller.end();
    pending.resolve(pending.req.options.find((o) => o.type === 'pass') ?? pending.req.options[0]);
  }
}
