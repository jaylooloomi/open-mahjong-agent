// @ts-check
/**
 * 畫面預覽頁（preview.html）：不跑牌局引擎，直接把 fixtures.js 的固定局面交給 CanvasView。
 * 用來檢查版面、比例（1:1 與參考圖疊圖）、點擊區域與捨牌動畫。
 *
 * 網址參數：?fixture=claim&native=1&overlay=1&opacity=50
 * 鍵盤：← → 切換局面，N 切換 1:1，O 切換參考圖。
 */
import { CanvasView } from './canvas-view.js';
import { FIXTURE_NAMES, FIXTURE_TITLES, buildFixture } from './fixtures.js';
import { NAMES, kindOf, sortTiles } from '../core/tiles.js';

/** @typedef {import('../core/contracts.js').Frame} Frame */
/** @typedef {import('../core/contracts.js').HitTarget} HitTarget */

const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const fixtureSelect = /** @type {HTMLSelectElement} */ (el('fixture'));
const nativeBox = /** @type {HTMLInputElement} */ (el('native'));
const overlayBox = /** @type {HTMLInputElement} */ (el('overlay'));
const opacityRange = /** @type {HTMLInputElement} */ (el('opacity'));

const params = new URLSearchParams(location.search);
const names = /** @type {string[]} */ ([...FIXTURE_NAMES]);
const state = {
  name: names.includes(params.get('fixture') ?? '') ? /** @type {string} */ (params.get('fixture')) : 'claim',
  native: params.get('native') === '1',
  overlay: params.get('overlay') === '1',
  opacity: Math.max(0, Math.min(100, Number(params.get('opacity') ?? 50) || 0)),
};

/** @type {Frame} */
let frame = buildFixture(state.name);
let seq = 0;
const view = new CanvasView({ container: el('stage'), fixedScale: state.native ? 1 : null });

const BUTTON_NAMES = { chow: '吃', pong: '碰', kong: '槓', ready: '聽', win: '胡', cancel: '取消' };
const TOP_NAMES = { autoPlay: '代打', scoreboard: '戰況', settings: '設定', mode: '畫面模式', pause: '暫停' };

/** @param {HitTarget} t */
function describe(t) {
  if (!t) return '—';
  switch (t.kind) {
    case 'handTile': return `手牌 ${NAMES[kindOf(t.tile)]}（#${t.tile}）`;
    case 'button': return `按鈕 ${BUTTON_NAMES[t.button] ?? t.button}`;
    case 'variant': return `組合 ${t.id}`;
    case 'top': return `頂列 ${TOP_NAMES[t.id] ?? t.id}`;
    case 'settlementNext': return '下一局';
    case 'handAgain': return '再玩一局';
    case 'closePanel': return '關閉面板';
    default: return JSON.stringify(t);
  }
}

function syncUrl() {
  const q = new URLSearchParams({
    fixture: state.name, native: state.native ? '1' : '0', overlay: state.overlay ? '1' : '0', opacity: String(state.opacity),
  });
  history.replaceState(null, '', `?${q}`);
}

function updateInfo() {
  const scale = view.layout ? `${view.layout.scale.toFixed(3)}×` : '—';
  el('info').textContent = `${FIXTURE_TITLES[/** @type {keyof typeof FIXTURE_TITLES} */ (state.name)]}｜標註 ${view.groundTruth().length} 項｜縮放 ${scale}`;
}

/** @param {import('../core/contracts.js').GameEvent[]} [events] */
function present(events = []) {
  const done = view.present(frame, events);
  updateInfo();
  return done;
}

/** @param {string} name */
function select(name) {
  if (!names.includes(name)) return;
  state.name = name;
  fixtureSelect.value = name;
  frame = buildFixture(name);
  syncUrl();
  present();
}

async function applyOverlay() {
  if (!state.overlay) {
    await view.setOverlay(null);
    return;
  }
  try {
    await view.setOverlay({ src: '/__overlay.png', opacity: state.opacity / 100 });
  } catch {
    state.overlay = false;
    overlayBox.checked = false;
    syncUrl();
    el('capture-info').textContent = '沒有參考圖：啟動伺服器時加 --overlay <png 絕對路徑>';
  }
}

/** 模擬自己打出一張牌（第二次點同一張），可看到捨牌動畫。 @param {number} tile */
function discard(tile) {
  const obs = structuredClone(frame.observation);
  const seat = obs.seats[obs.viewer < 0 ? 0 : obs.viewer];
  if (!seat.hand) return;
  const all = seat.drawn != null ? [...seat.hand, seat.drawn] : [...seat.hand];
  seat.hand = sortTiles(all.filter((id) => id !== tile));
  seat.drawn = null;
  seat.hasDrawnTile = false;
  seat.concealedCount = seat.hand.length;
  seat.discards.push({ tile, claimed: false, readyDeclared: frame.ui.promptMode === 'ready' });
  if (frame.ui.promptMode === 'ready') seat.ready = { declared: true, earth: false };
  obs.lastDiscard = { seat: seat.seat, tile };
  obs.turnSeat = (seat.seat + 1) % 4;
  obs.phase = 'turn';
  obs.request = null;
  frame = {
    observation: obs,
    ui: {
      ...frame.ui,
      selectedTile: null, hoverTile: null, selectableTiles: [], readyCandidates: [], promptMode: 'none',
      buttons: { chow: false, pong: false, kong: false, ready: false, win: false, winLabel: '胡', cancel: false },
      timer: { seat: obs.turnSeat, seconds: 10 },
    },
  };
  present([{ seq: ++seq, type: 'discard', seat: seat.seat, tile }]);
}

view.onHover((target) => {
  el('hover').textContent = `懸停：${describe(target)}`;
  const tile = target?.kind === 'handTile' ? target.tile : null;
  if (frame.ui.hoverTile !== tile) {
    frame = { ...frame, ui: { ...frame.ui, hoverTile: tile } };
    present();
  }
});

view.onHit((target) => {
  el('hit').textContent = `點擊：${describe(target)}`;
  if (!target) return;
  const ui = frame.ui;
  switch (target.kind) {
    case 'handTile':
      if (ui.selectedTile === target.tile) discard(target.tile);
      else {
        frame = { ...frame, ui: { ...ui, selectedTile: target.tile } };
        present();
      }
      break;
    case 'top': {
      const next = { ...ui };
      if (target.id === 'autoPlay') next.autoPlay = !ui.autoPlay;
      if (target.id === 'scoreboard') next.showScoreboard = !ui.showScoreboard;
      if (target.id === 'settings') next.showSettings = !ui.showSettings;
      if (target.id === 'mode') next.mode = ui.mode === 'headless' ? 'rendered' : 'headless';
      if (target.id === 'pause') next.paused = !ui.paused;
      frame = { ...frame, ui: next };
      present();
      break;
    }
    case 'closePanel':
      frame = { ...frame, ui: { ...ui, showScoreboard: false, showSettings: false } };
      present();
      break;
    case 'button':
      if (target.button === 'cancel') {
        frame = { ...frame, ui: { ...ui, promptMode: 'none', selectableTiles: [], selectedTile: null, buttons: { ...ui.buttons, chow: false, pong: false, kong: false, ready: false, win: false, cancel: false } } };
        present();
      }
      break;
    default:
      break;
  }
});

for (const name of names) {
  const option = document.createElement('option');
  option.value = name;
  option.textContent = `${name}｜${FIXTURE_TITLES[/** @type {keyof typeof FIXTURE_TITLES} */ (name)]}`;
  fixtureSelect.append(option);
}
fixtureSelect.value = state.name;
nativeBox.checked = state.native;
overlayBox.checked = state.overlay;
opacityRange.value = String(state.opacity);

fixtureSelect.addEventListener('change', () => select(fixtureSelect.value));
nativeBox.addEventListener('change', () => {
  state.native = nativeBox.checked;
  view.setFixedScale(state.native ? 1 : null);
  syncUrl();
  updateInfo();
});
overlayBox.addEventListener('change', () => {
  state.overlay = overlayBox.checked;
  syncUrl();
  applyOverlay();
});
opacityRange.addEventListener('input', () => {
  state.opacity = Number(opacityRange.value);
  syncUrl();
  if (state.overlay) applyOverlay();
});
el('reset').addEventListener('click', () => select(state.name));
el('capture').addEventListener('click', async () => {
  const blob = await view.captureFrame();
  const img = /** @type {HTMLImageElement} */ (el('capture-img'));
  if (img.src) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(blob);
  el('capture-info').textContent = `已擷取 1150×720 PNG（${Math.round(blob.size / 1024)} KB）`;
});
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  const i = names.indexOf(state.name);
  if (e.key === 'ArrowRight') select(names[(i + 1) % names.length]);
  else if (e.key === 'ArrowLeft') select(names[(i - 1 + names.length) % names.length]);
  else if (e.key === 'n' || e.key === 'N') nativeBox.click();
  else if (e.key === 'o' || e.key === 'O') overlayBox.click();
});
window.addEventListener('resize', updateInfo);

// 除錯用（瀏覽器主控台）
Object.assign(window, { __preview: { view, select, buildFixture, get frame() { return frame; } } });

syncUrl();
present();
applyOverlay();
