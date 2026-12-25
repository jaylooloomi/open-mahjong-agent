// @ts-check
/**
 * 一般牌局的影片特效：把重播（runtime/taiwan/replay.js）照影片做的打牌特效搬到真的牌局裡。
 * 重播是影片時間的純函式；這裡改用牌局進行中的時間（秒，跟著速度走、暫停時不動）：
 *   - 出牌放大圈：打出那一刻在出牌那家旁邊放大，停 0.335 秒再飛回牌河；輪到你決定吃碰時一直停著
 *   - 最新那張捨牌的指標：落進牌河後一上一下地跳
 *   - 吃碰槓聽的金字、打牌中摸到花的「補花」字（取代一般牌局的「碰！」對話框）
 *   - 聽牌圓章：各家宣告後的彈出與跳動
 *   - 別家的出牌倒數圓盤（從摸牌或吃碰那一刻起算）與每秒收放的箭頭
 *   - 你的提示列（吃碰槓聽胡）從右邊滑進來、打牌或按完往右滑出；按下的聽、吃、碰、槓一直暗著到滑出
 *   - 聽牌之後你摸到的牌由一隻手拿著（摸到胡牌帶金光）
 *   - 別家傳貼圖（三張一組，約 3 秒）：吃碰槓得手偶爾傳、胡牌時傳；你想太久時上家傳「好久喔」
 *   - 你選起要打的牌：照影片把那張拿起到原位上方，手牌留空位、兩邊讓開
 *   - 你打出之後手牌合攏、摸到的那張從另放的位置滑進去；你吃碰（明槓）之後手牌逐格滑到新的位置
 * 時間常數全部沿用 REPLAY_TIMING，畫法在 view/scene.js（跟重播同一套）。
 */
import { REPLAY_TIMING, arrowBobAt, bandInOffset, flyInAt, flyOutAt } from './timing.js';

/** @typedef {import('../core/contracts.js').GameEvent} GameEvent */
/** @typedef {import('../core/contracts.js').UiState} UiState */
/** @typedef {import('../core/contracts.js').Observation} Observation */

/** 會出大字的事件 */
const CALLOUT_EVENTS = new Set(['pong', 'chow', 'kong', 'concealedKong', 'addedKong', 'ready', 'flower']);
/** 打出的牌被拿走（放大圈當場收起） */
const CLAIM_EVENTS = new Set(['pong', 'chow', 'kong', 'win']);
/** 一家的回合從這些事件開始（倒數起算） */
const TURN_EVENTS = new Set(['draw', 'pong', 'chow', 'kong']);
/** 你吃碰（明槓）之後手牌要滑到新的位置 */
const OWN_CLAIMS = new Set(['pong', 'chow', 'kong']);
/** 貼圖停留的秒數（影片約 3 秒，淡入淡出各 0.1 秒） */
const STICKER_SECONDS = 3;
/** 你想牌超過幾秒，上家傳「好久喔」 */
const SLOW_SECONDS = 8;
/** 聽牌圓章動完之後就不用再一直重畫（秒） */
const READY_SETTLE = 3;

/**
 * @typedef {Object} Pop
 * @property {number} seat
 * @property {number} tile
 * @property {number} at      打出的時間
 * @property {number} outAt   開始飛回牌河
 * @property {number} endAt   落進牌河
 * @property {boolean} claimed 被吃碰槓胡拿走
 */

/**
 * 別家牌架某一格的樣子（打牌前一格記下，給手切的空格與合攏用）。
 * @typedef {{hand:number[]|null, drawn:number|null, concealedCount:number, hasDrawnTile:boolean, meldCount:number}} RackSnapshot
 */

export class LiveEffects {
  constructor() {
    /** @type {Pop|null} */
    this.pop = null;
    /** @type {Map<number, {kind:string, at:number}>} */
    this.calls = new Map();
    /** @type {Map<number, number>} */
    this.readyAt = new Map();
    /** @type {{seat:number, at:number}|null} */
    this.turn = null;
    /** @type {{key:string, at:number}|null} 目前的提示列是哪一次請求、什麼時候出現的 */
    this.prompt = null;
    /** @type {{main:number[], extra:number|null, melds:number}|null} 上一格你的手牌（打出、吃碰時拿來做動畫） */
    this.mine = null;
    /** @type {{at:number, prevMain:number[], prevExtra:number|null, removed:number}|null} */
    /** @type {{seat:number, slot:number, at:number, before:RackSnapshot}|null} 別家打出後牌架的空格與合攏 */
    this.rackOut = null;
    /** @type {Map<number, RackSnapshot>} 上一格看到的別家牌架 */
    this.racks = new Map();
    this.closing = null;
    this.viewer = 0;
    /** @type {{at:number, prevMain:number[], prevExtra:number|null, prevMelds:number}|null} 你吃碰之後手牌滑動 */
    this.meldIn = null;
    /** @type {{tile:number, at:number}|null} 你選起（拿起）要打的牌 */
    this.lift = null;
    /** @type {{seat:number, kinds:string[], at:number}|null} 別家傳的貼圖 */
    this.sticker = null;
    /** 這一回合已經催過你了（同一回合只傳一次） */
    this.nagged = -1;
    /** @type {{button:string, at:number}|null} 你在提示列按下的鈕 */
    this.pressed = null;
    /** @type {Record<string, any>|null} 上一格畫著的提示列（滑出時照原樣畫） */
    this.shown = null;
    /** @type {{at:number, ui:Record<string, any>, pressed:string|null, delay:number}|null} 提示列往右滑出 */
    this.leaving = null;
  }

  /** 新的一局：全部清掉 */
  reset() {
    this.pop = null;
    this.calls.clear();
    this.readyAt.clear();
    this.turn = null;
    this.prompt = null;
    this.mine = null;
    this.closing = null;
    this.rackOut = null;
    this.meldIn = null;
    this.lift = null;
    this.sticker = null;
    this.nagged = -1;
    this.pressed = null;
    this.shown = null;
    this.leaving = null;
  }

  /**
   * 你按下提示列的鈕（取消、聽、吃、碰、槓、胡）。
   * @param {string} button @param {number} t
   */
  press(button, t) {
    this.pressed = { button, at: t };
  }

  /**
   * 某家傳貼圖（你從快速聊天選的）。
   * @param {number} seat @param {string[]} kinds @param {number} t
   */
  send(seat, kinds, t) {
    this.sticker = { seat, kinds, at: t };
  }

  /**
   * 記下這一批事件發生的時間。
   * @param {GameEvent[]} events @param {number} t 牌局時間（秒） @param {string} phase 牌局階段（配牌時的補花不出字）
   */
  observe(events, t, phase) {
    const T = REPLAY_TIMING;
    for (const e of events) {
      const seat = e.seat;
      if (e.type === 'handStart') this.reset();
      if (seat == null) continue;
      if (e.type === 'discard' && e.tile != null) {
        this.pop = { seat, tile: e.tile, at: t, outAt: t + T.popHold, endAt: t + T.popHold + T.popLand, claimed: false };
        this.turn = null;
        if (seat === this.viewer && this.mine) this.closing = { at: t, prevMain: this.mine.main, prevExtra: this.mine.extra, removed: e.tile };
        // 別家：記下打的是牌架上第幾張（剛摸的那張排最後）與打之前的牌架，畫空格與合攏
        const before = this.racks.get(seat);
        const slot = /** @type {any} */ (e.data)?.slot;
        this.rackOut = seat !== this.viewer && before && typeof slot === 'number' ? { seat, slot, at: t, before } : null;
      }
      if (CLAIM_EVENTS.has(e.type) && this.pop && !this.pop.claimed && t < this.pop.endAt) {
        this.pop.claimed = true;
        this.pop.endAt = t;
      }
      if (TURN_EVENTS.has(e.type)) this.turn = { seat, at: t };
      if (OWN_CLAIMS.has(e.type) && seat === this.viewer && this.mine) {
        this.meldIn = { at: t, prevMain: this.mine.main, prevExtra: this.mine.extra, prevMelds: this.mine.melds };
      }
      if (e.type === 'win') this.turn = null;
      if (CALLOUT_EVENTS.has(e.type) && !(e.type === 'flower' && phase === 'deal')) this.calls.set(seat, { kind: e.type, at: t });
      if (e.type === 'ready' && !this.readyAt.has(seat)) this.readyAt.set(seat, t);
      // 別家吃碰槓得手偶爾傳貼圖（照事件序號決定，同一副牌每次一樣）；別家胡一定傳
      if (seat !== this.viewer && ((OWN_CLAIMS.has(e.type) && e.seq % 3 === 0) || e.type === 'win')) {
        this.sticker = { seat, kinds: e.type === 'win' ? ['god', 'tile', 'play'] : ['tile', 'come', 'god'], at: t };
      }
    }
  }

  /**
   * 把第 t 秒的特效加進畫面狀態。
   * @param {UiState} ui
   * @param {number} t
   * @param {{viewer:number, observation:Observation, botTimer?:{seat:number, seconds:number}|null}} context
   *   botTimer：照影片打時別家的倒數（照影片的想牌秒數，優先用它）
   */
  apply(ui, t, { viewer, observation, botTimer = null }) {
    const T = REPLAY_TIMING;
    const playing = observation.phase !== 'deal' && observation.phase !== 'end';
    ui.fx = true;
    this.viewer = viewer;
    ui.arrowBob = arrowBobAt(t);

    // 出牌放大圈：輪到你決定要不要吃碰（或搶槓）那張時一直停著
    const pop = this.pop;
    if (pop && playing) {
      const req = observation.request;
      const holding = req != null && req.seat === viewer && (req.kind === 'claim' || req.kind === 'robKong') && req.tile === pop.tile;
      if (holding && !pop.claimed) {
        pop.outAt = Math.max(pop.outAt, t + 1e-6); // 放開（不吃碰）之後立刻飛回牌河
        pop.endAt = pop.outAt + T.popLand;
      }
      if (t < pop.endAt) {
        const age = t - pop.at;
        const life = { inPath: null, outPath: null };
        ui.discardPop = {
          seat: pop.seat, tile: pop.tile, age, from: null,
          flyIn: flyInAt(life, age),
          flyOut: !pop.claimed && t >= pop.outAt ? flyOutAt(life, t - pop.outAt) : null,
        };
      } else if (!pop.claimed) {
        ui.pointerAge = t - pop.endAt;
      }
    }

    // 吃碰槓聽的金字（最新的一個在上面，別家還沒收的壓在下面）
    if (playing) {
      /** @type {Array<{seat:number, kind:string, age:number}>} */
      const live = [];
      for (const [seat, c] of this.calls) {
        const own = c.kind === 'flower' || c.kind === 'ready';
        const age = t - c.at - (own ? 0 : T.calloutDelay);
        const seconds = c.kind === 'flower' ? T.flowerCalloutSeconds : c.kind === 'ready' ? T.readyCalloutSeconds : T.calloutSeconds;
        if (age >= 0 && age < seconds) live.push({ seat, kind: c.kind, age });
      }
      live.sort((a, b) => a.age - b.age);
      const [latest, ...others] = live;
      if (latest) ui.callout = latest;
      if (others.length) ui.otherCallouts = others.reverse();
    }

    // 你的提示列：新的一次請求出現時從右邊滑進來
    const req = observation.request;
    if (ui.promptMode !== 'none' && req) {
      const key = `${req.seat}:${req.kind}:${req.tile ?? ''}:${observation.wall?.remaining ?? ''}`;
      if (this.prompt?.key !== key) this.prompt = { key, at: t };
      const offset = bandInOffset(t - this.prompt.at, req.kind === 'turn');
      if (offset > 0) ui.promptOffset = offset;
      this.leaving = null;
      this.shown = { promptMode: ui.promptMode, buttons: { ...ui.buttons }, readyStyle: ui.readyStyle, promptKind: req.kind, variants: ui.variants };
      // 按下聽、吃、碰、槓之後那顆鈕一直暗著（選吃法、選聽哪張時也是），直到提示列滑出
      const p = this.pressed;
      if (p && p.button !== 'cancel' && p.button !== 'win' && p.at >= this.prompt.at) ui.pressed = /** @type {any} */ (p.button);
      // 放棄前「取消」暗下來的那幾格（影片 7 格）
      if (p && p.button === 'cancel' && p.at >= this.prompt.at && t - p.at < T.cancelPress) ui.pressed = 'cancel';
    } else {
      // 提示列收起：照原樣往右滑出（放棄是當格就滑，吃碰 0.024 秒、打牌 0.03 秒後才滑；影片 0.12 秒滑完）
      if (this.shown && playing && !this.leaving) {
        const p = this.pressed && this.prompt && this.pressed.at >= this.prompt.at ? this.pressed.button : null;
        const delay = p === 'cancel' ? T.passBandDelay : p && OWN_CLAIMS.has(p) ? T.claimBandOutDelay : T.bandOutDelay;
        this.leaving = { at: t, ui: this.shown, pressed: p, delay };
      }
      this.shown = null;
      this.prompt = null;
      const out = this.leaving;
      if (out) {
        const age = t - out.at - out.delay;
        if (age < T.bandOut && playing) {
          Object.assign(ui, { ...out.ui, buttons: { ...out.ui.buttons } });
          ui.promptOffset = Math.max(0, Math.min(1, age / T.bandOut));
          if (out.pressed !== 'cancel') ui.promptLeaving = true;
          if (out.pressed && out.pressed !== 'win' && out.pressed !== 'cancel') ui.pressed = /** @type {any} */ (out.pressed);
        } else this.leaving = null;
      }
    }

    // 你打出之後：手牌從打出前的樣子合攏、摸到的那張滑進去（打出後第 1 格起動、第 7 格到位）
    const close = this.closing;
    if (close && playing) {
      const age = t - close.at;
      if (age < Math.max(T.closeTo, T.insertTo)) {
        ui.handMotion = {
          closing: Math.min(1, Math.max(0, (age - T.closeFrom) / (T.closeTo - T.closeFrom))),
          prevMain: close.prevMain.slice(), prevExtra: close.prevExtra, removed: close.removed,
          insert: Math.min(1, Math.max(0, (age - T.insertFrom) / (T.insertTo - T.insertFrom))),
        };
      } else this.closing = null;
    }
    // 別家打出後：那一格留空，之後空格合攏、剛摸的那張滑進去（摸切時沒有東西要動）
    const out = this.rackOut;
    if (out && playing && t - out.at < T.rackCloseTo) {
      const progress = Math.min(1, Math.max(0, (t - out.at - T.rackCloseFrom) / (T.rackCloseTo - T.rackCloseFrom)));
      ui.rackMotion = { seat: out.seat, slot: out.slot, before: out.before, progress };
    } else if (out && (!playing || t - out.at >= T.rackCloseTo)) this.rackOut = null;
    for (const s of observation.seats ?? []) {
      if (s.seat === viewer) continue;
      this.racks.set(s.seat, { hand: s.hand ? s.hand.slice() : null, drawn: s.drawn ?? null, concealedCount: s.concealedCount, hasDrawnTile: Boolean(s.hasDrawnTile), meldCount: s.melds?.length ?? 0 });
    }

    // 你選起要打的牌：拿起到原位上方，手牌留空位、兩邊 0.1 秒內讓開（影片拖牌的前半段）
    const picked = ui.selectedTile;
    if (playing && picked != null && req && req.seat === viewer && req.kind === 'turn') {
      if (this.lift?.tile !== picked) this.lift = { tile: picked, at: t };
      ui.handMotion = { lifted: picked, spread: Math.min(1, Math.max(0, (t - this.lift.at) / T.gapSpread)) };
      ui.drag = { tile: picked, move: 0, to: [0, 0] };
    } else {
      this.lift = null;
    }

    // 你吃碰（明槓）之後手牌逐格滑到新的位置（影片量的進度表，見 REPLAY_TIMING.claimSlide）
    const slideIn = this.meldIn;
    if (slideIn && playing) {
      const path = T.claimSlide;
      const j = Math.floor((t - slideIn.at) * 59.711 + 1e-6);
      if (j < path.length - 1) {
        ui.meldIn = { prevMain: slideIn.prevMain.slice(), prevExtra: slideIn.prevExtra, prevMelds: slideIn.prevMelds, slide: Math.min(1, Math.max(0, path[Math.max(0, j)])) };
      } else this.meldIn = null;
    }
    const mineNow = observation.seats?.[viewer];
    if (mineNow && Array.isArray(mineNow.hand)) this.mine = { main: mineNow.hand.slice(), extra: mineNow.drawn ?? null, melds: mineNow.melds?.length ?? 0 };

    // 聽牌之後你摸牌：一隻手拿著摸到的那張（自動打出或你按自摸之前）
    const me = observation.seats?.[viewer];
    if (playing && req && req.seat === viewer && req.kind === 'turn' && me?.ready?.declared && me.drawn != null && this.turn?.seat === viewer) {
      ui.autoDraw = { tile: me.drawn, age: t - this.turn.at, win: req.options.some((o) => o.type === 'tsumo') };
    }

    // 你想太久：上家傳「好久喔」（每一回合一次）
    if (playing && req && req.seat === viewer && this.turn?.seat === viewer && t - this.turn.at > SLOW_SECONDS && this.nagged !== this.turn.at) {
      this.nagged = this.turn.at;
      this.sticker = { seat: (viewer + 3) % 4, kinds: ['long', 'feed', 'grr'], at: t };
    }
    const st = this.sticker;
    if (st && t - st.at < STICKER_SECONDS) {
      ui.stickers = { seat: st.seat, kinds: st.kinds.slice(), age: t - st.at, left: STICKER_SECONDS - (t - st.at), fadeIn: 0.1, fadeOut: 0.1 };
    }

    // 聽牌圓章
    /** @type {Record<number, number>} */
    const readyAges = {};
    for (const [seat, at] of this.readyAt) if (t >= at) readyAges[seat] = t - at;
    if (Object.keys(readyAges).length) ui.readyAges = readyAges;

    // 別家的出牌倒數（你自己的是 ui.timer，由人類控制器給）
    if (botTimer) ui.turnTimer = { ...botTimer };
    else if (playing && this.turn && this.turn.seat !== viewer) {
      const age = t - this.turn.at;
      const seconds = age < T.firstTick ? T.turnSeconds : Math.max(1, T.turnSeconds - 1 - Math.floor(age - T.firstTick));
      ui.turnTimer = { seat: this.turn.seat, seconds };
    }
  }

  /**
   * 第 t 秒還有沒有在動的特效（沒有就不用逐格重畫）。
   * @param {number} t
   */
  moving(t) {
    if (this.turn) return true; // 別家倒數的箭頭每秒收放
    if (this.closing || this.meldIn || this.rackOut) return true;
    if (this.sticker && t - this.sticker.at < STICKER_SECONDS) return true; // 貼圖淡入淡出
    if (this.lift && t - this.lift.at < REPLAY_TIMING.gapSpread + 0.05) return true; // 手牌讓開 // 手牌合攏、吃碰後滑動
    if (this.prompt && t - this.prompt.at < REPLAY_TIMING.bandInTurn + 0.05) return true; // 提示列滑進來
    if (this.leaving) return true; // 提示列滑出
    if (this.pressed?.button === 'cancel' && t - this.pressed.at < REPLAY_TIMING.cancelPress + 0.05) return true; // 取消暗下來
    if (this.pop && (t < this.pop.endAt || !this.pop.claimed)) return true; // 放大圈、指標上下跳
    const T = REPLAY_TIMING;
    const longest = Math.max(T.calloutSeconds + T.calloutDelay, T.flowerCalloutSeconds, T.readyCalloutSeconds);
    for (const c of this.calls.values()) if (t - c.at < longest) return true;
    for (const at of this.readyAt.values()) if (t - at < READY_SETTLE) return true;
    return false;
  }
}
