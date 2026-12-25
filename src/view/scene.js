// @ts-check
/**
 * 畫面層的核心：把 Frame（牌局觀察 + 介面狀態）轉成「繪圖指令清單」與「點擊區域」。
 * 純函式，不碰 DOM 或 canvas，可在 Node 測試。畫布繪製只照這份清單畫，
 * 因此 groundTruth() 回傳的座標與實際像素一致。
 *
 * 規則：
 *   - 蓋著的牌（kind = null）不帶牌種，也不帶 tileId。
 *   - 被吃碰槓胡拿走的捨牌不畫在牌河（牌已移到對方的副露），牌河後面的牌往前補。
 */
import { CHAT_PHRASES, CHAT_STICKERS } from '../core/contracts.js';
import { LABELS, NAMES, WIND_NAMES, kindOf } from '../core/tiles.js';
import { wallStacks } from '../core/wall-view.js';
import * as L from './layout.js';
import { THEME, lookOf } from './theme.js';
import { introOf, introOverlay, playersVisible, seatDrawPins, seatDrawSeats, statusPanel, wallStacksShown } from './intro-scenes.js';
import { stickerColumn } from './stickers.js';
import { matchEndOverlay, opponentCardOverlay } from './match-end-scenes.js';
import { drawOverlay, redSettlement, revealOverlay, winHandRow, winOverlay, winRowActive } from './win-scenes.js';

/** 實戰模式結算畫面「再玩一局」的位置（邏輯座標） */
export const HAND_AGAIN = Object.freeze({ x: 497, y: 650, w: 156, h: 50 });

/** 實戰模式開局彈窗的位置（邏輯座標） */
export const POPUP = Object.freeze({
  x: 375, y: 200, w: 400, h: 260,
  close: Object.freeze({ x: 727, y: 208, w: 40, h: 40 }),
  center: Object.freeze({ x: 505, y: 380, w: 140, h: 52 }),
  left: Object.freeze({ x: 415, y: 380, w: 140, h: 52 }),
  right: Object.freeze({ x: 595, y: 380, w: 140, h: 52 }),
});

/** @typedef {import('../core/contracts.js').Frame} Frame */
/** @typedef {import('../core/contracts.js').Observation} Observation */
/** @typedef {import('../core/contracts.js').UiState} UiState */
/** @typedef {import('../core/contracts.js').SeatView} SeatView */
/** @typedef {import('../core/contracts.js').HitTarget} HitTarget */
/** @typedef {import('../core/contracts.js').HandResult} HandResult */

/**
 * @typedef {{type:string, label:string, area:string, seat:number|null, index:number, enabled?:boolean, reserved?:number}} GroundTruthTag
 *   reserved：牌牆那一墩有幾張是留牌（只有 type = 'wall' 有）
 * @typedef {{[key:string]: any, type:string, gt?:GroundTruthTag}} SceneItem
 *   type 'layer'（alpha）…'layerEnd'：中間的東西先畫在另一層，收層時整層乘 alpha 貼回來（多層疊的字整塊一起淡）
 * @typedef {({shape:'rect', x:number, y:number, w:number, h:number} | {shape:'circle', cx:number, cy:number, r:number}) & {target: HitTarget}} HitRegion
 * @typedef {{width:number, height:number, items:SceneItem[], hits:HitRegion[]}} Scene
 * @typedef {{x:number, y:number, w:number, h:number}} Rect
 */

const fmt = (/** @type {number} */ n) => Math.round(n).toLocaleString('en-US');
const signed = (/** @type {number} */ n) => (n > 0 ? '+' : n < 0 ? '-' : '') + fmt(Math.abs(n));
const totalRemaining = (/** @type {{waits:Array<{remaining:number}>}} */ c) => c.waits.reduce((s, w) => s + w.remaining, 0);
/**
 * 照影片的樣子：重播（ui.replay），或照劇本自己打（ui.video）。場次、四家資料、所在地、聽牌圓章照影片，
 * 沒有沙盒的名牌、頭像光暈、牌河的聽字與吃碰三角。開場動畫、換局前讀數等時間軸只有重播才有。
 * @param {import('../core/contracts.js').UiState} ui
 * @returns {{id:string, room?:string|null, players?:Array<Record<string, unknown>>, reward?:number}|null}
 */
const videoLookOf = (ui) => ui.replay ?? ui.video ?? null;
/**
 * 照影片畫打牌特效：重播、照劇本自己打，或一般牌局開著影片特效（ui.fx）。
 * 跟 videoLookOf 不同：只管特效（不標牌河的「聽」、畫聽牌圓章、頭像不發光、副露不標來源），場次與四家資料照牌局。
 * @param {UiState} ui
 */
const videoFxOf = (ui) => Boolean(videoLookOf(ui) || ui.fx);

/** 補聽、補槓能按時的橘色 */
const B_ORANGE = Object.freeze(['#ffb36a', '#f55100']);
/** 喊聲大字 */
const CALLOUT_LABELS = Object.freeze({ pong: '碰', chow: '吃', kong: '槓', concealedKong: '槓', addedKong: '槓', ready: '聽', flower: '補花' });
const WIN_TITLES = Object.freeze({ tsumo: '自摸', ron: '胡牌', robKong: '搶槓胡', eightFlowers: '八仙過海', robFlower: '七搶一' });
const LOSER_VERBS = Object.freeze({ ron: '放槍', robKong: '被搶槓', robFlower: '被搶花' });

/**
 * @param {Frame} frame
 * @returns {Scene}
 */
export function buildScene(frame) {
  return new SceneBuilder(frame).build();
}

/** 圈局文字，例如「東風南局」。 */
export function roundLabel(/** @type {{roundWind:number, roundHand:number}} */ match) {
  return `${WIND_NAMES[match.roundWind] ?? '?'}風${WIND_NAMES[match.roundHand] ?? '?'}局`;
}

/**
 * 畫面上每個可見的牌、按鈕、剩餘牌數與倒數，連同邏輯座標（供影像辨識工具比對）。
 * @param {Scene} scene
 */
export function groundTruth(scene) {
  /** @type {Array<GroundTruthTag & {bounds:number[]}>} */
  const out = [];
  for (const item of scene.items) {
    if (!item.gt) continue;
    out.push({ ...item.gt, bounds: boundsOf(item).map((v) => Math.round(v * 100) / 100) });
  }
  return out;
}

/**
 * 鬧鐘的鈴：圓角方塊（超橢圓）沿朝鐘心的斜邊切掉一角（影片的鈴比半圓飽滿，上緣與外緣幾乎是直的）。
 * @param {number} cx @param {number} cy 鐘面中心
 * @param {number} side −1 左鈴、1 右鈴
 * @param {{dx:number, dy:number, a:number, n:number, cut:number}} B
 * @returns {number[][]}
 */
export function bellOutline(cx, cy, side, B) {
  const ox = cx + side * B.dx;
  const oy = cy + B.dy;
  const shape = Array.from({ length: 64 }, (_, i) => {
    const th = (i / 64) * Math.PI * 2;
    const c = Math.cos(th);
    const s = Math.sin(th);
    return [ox + B.a * Math.sign(c) * Math.abs(c) ** (2 / B.n), oy + B.a * Math.sign(s) * Math.abs(s) ** (2 / B.n)];
  });
  // 只留斜邊外側：-side·(x - cx) + (y - cy) <= cut
  const f = (/** @type {number[]} */ [x, y]) => -side * (x - cx) + (y - cy) - B.cut;
  /** @type {number[][]} */
  const out = [];
  shape.forEach((p, i) => {
    const q = shape[(i + 1) % shape.length];
    const fp = f(p);
    const fq = f(q);
    if (fp <= 0) out.push(p);
    if ((fp <= 0) !== (fq <= 0)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  });
  return out.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
}

/** @param {SceneItem} item */
export function boundsOf(item) {
  // shiftX：整段一起滑動（提示列滑進滑出）
  const sx = item.shiftX ?? 0;
  if (item.type === 'circle') return [item.cx - item.r + sx, item.cy - item.r, item.r * 2, item.r * 2];
  if (item.type === 'ellipse') return [item.cx - item.rx + sx, item.cy - item.ry, item.rx * 2, item.ry * 2];
  if (item.type === 'text') {
    // 文字的框用字寬估計：中日韓字一個字寬 = 字級，其他約 0.58 倍
    const size = item.size ?? 16;
    const w = [...String(item.text ?? '')].reduce((sum, ch) => sum + (ch.codePointAt(0) > 0x2e80 ? size : size * 0.58), 0) * (item.scaleX ?? 1);
    const x = item.align === 'center' ? item.x - w / 2 : item.align === 'right' || item.align === 'end' ? item.x - w : item.x;
    const y = item.baseline === 'top' ? item.y : item.baseline === 'bottom' || item.baseline === 'alphabetic' ? item.y - size : item.y - size / 2;
    return [Math.round(x + sx), Math.round(y), Math.round(w), size];
  }
  return [item.x + sx, item.y, item.w, item.h];
}

/**
 * 結算明細與付款說明。
 * 莊家台（莊家 1 台、連 N 拉 N 共 2N 台）只加在莊家有參與的那筆付款：
 * 每一筆都有莊家（莊家胡，或莊家放槍）時列進明細並算進合計；
 * 閒家自摸時只有莊家那筆多付，明細不列，在付款說明寫出差額。
 * @param {HandResult} result
 * @param {import('../core/contracts.js').MatchView} match
 * @returns {{rows: Array<{name:string, tai:number}>, total: number, payLine: string}}
 */
export function settlementSummary(result, match) {
  const rows = [...(result.items ?? [])];
  const pays = result.payments ?? [];
  const dealerTai = result.dealerTai ?? 0;
  const withDealer = pays.filter((p) => p.tai > result.tai);
  const dealerInAll = dealerTai > 0 && pays.length > 0 && withDealer.length === pays.length;
  if (dealerInAll) {
    const streak = Math.max(0, Math.round((dealerTai - 1) / 2));
    rows.push({ name: '莊家', tai: dealerTai - 2 * streak });
    if (streak > 0) rows.push({ name: `連${streak}拉${streak}`, tai: 2 * streak });
  }
  const total = dealerInAll ? result.tai + dealerTai : result.tai;
  const nameOf = (/** @type {number} */ s) => match.names?.[s] ?? `座位${s}`;
  const formula = (/** @type {import('../core/contracts.js').Payment} */ p) => `${fmt(match.base)}＋${p.tai}台×${fmt(match.perTai)}＝${fmt(p.amount)}`;
  let payLine = '';
  if (pays.length === 1) {
    payLine = `${nameOf(pays[0].from)}支付 ${formula(pays[0])}`;
  } else if (pays.length > 1 && (withDealer.length === 0 || dealerInAll)) {
    payLine = `三家各付 ${formula(pays[0])}`;
  } else if (pays.length > 1) {
    const dealerPay = withDealer[0];
    const other = pays.find((p) => p.tai === result.tai) ?? pays[0];
    payLine = `莊家付 ${fmt(dealerPay.amount)}（多 ${dealerPay.tai - result.tai} 台莊家台），閒家各付 ${fmt(other.amount)}`;
  }
  return { rows, total, payLine };
}

/**
 * 吃的那組照影片的擺法：吃進來的那張放在中間（影片第三局上家吃六萬擺成四萬、六萬、五萬；第四局你吃一筒擺成二筒、一筒、三筒，
 * 下家吃一條擺成二條、一條、三條，全開看牌也一樣）。引擎裡的順子照大小排（計分用），只有畫面換順序。
 * @template {{type:string, tiles:Array<number|null>, claimedTile?:number|null}} M
 * @param {M} meld @returns {M}
 */
export function displayMeld(meld) {
  if (meld.type !== 'chow' || meld.claimedTile == null || meld.tiles.length !== 3) return meld;
  const at = meld.tiles.indexOf(meld.claimedTile);
  if (at < 0 || at === 1) return meld;
  const others = meld.tiles.filter((_, j) => j !== at);
  return { ...meld, tiles: [others[0], meld.claimedTile, others[1]] };
}

/**
 * 觀察狀態裡的副露（含攤牌結果）換成畫面的擺法；沒有要換的就原樣回傳。
 * @param {Observation} obs @returns {Observation}
 */
function displayObservation(obs) {
  const needs = (/** @type {ReadonlyArray<{type:string, tiles:Array<number|null>, claimedTile?:number|null}>|undefined} */ melds) => (melds ?? []).some((m) => displayMeld(m) !== m);
  const seatsNeed = obs.seats.some((s) => needs(s.melds));
  const revealed = obs.result?.revealed;
  const resultNeeds = Array.isArray(revealed) && revealed.some((r) => needs(r?.melds));
  if (!seatsNeed && !resultNeeds) return obs;
  return {
    ...obs,
    seats: seatsNeed ? obs.seats.map((s) => ({ ...s, melds: s.melds.map(displayMeld) })) : obs.seats,
    result: resultNeeds && obs.result ? { ...obs.result, revealed: obs.result.revealed.map((r) => (r ? { ...r, melds: r.melds.map(displayMeld) } : r)) } : obs.result,
  };
}

class SceneBuilder {
  /** @param {Frame} frame */
  constructor(frame) {
    this.obs = displayObservation(frame.observation);
    this.ui = frame.ui;
    this.viewer = this.obs.viewer;
    /** @type {SceneItem[]} */
    this.items = [];
    /** @type {HitRegion[]} */
    this.hits = [];
    this.selectable = new Set(this.ui.selectableTiles ?? []);
    this.candidates = new Map((this.ui.readyCandidates ?? []).map((c) => [c.tile, c]));
    this.claimUsable = this.claimUsableTiles();
    this.maxCandidate = Math.max(0, ...[...this.candidates.values()].map(totalRemaining));
    this.active = this.obs.phase !== 'end' && this.obs.phase !== 'deal' ? this.obs.turnSeat : -1;
  }

  /** @returns {Scene} */
  build() {
    const headless = this.ui.mode === 'headless';
    // 全開看牌淡完之後只剩空桌（重播第一局 111.0–112.0 秒）
    const clear = /** @type {number|null|undefined} */ (this.ui.clear) ?? null;
    if (clear != null && clear >= 1 && !headless) return this.emptyTable();
    this.push({ type: 'background' });
    if (!headless) this.avatars(); // 三家人物坐在桌子後面，桌框蓋住下半身
    this.push({ type: 'table' });
    this.topBar();
    this.statusBar();
    if (headless) {
      // 無畫面模式：不畫牌桌（也就沒有牌的點擊區），只留頂列、狀態列、提示與面板
      this.headlessOverlay();
      this.panels();
      this.topBarHits();
      return { width: L.WIDTH, height: L.HEIGHT, items: this.items, hits: this.hits };
    }
    this.walls();
    this.dealerMarker();
    this.plates();
    this.readyBadges();
    this.opponentMelds();
    this.flowers({ mine: false });
    this.rivers();
    this.flowers({ mine: true });
    this.racks();
    this.actionBar();
    // 倒數畫在提示列後面：影片裡桌面正中的鬧鐘疊在提示列上緣那片漸暗的上面，沒有被壓暗
    this.timer();
    this.variants();
    if (winRowActive(this.ui)) {
      // 自摸之後：你的手牌換成整排（副露、手牌、胡的那張）
      winHandRow(this);
    } else {
      this.bottomMelds();
      this.bottomHand();
    }
    // 喊聲大字蓋在手牌上面（影片：你碰的金色筆刷、你聽的青綠筆刷圈都蓋到手牌上緣：第一局 45.5、第三局 227.5、278.8 秒）
    this.callout();
    // 戰況面板（影片第五局）：倒數、手牌與左邊的貼圖都在面板底下，出牌放大圈蓋在面板上面
    const panel = this.ui.statusPanel != null;
    if (panel) {
      stickerColumn(this);
      statusPanel(this);
    }
    // 出牌放大圈蓋在手牌與喊聲大字上面（影片：你打出的那張放大在手牌上緣；聽牌打出的那張蓋在聽字上面）
    this.claimSpotlight();
    this.waitPreview();
    if (!panel) stickerColumn(this);
    winOverlay(this);
    introOverlay(this);
    this.chatBubbles();
    this.chat();
    this.toast();
    this.pauseIndicator();
    this.panels();
    // 結算面板與全開看牌的左上角是它們自己的金色鈕（看牌切換、返回），蓋住了頂列，頂列不能按
    const stage = this.ui.winSequence?.stage;
    if (stage !== 'settlement' && stage !== 'reveal' && stage !== 'table') this.topBarHits();
    // 交叉淡成空桌：整張空桌（不透明）以 clear 的透明度蓋上去
    if (clear != null && clear > 0) {
      const empty = new SceneBuilder({ observation: this.obs, ui: { ...this.ui, clear: 1 } }).emptyTable();
      for (const it of empty.items) {
        const { gt: _gt, ...rest } = it;
        this.push({ ...rest, alpha: Math.round((it.alpha ?? 1) * clear * 1000) / 1000 });
      }
    }
    return { width: L.WIDTH, height: L.HEIGHT, items: this.items, hits: this.hits };
  }

  /**
   * 空桌：背景、三家人物、桌子、頂列（訊號、場次）、所在地標籤、聊天鈕與狀態列（開局的讀數、沒有門風鈕）。
   * 量自參考影片第一局全開看牌之後（第 6628–6720 格）。
   * @returns {Scene}
   */
  emptyTable() {
    this.push({ type: 'background' });
    this.avatars();
    this.push({ type: 'table' });
    this.topBar();
    this.statusBar();
    this.plates();
    this.chat();
    this.topBarHits();
    return { width: L.WIDTH, height: L.HEIGHT, items: this.items, hits: this.hits };
  }

  panels() {
    // 重播全開看牌開頭的 0.23 秒是結算畫面跟全開看牌交叉淡換（兩邊的暗幕一樣深）：
    // 暗幕只畫一層，全開看牌的東西照 1 − fade 淡進來、結算面板照 fade 淡掉
    const fade = this.ui.settlement?.fade;
    const crossfade = this.ui.winSequence?.stage === 'reveal' && fade != null && fade < 1;
    const scale = (/** @type {number} */ from, /** @type {number} */ k) => {
      for (const it of this.items.slice(from)) it.alpha = Math.round((it.alpha ?? 1) * k * 1000) / 1000;
    };
    drawOverlay(this);
    if (this.ui.winSequence?.stage === 'reveal') {
      const from = this.items.length;
      revealOverlay(this);
      if (crossfade) scale(from + 1, 1 - (fade ?? 1));
    }
    if (this.ui.settlement) {
      const { result, countdown } = this.ui.settlement;
      const from = this.items.length;
      // 胡牌：紅底結算面板（參考影片）；流局維持原本的面板
      if (result.type === 'win') redSettlement(this, result, countdown, { dim: !crossfade });
      else this.settlementPanel(result, countdown);
      if (fade != null && fade < 1) scale(from, fade);
    }
    // 影片特效開著時戰況改成影片的四家資料面板（ui.statusPanel）
    if (this.ui.showScoreboard && this.ui.statusPanel == null) this.scoreboardPanel();
    if (this.ui.showSettings) this.settingsPanel();
    // 一將結束（影片特效）：總結算、等待配桌、配桌，蓋在最上面
    matchEndOverlay(this);
    opponentCardOverlay(this);
    this.handAgainButton();
    this.popupOverlay();
  }

  /** 實戰模式：每局結算畫面下方的「再玩一局」（按了才開下一局） */
  handAgainButton() {
    if (!this.ui.handAgain || !this.ui.settlement) return;
    const r = HAND_AGAIN;
    this.push({
      type: 'roundRect', x: r.x, y: r.y, w: r.w, h: r.h, r: 8,
      fill: { kind: 'linear', x0: 0, y0: r.y, x1: 0, y1: r.y + r.h, stops: [[0, '#fff4b0'], [0.5, '#f6c840'], [1, '#d88a10']] },
      stroke: '#7a4500', lineWidth: 2, gt: { type: 'button', label: '再玩一局', area: 'settlement', seat: null, index: 0, enabled: true },
    });
    this.text(r.x + r.w / 2, r.y + 34, '再玩一局', { size: 24, weight: 'bold', align: 'center', color: '#4a2400' });
    this.hit({ shape: 'rect', ...r }, { kind: 'handAgain' });
  }

  /**
   * 實戰模式：開新局前跳出的廣告／確認框（只模仿行為：右上關閉 X、確定／取消，要關掉才能繼續）。
   * ui.popup = {kind:'ad'|'confirm'}；ad 有 X 與確定，confirm 有確定與取消。
   */
  popupOverlay() {
    const p = this.ui.popup;
    if (!p) return;
    const P = POPUP;
    this.push({ type: 'rect', x: 0, y: 0, w: L.WIDTH, h: L.HEIGHT, fill: 'rgba(0,0,0,0.55)' });
    this.push({
      type: 'roundRect', x: P.x, y: P.y, w: P.w, h: P.h, r: 14, fill: '#f4efe4', stroke: '#5a4a2a', lineWidth: 3,
      gt: { type: 'popup', label: p.kind, area: 'popup', seat: null, index: 0 },
    });
    const title = p.kind === 'ad' ? '活動公告' : '確認';
    const body = p.kind === 'ad' ? '關閉這個視窗才能繼續牌局' : '要開始下一局嗎？';
    this.text(P.x + P.w / 2, P.y + 52, title, { size: 28, weight: 'bold', align: 'center', color: '#3a2a10' });
    this.text(P.x + P.w / 2, P.y + 130, body, { size: 22, align: 'center', color: '#3a2a10' });
    /** @param {{x:number, y:number, w:number, h:number}} r @param {string} label @param {string} fill @param {HitTarget} target */
    const button = (r, label, fill, target) => {
      this.push({ type: 'roundRect', x: r.x, y: r.y, w: r.w, h: r.h, r: 8, fill, stroke: 'rgba(0,0,0,0.4)', lineWidth: 1, gt: { type: 'button', label, area: 'popup', seat: null, index: 0, enabled: true } });
      this.text(r.x + r.w / 2, r.y + r.h / 2 + 8, label, { size: 22, weight: 'bold', align: 'center', color: '#ffffff' });
      this.hit({ shape: 'rect', ...r }, target);
    };
    if (p.kind === 'ad') {
      button(P.close, '✕', '#8a2a2a', { kind: 'popup', button: 'close' });
      button(P.center, '確定', '#2e8b3a', { kind: 'popup', button: 'ok' });
    } else {
      button(P.left, '確定', '#2e8b3a', { kind: 'popup', button: 'ok' });
      button(P.right, '取消', '#7a7a7a', { kind: 'popup', button: 'cancel' });
    }
  }

  // ── 基本工具 ──────────────────────────────────────────────────────

  /** @param {SceneItem} item */
  push(item) {
    this.items.push(item);
    return item;
  }

  /**
   * @param {{shape:'rect', x:number, y:number, w:number, h:number} | {shape:'circle', cx:number, cy:number, r:number}} region
   * @param {HitTarget} target
   */
  hit(region, target) {
    this.hits.push(/** @type {HitRegion} */ ({ ...region, target }));
  }

  /** @param {number} position */
  seatAt(position) {
    return this.obs.seats[L.seatAtPosition(position, this.viewer)];
  }

  /** @param {number} seat */
  positionOf(seat) {
    return L.relativePosition(seat, this.viewer);
  }

  /**
   * @param {Rect} r
   * @param {number|null} id 實體牌 id；null = 看不到
   * @param {string} style stand | flat | back（左右牌架看不到的牌另用 slat()）
   * @param {{edge?:number, front?:number, downFace?:number, faceTop?:number, glyph?:{squash:number, dy:number}, faceAs?:{w:number, h:number, edge:number}, area:string, seat?:number|null, index?:number, faceDown?:boolean, dim?:boolean|'idle'|'idleDim', tint?:string, outline?:string|null, rotation?:number, faceTurn?:boolean, gold?:boolean}} o
   *   faceTurn：平放牌的圖案倒過來（對家擺在自己面前的牌，圖案朝向他）；tint：整張牌蓋一層顏色；gold：牌面乘成金色；
   *   front、faceTop：平放牌的前緣高度、圖案框往下讓出的 px（見 TilePainter.flatBody）；glyph：圖案以牌頂為準上下壓扁 squash、再往下 dy px；
   *   faceAs：立牌的圖案照另一種大小的立牌畫（拖著的牌，見 TilePainter.standBody）
   */
  tile(r, id, style, o) {
    const faceUp = id != null && !o.faceDown;
    const kind = faceUp ? kindOf(/** @type {number} */ (id)) : null;
    /** @type {SceneItem} */
    const item = { type: 'tile', x: r.x, y: r.y, w: r.w, h: r.h, kind, style, edge: o.edge ?? 0 };
    if (o.front != null) item.front = o.front;
    if (o.downFace) item.downFace = o.downFace;
    if (o.faceTop) item.faceTop = o.faceTop;
    if (o.glyph) item.glyph = o.glyph;
    if (o.faceAs) item.faceAs = o.faceAs;
    if (faceUp) item.tileId = id;
    if (o.dim) item.dim = o.dim;
    if (o.tint) item.tint = o.tint;
    if (o.outline) item.outline = o.outline;
    if (o.rotation) item.rotation = o.rotation;
    if (o.faceTurn) item.faceTurn = true;
    if (o.gold) item.gold = true;
    item.gt = { type: 'tile', label: kind == null ? 'back' : LABELS[kind], area: o.area, seat: o.seat ?? null, index: o.index ?? 0 };
    return this.push(item);
  }

  /**
   * @param {number} x
   * @param {number} y
   * @param {string} text
   * @param {{size?:number, color?:string, align?:CanvasTextAlign, baseline?:CanvasTextBaseline, weight?:string|number, family?:'ui'|'tile'|'num', stroke?:string, strokeWidth?:number, maxWidth?:number, alpha?:number}} [o]
   */
  text(x, y, text, o = {}) {
    return this.push({
      type: 'text', x, y, text,
      size: o.size ?? 16,
      color: o.color ?? THEME.panel.text,
      align: o.align ?? 'left',
      baseline: o.baseline ?? 'middle',
      weight: o.weight ?? 'normal',
      family: o.family ?? 'ui',
      ...(o.stroke ? { stroke: o.stroke, strokeWidth: o.strokeWidth ?? 3 } : {}),
      ...(o.maxWidth ? { maxWidth: o.maxWidth } : {}),
      ...(o.alpha != null ? { alpha: o.alpha } : {}),
    });
  }

  /**
   * 小膠囊標籤。
   * @param {number} x
   * @param {number} y
   * @param {string} label
   * @param {string} fill
   * @param {string} [color]
   * @param {number} [size]
   */
  chip(x, y, label, fill, color = '#1b1205', size = 12) {
    const w = Math.max(22, label.length * size + 10);
    const h = size + 8;
    this.push({ type: 'roundRect', x, y, w, h, r: h / 2, fill, stroke: 'rgba(0,0,0,0.35)', lineWidth: 1 });
    this.text(x + w / 2, y + h / 2 + 0.5, label, { size, color, align: 'center', weight: 'bold' });
    return w;
  }

  // ── 頂列與狀態列 ──────────────────────────────────────────────────

  topBar() {
    const T = L.TOP_BAR;
    const replay = Boolean(videoLookOf(this.ui));
    const red = (/** @type {{x:number,y:number,w:number,h:number}} */ r, /** @type {boolean} */ on) => ({
      type: 'roundRect', x: r.x, y: r.y, w: r.w, h: r.h, r: 7,
      fill: { kind: 'linear', x0: 0, y0: r.y, x1: 0, y1: r.y + r.h, stops: on ? [[0, '#ffe08a'], [1, '#f08c00']] : [[0, '#ff7a4d'], [0.5, '#f0391c'], [1, '#c81e12']] },
      stroke: on ? '#fff6d0' : 'rgba(255,220,200,0.75)', lineWidth: 1.5,
      shadow: { color: 'rgba(0,0,0,0.35)', blur: 4, x: 0, y: 2 },
    });
    const p = T.pause;
    if (replay) {
      // 參考影片左上：訊號格（三格綠色長條，左緣 x 10/26/41、頂 21/17/12、底 50，淺色框）
      [[10, 21], [26, 17], [41, 12]].forEach(([x, top], i) => {
        this.push({ type: 'roundRect', x, y: top, w: 11, h: 50 - top, r: 1.5, fill: '#7be000', stroke: 'rgba(235,255,215,0.9)', lineWidth: 1.5, ...(i === 0 ? { gt: { type: 'signal', label: '3', area: 'topBar', seat: null, index: 0 } } : {}) });
      });
    } else {
      // 暫停（沙盒）
      this.push({ type: 'roundRect', x: p.x, y: p.y, w: p.w, h: p.h, r: 8, fill: 'rgba(20,28,34,0.75)', stroke: 'rgba(255,255,255,0.6)', lineWidth: 1.2 });
      this.push({ type: 'icon', name: this.ui.paused ? 'play' : 'pause', cx: p.x + p.w / 2, cy: p.y + p.h / 2, size: 16, color: '#ffffff' });
      this.push({ type: 'rect', x: p.x, y: p.y, w: p.w, h: p.h, fill: 'rgba(0,0,0,0)', gt: { type: 'button', label: this.ui.paused ? '繼續' : '暫停', area: 'topBar', seat: null, index: 0, enabled: true } });
    }
    // 參考影片：開場與按下自摸後，代打、戰況、設定、笑臉都收起來，只剩訊號、場次與剩餘牌數（開場配牌時才滑下來）
    const intro = introOf(this.ui);
    const winning = Boolean(this.ui.winSequence) || Boolean(intro);
    // 代打、戰況：紅底白字（代打開著時改成金色）
    const a = T.autoPlay;
    const on = this.ui.autoPlay;
    if (!winning) {
      this.push({ ...red(a, on), gt: { type: 'button', label: '代打', area: 'topBar', seat: null, index: 1, enabled: true } });
      this.text(a.x + a.w / 2, a.y + a.h / 2 + 1, '代打', { size: 24, weight: 900, align: 'center', color: on ? '#3a1d00' : '#ffffff' });
      const s = T.scoreboard;
      this.push({ ...red(s, this.ui.showScoreboard), gt: { type: 'button', label: '戰況', area: 'topBar', seat: null, index: 2, enabled: true } });
      this.text(s.x + s.w / 2, s.y + s.h / 2 + 1, '戰況', { size: 24, weight: 900, align: 'center', color: this.ui.showScoreboard ? '#3a1d00' : '#ffffff' });
    }
    // 場次
    // 重播顯示劇本的場次編號（14 字，與影片那一行一樣寬），沒有就用劇本 id；字級 26（影片「場」字 23 px 高）
    const info = /** @type {{id:string, room?:string|null}} */ (videoLookOf(this.ui) ?? { id: '' });
    const id = replay ? String(info.room ?? info.id) : String(this.obs.match.seed ?? '');
    this.text(L.WIDTH / 2, T.titleY, `場次 ${id.length > 20 ? `${id.slice(0, 20)}…` : id}`, {
      size: 26, align: 'center', color: '#ffffff', stroke: 'rgba(40,30,60,0.75)', strokeWidth: 4,
    });
    // 剩餘牌數（開場滑下來之前、空桌時沒有）
    if ((intro && intro.counter == null) || (this.ui.clear ?? 0) >= 1) return;
    const c = intro && intro.counter != null && intro.counter < 1 ? { ...T.counter, y: T.counter.y - (1 - intro.counter) * (T.counter.y + T.counter.h + 4) } : T.counter;
    // 實戰模式（ui.realCounter）：藍底框、白色數字，跟實戰的牌牆剩餘張數一樣好認
    const blue = Boolean(this.ui.realCounter);
    this.push({ type: 'roundRect', x: c.x, y: c.y, w: c.w, h: c.h, r: 8, fill: blue ? '#1f5fbf' : 'rgba(10,16,22,0.88)', stroke: blue ? '#ffffff' : 'rgba(255,255,255,0.25)', lineWidth: blue ? 2 : 1 });
    this.push({
      type: 'roundRect', x: c.x + 9, y: c.y + 7, w: 19, h: 27, r: 3,
      fill: { kind: 'linear', x0: 0, y0: c.y + 7, x1: 0, y1: c.y + 34, stops: [[0, '#ffd36a'], [1, '#f07c00']] }, stroke: '#ffffff', lineWidth: 1.2,
    });
    this.push({
      type: 'text', x: c.x + 56, y: c.y + c.h / 2 + 1, text: String(this.obs.wall.drawable), size: 27, color: blue ? '#ffffff' : '#5ee0ff',
      align: 'center', baseline: 'middle', weight: 'bold', family: 'ui',
    });
    this.push({ type: 'rect', x: c.x, y: c.y, w: c.w, h: c.h, fill: 'rgba(0,0,0,0)', gt: { type: 'counter', label: String(this.obs.wall.drawable), area: 'topBar', seat: null, index: 0 } });
    if (winning) return;
    // 設定（白色齒輪）；右上：重播是笑臉，一般牌局是有畫面／無畫面切換
    const g = T.settings;
    this.push({ type: 'circle', cx: g.cx, cy: g.cy, r: g.r, fill: 'rgba(0,0,0,0)', gt: { type: 'button', label: '設定', area: 'topBar', seat: null, index: 3, enabled: true } });
    this.push({ type: 'icon', name: 'gear', cx: g.cx, cy: g.cy, size: 45.5, color: '#ffffff' });
    const m = T.mode;
    if (replay) {
      // 笑臉（量自參考畫面）：眼睛在 (±8.8, −5)、半徑 3；嘴是圓心 (0, −4.5)、半徑 15 的弧，37° 到 143°
      this.push({ type: 'circle', cx: m.cx, cy: m.cy, r: m.r, fill: '#ffffff' });
      this.push({ type: 'circle', cx: m.cx - 8.8, cy: m.cy - 5, r: 3, fill: '#1e1e1e' });
      this.push({ type: 'circle', cx: m.cx + 8.8, cy: m.cy - 5, r: 3, fill: '#1e1e1e' });
      this.push({ type: 'arc', cx: m.cx, cy: m.cy - 4.5, r: 15, start: Math.PI * 0.205, end: Math.PI * 0.795, stroke: '#1e1e1e', lineWidth: 3 });
      return;
    }
    const rendered = this.ui.mode !== 'headless';
    this.push({
      type: 'circle', cx: m.cx, cy: m.cy, r: m.r, fill: rendered ? 'rgba(20,28,34,0.75)' : 'rgba(120,40,40,0.92)',
      stroke: rendered ? 'rgba(255,255,255,0.6)' : '#ff8a80', lineWidth: 1.2,
      gt: { type: 'button', label: rendered ? '有畫面' : '無畫面', area: 'topBar', seat: null, index: 4, enabled: true },
    });
    this.push({ type: 'icon', name: rendered ? 'eye' : 'eyeOff', cx: m.cx, cy: m.cy, size: 22, color: '#ffffff' });
  }

  topBarHits() {
    const T = L.TOP_BAR;
    this.hit({ shape: 'rect', ...T.pause }, { kind: 'top', id: 'pause' });
    this.hit({ shape: 'rect', ...T.autoPlay }, { kind: 'top', id: 'autoPlay' });
    this.hit({ shape: 'rect', ...T.scoreboard }, { kind: 'top', id: 'scoreboard' });
    this.hit({ shape: 'circle', cx: T.settings.cx, cy: T.settings.cy, r: T.settings.r + 3 }, { kind: 'top', id: 'settings' });
    this.hit({ shape: 'circle', cx: T.mode.cx, cy: T.mode.cy, r: T.mode.r + 3 }, { kind: 'top', id: 'mode' });
  }

  /**
   * 下方狀態列（參考影片）：黑底；「東風東局500底200台」、幣、分、戰，右邊綠色門風鈕。
   * 重播時數字取劇本的玩家資料（幣 = 開局的幣 + 這將實得），一般牌局：幣 = 籌碼、分 = 本將輸贏、戰 = 0。
   */
  statusBar() {
    const intro = introOf(this.ui);
    // 第一局開場：配牌之前沒有狀態列（第二局起的擲骰開場一直都在）
    if (intro?.dealt === 0 && intro.kind !== 'dice') return;
    const S = L.STATUS_BAR;
    const match = this.obs.match;
    const me = this.seatAt(0);
    // 換局前（第二局開場到 statusAt）還是上一局開局的讀數；全開看牌淡成空桌後回到這一局開局的讀數。兩種都沒有門風鈕
    const previousRound = intro?.status === 'previous'
      ? /** @type {{roundWind:number, roundHand:number, players?:Array<{coins:number, score:number, rating:number}>}|null} */ (this.ui.replay?.previous ?? null)
      : null;
    const stale = previousRound != null || (this.ui.clear ?? 0) >= 1;
    this.push({ type: 'rect', x: 0, y: S.y, w: L.WIDTH, h: S.h, fill: '#050505' });
    const cy = S.cy;
    // 字是一般粗細、略灰的白（影片的字比粗體細）
    this.text(24, cy, `${roundLabel(previousRound ?? match)}${fmt(match.base)}底${fmt(match.perTai)}台`, { size: 24.5, color: '#ececec' });
    const seat = me?.seat ?? 0;
    const previous = previousRound?.players?.[seat] ?? null;
    const profile = /** @type {{coins?:number, score?:number, rating?:number}|undefined} */ (videoLookOf(this.ui)?.players?.[seat]);
    const net = stale ? 0 : match.netScores?.[seat] ?? 0;
    const score = stale ? 0 : match.scores[seat] ?? 0;
    const coins = previous ? previous.coins : profile ? (profile.coins ?? 0) + net : match.startingChips + score;
    const points = previous ? previous.score : profile ? profile.score ?? 0 : score;
    const rating = previous ? previous.rating : profile ? profile.rating ?? 0 : Number(this.ui.ratings?.[seat] ?? 0);
    for (const [x, icon, value] of /** @type {Array<[number, string, number]>} */ ([[359, '幣', coins], [555, '分', points], [750, '戰', rating]])) {
      this.push({ type: 'circle', cx: x, cy, r: 13, fill: '#050505', stroke: '#ffffff', lineWidth: 2 });
      this.text(x, cy + 1, icon, { size: 15, weight: 'bold', align: 'center', color: '#ffffff' });
      const item = this.text(x + 28, cy + 1, fmt(value), { size: 25, color: '#f2f2f2' });
      item.gt = { type: 'status', label: `${icon} ${fmt(value)}`, area: 'statusBar', seat, index: 0 };
    }
    if (me && !stale) {
      // 你坐莊：門風鈕左邊一顆紅色方塊「莊」（影片第三局）；聽牌不在這裡標（手牌右上方的聽章）
      if (me.isDealer) {
        const d = S.dealer;
        this.push({
          type: 'roundRect', x: d.x, y: d.y, w: d.w, h: d.h, r: 4,
          fill: { kind: 'linear', x0: 0, y0: d.y, x1: 0, y1: d.y + d.h, stops: [[0, '#d9004f'], [1, '#ab0247']] },
          gt: { type: 'dealer', label: '莊', area: 'statusBar', seat: me.seat, index: 0 },
        });
        // 字是粗黑體（17×18 px），不是牌面的楷書
        this.text(d.x + d.w / 2, d.y + d.h / 2 + 1, '莊', { size: 20, weight: 'bold', align: 'center', family: 'ui', color: '#ffe14a' });
        // 連莊：右邊黃色「x 連莊數」（影片第四局：x1 在 1024..1050）
        const streak = Number(match.dealerStreak ?? 0);
        if (streak > 0) this.text(d.x + d.w + 4, d.y + d.h / 2 + 1, `x${streak}`, { size: 21, align: 'left', family: 'ui', color: '#ffe14a' });
      }
      const b = S.windBadge;
      this.push({
        type: 'roundRect', x: b.x, y: b.y, w: b.w, h: b.h, r: 5,
        fill: { kind: 'linear', x0: 0, y0: b.y, x1: 0, y1: b.y + b.h, stops: [[0, '#8be05a'], [0.5, '#3fae2a'], [1, '#2a8a1c']] },
        stroke: 'rgba(216,255,192,0.45)', lineWidth: 1,
      });
      // 影片的字幾乎撐滿整顆鈕（三個字寬 68），一般粗細、沒有描邊
      this.text(b.x + b.w / 2, cy + 1, `門風${WIND_NAMES[me.wind]}`, { size: 23, align: 'center', color: '#ffffff' });
    }
  }

  // ── 三家人物、名牌、所在地 ────────────────────────────────────────

  /** 原創動物頭像，位置與大小對齊參考畫面的人物（坐在桌子後面，先畫，桌框會蓋住下半身）。 */
  avatars() {
    if (!playersVisible(this.ui)) return;
    // 開場抓位時坐的位置跟牌局不一樣
    const draw = seatDrawSeats(this.ui);
    for (const position of [L.POSITION.RIGHT, L.POSITION.TOP, L.POSITION.LEFT]) {
      const seat = draw ? this.obs.seats[draw[position]] : this.seatAt(position);
      const spot = L.SEAT_SPOTS[position];
      if (!seat || !spot) continue;
      const look = lookOf(this.ui, seat.seat);
      const a = spot.avatar;
      const result = this.obs.result;
      const mood = result?.type === 'win' && (this.ui.clear ?? 0) < 1 ? (result.winner === seat.seat ? 'happy' : result.loser === seat.seat ? 'sad' : 'normal') : 'normal';
      this.push({
        type: 'avatar', kind: look.avatar, outfit: look.outfit, cx: a.cx, cy: a.cy, r: a.r, mood,
        // 輪到誰的光暈：一般牌局只有你的倒數，別家靠這個看；重播照影片，輪到誰看牌河前的倒數圓盤，頭像不發光
        active: !videoFxOf(this.ui) && this.active === seat.seat, facing: position === L.POSITION.LEFT ? 1 : position === L.POSITION.RIGHT ? -1 : 0,
        x: a.cx - a.r, y: a.cy - a.r, w: a.r * 2, h: a.r * 2,
        gt: { type: 'avatar', label: look.avatar, area: 'avatar', seat: seat.seat, index: position },
      });
    }
  }

  /** 所在地標籤（影片沒有名牌，所以不畫名牌）。 */
  /**
   * 所在地標籤。框裡照影片量（第 12555、33438 格上方、第 7763 格右邊、第 12555 格左邊）：
   * 定位針約 14×18，中心在框左緣 +14.5；字約 21.5 像素粗體，有針時從框左緣 +27 起，沒有針時置中。
   * @param {{x:number, y:number, w:number, h:number}} loc @param {string} text @param {boolean} icon @param {number|null} seat
   */
  pin(loc, text, icon, seat) {
    this.push({
      type: 'roundRect', x: loc.x, y: loc.y, w: loc.w, h: loc.h, r: 6, fill: 'rgba(8,14,20,0.6)', stroke: 'rgba(255,255,255,0.8)', lineWidth: 1,
      gt: { type: 'pin', label: text, area: 'table', seat, index: 0 },
    });
    if (icon) this.push({ type: 'icon', name: 'pin', cx: loc.x + 14.5, cy: loc.y + loc.h / 2 + 0.5, size: 19, color: '#ffffff' });
    this.text(icon ? loc.x + 27 : loc.x + loc.w / 2, loc.y + loc.h / 2 + 1, text, { size: 21.5, weight: 'bold', align: icon ? 'left' : 'center', maxWidth: loc.w - (icon ? 30 : 6) });
  }

  plates() {
    // 開場抓位：照影片那時的標籤
    const drawPins = seatDrawPins(this.ui);
    if (drawPins) {
      for (const p of drawPins) this.pin(p, p.text, p.icon, null);
      return;
    }
    for (const position of [L.POSITION.RIGHT, L.POSITION.TOP, L.POSITION.LEFT]) {
      const seat = this.seatAt(position);
      const spot = L.SEAT_SPOTS[position];
      if (!seat || !spot) continue;
      const look = lookOf(this.ui, seat.seat);
      // 所在地（右邊那家 978..1073 × 330..355；上方那家在剩餘張數下 745..840 × 56..81）；重播照劇本玩家的所在地，沒寫就不顯示
      const video = videoLookOf(this.ui);
      const where = video ? String(/** @type {Record<string, unknown>|undefined} */ (video.players?.[seat.seat])?.region ?? '') : look.location;
      if (where) this.pin(spot.location, where, true, seat.seat);
      // 參考影片沒有名牌（風位、名字、分數）：不論影片特效開不開都不畫，只留所在地
    }
  }

  // ── 牌牆與莊家標記 ────────────────────────────────────────────────

  /** 四面牌牆（每墩上下兩張；留牌整張變暗）。由遠到近畫，近的墩蓋住遠的墩的端面。 */
  walls() {
    // 開場：牌牆從每邊靠骰盤那一端（第 17 墩）長出來，配牌前長滿
    const shown = wallStacksShown(this.ui);
    if (shown <= 0) return;
    const w = this.obs.wall;
    if (!w || w.head == null || w.tail == null || w.breakSeat == null || w.breakStack == null) return;
    const perSide = w.total / 8;
    const stacks = wallStacks(/** @type {Required<typeof w>} */ (w));
    for (const position of [L.POSITION.TOP, L.POSITION.LEFT, L.POSITION.RIGHT, L.POSITION.BOTTOM]) {
      const seat = L.seatAtPosition(position, this.viewer);
      const list = stacks[seat];
      const ordered = position === L.POSITION.LEFT ? [...list].reverse() : list;
      for (const st of ordered) {
        if (st.tiles.length === 0 || st.index < perSide - shown) continue;
        const shape = L.wallStackShape(position, st.index, st.tiles.length);
        const reserved = st.tiles.filter((t) => t.reserved).length;
        this.push({
          type: 'wallStack', ...shape.bounds,
          parts: shape.parts.map((part) => ({ points: part.points, tone: part.tone, reserved: st.tiles[Math.min(part.layer, st.tiles.length - 1)].reserved })),
          gt: { type: 'wall', label: String(st.tiles.length), area: 'wall', seat, index: st.index, reserved },
        });
      }
    }
  }

  /**
   * 桌上的莊家標記（量自參考畫面對家坐莊時）：斜放的桃紅色小方塊，頂面是菱形，左右兩個側面，
   * 頂面四邊一道淺粉紅的亮線；「莊」字黃色、逆時針轉 45°（字頭朝左上）再壓成 0.75 高
   * （各種轉法、字級逐一畫出來跟影片的黃字比，這樣重疊最多）；旁邊白色的 ▲ 指向莊家。
   */
  dealerMarker() {
    if (introOf(this.ui)?.dealt === 0) return;
    const dealer = this.obs.seats.find((s) => s.isDealer);
    if (!dealer) return;
    const position = this.positionOf(dealer.seat);
    const spot = L.DEALER_MARKER.spots[position];
    const { w, h, depth, arrow } = L.DEALER_MARKER;
    const { cx, cy } = spot;
    const top = [cx, cy - h / 2];
    const right = [cx + w / 2, cy];
    const bottom = [cx, cy + h / 2];
    const left = [cx - w / 2, cy];
    const down = (/** @type {number[]} */ [x, y]) => [x, y + depth];
    // 外圍一圈深色的邊（整個方塊的輪廓）
    this.push({ type: 'polygon', points: [top, right, down(right), down(bottom), down(left), left], fill: '#3a0b1d', stroke: 'rgba(30,8,16,0.75)', lineWidth: 2.2 });
    this.push({ type: 'polygon', points: [left, bottom, down(bottom), down(left)], fill: '#d2034f' });
    this.push({ type: 'polygon', points: [bottom, right, down(right), down(bottom)], fill: '#bd0249' });
    this.push({ type: 'polygon', points: [top, right, bottom, left], fill: '#e10352', stroke: '#ee4f8c', lineWidth: 1.3 });
    this.push({
      type: 'rect', x: cx - w / 2, y: cy - h / 2, w, h: h + depth, fill: 'rgba(0,0,0,0)',
      gt: { type: 'dealer', label: '莊', area: 'table', seat: dealer.seat, index: position },
    });
    this.push({
      type: 'text', x: cx, y: cy + 1, text: '莊', size: 22, weight: 'bold', family: 'ui', align: 'center', baseline: 'middle',
      color: '#faff53', stroke: 'rgba(150,20,40,0.55)', strokeWidth: 1.5,
      rotate: { cx, cy: cy + 1, angle: -Math.PI / 4 }, squashY: { cy: cy + 1, k: 0.75 },
    });
    // 連莊：方塊右下的「X 連莊數」
    const streak = Number(this.obs.match?.dealerStreak ?? 0);
    if (streak > 0) {
      const K = L.DEALER_MARKER.streak;
      this.text(cx + K.dx, cy + K.dy, `X${streak}`, { size: K.size, weight: 'bold', align: 'left', family: 'ui', color: K.color });
    }
    if (spot.arrow) {
      const [dx, dy] = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] }[spot.arrow];
      // 三角形的底邊離方塊的頂點 gap（往下的話從側面底下算）
      const reach = dx !== 0 ? w / 2 : dy < 0 ? h / 2 : h / 2 + depth;
      const base = reach + arrow.gap;
      const tip = base + arrow.length;
      const [px, py] = [-dy, dx];
      this.push({
        type: 'polygon',
        points: [
          [cx + dx * tip, cy + dy * tip],
          [cx + dx * base + px * arrow.half, cy + dy * base + py * arrow.half],
          [cx + dx * base - px * arrow.half, cy + dy * base - py * arrow.half],
        ],
        fill: '#fdfafe', shadow: { color: 'rgba(0,0,0,0.45)', blur: 2, x: 0, y: 1 },
      });
    }
  }

  // ── 牌河 ──────────────────────────────────────────────────────────

  rivers() {
    /** @type {Array<{d:import('../core/contracts.js').DiscardView, spot:{x:number,y:number}, g:{w:number,h:number,edge:number}, seat:number, i:number}>} */
    const all = [];
    // 可以吃碰的那張放大顯示在桌面上方時，牌河裡先不畫（跟參考畫面一樣）
    const lifted = this.spotlight();
    for (let position = 0; position < 4; position++) {
      const seat = this.seatAt(position);
      if (!seat) continue;
      const shown = seat.discards.filter((d) => !d.claimed && !(lifted && lifted.seat === seat.seat && d.tile === lifted.tile));
      const spots = L.riverPositions(position, shown.length, position === 0 ? seat.flowers.length : 0);
      const g = L.RIVER_GRIDS[position];
      shown.forEach((d, i) => all.push({ d, spot: spots[i], g, seat: seat.seat, i }));
    }
    all.sort((a, b) => a.spot.y - b.spot.y);
    const last = this.obs.lastDiscard;
    // 按住（重播）或選起（牌局中）要打的牌時，牌河裡一樣的牌染成淺青色（參考影片）
    const same = this.ui.sameKind ?? (this.ui.selectedTile != null ? kindOf(this.ui.selectedTile) : null);
    /** @type {SceneItem[]} */
    const marks = [];
    for (const { d, spot, g, seat, i } of all) {
      const latest = last != null && last.tile === d.tile && last.seat === seat;
      const tint = same != null && kindOf(d.tile) === same ? THEME.tile.sameKind : undefined;
      this.tile({ x: spot.x, y: spot.y, w: g.w, h: g.h }, d.tile, 'flat', { edge: g.edge, area: 'river', seat, index: i, tint });
      // 宣告聽牌打出的那張標一個小「聽」；重播照影片不標（影片的聽牌標在人物旁的圓章）
      if (d.readyDeclared && !videoFxOf(this.ui)) {
        marks.push({ type: 'circle', cx: spot.x + g.w - 5, cy: spot.y + 5, r: 8, fill: THEME.accent.amber, stroke: '#3b2300', lineWidth: 1, forTileId: d.tile });
        marks.push({ type: 'text', x: spot.x + g.w - 5, y: spot.y + 5.5, text: '聽', size: 10, color: '#2a1600', align: 'center', baseline: 'middle', weight: 'bold', family: 'ui', forTileId: d.tile });
      }
      if (latest) {
        // 參考影片：最新打出的那張上方一個長三角指標，尖端在牌的上緣，落進牌河後一上一下地跳
        const P = L.RIVER_POINTER;
        const tipY = spot.y - P.lift + L.pointerDrop(this.ui.pointerAge);
        marks.push({ type: 'pointer', cx: spot.x + g.w / 2 + P.dx, tipY, w: P.w, h: P.h, forTileId: d.tile });
      }
    }
    for (const m of marks) this.push(m);
  }

  // ── 花牌 ──────────────────────────────────────────────────────────

  /**
   * 花牌。你的花在牌河前面（影片上疊在牌河上），別家的花在牌河後面。
   * @param {{mine: boolean}} which mine：只畫你的（true）或只畫別家的（false）
   */
  flowers({ mine }) {
    for (let position = 0; position < 4; position++) {
      if ((position === 0) !== mine) continue;
      const seat = this.seatAt(position);
      if (!seat) continue;
      // 下家的花往左上疊，舊的蓋在新的前面（影片第二十七局第 221500 格：最早的夏整張看得到，秋、梅往左上各露出一截），所以從最後一張畫起
      const order = seat.flowers.map((id, i) => /** @type {[number, number]} */ ([id, i]));
      if (position === L.POSITION.RIGHT) order.reverse();
      order.forEach(([id, i]) => {
        if (position === 0) {
          this.tile(L.bottomFlowerRect(i, seat.flowers.length), id, 'flat', { edge: L.FLOWER.edge, area: 'flower', seat: seat.seat, index: i });
        } else if (position === L.POSITION.LEFT) {
          this.leftFlower(L.leftFlowerQuad(i, seat.flowers.length), id, seat.seat, i);
        } else {
          // 對家的花圖案朝他（影片上是倒的）
          this.tile(L.opponentFlowerRect(position, i), id, 'flat', { edge: 4, area: 'flower', seat: seat.seat, index: i, faceTurn: position === L.POSITION.TOP });
        }
      });
    }
  }

  /**
   * 上家一張平躺的花：牌面貼到透視的平行四邊形上（圖案的上方朝桌心），牌身往下擠出一截，
   * 近緣與朝桌心那一側看得到牌側（上面一條淺灰、下面牌背藍；影片是米色＋牌背色）。
   * @param {{farOuter:number[], farInner:number[], nearOuter:number[], nearInner:number[]}} q
   * @param {number} id
   * @param {number} seat
   * @param {number} index
   */
  leftFlower(q, id, seat, index) {
    const e = L.OPPONENT_FLOWER.left.side;
    const down = (/** @type {number[]} */ p, /** @type {number} */ d) => [p[0], p[1] + d];
    const sides = (/** @type {number} */ d) => [q.farInner, down(q.farInner, d), down(q.nearInner, d), down(q.nearOuter, d), q.nearOuter, q.nearInner];
    this.push({ type: 'polygon', points: sides(e), fill: THEME.tile.back });
    this.push({ type: 'polygon', points: sides(1.3), fill: THEME.tile.front[1] });
    this.laidTile(q, true, id, { edge: 0, front: 0, area: 'flower', seat, index });
  }

  // ── 對手牌架 ──────────────────────────────────────────────────────

  racks() {
    for (const position of [L.POSITION.TOP, L.POSITION.LEFT, L.POSITION.RIGHT]) {
      const seat = this.seatAt(position);
      if (seat) this.rack(position, seat);
    }
  }

  /**
   * @param {SeatView} seat
   * @param {number} capacity
   */
  splitConcealed(seat, capacity) {
    /** @type {(number|null)[]} */
    let main;
    let hasExtra = false;
    /** @type {number|null} */
    let extra = null;
    if (Array.isArray(seat.hand)) {
      main = [...seat.hand];
      if (seat.drawn != null) {
        hasExtra = true;
        extra = seat.drawn;
      } else if (main.length > capacity) {
        hasExtra = true;
        extra = /** @type {number} */ (main.pop());
      } else if (seat.hasDrawnTile && main.length > 0 && seat.concealedCount > main.length) {
        hasExtra = true;
      }
    } else {
      const total = Math.max(0, seat.concealedCount);
      hasExtra = total > 0 && (seat.hasDrawnTile || total > capacity);
      main = new Array(Math.max(0, hasExtra ? total - 1 : total)).fill(null);
    }
    return { main, hasExtra, extra };
  }

  /**
   * @param {number} position
   * @param {SeatView} seat
   */
  rack(position, seat) {
    // 牌局結束、看得到這家的牌：攤開平躺在桌上（影片：胡牌那一刻四家一起攤牌）
    if (this.obs.result && Array.isArray(seat.hand)) {
      this.laidRack(position, seat);
      return;
    }
    if (position !== L.POSITION.TOP) {
      this.sideRack(position, seat);
      return;
    }
    const capacity = L.bottomHandCapacity(seat.melds.length);
    const { main, hasExtra, extra } = this.splitConcealed(seat, capacity);
    /** @type {Array<{rect:Rect, id:number|null, style:string, area:string, index:number, faceDown?:boolean}>} */
    const specs = [];
    // 參考影片：配牌時從該家自己的左手端（畫面右端，槽位 1）排起；之後靠右手端對齊
    const start = introOf(this.ui) && seat.melds.length === 0 ? 1 : 17 - main.length;
    main.forEach((id, j) => specs.push(this.topRackSpec(start + j, id, j)));
    if (hasExtra) specs.push(this.topRackSpec(17, extra, main.length));
    const moving = this.rackMoves(seat, capacity, specs.length);
    if (moving) {
      // 手切：打之前的牌架少掉打出的那張（留空格），其餘照 progress 從原位滑到現在的位置
      const before = this.splitConcealed(this.rackBeforeSeat(seat, moving), capacity);
      const startB = 17 - before.main.length;
      const from = before.main.map((id, j) => this.topRackSpec(startB + j, id, j));
      if (before.hasExtra) from.push(this.topRackSpec(17, before.extra, before.main.length));
      const pairs = this.rackPairs(from, specs, moving);
      if (pairs) {
        const p = moving.progress;
        for (const [a, b] of pairs) {
          const rect = { x: a.rect.x + (b.rect.x - a.rect.x) * p, y: a.rect.y + (b.rect.y - a.rect.y) * p, w: b.rect.w, h: b.rect.h };
          this.tile(rect, b.id, b.style, { edge: 5, area: b.area, seat: seat.seat, index: b.index, faceDown: b.faceDown });
        }
        return;
      }
    }
    for (const s of specs) this.tile(s.rect, s.id, s.style, { edge: 5, area: s.area, seat: seat.seat, index: s.index, faceDown: s.faceDown });
  }

  /**
   * 這家正在手切後的牌架動畫嗎（ui.rackMotion，見 LiveFx）；張數對得上才畫。
   * @param {SeatView} seat @param {number} capacity @param {number} count 現在牌架上的張數
   */
  rackMoves(seat, capacity, count) {
    const m = this.ui.rackMotion;
    if (!m || m.seat !== seat.seat) return null;
    const before = this.splitConcealed(this.rackBeforeSeat(seat, m), capacity);
    const total = before.main.length + (before.hasExtra ? 1 : 0);
    if (total !== count + 1) return null;
    const slot = m.from ? this.nearestRackSlot(seat, m, capacity) : m.slot;
    if (slot < 0 || slot >= total) return null;
    return { ...m, slot };
  }

  /**
   * 打之前的牌架上離 m.from 最近的那一格（重播照劇本量的起飛位置找打的是哪一張）。
   * @param {SeatView} seat @param {NonNullable<UiState['rackMotion']>} m @param {number} capacity
   */
  nearestRackSlot(seat, m, capacity) {
    const position = this.positionOf(seat.seat);
    const before = this.splitConcealed(this.rackBeforeSeat(seat, m), capacity);
    const centers = this.rackCenters(position, seat.melds.length, before.main.length, before.hasExtra);
    const [fx, fy] = /** @type {number[]} */ (m.from);
    let best = m.slot;
    let bestD = Infinity;
    centers.forEach((c, i) => {
      const d = (c.cx - fx) ** 2 + (c.cy - fy) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }

  /**
   * 牌架上每一格的中心（暗手照順序，剛摸的那張排最後）。
   * @param {number} position @param {number} meldCount @param {number} mainCount @param {boolean} hasExtra
   */
  rackCenters(position, meldCount, mainCount, hasExtra) {
    /** @type {Array<{cx:number, cy:number}>} */
    const out = [];
    if (position === L.POSITION.TOP) {
      const start = 17 - mainCount;
      for (let j = 0; j < mainCount; j++) { const r = L.rackSlot(L.POSITION.TOP, start + j); out.push({ cx: r.cx, cy: r.cy }); }
      if (hasExtra) { const r = L.rackSlot(L.POSITION.TOP, 17); out.push({ cx: r.cx, cy: r.cy }); }
      return out;
    }
    const plan = L.sideRackPlan(position, meldCount, mainCount, hasExtra);
    for (const u of plan.main) { const r = L.sideLyingRect(position, u); out.push({ cx: r.cx, cy: r.cy }); }
    if (plan.extra != null) { const r = L.sideLyingRect(position, plan.extra); out.push({ cx: r.cx, cy: r.cy }); }
    return out;
  }

  /** 打之前那一格的牌架（當成 SeatView 給 splitConcealed） @param {SeatView} seat @param {NonNullable<UiState['rackMotion']>} m */
  rackBeforeSeat(seat, m) {
    const b = m.before;
    return /** @type {SeatView} */ ({ ...seat, hand: b.hand, drawn: b.drawn, concealedCount: b.concealedCount, hasDrawnTile: b.hasDrawnTile });
  }

  /**
   * 打之前的牌架（去掉打出的那張）對到現在的牌架：看得到牌時照牌對，看不到時照順序對。
   * @template {{id:number|null}} T @param {T[]} from @param {T[]} to @param {{slot:number}} m @returns {Array<[T, T]>|null}
   */
  rackPairs(from, to, m) {
    const rest = from.filter((_, i) => i !== m.slot);
    if (rest.length !== to.length) return null;
    if (rest.every((r) => r.id != null) && to.every((r) => r.id != null)) {
      const used = new Set();
      /** @type {Array<[T, T]>} */
      const pairs = [];
      for (const b of to) {
        const i = rest.findIndex((r, k) => !used.has(k) && r.id === b.id);
        if (i < 0) return null;
        used.add(i);
        pairs.push([rest[i], b]);
      }
      return pairs;
    }
    return rest.map((r, i) => /** @type {[T, T]} */ ([r, to[i]]));
  }

  /**
   * 別家的副露（L.MELD_STRIP），比別家的花、牌河、牌架早畫：影片對家的花疊在副露下緣上、下家的花蓋到副露朝桌心那一面；
   * 上家的副露在遠端、暗手接在後面（近的蓋住遠的），下家的暗手在遠端、跟副露之間空著。
   * 攤牌時左右兩家的副露跟攤開的牌一起畫（laidRack），對家的副露留在原位。
   */
  opponentMelds() {
    for (const position of [L.POSITION.TOP, L.POSITION.LEFT, L.POSITION.RIGHT]) {
      const seat = this.seatAt(position);
      if (!seat || seat.melds.length === 0) continue;
      if (position === L.POSITION.TOP) this.topMelds(seat);
      else if (!(this.obs.result && Array.isArray(seat.hand))) this.sideMelds(position, seat);
    }
  }

  /**
   * 對家的副露：平躺一排靠右（L.MELD_STRIP.top），圖案朝對家；槓的第四張疊在中間那張上面，最後畫。
   * @param {SeatView} seat
   */
  topMelds(seat) {
    const G = L.MELD_STRIP.top;
    seat.melds.forEach((meld, k) => {
      const concealedKong = meld.type === 'kong' && meld.kong === 'concealed';
      const count = meld.type === 'kong' ? 4 : 3;
      for (let j = 0; j < count; j++) {
        // 暗槓蓋著的是底下三張，疊上去的那張照牌面
        this.tile(L.topMeldRect(k, j), meld.tiles[j] ?? null, 'flat', {
          edge: G.edge, area: 'meld', seat: seat.seat, index: k * 4 + j, faceDown: concealedKong && j < 3, faceTurn: true,
        });
      }
    });
  }

  /**
   * 攤牌：別家的牌平躺在桌上（量自影片第二局第 11080 格，L.LAID）。對家一排、圖案倒過來；左右兩家連成一條斜帶。
   * 贏家胡的那張另放（對家在左邊、左右兩家放在剛摸的牌的位置）。
   * @param {number} position
   * @param {SeatView} seat
   */
  laidRack(position, seat) {
    const result = this.obs.result;
    const main = /** @type {number[]} */ (seat.hand).slice().sort((a, b) => kindOf(a) - kindOf(b) || a - b);
    /** @type {number|null} */
    let extra = seat.drawn ?? null;
    // 放槍胡：胡的是別家打的那張，不在手牌裡，另外擺出來
    if (extra == null && result?.winner === seat.seat && result.tile != null) extra = result.tile;
    if (extra != null && main.length > 16 - 3 * seat.melds.length) {
      const i = main.lastIndexOf(extra);
      if (i >= 0) main.splice(i, 1);
    }
    const o = (/** @type {number} */ index) => ({ edge: 0, area: 'rack', seat: seat.seat, index });
    if (position === L.POSITION.TOP) {
      const G = L.LAID.top;
      const rect = (/** @type {number} */ x) => ({ x, y: G.y, w: G.w, h: G.h + G.edge });
      // 副露留在牌局中的位置（靠右），攤開的手牌靠到副露左邊、隔 10（同牌局中暗手與副露之間）；沒有副露時靠右到 794
      const melds = seat.melds.length;
      const right = melds ? L.topMeldRect(melds - 1, 2).x - 10 : G.right;
      main.forEach((id, j) => this.tile(rect(right - G.dx * (j + 1)), id, 'flat', { ...o(j), edge: G.edge, faceTurn: true }));
      if (extra != null) this.tile(rect(G.extraX), extra, 'flat', { ...o(main.length), edge: G.edge, faceTurn: true });
      return;
    }
    const left = position === L.POSITION.LEFT;
    const plan = L.sideRackPlan(position, seat.melds.length, main.length, extra != null);
    /** @type {Array<{u:number, id:number|null, index:number, area:string, faceDown?:boolean}>} */
    const tiles = main.map((id, j) => ({ u: plan.main[j], id, index: j, area: 'rack' }));
    if (extra != null && plan.extra != null) tiles.push({ u: plan.extra, id: extra, index: main.length, area: 'rack' });
    seat.melds.forEach((meld, k) => {
      const faceDown = meld.type === 'kong' && meld.kong === 'concealed';
      for (let j = 0; j < Math.min(3, meld.tiles.length); j++) {
        // 該家自己的左→右：左家是遠→近、右家是近→遠
        tiles.push({ u: left ? plan.melds[k] + j : plan.melds[k] + 2 - j, id: meld.tiles[j] ?? null, index: k * 4 + j, area: 'meld', faceDown });
      }
    });
    tiles.sort((a, b) => a.u - b.u);
    const nearest = tiles.length ? tiles[tiles.length - 1].u : 0;
    const e = (left ? L.LAID.left : L.LAID.right).edge;
    const side = THEME.tile.back;
    for (const t of tiles) {
      const q = L.laidQuad(position, t.u);
      // 牌側：內緣（朝桌心那一邊）外面一條，最靠近畫面那張的下緣也看得到
      const dx = left ? e : -e;
      this.push({ type: 'polygon', points: [q.farInner, q.nearInner, [q.nearInner[0] + dx, q.nearInner[1]], [q.farInner[0] + dx, q.farInner[1]]], fill: side });
      if (t.u === nearest) this.push({ type: 'polygon', points: [q.nearOuter, q.nearInner, [q.nearInner[0] + dx, q.nearInner[1]], [q.nearInner[0] + dx, q.nearInner[1] + e], [q.nearOuter[0], q.nearOuter[1] + e]], fill: side });
      this.laidTile(q, left, t.id, { edge: 0, area: t.area, seat: seat.seat, index: t.index, faceDown: t.faceDown });
    }
  }

  /**
   * 一張平躺在斜帶上的牌：直立的牌（lw × lh，圖案朝上）用仿射轉換貼到四邊形上，圖案的上方朝桌心。
   * @param {{farOuter:number[], farInner:number[], nearOuter:number[], nearInner:number[]}} q
   * @param {boolean} left
   * @param {number|null} id
   * @param {{edge?:number, front?:number, area:string, seat?:number|null, index?:number, faceDown?:boolean}} o
   */
  laidTile(q, left, id, o) {
    const lw = 24;
    const lh = 32;
    // 左家：牌的左上角在遠內、牌的橫向往近端、直向往外緣；右家：左上角在近內、橫向往遠端、直向往外緣
    const [P0, PX, PY] = left ? [q.farInner, q.nearInner, q.farOuter] : [q.nearInner, q.farInner, q.nearOuter];
    const matrix = [(PX[0] - P0[0]) / lw, (PX[1] - P0[1]) / lw, (PY[0] - P0[0]) / lh, (PY[1] - P0[1]) / lh, P0[0], P0[1]].map((v) => Math.round(v * 10000) / 10000);
    const xs = [q.farOuter[0], q.farInner[0], q.nearOuter[0], q.nearInner[0]];
    const ys = [q.farOuter[1], q.farInner[1], q.nearOuter[1], q.nearInner[1]];
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    const item = this.tile({ x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }, id, 'flat', o);
    Object.assign(item, { matrix, lw, lh });
    return item;
  }

  /**
   * @param {number} t
   * @param {number|null} id
   * @param {number} index
   */
  topRackSpec(t, id, index) {
    const r = L.rackSlot(L.POSITION.TOP, t);
    if (id != null) return { rect: { x: r.x, y: r.y + 4, w: r.w, h: r.h - 4 }, id, style: 'flat', area: 'rack', index };
    return { rect: { x: r.x, y: r.y, w: r.w, h: r.h }, id: null, style: 'back', area: 'rack', index };
  }

  /**
   * 左右兩家的暗手：看不到的畫成參考畫面那條連續斜帶（一片片米色牌頂＋牌背），看得到的側躺在同一條斜帶上（長邊朝桌心）。
   * 由遠到近畫，近的蓋住遠的。副露另外畫（sideMelds）。
   * @param {number} position
   * @param {SeatView} seat
   */
  sideRack(position, seat) {
    const left = position === L.POSITION.LEFT;
    const model = left ? L.SIDE_RACK.left : L.SIDE_RACK.right;
    const rotation = left ? Math.PI / 2 : -Math.PI / 2;
    const capacity = L.bottomHandCapacity(seat.melds.length);
    const { main, hasExtra, extra } = this.splitConcealed(seat, capacity);
    const plan = L.sideRackPlan(position, seat.melds.length, main.length, hasExtra);
    // 參考影片：配牌時右家也從自己的左手端（近端）排起，左家本來就是從左手端（遠端）排
    if (!left && introOf(this.ui) && seat.melds.length === 0 && !hasExtra) plan.main = plan.main.map((u) => u + Math.max(0, 16 - main.length));
    /** @type {Array<{z:number, draw:() => void}>} */
    const specs = [];
    /** @type {Array<{u:number, id:number|null, index:number, clipY:number}>} */
    let items = main.map((id, j) => ({ u: plan.main[j], id, index: j, clipY: model.clipY }));
    if (plan.extra != null) items.push({ u: plan.extra, id: extra, index: main.length, clipY: model.extraClipY });
    const moving = this.rackMoves(seat, capacity, items.length);
    if (moving) {
      // 手切：打之前的牌架少掉打出的那張（留空格），其餘照 progress 從原位滑到現在的位置
      const before = this.splitConcealed(this.rackBeforeSeat(seat, moving), capacity);
      const planB = L.sideRackPlan(position, seat.melds.length, before.main.length, before.hasExtra);
      const from = before.main.map((id, j) => ({ u: planB.main[j], id, index: j, clipY: model.clipY }));
      if (planB.extra != null) from.push({ u: planB.extra, id: before.extra, index: before.main.length, clipY: model.extraClipY });
      const pairs = this.rackPairs(from, items, moving);
      if (pairs) items = pairs.map(([a, b]) => ({ ...b, u: a.u + (b.u - a.u) * moving.progress, clipY: moving.progress < 1 ? a.clipY : b.clipY }));
    }
    // 一排裡最靠近畫面的那張（近端沒有緊鄰的牌）看得到近端那一面
    const occupied = items.map((it) => it.u);
    const endVisible = (/** @type {number} */ u) => !occupied.some((v) => Math.abs(v - (u + 1)) < 0.3);
    /**
     * @param {number} u
     * @param {number|null} id
     * @param {number} index
     * @param {number} clipY
     */
    const concealed = (u, id, index, clipY) => {
      if (id == null) {
        const slat = L.sideSlat(position, u, { clipY, end: endVisible(u) });
        specs.push({ z: slat.cy, draw: () => this.slat(slat, position, seat.seat, index) });
        return;
      }
      const r = L.sideLyingRect(position, u);
      specs.push({ z: r.cy, draw: () => this.tile(r, id, 'flat', { edge: 3, area: 'rack', seat: seat.seat, index, rotation }) });
    };
    for (const it of items) concealed(it.u, it.id, it.index, it.clipY);
    specs.sort((a, b) => a.z - b.z);
    for (const s of specs) s.draw();
  }

  /**
   * 牌局中左右兩家的副露：照影片平躺在牌架上（L.MELD_STRIP：上家從遠端、下家從近端一組組排），由遠到近畫。
   * @param {number} position
   * @param {SeatView} seat
   */
  sideMelds(position, seat) {
    const left = position === L.POSITION.LEFT;
    const G = left ? L.MELD_STRIP.left : L.MELD_STRIP.right;
    /** @type {Array<{z:number, draw:() => void}>} */
    const specs = [];
    seat.melds.forEach((meld, k) => {
      const isKong = meld.type === 'kong';
      const faceDown = isKong && meld.kong === 'concealed';
      for (let j = 0; j < 3; j++) {
        // 該家自己的左→右：上家是遠→近、下家是近→遠（meldQuad 已經換好）
        const q = L.meldQuad(position, k, j);
        const o = { area: 'meld', seat: seat.seat, index: k * 4 + j, faceDown };
        specs.push({ z: (q.farOuter[1] + q.nearOuter[1]) / 2, draw: () => this.laidWithBody(q, left, meld.tiles[j] ?? null, o, G.down) });
      }
      if (isKong) {
        // 槓的第四張疊在中間那張上面（往上一個牌身的厚度），比三張都晚畫
        const mid = L.meldQuad(position, k, 1);
        const up = (/** @type {number[]} */ p) => [p[0] - G.down[0], p[1] - G.down[1]];
        const q = { farOuter: up(mid.farOuter), farInner: up(mid.farInner), nearOuter: up(mid.nearOuter), nearInner: up(mid.nearInner) };
        const last = L.meldQuad(position, k, left ? 2 : 0);
        const o = { area: 'meld', seat: seat.seat, index: k * 4 + 3 };
        specs.push({ z: Math.max(last.nearOuter[1], mid.nearOuter[1]) + 0.1, draw: () => this.laidWithBody(q, left, meld.tiles[3] ?? null, o, G.down) });
      }
    });
    specs.sort((a, b) => a.z - b.z);
    for (const s of specs) s.draw();
  }

  /**
   * 一張平躺、看得到牌身的牌（牌局中左右兩家的副露）：先畫朝桌心那一面與近端那一面（上面白色牌身、下面牌背色），再貼牌面。
   * 近端那一面平常被下一張蓋住，只有組與組之間、最後一張看得到。
   * @param {{farOuter:number[], farInner:number[], nearOuter:number[], nearInner:number[]}} q
   * @param {boolean} left
   * @param {number|null} id
   * @param {{area:string, seat:number, index:number, faceDown?:boolean}} o
   * @param {readonly number[]} down 牌面往下到桌面的位移
   */
  laidWithBody(q, left, id, o, down) {
    const at = (/** @type {number[]} */ p, /** @type {number} */ f) => [p[0] + down[0] * f, p[1] + down[1] * f];
    const share = L.MELD_STRIP.bodyShare;
    for (const [a, b] of [[q.farInner, q.nearInner], [q.nearOuter, q.nearInner]]) {
      this.push({ type: 'polygon', points: [a, b, at(b, 1), at(a, 1)], fill: THEME.tile.back });
      this.push({ type: 'polygon', points: [a, b, at(b, share), at(a, share)], fill: THEME.tile.front[1] });
    }
    return this.laidTile(q, left, id, { edge: 0, front: 0, ...o });
  }

  /**
   * 側邊牌架上一片看不到的牌：米色牌頂＋牌背兩塊多邊形（畫的時候照多邊形填色），框是外接矩形。
   * @param {import('./layout.js').SideSlat} s
   * @param {number} position
   * @param {number} seat
   * @param {number} index
   */
  slat(s, position, seat, index) {
    return this.push({
      type: 'tile', ...s.bounds, kind: null, style: 'slat', edge: 0,
      parts: [
        { tone: 'top', points: s.top, along: s.topAlong, axis: s.topAxis },
        { tone: 'back', points: s.back, along: s.backAlong, axis: s.backAxis },
        { tone: 'end', points: s.end },
      ],
      seams: s.seams, farSeam: s.farSeam, innerEdge: s.innerEdge,
      gt: { type: 'tile', label: 'back', area: 'rack', seat, index },
    });
  }

  // ── 下方副露與手牌 ────────────────────────────────────────────────

  bottomMelds() {
    const seat = this.seatAt(0);
    if (!seat) return;
    // 你剛吃碰：新的那組由 bottomHand 夾在手牌中間畫（見 meldInXs）
    const fresh = this.ui.meldIn ? this.ui.meldIn.prevMelds : -1;
    seat.melds.forEach((meld, k) => {
      if (k !== fresh) this.bottomMeld(seat, meld, k);
    });
  }

  /** @param {SeatView} seat @param {SeatView['melds'][number]} meld @param {number} k 第幾組 */
  bottomMeld(seat, meld, k) {
    const M = L.MELD;
    const start = L.meldStartX(k);
    const isKong = meld.type === 'kong';
    const concealedKong = isKong && meld.kong === 'concealed';
    /** @type {Rect[]} */
    const rects = [];
    for (let j = 0; j < 3; j++) {
      const r = { x: start + j * M.pitch, y: M.top, w: M.tileW, h: M.h };
      rects.push(r);
      // 暗槓蓋著的三張：近端的牌側看得到牌背色一截、白色牌身一截（M.down）
      const side = concealedKong ? { edge: M.down.side, downFace: M.down.face } : { edge: M.edge };
      this.tile(r, meld.tiles[j] ?? null, 'flat', { ...side, area: 'meld', seat: seat.seat, index: k * 4 + j, faceDown: concealedKong });
    }
    if (isKong) {
      const r = { x: start + M.pitch, y: M.raisedTop, w: M.tileW, h: M.raisedH };
      rects.push(r);
      this.tile(r, meld.tiles[3] ?? null, 'flat', { edge: M.raisedEdge, glyph: M.raisedGlyph, area: 'meld', seat: seat.seat, index: k * 4 + 3 });
    }
    // 吃碰來的那張標一個小三角指向出牌那家；重播照影片不標
    if (meld.claimedTile != null && meld.fromSeat != null && !videoFxOf(this.ui)) {
      const at = meld.tiles.indexOf(meld.claimedTile);
      const r = rects[at];
      if (r) {
        const from = this.positionOf(meld.fromSeat);
        const dir = from === 1 ? 'right' : from === 2 ? 'up' : from === 3 ? 'left' : 'down';
        this.push({ type: 'triangle', cx: r.x + r.w / 2, cy: r.y + 9, size: 8, dir, fill: THEME.accent.amber, stroke: '#3b2300' });
      }
    }
  }

  bottomHand() {
    const seat = this.seatAt(0);
    if (!seat) return;
    const capacity = L.bottomHandCapacity(seat.melds.length);
    const { main, hasExtra, extra } = this.splitConcealed(seat, capacity);
    // 參考影片：配牌時一墩一墩從最左邊的槽位排起，配完才是靠右對齊的手牌
    const intro = introOf(this.ui);
    const dealing = Boolean(intro) && seat.melds.length === 0;
    let xs = dealing ? main.map((_, j) => L.handSlotX(Math.min(15, j))) : L.bottomHandXs(seat.melds.length, main.length);
    // 補花理牌：每張從配牌時的槽位滑到理好的位置（補到的牌從右邊另放的位置；影片第一局第 1210–1217 格、第二局第 6921–6929 格）
    const sort = /** @type {{k:number, from:Record<number, number>}|null|undefined} */ (this.ui.sort);
    if (sort && seat.melds.length === 0 && !hasExtra) {
      const { k, from } = sort;
      xs = main.map((id, j) => {
        const slot = id == null ? undefined : from[id];
        if (slot === undefined) return xs[j];
        const x0 = slot < 16 ? L.handSlotX(slot) : L.HAND.extraX + (slot - 16) * 16;
        return Math.round((x0 + (xs[j] - x0) * k) * 10) / 10;
      });
    }
    const idle = this.handIdle();
    const locked = this.handLocked(seat);
    /** @type {Array<{x:number, y:number, cand:{tile:number, waits:Array<{kind:number, remaining:number}>}}>} */
    const badges = [];
    const place = (/** @type {number|null} */ id, /** @type {number} */ x, /** @type {number} */ index, /** @type {string} */ area) => {
      const selectable = id != null && this.selectable.has(id);
      const selected = id != null && this.ui.selectedTile === id;
      const hovered = selectable && this.ui.hoverTile === id;
      // 實戰模式：吃碰選單出現時，用得到的牌除了亮著還抬高（ui.claimRaise）
      const claimLift = this.ui.claimRaise && this.claimUsable != null && id != null && this.claimUsable.has(id);
      const raise = selected || claimLift ? L.HAND.raise : hovered ? L.HAND.hoverRaise : 0;
      const y = L.HAND.top - raise;
      // 聽牌之後手牌鎖住：整排暗下來（你的回合 150、別家的回合灰上再暗 122；摸到的那張不暗。影片第三局 278.089 起）
      const lockedTile = locked && area === 'hand';
      const dim = lockedTile || (this.selectable.size > 0 && id != null && !selectable) || (this.claimUsable != null && (id == null || !this.claimUsable.has(id)));
      this.tile({ x, y, w: L.HAND.tileW, h: L.HAND.tileH }, id, 'stand', {
        edge: L.HAND.edge, area, seat: seat.seat, index, dim: dim ? (lockedTile && idle ? 'idleDim' : true) : idle ? 'idle' : false, outline: selected ? 'selected' : null,
      });
      if (selectable) this.hit({ shape: 'rect', x, y, w: L.HAND.tileW, h: L.HAND.tileH + raise }, { kind: 'handTile', tile: /** @type {number} */ (id) });
      const cand = id != null ? this.candidates.get(id) : undefined;
      if (cand) badges.push({ x, y, cand });
    };
    // 重播你出牌的那一下：拖起的牌留空位、兩邊讓開，放開後合攏（null = 這一刻不畫）；你吃碰之後滑到新的位置
    const moved = this.handMotionXs(seat, capacity, main, xs, hasExtra ? extra : null) ?? this.meldInXs(seat, main, xs, hasExtra ? extra : null);
    // 正在滑進去的那張畫在最底下（被上面的牌蓋住，只從空隙看得到）
    const order = main.map((_, j) => j);
    const under = moved?.under ?? null;
    if (under != null) order.sort((a, b) => Number(b === under) - Number(a === under));
    // 你剛吃碰：壓在新副露底下的牌先畫，再畫新的副露，其他的牌蓋在上面
    const beneath = moved?.beneath ?? null;
    const fresh = this.ui.meldIn ? seat.melds[this.ui.meldIn.prevMelds] : undefined;
    const layer = (/** @type {boolean} */ low) => {
      for (const j of order) {
        if (Boolean(beneath?.has(j)) !== low) continue;
        const x = moved ? moved.main[j] : xs[j];
        if (x != null) place(main[j], x, j, 'hand');
      }
    };
    if (beneath) layer(true);
    if (fresh && this.ui.meldIn) this.bottomMeld(seat, fresh, this.ui.meldIn.prevMelds);
    layer(false);
    // 聽牌之後摸到的那張由一隻手拿著（見 autoDrawHand），另放的位置先空著
    if (hasExtra && !this.ui.autoDraw) {
      const x = moved ? moved.extra : L.HAND.extraX;
      if (x != null) place(extra, x, main.length, 'drawn');
    }
    this.draggedTile(seat, moved?.from ?? null);
    this.autoDrawHand(seat);
    for (const { x, y, cand } of badges) {
      const total = totalRemaining(cand);
      const best = total > 0 && total === this.maxCandidate;
      const w = 50;
      this.push({
        type: 'roundRect', x: x + (L.HAND.tileW - w) / 2, y: y - 24, w, h: 20, r: 10,
        fill: best ? '#ffd166' : 'rgba(12,20,28,0.88)', stroke: best ? '#7a4b00' : THEME.accent.amber, lineWidth: 1.2,
      });
      this.text(x + L.HAND.tileW / 2, y - 13.5, `聽${total}`, { size: 13, weight: 'bold', align: 'center', color: best ? '#2a1600' : THEME.accent.amber });
    }
  }

  /**
   * 重播：聽牌之後你摸牌，一隻卡通手指（本沙盒自己畫的）從右上方伸下來捏著摸到的那張，
   * 牌跟手一起往右轉、手指慢慢抬起露出牌面（位置與時間見 L.AUTO_DRAW）。
   * @param {SeatView} seat
   */
  autoDrawHand(seat) {
    const a = /** @type {{tile:number, age:number, win?:boolean}|null|undefined} */ (this.ui.autoDraw);
    if (!a) return;
    const P = L.AUTO_DRAW;
    const lin = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));
    // 摸到胡牌：先一團金光，最後一團粉紅爆光（畫在牌後面、手牌前面）
    if (a.win) {
      const G = P.gold;
      const g = Math.min(lin((a.age - G.from) / G.fade), lin((G.to - a.age) / G.fade));
      if (g > 0) {
        this.push({
          type: 'circle', cx: G.cx, cy: G.cy, r: G.r, alpha: g,
          fill: { kind: 'radial', x0: G.cx, y0: G.cy, r0: 0, x1: G.cx, y1: G.cy, r1: G.r, stops: [[0, 'rgba(255,236,150,0.95)'], [0.35, 'rgba(255,196,70,0.6)'], [1, 'rgba(255,170,40,0)']] },
        });
      }
      const B = P.burst;
      if (a.age >= B.from) {
        const grow = lin((a.age - B.from) / B.grow);
        const r = B.r * (0.35 + 0.65 * grow);
        const spin = (a.age - B.from) * 0.9;
        for (let j = 0; j < B.rays; j++) {
          const th = spin + (Math.PI * 2 * j) / B.rays;
          const len = r * (j % 2 ? 1.25 : 1.05);
          const half = 0.07;
          this.push({
            type: 'polygon', alpha: 0.55 * grow,
            points: [[B.cx, B.cy], [B.cx + len * Math.cos(th - half), B.cy + len * Math.sin(th - half)], [B.cx + len * Math.cos(th + half), B.cy + len * Math.sin(th + half)]],
            fill: { kind: 'radial', x0: B.cx, y0: B.cy, r0: 0, x1: B.cx, y1: B.cy, r1: len, stops: [[0, 'rgba(255,150,200,0.9)'], [1, 'rgba(255,90,160,0)']] },
          });
        }
        this.push({
          type: 'circle', cx: B.cx, cy: B.cy, r,
          fill: { kind: 'radial', x0: B.cx, y0: B.cy, r0: 0, x1: B.cx, y1: B.cy, r1: r, stops: [[0, 'rgba(255,214,236,0.95)'], [0.4, 'rgba(255,120,185,0.7)'], [1, 'rgba(255,80,150,0)']] },
        });
      }
    }
    // 影片：0 到 1 秒等速轉；沒胡的牌等速往上抬、之後手指抬開時往右下掉，胡牌幾乎不抬、最後手指抬開時往下滑（見 L.autoDrawPose）
    const { cx, cy, angle, scale } = L.autoDrawPose(a.age, !!a.win);
    const rotate = { cx, cy, angle };
    const tw = P.tileW * scale;
    const th = P.tileH * scale;
    const edge = P.edge * scale;
    const tile = this.tile({ x: cx - tw / 2, y: cy - th / 2, w: tw, h: th }, a.tile, 'flat', { edge, area: 'autoDraw', seat: seat.seat, index: 0 });
    tile.rotate = rotate;
    // 手指（在牌的座標系裡畫，整組跟著牌轉；手指不跟著牌縮放）：指尖在牌面下緣上方 tip px，往上伸出畫面，稍微往右上斜
    const tipY = cy + th / 2 - edge - L.interpolate(/** @type {any} */ (a.win ? P.winTip : P.tip), a.age);
    const fx = P.fingerDx;
    const w = P.fingerW;
    // 膚色：正中最亮、兩側較深（影片的手指正中約 (253,208,196)、左右兩側約 (230,140,110)、(218,147,125)）
    const skin = { kind: 'linear', x0: cx - w / 2, y0: 0, x1: cx + w / 2, y1: 0, stops: [[0, '#e9a487'], [0.45, '#fbd2c4'], [1, '#da9479']] };
    const lean = 0.12;
    const finger = (/** @type {number} */ dx, /** @type {number} */ top, /** @type {number} */ fw) => {
      // 指頭：下端圓的長條（多邊形近似），往上斜 lean
      const pts = /** @type {Array<[number, number]>} */ ([]);
      const bx = cx + fx + dx;
      for (let s = 0; s <= 12; s++) {
        const th = Math.PI * (s / 12);
        pts.push([bx - (fw / 2) * Math.cos(th), top + (fw / 2) * Math.sin(th)]);
      }
      const len = 320;
      pts.push([bx + fw / 2 + len * lean, top - len], [bx - fw / 2 + len * lean, top - len]);
      return pts;
    };
    // 後面兩根彎起來的手指（只露出指節，下緣比指尖高 16、8 px：影片的指尖是圓的，右邊不比正中低），再來是捏著牌的食指
    this.push({ type: 'polygon', points: finger(w * 0.75, tipY - 16 - w * 0.45, w * 0.9), fill: '#e7a68b', stroke: 'rgba(150,80,60,0.35)', lineWidth: 1, rotate });
    this.push({ type: 'polygon', points: finger(w * 0.35, tipY - 8 - w * 0.475, w * 0.95), fill: '#eeb197', stroke: 'rgba(150,80,60,0.35)', lineWidth: 1, rotate });
    const tipCenterY = tipY - w / 2;
    this.push({ type: 'polygon', points: finger(0, tipCenterY, w), fill: skin, stroke: 'rgba(150,80,60,0.45)', lineWidth: 1.2, rotate });
    // 指甲：鮭魚粉紅（影片約 (248,170,155)，比手指深），指尖只有細細一條淡粉紅的邊（影片壓著牌時看不到白邊）
    const nw = w * 0.66;
    const nh = 30;
    this.push({ type: 'roundRect', x: cx + fx - nw / 2, y: tipY - nh - 6, w: nw, h: nh, r: 11, fill: '#f5b2a3', stroke: 'rgba(196,112,92,0.6)', lineWidth: 1, rotate });
    this.push({ type: 'roundRect', x: cx + fx - nw / 2 + 2, y: tipY - 9, w: nw - 4, h: 3, r: 1.5, fill: '#fbd5c9', rotate });
    // 第一指節的紋
    this.push({ type: 'arc', cx: cx + fx, cy: tipY - nh - 30, r: w * 0.3, start: Math.PI * 0.2, end: Math.PI * 0.8, stroke: 'rgba(170,100,80,0.45)', lineWidth: 1.5, rotate });
  }

  /**
   * 重播你出牌時手牌每張的 x（量自參考影片六次出牌，見 L.HAND_DRAG）：
   *   拖著：那張留空位，左邊的往左讓、右邊的往右讓（拖的是另放的那張就不讓）；
   *   放開後：從讓開的樣子合攏到新的位置，摸到的那張從另放的位置在手牌底下滑到它的位置。
   * 沒有動畫時回傳 null。from = 拖起那張原本的 x；under = 正在滑進去的那張（畫在最底下）。
   * @param {SeatView} seat @param {number} capacity @param {(number|null)[]} main @param {number[]} xs @param {number|null} extra
   * @returns {{main: (number|null)[], extra: number|null, from: number|null, under?: number|null, beneath?: Set<number>} | null}
   */
  handMotionXs(seat, capacity, main, xs, extra) {
    const m = this.ui.handMotion;
    if (!m) return null;
    const D = L.HAND_DRAG;
    if (m.lifted != null) {
      if (extra != null && m.lifted === extra) return { main: xs.slice(), extra: null, from: L.HAND.extraX };
      const r = main.indexOf(m.lifted);
      if (r < 0) return null;
      const spread = m.spread ?? 1;
      return {
        main: xs.map((x, j) => (j === r ? null : j < r ? x - D.spreadLeft * spread : x + D.spreadRight * spread)),
        extra: extra != null ? L.HAND.extraX : null,
        from: xs[r],
      };
    }
    if (m.closing == null || !m.prevMain) return null;
    // 放開前的樣子：舊手牌照一樣的規則分成一排加另放的那張，拿走的那張兩邊讓開
    const before = this.splitConcealed({ ...seat, hand: m.prevMain, drawn: m.prevExtra ?? null, hasDrawnTile: m.prevExtra != null }, capacity);
    const beforeXs = L.bottomHandXs(seat.melds.length, before.main.length);
    const r = before.main.indexOf(m.removed);
    /** @type {Map<number, number>} */
    const from = new Map();
    before.main.forEach((id, k) => {
      if (id == null || k === r) return;
      from.set(id, beforeXs[k] + (r < 0 ? 0 : k < r ? -D.spreadLeft : D.spreadRight));
    });
    const p = m.closing;
    const lerp = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ q) => a + (b - a) * q;
    /** @type {number|null} */
    let under = null;
    const mainXs = main.map((id, j) => {
      const x0 = id == null ? undefined : from.get(id);
      if (x0 !== undefined) return lerp(x0, xs[j], p);
      // 摸到的那張（原本另放在右邊）：在手牌底下往左滑到它的位置
      under = j;
      return lerp(L.HAND.extraX, xs[j], m.insert ?? 1);
    });
    return { main: mainXs, extra: extra != null ? L.HAND.extraX : null, from: null, under };
  }

  /**
   * 重播你吃碰（明槓、暗槓）之後的手牌：每張從喊之前的位置（喊之前的手牌照一樣的規則排）滑到新的位置，要另放的那張也是
   * （每一格走幾成逐格量，見 REPLAY_TIMING.claimSlide）。新的副露一開始就在最後的位置：喊之前在它左緣（含）以左的牌
   * （beneath）畫在它底下，其他的蓋在它上面，滑開時才一張張露出來（影片最左那張一萬被西蓋住、二萬蓋住第二張西）。
   * 沒有動畫時回傳 null。
   * @param {SeatView} seat @param {(number|null)[]} main @param {number[]} xs @param {number|null} extra
   * @returns {{main: number[], extra: number|null, from: null, beneath: Set<number>} | null}
   */
  meldInXs(seat, main, xs, extra) {
    const m = this.ui.meldIn;
    if (!m) return null;
    const melds = m.prevMelds;
    const before = this.splitConcealed({ ...seat, melds: seat.melds.slice(0, melds), hand: m.prevMain, drawn: m.prevExtra, hasDrawnTile: m.prevExtra != null }, L.bottomHandCapacity(melds));
    const beforeXs = L.bottomHandXs(melds, before.main.length);
    /** @type {Map<number, number>} */
    const from = new Map();
    before.main.forEach((id, k) => {
      if (id != null) from.set(id, beforeXs[k]);
    });
    if (before.extra != null) from.set(before.extra, L.HAND.extraX);
    const slide = (/** @type {number} */ a, /** @type {number} */ b) => Math.round((a + (b - a) * m.slide) * 10) / 10;
    const edge = L.meldStartX(melds);
    /** @type {Set<number>} */
    const beneath = new Set();
    const mainXs = main.map((id, j) => {
      const x0 = id == null ? undefined : from.get(id);
      if (x0 === undefined) return xs[j];
      if (x0 <= edge) beneath.add(j);
      return slide(x0, xs[j]);
    });
    const x0 = extra == null ? undefined : from.get(extra);
    return { main: mainXs, extra: extra == null ? null : x0 === undefined ? L.HAND.extraX : slide(x0, L.HAND.extraX), from: null, beneath };
  }

  /**
   * 重播：你拖著要打的那張（牌身比手牌大一點、圖案跟手牌一樣大，見 L.HAND_DRAG），先拿起到原位上方，再移到放開的地方。
   * @param {SeatView} seat @param {number|null} slotX 拖起那張原本的 x
   */
  draggedTile(seat, slotX) {
    const d = this.ui.drag;
    if (!d || slotX == null) return;
    const H = L.HAND;
    const D = L.HAND_DRAG;
    const x0 = d.liftX ?? slotX + H.tileW / 2;
    const y0 = d.lift ?? D.liftY;
    // to = null：拿起來停在原位上方；有 toY 的話照原位的 x 往上拖到 toY
    const to = d.to ?? (d.toY != null ? [x0, d.toY] : null);
    const cx = to ? x0 + (to[0] - x0) * d.move : x0;
    const cy = to ? y0 + (to[1] - y0) * d.move : y0;
    this.tile({ x: cx - D.tileW / 2, y: cy - D.tileH / 2, w: D.tileW, h: D.tileH }, d.tile, 'stand', {
      edge: D.edge, faceAs: { w: H.tileW, h: H.tileH, edge: H.edge }, area: 'drag', seat: seat.seat, index: 0,
    });
    // 一般牌局（影片特效）：拿起的那張再點一次就打出
    if (this.selectable.has(d.tile)) this.hit({ shape: 'rect', x: cx - D.tileW / 2, y: cy - D.tileH / 2, w: D.tileW, h: D.tileH }, { kind: 'handTile', tile: d.tile });
  }

  /**
   * 參考影片：不是你的回合（別家摸打）時整排手牌蓋一層灰；配牌、你的回合、可以吃碰時不蓋。
   * 重播可以用 ui.handIdle 指定（點了要打的牌、出牌前那一下就先變灰）。
   */
  handIdle() {
    if (typeof this.ui.handIdle === 'boolean') return this.ui.handIdle;
    if (this.ui.winStanding) return true;
    if (introOf(this.ui) || (this.ui.stage != null && this.ui.stage !== 'play')) return false;
    if (this.obs.phase === 'deal' || this.obs.phase === 'end' || this.obs.viewer < 0) return false;
    const req = this.obs.request;
    return !req || req.seat !== this.viewer;
  }

  /**
   * 你聽牌之後手牌鎖住（整排暗下來）；配牌、胡牌之後不算。
   * @param {SeatView} seat
   */
  handLocked(seat) {
    if (!seat.ready?.declared) return false;
    if (this.ui.winStanding) return true;
    // 流局字樣那段手牌照樣暗著（影片第十局第 68654 格起，桌面變暗之前跟之後手牌一樣灰）
    if (this.ui.stage === 'draw' && this.ui.drawSequence) return true;
    if (introOf(this.ui) || (this.ui.stage != null && this.ui.stage !== 'play')) return false;
    return this.obs.phase !== 'deal' && this.obs.phase !== 'end';
  }

  // ── 可取的那張牌 ──────────────────────────────────────────────────

  /** 可以吃碰（或搶槓）時，那張牌放大顯示在桌面上方；回傳那張牌與打出的人，不顯示就是 null。 */
  spotlight() {
    // 重播：剛打出的牌從出牌處飛到出牌那家旁邊放大，停一下再飛回牌河
    const pop = this.ui.discardPop;
    if (pop) return { tile: pop.tile, seat: pop.seat };
    const req = this.obs.request;
    if (req && (req.kind === 'claim' || req.kind === 'robKong') && req.tile != null && (this.ui.promptMode === 'main' || this.ui.promptMode === 'variants')) {
      return { tile: req.tile, seat: req.fromSeat ?? null };
    }
    return null;
  }

  /**
   * 可以吃碰槓時，自己手牌裡用得到的牌（其他的變暗，跟參考畫面一樣只亮要用的那幾張）。
   * 同時可以胡也一樣只亮吃碰槓用得到的牌（影片第十八局第 139984 格：能碰、能胡九萬時只亮兩張九萬）；
   * 沒有吃碰槓可選時回傳 null（不變暗）。
   * @returns {Set<number>|null}
   */
  claimUsableTiles() {
    const lifted = this.spotlight();
    const req = this.obs.request;
    const seat = this.seatAt(0);
    if (!lifted || !req || req.kind !== 'claim' || !seat || !Array.isArray(seat.hand)) return null;
    const hand = [...seat.hand, ...(seat.drawn != null ? [seat.drawn] : [])];
    const claimed = kindOf(lifted.tile);
    /** @type {Set<number>} */
    const usable = new Set();
    for (const o of req.options) {
      if (o.type === 'pong' || o.type === 'kong') {
        hand.filter((id) => kindOf(id) === claimed).slice(0, o.type === 'pong' ? 2 : 3).forEach((id) => usable.add(id));
      } else if (o.type === 'chow') {
        for (const k of [o.base, o.base + 1, o.base + 2]) {
          const id = k === claimed ? undefined : hand.find((t) => kindOf(t) === k);
          if (id != null) usable.add(id);
        }
      }
    }
    return usable.size > 0 ? usable : null;
  }

  /**
   * 出牌放大圈（參考影片）：打出的牌放大在出牌那家旁邊，黑底、金色外光；
   * 輪到你決定要不要吃、碰、槓、胡（或搶槓）時一直留著。
   */
  claimSpotlight() {
    const lifted = this.spotlight();
    if (!lifted) return;
    const P = L.DISCARD_POP;
    const position = lifted.seat == null ? L.POSITION.TOP : this.positionOf(lifted.seat);
    const { cx, cy, scale: k } = this.popPlace(position, lifted);
    // 金色外光只是一圈（圓盤半透明，裡面不能有顏色）；框線是飽和的亮黃（影片 #ffe972，不是米白：縮小時跟黑底混起來才不會變成灰白）
    const f0 = (P.r - 6) / (P.r + 10);
    this.push({
      type: 'circle', cx, cy, r: (P.r + 10) * k,
      fill: {
        kind: 'radial', x0: cx, y0: cy, r0: 0, x1: cx, y1: cy, r1: (P.r + 10) * k,
        stops: [[0, 'rgba(255,223,103,0)'], [f0 - 0.002, 'rgba(255,223,103,0)'], [f0, 'rgba(255,223,103,1)'], [f0 + 0.35 * (1 - f0), 'rgba(240,189,91,0.85)'], [1, 'rgba(255,160,40,0)']],
      },
    });
    // 黑色圓盤約 82% 不透明（影片看得到底下的牌河），中間稍亮一點
    const a = P.diskAlpha;
    this.push({
      type: 'circle', cx, cy, r: (P.r - 2) * k,
      fill: { kind: 'radial', x0: cx, y0: cy - 20 * k, r0: 8 * k, x1: cx, y1: cy, r1: P.r * k, stops: [[0, `rgba(24,24,24,${a})`], [1, `rgba(0,0,0,${a})`]] },
      stroke: '#ffe972', lineWidth: 3 * k,
      gt: { type: 'pop', label: LABELS[kindOf(lifted.tile)], area: 'pop', seat: lifted.seat, index: position },
    });
    const w = P.tileW * k;
    const h = P.tileH * k;
    this.tile({ x: cx - w / 2 + P.tileDx * k, y: cy - h / 2 + P.tileDy * k, w, h }, lifted.tile, 'face', { area: 'claim', seat: lifted.seat, index: 0 });
  }

  /**
   * 放大圈這一刻的中心與大小。重播照影片：在出牌處縮小出現 → 飛到定位放大 → 停住 → 飛回牌河那一格並縮小。
   * @param {number} position @param {{tile:number, seat:number|null}} lifted
   */
  popPlace(position, lifted) {
    const P = L.DISCARD_POP;
    const spot = P.spots[position];
    const pop = this.ui.discardPop;
    if (!pop || pop.tile !== lifted.tile) return { cx: spot.cx, cy: spot.cy, scale: 1 };
    const lerp = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ p) => a + (b - a) * p;
    if (pop.flyOut != null) {
      const to = this.riverLanding(position, lifted) ?? spot;
      return { cx: lerp(spot.cx, to.cx, pop.flyOut), cy: lerp(spot.cy, to.cy, pop.flyOut), scale: lerp(1, P.endScale, pop.flyOut) };
    }
    // 你打的牌從拖著的牌放開的地方出現（圓盤中心比牌中心高一點，見 L.DISCARD_POP.dropDy）
    const dy = lifted.seat === this.viewer ? P.dropDy : 0;
    const rackFrom = pop.from ? null : this.rackOrigin(position, lifted);
    const from = pop.from ? { cx: pop.from[0], cy: pop.from[1] + dy } : rackFrom ?? spot;
    const p = pop.flyIn ?? 1;
    return { cx: lerp(from.cx, spot.cx, p), cy: lerp(from.cy, spot.cy, p), scale: lerp(P.startScale, 1, p) };
  }

  /**
   * 一般牌局別家打出的牌從牌架上哪裡出現：打之前那一格牌架裡打出的那張（手切在中間、摸切是剛摸的那張）。
   * @param {number} position @param {{tile:number, seat:number|null}} lifted @returns {{cx:number, cy:number}|null}
   */
  rackOrigin(position, lifted) {
    const m = this.ui.rackMotion;
    if (!m || lifted.seat == null || m.seat !== lifted.seat || position === L.POSITION.BOTTOM) return null;
    const seat = this.obs.seats[lifted.seat];
    if (!seat) return null;
    const before = this.splitConcealed(this.rackBeforeSeat(seat, m), L.bottomHandCapacity(seat.melds.length));
    return this.rackCenters(position, seat.melds.length, before.main.length, before.hasExtra)[m.slot] ?? null;
  }

  /**
   * 放大圈飛回牌河時落下的地方：那張牌在牌河裡的格子（牌面中間）。
   * @param {number} position @param {{tile:number, seat:number|null}} lifted
   */
  riverLanding(position, lifted) {
    const seat = lifted.seat == null ? null : this.obs.seats[lifted.seat];
    if (!seat) return null;
    const shown = seat.discards.filter((d) => !d.claimed);
    const index = shown.findIndex((d) => d.tile === lifted.tile);
    if (index < 0) return null;
    const spot = L.riverPositions(position, shown.length, position === L.POSITION.BOTTOM ? seat.flowers.length : 0)[index];
    const g = L.RIVER_GRIDS[position];
    return { cx: spot.x + g.w / 2, cy: spot.y + g.h * L.DISCARD_POP.landingY };
  }

  // ── 倒數 ──────────────────────────────────────────────────────────

  /**
   * 出牌倒數（參考影片）：別家是紅底金框圓盤，在各家牌河前；你自己是鬧鐘，
   * 平常在手牌上方，有提示列時移到桌面正中。重播時四家都有（ui.turnTimer），
   * 一般牌局只有你的倒數（ui.timer）。
   */
  timer() {
    // 你吃碰之後：吃碰時正中的鬧鐘停在當時的秒數淡掉（ui.timer 帶 fade），新回合的鬧鐘同時已在你手牌上方（ui.turnTimer）
    const fading = this.ui.turnTimer && this.ui.timer && 'fade' in this.ui.timer && this.ui.timer.fade != null ? this.ui.timer : null;
    if (fading) this.countdown(fading);
    const t = this.ui.turnTimer ?? this.ui.timer;
    if (t) this.countdown(t);
  }

  /** @param {{seat:number, seconds:number, fade?:number|null, shake?:number|null, appear?:number}} t */
  countdown(t) {
    const fade = 'fade' in t && t.fade != null ? t.fade : null;
    // 0 只出現在倒數走完、鬧鐘淡掉的那幾格（影片第四局）
    if (!(t.seconds > 0) && !(t.seconds === 0 && fade != null)) return;
    const position = this.positionOf(t.seat);
    const first = this.items.length;
    if (position === L.POSITION.BOTTOM) {
      // 提示列在（不是正要滑出）時鬧鐘在桌面正中；吃碰之後提示列滑出時新回合的鬧鐘已在手牌上方（影片第三局 226.993 起）
      const raised = fade != null || (this.ui.promptMode != null && this.ui.promptMode !== 'none' && !this.ui.promptLeaving);
      const spot = raised ? L.TURN_TIMER.raised : L.TURN_TIMER.spots[0];
      this.alarmClock(t, spot);
      // 倒數翻成 2 之後左右搖
      const angle = fade == null ? L.alarmShakeAngle(t.shake) : 0;
      if (angle !== 0) {
        const rotate = { cx: spot.cx, cy: spot.cy + L.ALARM_SHAKE.pivotDy, angle };
        for (const item of this.items.slice(first)) item.rotate = rotate;
      }
    } else {
      this.timerDisc(t, L.TURN_TIMER.spots[position]);
    }
    // 放棄吃碰後鬧鐘淡掉；有些提示的鬧鐘是淡入的（appear）
    if (fade != null) for (const item of this.items.slice(first)) item.alpha = (item.alpha ?? 1) * (1 - fade);
    const appear = 'appear' in t && t.appear != null ? t.appear : null;
    if (appear != null) for (const item of this.items.slice(first)) item.alpha = (item.alpha ?? 1) * appear;
  }

  /**
   * 別家的倒數：平塗金框紅底圓盤、白色數字，外面一個指向那家的圓角黃箭頭（量自參考影片，見 layout.js 的 TURN_TIMER）。
   * 箭頭每秒往內收再推出去（ui.arrowBob：1 = 推到最外，重播照影片時間給；一般牌局沒有就停在最外）。
   * @param {{seat:number, seconds:number}} t @param {{cx:number, cy:number}} at
   */
  timerDisc(t, { cx, cy }) {
    const T = L.TURN_TIMER;
    this.push({
      type: 'circle', cx, cy, r: T.r, fill: T.gold, stroke: T.rim.color, lineWidth: T.rim.width,
      gt: { type: 'timer', label: String(t.seconds), area: 'timer', seat: t.seat, index: 0 },
    });
    const stops = T.faceShade.map(([r, red]) => [r / T.face, `rgb(${red},0,${red > 200 ? 2 : 1})`]);
    this.push({ type: 'circle', cx, cy, r: T.face, fill: { kind: 'radial', x0: cx, y0: cy, r0: 0, x1: cx, y1: cy, r1: T.face, stops } });
    this.text(cx, cy + T.digit.dy, String(t.seconds), { size: T.digit.size, weight: 'bold', family: 'num', align: 'center', color: '#ffffff' });
    const position = this.positionOf(t.seat);
    const dir = /** @type {const} */ (['down', 'right', 'up', 'left'])[position];
    const [dx, dy] = [[0, 1], [1, 0], [0, -1], [-1, 0]][position];
    const A = T.arrow;
    const shift = -A.bob * (1 - Math.max(0, Math.min(1, this.ui.arrowBob ?? 1)));
    /** 沿那家方向 d、側向 side 的點 @param {number} d @param {number} side */
    const at = (d, side) => [cx + dx * (d + shift) - dy * side, cy + dy * (d + shift) + dx * side];
    this.push({
      type: 'polygon', dir, points: [at(A.base, -A.half), at(A.tip, 0), at(A.base, A.half)], radius: A.radii,
      fill: T.gold, stroke: A.stroke, lineWidth: A.line,
    });
  }

  /**
   * 鬧鐘（量自參考影片，見 layout.js 的 ALARM_CLOCK）：先畫整個輪廓的深色描邊，再平塗金色的鈴、頂鈕、腳、
   * 黃閃電與金框，最後是紅色鐘面與白色數字。
   * @param {{seat:number, seconds:number}} t @param {{cx:number, cy:number}} at
   */
  alarmClock(t, { cx, cy }) {
    const C = L.ALARM_CLOCK;
    const O = 'rgba(38,42,4,0.9)';
    const edge = C.outline * 2;
    const at = (/** @type {ReadonlyArray<number>} */ [x, y]) => [cx + x, cy + y];
    const bells = [-1, 1].map((side) => bellOutline(cx, cy, side, C.bell));
    const K = C.knob;
    const bar = { x: cx + K.x, y: cy + K.y, w: K.w, h: K.h, r: 2.5 };
    const stem = { x: cx - K.stemW / 2, y: cy + K.y + K.h - 0.5, w: K.stemW, h: K.stemBottom - (K.y + K.h - 0.5) };
    const legs = [-1, 1].map((side) => {
      const [x1, y1] = at([side * C.legs.from[0], C.legs.from[1]]);
      const [x2, y2] = at([side * C.legs.to[0], C.legs.to[1]]);
      return { x1, y1, x2, y2 };
    });
    const bolt = C.bolt.map(at);
    // 鈴、頂鈕、腳、閃電：先描深色邊（每塊往外 2.3）再平塗；金框連同它的描邊最後蓋上去（直桿下端與腳的上端藏在底下）
    for (const points of bells) this.push({ type: 'polygon', points, stroke: O, lineWidth: edge });
    this.push({ type: 'roundRect', ...bar, stroke: O, lineWidth: edge });
    this.push({ type: 'rect', ...stem, stroke: O, lineWidth: edge });
    for (const l of legs) this.push({ type: 'line', ...l, stroke: O, lineWidth: C.legs.width + edge, lineCap: 'round' });
    this.push({ type: 'polygon', points: bolt, stroke: O, lineWidth: edge });
    for (const points of bells) this.push({ type: 'polygon', points, fill: '#fac423' });
    this.push({ type: 'roundRect', ...bar, fill: '#fec42d' });
    this.push({ type: 'rect', ...stem, fill: '#fec42d' });
    for (const l of legs) this.push({ type: 'line', ...l, stroke: '#ffbf27', lineWidth: C.legs.width, lineCap: 'round' });
    this.push({ type: 'polygon', points: bolt, fill: '#fdfc3b', stroke: '#c4d939', lineWidth: 1 });
    this.push({ type: 'circle', cx, cy, r: C.ring + C.outline, fill: O, shadow: { color: 'rgba(0,0,0,0.3)', blur: 3, x: 0, y: 0 } });
    this.push({
      type: 'circle', cx, cy, r: C.ring, fill: '#fac61b',
      gt: { type: 'timer', label: String(t.seconds), area: 'timer', seat: t.seat, index: 0 },
    });
    // 紅色鐘面：中心 (229,0,3)，外緣 9 px 漸暗到 (160,0,2)（影片逐半徑量：21 px 223、24 px 210、26 px 198、28 px 184、29 px 170）
    const f = C.face;
    this.push({
      type: 'circle', cx, cy, r: f,
      fill: { kind: 'radial', x0: cx, y0: cy, r0: 0, x1: cx, y1: cy, r1: f, stops: [[0, '#e50003'], [0.69, '#df0002'], [0.79, '#d20002'], [0.85, '#c60002'], [0.92, '#b80002'], [0.95, '#aa0002'], [1, '#a00002']] },
    });
    this.text(cx, cy + C.digit.dy, String(t.seconds), { size: C.digit.size, weight: 'bold', family: 'num', align: 'center', color: '#ffffff', stroke: 'rgba(110,0,0,0.35)', strokeWidth: 1.5 });
  }

  // ── 吃碰槓聽的喊聲、聽牌圓章 ──────────────────────────────────────

  /**
   * 喊聲大字：吃碰槓是橘黃字，聽是藍字；約 1.3 秒（重播才有，一般牌局用對話框喊）。
   * 不同家的可以同時在畫面上（影片第四局上家聽的大字還沒收，你摸到花的「補花」就出來了）：較早的先畫、壓在下面。
   */
  callout() {
    for (const c of [...(this.ui.otherCallouts ?? []), this.ui.callout]) if (c) this.oneCallout(c);
  }

  /** @param {NonNullable<UiState['callout']>} c */
  oneCallout(c) {
    const position = this.positionOf(c.seat);
    let { cx, cy } = L.CALLOUT.spots[position];
    const label = CALLOUT_LABELS[c.kind] ?? '';
    if (!label) return;
    if (c.kind === 'flower') {
      this.flowerCallout(L.CALLOUT.spots[position], c, position === L.POSITION.BOTTOM);
      return;
    }
    if (c.kind === 'ready') {
      this.readyCallout(position, c);
      return;
    }
    const C = L.CALLOUT;
    // 從別處飛進來（第三局碰西）：字與筆刷一起等速飛到定位
    if (c.from) {
      const p = Math.max(0, Math.min(1, (c.age - C.fly.from) / (C.fly.to - C.fly.from)));
      cx = c.from[0] + (cx - c.from[0]) * p;
      cy = c.from[1] + (cy - c.from[1]) * p;
    }
    // 吃碰槓（影片）：字放大衝過頭再回來；背後的金黃筆刷大小固定，左下一團先出現、右側一條再從下往上長出來；
    // 字是奶油色字身、橘紅邊、深褐外框（顏色量自影片 45.3、62.3 秒：橘紅邊中位數 (241,97,30)、外框平均 (87,20,5)）
    const k = L.calloutScale(c.age);
    const size = C.size * k;
    // 收掉時整個字一起淡（影片：外框、橘邊、字身像一張圖一樣變透明，見 L.CALLOUT.fadeOut）：先畫在另一層，整層乘不透明度
    const opacity = L.calloutOpacity(c.age);
    if (opacity < 1) this.push({ type: 'layer', alpha: opacity });
    for (const shape of L.calloutBrush(c.age)) this.push({ type: 'polygon', points: shape.map(([x, y]) => [cx + x, cy + y]), fill: C.brush.color });
    const dark = C.outlineColor;
    this.text(cx, cy, label, { size, weight: 900, align: 'center', color: dark, stroke: C.fadeColor, strokeWidth: 2 * C.fade * k });
    this.text(cx, cy, label, { size, weight: 900, align: 'center', color: dark, stroke: dark, strokeWidth: 2 * C.outline * k });
    this.text(cx, cy, label, { size, weight: 900, align: 'center', color: C.rimColor, stroke: C.rimColor, strokeWidth: 2 * C.rim * k });
    // 字身：上段近白、往下漸黃（三局你碰的大字逐列量字身中位數：上緣 (254,250,240)、四分之一 (255,242,218)、
    // 中間 (254,230,180)、四分之三 (254,221,144)、下緣 (253,209,108)；影片第一局 45.3、第二局 120.8、第三局 227.5 秒）
    const fill = {
      kind: 'linear', x0: 0, y0: cy - size * 0.42, x1: 0, y1: cy + size * 0.42,
      stops: [[0, '#fefaf0'], [0.1, '#fef9ee'], [0.25, '#fff2da'], [0.48, '#fee6b4'], [0.73, '#fedd90'], [1, '#fdd16c']],
    };
    const item = this.text(cx, cy, label, { size, weight: 900, align: 'center', color: fill });
    item.gt = { type: 'callout', label, area: 'callout', seat: c.seat, index: 0 };
    if (opacity < 1) this.push({ type: 'layerEnd' });
  }

  /**
   * 聽（重播）：背後的青綠筆刷分兩段刷出來，字從正上方順時針像時鐘指針掃過一圈露出來（時間、形狀見 L.READY_CALLOUT）。
   * @param {number} position @param {{seat:number, age?:number}} c
   */
  readyCallout(position, c) {
    const R = L.READY_CALLOUT;
    const { cx, cy } = R.spots[position];
    const f = (c.age ?? 1) / R.frame;
    const ramp = (/** @type {readonly number[]} */ [a, b]) => Math.max(0, Math.min(1, (f - a) / (b - a)));
    const rx = cx + R.ringOffset[0];
    const ry = cy + R.ringOffset[1];
    // 第一段從 0° 順時針刷到 ringJoin；第二段從 ringEnd 逆時針刷回 ringJoin
    const a1 = R.ringJoin * ramp(R.frames.ringA);
    if (a1 > 0) this.push({ type: 'polygon', points: L.readyRingBand(rx, ry, 0, Math.min(a1, R.ringTail)), fill: R.ringColor, alpha: R.ringTailAlpha });
    if (a1 > R.ringTail) this.push({ type: 'polygon', points: L.readyRingBand(rx, ry, R.ringTail, a1), fill: R.ringColor });
    const a2 = R.ringEnd - (R.ringEnd - R.ringJoin) * ramp(R.frames.ringB);
    if (a2 < R.ringEnd) this.push({ type: 'polygon', points: L.readyRingBand(rx, ry, a2, R.ringEnd), fill: R.ringColor });
    const sweep = 360 * ramp(R.frames.glyph);
    if (sweep <= 0) return;
    /** @type {any} */
    const base = { type: 'text', x: cx + R.dx, y: cy + R.dy, text: '聽', size: R.size, weight: 900, align: 'center', baseline: 'middle', family: 'ui', scaleX: R.scaleX };
    if (sweep < 360) {
      // 從 12 點鐘方向（-90°）順時針掃到 -90° + sweep 的扇形
      const reach = R.size * 1.5;
      /** @type {Array<[number, number]>} */
      const points = [[cx, cy]];
      for (let a = -90; a < -90 + sweep; a += 10) points.push([cx + reach * Math.cos((a * Math.PI) / 180), cy + reach * Math.sin((a * Math.PI) / 180)]);
      const end = ((-90 + sweep) * Math.PI) / 180;
      points.push([cx + reach * Math.cos(end), cy + reach * Math.sin(end)]);
      base.clip = { points };
    }
    this.push({ ...base, color: R.outlineColor, stroke: R.outlineColor, strokeWidth: R.outline * 2 });
    this.push({ ...base, color: R.rimColor, stroke: R.rimColor, strokeWidth: R.rim * 2 });
    const y = cy + R.dy;
    const fill = { kind: 'linear', x0: 0, y0: y - R.size * 0.5, x1: 0, y1: y + R.size * 0.45, stops: R.fill };
    const item = this.push({ ...base, color: fill, stroke: fill, strokeWidth: R.bold * 2 });
    item.gt = { type: 'callout', label: '聽', area: 'callout', seat: c.seat, index: 0 };
  }

  /**
   * 補花（重播：打牌中摸到花）：字下方一道粉紅筆刷從左往右刷出來，接著「補花」兩個字從中間往左右展開
   * （補在左上、花在右下），白到粉紅的漸層字身、深紫紅外框、粉紅外光。時間與位置見 L.FLOWER_CALLOUT。
   * 你自己的補花兩個字照影片另外擺（mineChars），筆刷被你的手牌蓋住（手牌上緣以下看不到）。
   * @param {{cx:number, cy:number}} spot @param {{seat:number, age?:number}} c @param {boolean} [mine]
   */
  flowerCallout({ cx, cy }, c, mine = false) {
    const F = L.FLOWER_CALLOUT;
    const age = c.age ?? 1;
    if (age >= F.strokeFrom) {
      const brushed = Math.min(1, (age - F.strokeFrom) / (F.strokeTo - F.strokeFrom));
      const right = F.strokeLeft + (F.strokeRight - F.strokeLeft) * brushed;
      const top = cy - 60;
      const bottom = mine ? Math.min(cy + 80, L.HAND.top) : cy + 80;
      const clip = { x: cx + F.strokeLeft - 2, y: top, w: (brushed < 1 ? right : F.strokeRight + 2) - F.strokeLeft + 2, h: bottom - top };
      this.push({ type: 'polygon', points: F.stroke.map(([x, y]) => [cx + x, cy + y]), fill: F.strokeColor, ...(brushed < 1 || mine ? { clip } : {}) });
    }
    const open = Math.max(0, Math.min(1, (age - F.textFrom) / (F.textTo - F.textFrom)));
    if (open <= 0) return;
    const half = F.halfWidth * open;
    const clip = { x: cx - half, y: cy - F.size * 1.4, w: half * 2, h: F.size * 2.8 };
    /** @type {any} */
    let last = null;
    for (const ch of mine ? F.mineChars : F.chars) {
      const x = cx + ch.dx;
      const y = cy + ch.dy;
      const fill = { kind: 'linear', x0: 0, y0: y - F.size * 0.45, x1: 0, y1: y + F.size * 0.45, stops: F.fill };
      const base = { type: 'text', x, y, text: ch.text, size: F.size, weight: 900, align: 'center', baseline: 'middle', family: 'ui', clip };
      const dark = F.outlineColor;
      this.push({ ...base, x: x + F.shadow[0], y: y + F.shadow[1], color: dark, stroke: dark, strokeWidth: F.outline * 2 });
      this.push({ ...base, color: dark, stroke: dark, strokeWidth: F.outline * 2, shadow: { color: F.glow, blur: 10 } });
      this.push({ ...base, color: F.rimColor, stroke: F.rimColor, strokeWidth: F.rim * 2 });
      this.push({ ...base, color: fill, stroke: fill, strokeWidth: 1 });
      last = this.items[this.items.length - 1];
    }
    if (last) last.gt = { type: 'callout', label: '補花', area: 'callout', seat: c.seat, index: 0 };
  }

  /** 聽牌之後人物旁的青綠色「聽」圓章（照影片的樣子才有：重播、照劇本自己打） */
  readyBadges() {
    // 自摸後手牌換成整排時，聽牌標記跟著收起（影片 98.6 秒）
    if (!videoFxOf(this.ui) || winRowActive(this.ui)) return;
    const B = L.READY_BADGE;
    for (const position of [L.POSITION.BOTTOM, L.POSITION.RIGHT, L.POSITION.TOP, L.POSITION.LEFT]) {
      const seat = this.seatAt(position);
      const spot = B.spots[position];
      if (!seat || !spot || !seat.ready?.declared) continue;
      // 宣告後彈出、之後定時跳兩下（影片量的）
      const { scale, lift } = L.readyBadgeMotion(this.ui.readyAges?.[seat.seat]);
      if (scale <= 0) continue;
      const cx = spot.cx;
      const cy = spot.cy - lift;
      const r = B.r * scale;
      this.push({
        type: 'circle', cx, cy, r,
        fill: { kind: 'radial', x0: cx + 3, y0: cy - 2, r0: 2, x1: cx, y1: cy, r1: r, stops: [[0, '#0a97aa'], [0.65, '#007f95'], [1, '#00566d']] },
        stroke: '#ffffff', lineWidth: B.ring * scale,
        gt: { type: 'badge', label: '聽', area: 'readyBadge', seat: seat.seat, index: 0 },
      });
      this.text(cx + 0.5, cy + 0.5 * scale, '聽', { size: B.glyph * scale, weight: 900, align: 'center', color: '#ffffff' });
    }
  }

  // ── 動作列 ────────────────────────────────────────────────────────

  /**
   * 動作列：main = 吃碰槓聽胡五顆圓鈕＋取消；variants = 組合選項＋取消；ready = 提示或聽牌預覽＋取消。
   */
  actionBar() {
    const mode = this.ui.promptMode;
    if (!mode || mode === 'none') return;
    const firstItem = this.items.length;
    const firstHit = this.hits.length;
    this.actionBarItems(mode);
    // 重播：提示列從右邊滑進來、打完牌往右滑出（影片 0.12 秒）；滑動中不能按
    const offset = this.ui.promptOffset ?? 0;
    if (offset > 0) {
      for (const item of this.items.slice(firstItem)) item.shiftX = offset * L.WIDTH;
      this.hits.splice(firstHit);
    }
  }

  /** @param {string} mode */
  actionBarItems(mode) {
    const A = L.ACTION_BAR;
    const B = THEME.buttons;
    this.push({ type: 'band', y: A.top, h: A.bottom - A.top });
    if (mode === 'main') this.actionButtons();
    if (this.ui.buttons?.cancel) {
      const c = A.cancel;
      const x = c.cx - c.w / 2;
      const y = c.cy - c.h / 2;
      this.push({
        type: 'roundRect', x, y, w: c.w, h: c.h, r: 10,
        fill: { kind: 'linear', x0: 0, y0: y, x1: 0, y1: y + c.h, stops: [[0, B.cancel[0]], [1, B.cancel[1]]] },
        stroke: 'rgba(255,255,255,0.35)', lineWidth: 1,
        gt: { type: 'button', label: '取消', area: 'actionBar', seat: null, index: 5, enabled: true },
      });
      this.text(c.cx, c.cy + 1, '取消', { size: 27, weight: 900, align: 'center', color: '#ffffff' });
      // 重播：放棄吃碰前「取消」被按下的那幾格整顆暗到 0.6（影片第一局 5753–5758、第三局 15939–15946 格）
      if (this.ui.pressed === 'cancel') this.push({ type: 'roundRect', x, y, w: c.w, h: c.h, r: 10, fill: 'rgba(0,0,0,0.4)' });
      this.hit({ shape: 'rect', x, y, w: c.w, h: c.h }, { kind: 'button', button: 'cancel' });
    }
    if (mode === 'ready' && !this.activePreviewCandidate()) {
      this.text(L.WIDTH / 2, A.centerY, '選一張牌打出並宣告聽牌', {
        size: 20, weight: 'bold', align: 'center', color: '#fff3d6', stroke: 'rgba(0,0,0,0.6)', strokeWidth: 4,
      });
    }
  }

  actionButtons() {
    const A = L.ACTION_BAR;
    // 滑出中的提示列是上一個請求的（重播給 promptKind），不是現在這個
    const kind = this.ui.promptKind ?? this.obs.request?.kind;
    const b = this.ui.buttons ?? {};
    // 參考影片：補聽列（之後的回合）只剩補聽、補槓；第一次可以聽時聽的右邊多一段說明、五顆鈕往左擠
    if (this.ui.readyStyle === 'lateReady' && kind === 'turn' && !b.win) {
      this.roundButton('ready', A.late.x.ready, A.late.labels.ready, Boolean(b.ready), B_ORANGE);
      this.roundButton('kong', A.late.x.kong, A.late.labels.kong, Boolean(b.kong), B_ORANGE);
      return;
    }
    // 打出牌之後（重播 promptLeaving）說明收掉、五顆鈕回到平均排開再滑出（影片第一局 45.84、第三局 269.967）
    const hint = kind === 'turn' && Boolean(b.ready) && !b.win && !this.ui.promptLeaving;
    const xs = hint ? A.hintLayout.x : A.x;
    for (const name of A.order) {
      const key = /** @type {'chow'|'pong'|'kong'|'ready'|'win'} */ (name);
      const label = key === 'win' ? b.winLabel ?? '胡' : A.labels[/** @type {'chow'|'pong'|'kong'|'ready'} */ (key)];
      this.roundButton(key, xs[key], label, Boolean(b[key]), key === 'win' && kind === 'claim' ? THEME.buttons.ron : THEME.buttons[key]);
    }
    if (hint) {
      const H = A.hintLayout.hint;
      this.text(H.x, H.y1, '喊聽牌可增加一台', { size: H.size, weight: 'bold', color: '#ffe066', stroke: 'rgba(0,0,0,0.55)', strokeWidth: 3 });
      // 影片第二行也是黃字，只有「不可」是粉紅
      const x2 = this.text(H.x, H.y2, '但', { size: H.size, weight: 'bold', color: '#ffe066', stroke: 'rgba(0,0,0,0.55)', strokeWidth: 3 });
      this.text(x2.x + H.size, H.y2, '不可', { size: H.size, weight: 'bold', color: '#ff8fa3', stroke: 'rgba(0,0,0,0.55)', strokeWidth: 3 });
      this.text(x2.x + H.size * 3, H.y2, '換牌', { size: H.size, weight: 'bold', color: '#ffe066', stroke: 'rgba(0,0,0,0.55)', strokeWidth: 3 });
    }
  }

  /**
   * 一顆圓鈕。
   * @param {'chow'|'pong'|'kong'|'ready'|'win'} name
   * @param {number} cx
   * @param {string} label
   * @param {boolean} enabled
   * @param {readonly string[]} colors 能按時的上、下顏色
   */
  roundButton(name, cx, label, enabled, colors) {
    const A = L.ACTION_BAR;
    const B = THEME.buttons;
    const cy = A.centerY;
    const [c0, c1] = enabled ? colors : B.disabled;
    if (enabled && name === 'win') {
      // 胡／自摸：外圈金框與金光
      this.push({ type: 'circle', cx, cy, r: A.radius + 6, fill: B.winRing, shadow: { color: 'rgba(255,230,80,0.9)', blur: 22, x: 0, y: 0 } });
    }
    this.push({
      type: 'circle', cx, cy, r: A.radius,
      fill: { kind: 'linear', x0: 0, y0: cy - A.radius, x1: 0, y1: cy + A.radius, stops: [[0, c0], [0.5, c1], [1, c1]] },
      stroke: enabled ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.12)', lineWidth: enabled ? 2 : 1.5,
      shadow: enabled ? { color: 'rgba(0,0,0,0.35)', blur: 8, x: 0, y: 3 } : { color: 'rgba(0,0,0,0.4)', blur: 6, x: 0, y: 2 },
      gt: { type: 'button', label, area: 'actionBar', seat: null, index: A.order.indexOf(name), enabled },
    });
    if (name === 'ready' && this.ui.readyToggle) {
      // 喊聽之後換成「取消聽」：上面淡黃小字「取消」（約 46×21、中心 y 471），下面白字「聽」（約 32×32、中心 y 505.5）（影片第八局第 49766 格起）
      this.text(cx, cy - 19, '取消', { size: 26, weight: 900, align: 'center', family: 'ui', color: '#fff3a0', stroke: 'rgba(0,0,0,0.3)', strokeWidth: 3 });
      this.text(cx, cy + 15.5, '聽', { size: 37, weight: 900, align: 'center', family: 'ui', color: '#ffffff', stroke: 'rgba(0,0,0,0.3)', strokeWidth: 3 });
    } else {
      // 字的大小與高度量自影片：一個字 49×48、中心 y 490；兩個字 80×38、中心 y 489
      this.text(cx, cy + (label.length > 1 ? 0 : 0.5), label, {
        size: label.length > 1 ? 43 : 59, weight: 900, align: 'center', family: 'ui',
        color: enabled ? '#ffffff' : B.disabledText, stroke: enabled ? 'rgba(0,0,0,0.3)' : undefined, strokeWidth: 3,
      });
    }
    // 重播：按下聽（補聽）之後整顆暗到 0.62（影片第三局第 16553 格起，上緣 (249,186,118) → (159,122,80)、白字變灰）；
    // 按下吃、補槓暗到 0.59（第四局第 20937、23115 格起，鈕中央 60×60 的亮度 169.5 → 99.5、169.0 → 100.1）
    if (this.ui.pressed === name && name !== 'cancel') {
      this.push({ type: 'circle', cx, cy, r: A.radius, fill: name === 'ready' ? 'rgba(0,0,0,0.38)' : 'rgba(0,0,0,0.41)' });
    }
    if (enabled) this.hit({ shape: 'circle', cx, cy, r: A.radius }, { kind: 'button', button: name });
  }

  variants() {
    if (this.ui.promptMode !== 'variants' || !this.ui.variants?.length) return;
    const V = L.ACTION_BAR.variants;
    const claimKind = this.obs.request?.tile != null ? kindOf(this.obs.request.tile) : null;
    // 參考影片第七局：橘框裡白色的牌，被吃的那張是暗灰的；點下吃法之後那框先暗，5 格後三框都暗
    const chosen = this.ui.variantChosen;
    const widths = this.ui.variants.map((v) => V.pad * 2 + V.tileW + (v.kinds.length - 1) * V.step);
    const total = widths.reduce((a, b) => a + b, 0) + V.gap * (widths.length - 1);
    let x = Math.min(V.cx - total / 2, V.right - total);
    this.ui.variants.forEach((v, i) => {
      const w = widths[i];
      this.push({ type: 'roundRect', x: x - 1, y: V.top - 1, w: w + 2, h: V.h + 3, r: 9, fill: 'rgba(60,40,0,0.55)' });
      this.push({
        type: 'roundRect', x, y: V.top, w, h: V.h, r: 8,
        fill: { kind: 'linear', x0: 0, y0: V.top, x1: 0, y1: V.top + V.h, stops: [[0, '#ffb048'], [0.04, '#e86c00'], [0.15, '#d86e10'], [0.5, '#c25f11'], [0.85, '#bb530f'], [0.9, '#cc4302'], [1, '#be5a00']] },
        gt: { type: 'button', label: v.label, area: 'variants', seat: null, index: i, enabled: true },
      });
      let tx = x + V.pad;
      v.kinds.forEach((kind, j) => {
        this.push({
          type: 'tile', x: tx, y: V.tileTop, w: V.tileW, h: V.tileH, kind, style: 'face',
          ...(claimKind === kind ? { tint: 'rgba(50,25,35,0.66)' } : {}),
          gt: { type: 'tile', label: LABELS[kind], area: 'variant', seat: null, index: i * 4 + j },
        });
        tx += V.step;
      });
      if (chosen) {
        const shade = chosen.age >= 5 / 59.711 ? 0.62 : chosen.index === i ? 0.42 : 0;
        if (shade > 0) this.push({ type: 'roundRect', x: x - 1, y: V.top - 1, w: w + 2, h: V.h + 3, r: 9, fill: `rgba(0,0,0,${shade})` });
      }
      if (!chosen) this.hit({ shape: 'rect', x, y: V.top, w, h: V.h }, { kind: 'variant', id: v.id });
      x += w + V.gap;
    });
  }

  activePreviewCandidate() {
    const id = this.ui.hoverTile ?? this.ui.selectedTile;
    return id != null ? this.candidates.get(id) : undefined;
  }

  waitPreview() {
    const mode = this.ui.promptMode;
    if (mode === 'variants') return;
    const cand = this.activePreviewCandidate();
    if (!cand) return;
    const A = L.ACTION_BAR;
    const Pv = mode === 'main' ? A.previewAbove : A.preview;
    const tw = 28;
    const th = 38;
    const waitW = cand.waits.length * (tw + 38);
    const w = 112 + waitW;
    let x = (L.WIDTH - w) / 2;
    if (mode === 'main' && this.ui.timer && this.positionOf(this.ui.timer.seat) === L.POSITION.BOTTOM) {
      // 動作列上方會碰到自己的倒數，改放倒數右側
      x = Math.min(L.TIMER.center[0] + L.TIMER.size / 2 + 12, L.WIDTH - 10 - w);
    }
    x = Math.max(10, x);
    const y = Pv.top;
    this.push({ type: 'roundRect', x, y, w, h: Pv.h, r: 12, fill: 'rgba(12,20,28,0.93)', stroke: THEME.accent.amber, lineWidth: 1.5 });
    let cx = x + 14;
    this.text(cx, y + Pv.h / 2, '打', { size: 18, weight: 'bold', color: THEME.panel.muted });
    cx += 24;
    this.tile({ x: cx, y: y + 8, w: tw, h: th }, cand.tile, 'flat', { edge: 4, area: 'preview', seat: null, index: 0 });
    cx += tw + 14;
    this.text(cx, y + Pv.h / 2, '聽', { size: 18, weight: 'bold', color: THEME.accent.amber });
    cx += 26;
    cand.waits.forEach((wt, i) => {
      this.push({
        type: 'tile', x: cx, y: y + 8, w: tw, h: th, kind: wt.kind, style: 'flat', edge: 4,
        gt: { type: 'tile', label: LABELS[wt.kind], area: 'preview', seat: null, index: i + 1 },
      });
      this.text(cx + tw + 3, y + Pv.h / 2 + 2, `×${wt.remaining}`, { size: 15, weight: 'bold', color: wt.remaining > 0 ? THEME.panel.text : THEME.panel.negative });
      cx += tw + 38;
    });
  }

  // ── 快速聊天 ──────────────────────────────────────────────────────

  /** 左上角半透明的聊天鈕；點開後列出短句。旁觀時沒有（沒有自己的座位）。 */
  chat() {
    if (this.viewer < 0) return;
    const C = L.CHAT;
    const b = C.button;
    const open = Boolean(this.ui.chat?.open);
    // 參考影片：半透明綠色圓盤＋挖空的雙對話框，畫在最上層（暗幕、左邊人物都在它底下）
    this.push({ type: 'circle', cx: b.cx, cy: b.cy, r: b.r, fill: 'rgba(0,0,0,0)', gt: { type: 'button', label: '聊天', area: 'chat', seat: null, index: 0, enabled: true } });
    this.push({ type: 'chatButton', cx: b.cx, cy: b.cy, r: b.r, open });
    this.hit({ shape: 'circle', cx: b.cx, cy: b.cy, r: b.r }, { kind: 'chat' });
    if (!open) return;
    const M = C.menu;
    // 影片特效開著時短句下面接貼圖
    const stickers = this.ui.fx ? CHAT_STICKERS : [];
    const h = M.pad * 2 + (CHAT_PHRASES.length + stickers.length) * M.rowH;
    this.push({
      type: 'roundRect', x: M.x, y: M.y, w: M.w, h, r: 12, fill: THEME.panel.fill, stroke: THEME.panel.border, lineWidth: 1.5,
      shadow: { color: 'rgba(0,0,0,0.5)', blur: 12, x: 0, y: 4 },
    });
    CHAT_PHRASES.forEach((phrase, i) => {
      const y = M.y + M.pad + i * M.rowH;
      if (i > 0) this.push({ type: 'line', x1: M.x + 12, y1: y + 0.5, x2: M.x + M.w - 12, y2: y + 0.5, stroke: 'rgba(255,255,255,0.12)', lineWidth: 1 });
      this.push({ type: 'rect', x: M.x + 4, y, w: M.w - 8, h: M.rowH, fill: 'rgba(0,0,0,0)', gt: { type: 'button', label: phrase, area: 'chatMenu', seat: null, index: i, enabled: true } });
      this.text(M.x + 16, y + M.rowH / 2 + 1, phrase, { size: 16, maxWidth: M.w - 28 });
      this.hit({ shape: 'rect', x: M.x + 4, y, w: M.w - 8, h: M.rowH }, { kind: 'chatPhrase', index: i });
    });
    stickers.forEach((st, k) => {
      const y = M.y + M.pad + (CHAT_PHRASES.length + k) * M.rowH;
      this.push({ type: 'line', x1: M.x + 12, y1: y + 0.5, x2: M.x + M.w - 12, y2: y + 0.5, stroke: 'rgba(255,255,255,0.12)', lineWidth: 1 });
      this.push({ type: 'rect', x: M.x + 4, y, w: M.w - 8, h: M.rowH, fill: 'rgba(0,0,0,0)', gt: { type: 'button', label: st.label, area: 'chatMenu', seat: null, index: CHAT_PHRASES.length + k, enabled: true } });
      this.text(M.x + 16, y + M.rowH / 2 + 1, st.label, { size: 16, maxWidth: M.w - 28, color: THEME.panel.gold });
      this.hit({ shape: 'rect', x: M.x + 4, y, w: M.w - 8, h: M.rowH }, { kind: 'chatSticker', index: k });
    });
  }

  /** 說話那家旁邊的對話框（幾秒後由 runtime 移除；不攔點擊）。 */
  chatBubbles() {
    (this.ui.chat?.bubbles ?? []).forEach((bubble, i) => {
      const position = this.positionOf(bubble.seat);
      const text = String(bubble.text);
      const r = L.chatBubbleRect(position, Math.min(240, 30 + [...text].length * 16));
      this.push({
        type: 'bubble', x: r.x, y: r.y, w: r.w, h: r.h, r: r.h / 2, tail: r.tail,
        fill: '#fffaf0', stroke: 'rgba(70,46,12,0.6)', lineWidth: 2,
        shadow: { color: 'rgba(0,0,0,0.35)', blur: 8, x: 0, y: 3 },
        gt: { type: 'chat', label: text, area: 'chat', seat: bubble.seat, index: i },
      });
      this.text(r.x + r.w / 2, r.y + r.h / 2 + 1, text, { size: 16, weight: 'bold', align: 'center', color: '#3a2508', maxWidth: r.w - 16 });
    });
  }

  // ── 提示、暫停、無畫面 ────────────────────────────────────────────

  toast() {
    if (!this.ui.toast) return;
    const text = this.ui.toast;
    const w = Math.min(760, 48 + [...text].length * 17);
    this.push({ type: 'roundRect', x: (L.WIDTH - w) / 2, y: 118, w, h: 38, r: 19, fill: 'rgba(10,18,24,0.9)', stroke: THEME.accent.mint, lineWidth: 1.5 });
    this.text(L.WIDTH / 2, 137.5, text, { size: 17, weight: 'bold', align: 'center', maxWidth: w - 24 });
  }

  pauseIndicator() {
    if (!this.ui.paused) return;
    this.push({ type: 'roundRect', x: 270, y: 94, w: 96, h: 30, r: 15, fill: 'rgba(120,40,40,0.9)', stroke: '#ffcdd2', lineWidth: 1.2 });
    this.text(318, 109.5, '暫停中', { size: 15, weight: 'bold', align: 'center' });
  }

  headlessOverlay() {
    const y = L.TOP_BAR.height;
    this.push({ type: 'rect', x: 0, y, w: L.WIDTH, h: L.STATUS_BAR.y - y, fill: 'rgba(3,8,11,0.78)' });
    this.text(L.WIDTH / 2, 330, '無畫面模式運行中', { size: 34, weight: 'bold', align: 'center', color: THEME.panel.gold });
    this.text(L.WIDTH / 2, 376, '牌局邏輯持續執行，切回有畫面即可看到最新局面', { size: 17, align: 'center', color: THEME.panel.muted });
  }

  // ── 面板 ──────────────────────────────────────────────────────────

  /**
   * 面板外框與遮罩。遮罩擋住面板下方的元素（頂列仍可點）。
   * @param {{x:number, y:number, w:number, h:number}} P
   * @param {HitTarget} [blockerTarget] 點遮罩（含面板空白處）時的目標；結算面板 = 下一局
   */
  panelFrame(P, blockerTarget = null) {
    this.hit({ shape: 'rect', x: 0, y: L.TOP_BAR.height, w: L.WIDTH, h: L.HEIGHT - L.TOP_BAR.height }, blockerTarget);
    this.push({ type: 'rect', x: 0, y: L.TOP_BAR.height, w: L.WIDTH, h: L.HEIGHT - L.TOP_BAR.height, fill: 'rgba(2,8,12,0.5)' });
    this.push({
      type: 'roundRect', x: P.x, y: P.y, w: P.w, h: P.h, r: 18, fill: THEME.panel.fill, stroke: THEME.panel.border, lineWidth: 2,
      shadow: { color: 'rgba(0,0,0,0.55)', blur: 24, x: 0, y: 8 },
    });
  }

  /**
   * @param {{x:number, y:number, w:number, h:number}} P
   */
  closeButton(P) {
    const w = 76;
    const h = 32;
    const x = P.x + P.w - w - 16;
    const y = P.y + 14;
    this.push({
      type: 'roundRect', x, y, w, h, r: 9, fill: 'rgba(60,76,88,0.95)', stroke: 'rgba(255,255,255,0.6)', lineWidth: 1.2,
      gt: { type: 'button', label: '關閉', area: 'panel', seat: null, index: 0, enabled: true },
    });
    this.text(x + w / 2, y + h / 2 + 1, '關閉', { size: 16, weight: 'bold', align: 'center' });
    this.hit({ shape: 'rect', x, y, w, h }, { kind: 'closePanel' });
  }

  /**
   * @param {HandResult} result
   * @param {number|null} countdown
   */
  settlementPanel(result, countdown) {
    const P = L.PANELS.settlement;
    const T = THEME.panel;
    const names = this.obs.match.names;
    const seats = this.obs.seats;
    // 點結算面板任何地方都進下一局
    this.panelFrame(P, { kind: 'settlementNext' });
    const nameOfSeat = (/** @type {number} */ s) => `${names[s] ?? `座位${s}`}`;
    const windOfSeat = (/** @type {number} */ s) => WIND_NAMES[seats[s]?.wind ?? s];
    if (result.type === 'win' && result.winner != null) {
      const w = result.winner;
      const title = WIN_TITLES[/** @type {keyof typeof WIN_TITLES} */ (result.winType ?? 'ron')] ?? '胡牌';
      this.text(L.WIDTH / 2, P.y + 38, title, { size: 34, weight: 'bold', align: 'center', color: T.gold, family: 'tile' });
      let sub = `${nameOfSeat(w)}（${windOfSeat(w)}）`;
      if (result.tile != null) sub += ` 胡 ${NAMES[kindOf(result.tile)]}`;
      if (result.loser != null) sub += `・${LOSER_VERBS[/** @type {keyof typeof LOSER_VERBS} */ (result.winType ?? 'ron')] ?? '放槍'}：${nameOfSeat(result.loser)}`;
      this.text(L.WIDTH / 2, P.y + 76, sub, { size: 18, align: 'center' });
      const bottomOfHand = this.settlementHand(result, P, P.y + 98);
      this.settlementItems(result, P, bottomOfHand + 20);
    } else {
      this.text(L.WIDTH / 2, P.y + 38, '流局', { size: 34, weight: 'bold', align: 'center', color: T.gold, family: 'tile' });
      this.text(L.WIDTH / 2, P.y + 76, '牌牆已到留牌，本局無人胡牌', { size: 18, align: 'center' });
      this.settlementDrawHands(result, P, P.y + 100);
    }
    this.settlementDeltas(result, P, nameOfSeat, windOfSeat);
    const bw = 170;
    const bh = 44;
    const bx = L.WIDTH / 2 - bw / 2;
    const by = P.y + P.h - 58;
    this.push({
      type: 'roundRect', x: bx, y: by, w: bw, h: bh, r: 12,
      fill: { kind: 'linear', x0: 0, y0: by, x1: 0, y1: by + bh, stops: [[0, '#ffd98a'], [1, '#d99a2b']] },
      stroke: '#fff1c9', lineWidth: 1.5,
      gt: { type: 'button', label: '下一局', area: 'panel', seat: null, index: 0, enabled: true },
    });
    this.text(L.WIDTH / 2, by + bh / 2 + 1, countdown != null ? `下一局（${countdown}）` : '下一局', { size: 19, weight: 'bold', align: 'center', color: '#2a1600' });
    this.hit({ shape: 'rect', x: bx, y: by, w: bw, h: bh }, { kind: 'settlementNext' });
  }

  /**
   * @param {HandResult} result
   * @param {{x:number, y:number, w:number, h:number}} P
   * @param {number} top
   */
  settlementHand(result, P, top) {
    const w = /** @type {number} */ (result.winner);
    const rev = result.revealed?.[w] ?? { hand: this.obs.seats[w]?.hand ?? [], melds: this.obs.seats[w]?.melds ?? [], flowers: this.obs.seats[w]?.flowers ?? [] };
    /** @type {Array<Array<{id:number|null, win?:boolean}>>} */
    const groups = [];
    for (const meld of rev.melds ?? []) groups.push(meld.tiles.map((id) => ({ id })));
    let hand = [...(rev.hand ?? [])];
    const winId = result.tile;
    // 八仙過海、七搶一胡的是花牌：已在花牌列裡，直接在那裡標示
    const winIsFlower = winId != null && kindOf(winId) >= 34;
    if (winId != null && !winIsFlower) hand = hand.filter((id) => id !== winId);
    if (hand.length) groups.push(hand.map((id) => ({ id })));
    if (winId != null && !winIsFlower) groups.push([{ id: winId, win: true }]);
    if (rev.flowers?.length) groups.push(rev.flowers.map((id) => ({ id, win: winIsFlower && id === winId })));
    const count = groups.reduce((n, g) => n + g.length, 0);
    if (!count) return top;
    const gap = 0.45;
    const units = count + gap * (groups.length - 1);
    const tw = Math.min(44, (P.w - 60) / units);
    const th = tw * 1.38;
    let x = P.x + (P.w - units * tw) / 2;
    let index = 0;
    groups.forEach((g) => {
      for (const t of g) {
        this.tile({ x, y: top, w: tw - 2, h: th }, t.id, 'flat', { edge: Math.max(3, Math.round(th * 0.12)), area: 'settlement', seat: w, index: index++, outline: t.win ? 'win' : null });
        x += tw;
      }
      x += gap * tw;
    });
    return top + th;
  }

  /**
   * @param {HandResult} result
   * @param {{x:number, y:number, w:number, h:number}} P
   * @param {number} top
   */
  settlementItems(result, P, top) {
    const T = THEME.panel;
    const { rows, total, payLine } = settlementSummary(result, this.obs.match);
    const rowH = 27;
    const perCol = Math.max(1, Math.min(6, Math.ceil(rows.length / 2)));
    // 明細區塊放在牌與分數框之間的正中央，台數少時不留一大段空白
    const blockH = perCol * rowH + 50;
    const limit = P.y + P.h - 142 - 12;
    const y0 = top + Math.max(0, (limit - top - blockH) / 2);
    const colW = 300;
    const x0 = P.x + 90;
    rows.slice(0, perCol * 2).forEach((it, i) => {
      const col = Math.floor(i / perCol);
      const row = i % perCol;
      const x = x0 + col * (colW + 70);
      const y = y0 + row * rowH + 10;
      this.text(x, y, it.name, { size: 18 });
      this.text(x + colW, y, `${it.tai} 台`, { size: 18, align: 'right', color: T.gold, weight: 'bold' });
    });
    const y = y0 + perCol * rowH + 26;
    this.push({ type: 'line', x1: P.x + 70, y1: y - 12, x2: P.x + P.w - 70, y2: y - 12, stroke: 'rgba(212,168,75,0.35)', lineWidth: 1 });
    this.text(P.x + 90, y + 6, `合計 ${total} 台`, { size: 22, weight: 'bold', color: T.gold });
    this.text(P.x + P.w - 90, y + 7, payLine, { size: 15, color: T.muted, align: 'right', maxWidth: P.w - 330 });
  }

  /**
   * @param {HandResult} result
   * @param {{x:number, y:number, w:number, h:number}} P
   * @param {number} top
   */
  settlementDrawHands(result, P, top) {
    if (!result.revealed?.length) return;
    const tw = 24;
    const th = 33;
    result.revealed.slice(0, 4).forEach((rev, seat) => {
      const y = top + seat * 48;
      this.text(P.x + 40, y + th / 2, `${WIND_NAMES[this.obs.seats[seat]?.wind ?? seat]} ${this.obs.match.names[seat] ?? ''}`, { size: 15, maxWidth: 120 });
      let x = P.x + 170;
      let index = 0;
      for (const meld of rev.melds ?? []) {
        for (const id of meld.tiles) {
          this.tile({ x, y, w: tw - 1, h: th }, id, 'flat', { edge: 4, area: 'settlement', seat, index: index++ });
          x += tw;
        }
        x += 8;
      }
      for (const id of rev.hand ?? []) {
        this.tile({ x, y, w: tw - 1, h: th }, id, 'flat', { edge: 4, area: 'settlement', seat, index: index++ });
        x += tw;
      }
    });
  }

  /**
   * @param {HandResult} result
   * @param {{x:number, y:number, w:number, h:number}} P
   * @param {(s:number)=>string} nameOfSeat
   * @param {(s:number)=>string} windOfSeat
   */
  settlementDeltas(result, P, nameOfSeat, windOfSeat) {
    const T = THEME.panel;
    const bw = 180;
    const gap = 20;
    const x0 = P.x + (P.w - (4 * bw + 3 * gap)) / 2;
    const y = P.y + P.h - 142;
    for (let s = 0; s < 4; s++) {
      const x = x0 + s * (bw + gap);
      const d = result.deltas?.[s] ?? 0;
      const isWinner = result.winner === s;
      const isLoser = result.loser === s;
      this.push({
        type: 'roundRect', x, y, w: bw, h: 70, r: 12, fill: 'rgba(30,44,54,0.85)',
        stroke: isWinner ? T.gold : isLoser ? '#ff6f61' : 'rgba(255,255,255,0.18)', lineWidth: isWinner || isLoser ? 2 : 1,
      });
      this.text(x + bw / 2, y + 20, `${windOfSeat(s)}・${nameOfSeat(s)}`, { size: 15, align: 'center', maxWidth: bw - 16 });
      this.text(x + bw / 2, y + 48, signed(d), { size: 24, weight: 'bold', align: 'center', color: d > 0 ? T.positive : d < 0 ? T.negative : T.text });
    }
  }

  scoreboardPanel() {
    const P = L.PANELS.scoreboard;
    const T = THEME.panel;
    const m = this.obs.match;
    this.panelFrame(P);
    this.closeButton(P);
    if (m.over || this.ui.settlement) {
      // 一將結束（或局末）時的「繼續」，與關閉並列
      const w = 96;
      const h = 32;
      const x = P.x + P.w - 76 - 16 - 12 - w;
      const y = P.y + 14;
      this.push({
        type: 'roundRect', x, y, w, h, r: 9,
        fill: { kind: 'linear', x0: 0, y0: y, x1: 0, y1: y + h, stops: [[0, '#ffd98a'], [1, '#d99a2b']] },
        stroke: '#fff1c9', lineWidth: 1.2,
        gt: { type: 'button', label: '繼續', area: 'panel', seat: null, index: 1, enabled: true },
      });
      this.text(x + w / 2, y + h / 2 + 1, '繼續', { size: 16, weight: 'bold', align: 'center', color: '#2a1600' });
      this.hit({ shape: 'rect', x, y, w, h }, { kind: 'settlementNext' });
    }
    this.text(P.x + 28, P.y + 30, '戰況', { size: 26, weight: 'bold', color: T.gold, family: 'tile' });
    this.text(P.x + 110, P.y + 31, `${roundLabel(m)}・第 ${m.handNumber} 局・一將 ${m.roundsTotal} 圈`, { size: 15, color: T.muted });
    const cols = { no: P.x + 34, round: P.x + 84, result: P.x + 190, tai: P.x + 430, seats: P.x + 500 };
    const seatW = 72;
    const headY = P.y + 78;
    this.text(cols.no, headY, '局', { size: 14, color: T.muted, align: 'center' });
    this.text(cols.round, headY, '圈局', { size: 14, color: T.muted });
    this.text(cols.result, headY, '結果', { size: 14, color: T.muted });
    this.text(cols.tai, headY, '台', { size: 14, color: T.muted, align: 'right' });
    for (let s = 0; s < 4; s++) this.text(cols.seats + s * seatW + seatW / 2, headY, m.names[s] ?? `座位${s}`, { size: 14, color: T.muted, align: 'center', maxWidth: seatW - 6 });
    this.push({ type: 'line', x1: P.x + 20, y1: headY + 14, x2: P.x + P.w - 20, y2: headY + 14, stroke: 'rgba(212,168,75,0.4)', lineWidth: 1 });
    const rows = (m.history ?? []).slice(-12);
    rows.forEach((h, i) => {
      const y = headY + 36 + i * 28;
      if (i % 2 === 0) this.push({ type: 'rect', x: P.x + 20, y: y - 13, w: P.w - 40, h: 26, fill: 'rgba(255,255,255,0.04)' });
      this.text(cols.no, y, String(h.handNumber), { size: 15, align: 'center' });
      this.text(cols.round, y, roundLabel(h), { size: 15 });
      let result = '流局';
      if (h.type === 'win' && h.winner != null) {
        result = `${m.names[h.winner] ?? ''} ${h.winType === 'tsumo' ? '自摸' : '胡'}`;
        if (h.loser != null) result += `（${m.names[h.loser] ?? ''}${h.winType === 'robKong' ? '被搶槓' : '放槍'}）`;
      }
      this.text(cols.result, y, result, { size: 15, maxWidth: 220 });
      this.text(cols.tai, y, h.type === 'win' ? String(h.tai) : '-', { size: 15, align: 'right', color: T.gold });
      for (let s = 0; s < 4; s++) {
        const d = h.deltas?.[s] ?? 0;
        this.text(cols.seats + s * seatW + seatW / 2, y, d ? signed(d) : '0', { size: 15, align: 'center', color: d > 0 ? T.positive : d < 0 ? T.negative : T.muted });
      }
    });
    if (!rows.length) this.text(L.WIDTH / 2, headY + 60, '這一將還沒有完成的局', { size: 16, align: 'center', color: T.muted });
    const ty = P.y + P.h - 40;
    this.push({ type: 'line', x1: P.x + 20, y1: ty - 20, x2: P.x + P.w - 20, y2: ty - 20, stroke: 'rgba(212,168,75,0.4)', lineWidth: 1 });
    this.text(cols.round, ty, '累計', { size: 17, weight: 'bold', color: T.gold });
    for (let s = 0; s < 4; s++) {
      const d = m.scores[s] ?? 0;
      this.text(cols.seats + s * seatW + seatW / 2, ty, signed(d), { size: 16, weight: 'bold', align: 'center', color: d > 0 ? T.positive : d < 0 ? T.negative : T.text });
    }
  }

  settingsPanel() {
    const P = L.PANELS.settings;
    const T = THEME.panel;
    const m = this.obs.match;
    this.panelFrame(P);
    this.closeButton(P);
    this.text(P.x + 28, P.y + 30, '設定與資訊', { size: 24, weight: 'bold', color: T.gold });
    const lines = [
      ['畫面模式', this.ui.mode === 'headless' ? '無畫面' : '有畫面'],
      ['代打', this.ui.autoPlay ? '開' : '關'],
      ['出牌速度', this.ui.speedLabel ?? '-'],
      ['底台', `${fmt(m.base)}底 ${fmt(m.perTai)}台`],
      ['一將圈數', `${m.roundsTotal} 圈`],
      ['牌局種子', String(m.seed ?? '-')],
      ['觀看座位', this.viewer < 0 ? '旁觀（全部公開）' : `座位 ${this.viewer}`],
    ];
    lines.forEach(([k, v], i) => {
      const y = P.y + 86 + i * 40;
      this.text(P.x + 40, y, k, { size: 17, color: T.muted });
      this.text(P.x + 170, y, v, { size: 17, weight: 'bold', maxWidth: P.w - 200 });
    });
  }
}
