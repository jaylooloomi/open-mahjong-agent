// @ts-check
/**
 * 瀏覽器組裝點（composition root）：建立 DI 容器、註冊兩種模式、接上工具列。
 * 這裡是唯一同時認識 DOM、畫布實作與 Session 的地方。
 */
import { replayCues, replayMusic } from '../audio/cues.js';
import { LiveSound, ReplaySound } from '../audio/director.js';
import { AudioEngine, DEFAULT_SOUND_SETTINGS } from '../audio/engine.js';
import { ScriptGuide, scriptMatchOptions, scriptSteps } from '../core/taiwan/script.js';
import { SCRIPTS, scriptById } from '../core/taiwan/scripts/index.js';
import { BOT_STYLES, BOT_STYLE_NAMES } from '../ai/taiwan/bots.js';
import { buildWall } from '../core/taiwan/wall.js';
import { Container } from '../di/container.js';
import { registerCore, registerHeadless, registerRendered } from '../di/profiles.js';
import { TOKENS, viewToken } from '../di/tokens.js';
import { ReplayModel, ReplayPlayer, coveredSpans } from '../runtime/replay.js';
import { CanvasView } from '../view/canvas-view.js';
import { buildScene, groundTruth } from '../view/scene.js';
import { VideoComparer, VideoFrames, describe, summarize } from './video-compare.js';

/** @typedef {import('../runtime/session.js').Session} Session */
/** @typedef {import('../runtime/human.js').HumanController} HumanController */
/** @typedef {import('../runtime/event-log.js').MemoryEventLog} MemoryEventLog */

const STORAGE_KEY = 'omg-sandbox:settings';
/** 實戰模式：點兩下出牌的最短間隔（毫秒） */
const DISCARD_GAP_MS = 300;
/** 實戰模式：開新局前跳出彈窗的機率 */
const POPUP_CHANCE = 0.3;

/**
 * @typedef {Object} Settings
 * @property {'rendered'|'headless'} mode
 * @property {number} speed
 * @property {boolean} autoPlay
 * @property {boolean} timer
 * @property {boolean} oneClick
 * @property {boolean} oneToOne
 * @property {boolean} peek       畫面上看四家手牌
 * @property {string} botStyle   另外三家電腦的打法（BOT_STYLES 的名稱）
 * @property {boolean} videoFx    打牌特效照影片（出牌放大圈、吃碰槓聽金字、聽牌圓章、別家倒數圓盤）
 * @property {boolean} realMode    實戰模式總開關（一次打開下面幾項，並關掉單擊出牌、打開影片特效）
 * @property {boolean} claimRaise  吃碰選單時用得到的牌抬高
 * @property {boolean} discardGap  點兩下出牌，兩下要隔 DISCARD_GAP_MS 以上
 * @property {boolean} popups      開新局前可能跳出廣告／確認框
 * @property {string} seed
 * @property {number} rounds
 * @property {number} overlayOpacity
 * @property {import('../audio/engine.js').SoundSettings} sound
 * @property {number} [version]
 */

/** 設定的版本：預設值改了、舊值不該沿用時加一 */
const SETTINGS_VERSION = 2;

/** @returns {Settings} */
function loadSettings() {
  /** @type {Settings} */
  const defaults = {
    mode: 'rendered', speed: 1, autoPlay: false, timer: true, oneClick: true, oneToOne: false, peek: false, botStyle: 'standard', videoFx: true,
    realMode: false, claimRaise: false, discardGap: false, popups: false,
    seed: randomSeed(), rounds: 4, overlayOpacity: 40, sound: { ...DEFAULT_SOUND_SETTINGS }, version: SETTINGS_VERSION,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    // 第 2 版起單擊就出牌：舊版存下的「單擊出牌」（當時預設關）不沿用
    if ((saved.version ?? 1) < SETTINGS_VERSION) delete saved.oneClick;
    // 模式與代打不沿用：重新整理後一律從有畫面、自己操作開始
    // 種子不沿用：每次打開都換一副新牌（要重打同一將，在種子欄輸入那個種子再按「新的一將」）
    if (!((saved.botStyle ?? 'standard') in BOT_STYLES)) delete saved.botStyle;
    return { ...defaults, ...saved, sound: { ...defaults.sound, ...saved.sound }, mode: defaults.mode, autoPlay: defaults.autoPlay, seed: defaults.seed, version: SETTINGS_VERSION };
  } catch {
    return defaults;
  }
}

/** @param {Settings} settings */
function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* 無痕模式等情況存不了就算了 */
  }
}

function randomSeed() {
  return `s${Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0')}`;
}

/** @template {HTMLElement} T @param {string} id @returns {T} */
function $(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`頁面缺少 #${id}`);
  return /** @type {T} */ (el);
}

/** @param {string} name @param {BlobPart} data @param {string} type */
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const settings = loadSettings();
const stage = $('stage');
/**
 * 劇本重播中（null = 一般牌局）。scene：照劇本自己打時照影片播的開場或結尾（播完回到牌局，牌局迴圈一直在跑）。
 * @type {{id: string, player: ReplayPlayer, view: CanvasView, sound: ReplaySound, scene: {done: () => void}|null}|null}
 */
let replay = null;
/** 疊圖（選的參考圖） @type {string|null} */
let overlayUrl = null;

// ------------------------------------------------------------ 聲音

/** 音效、配樂（自己合成）與報牌語音；瀏覽器規定第一次點擊或按鍵後才能出聲 */
const audio = new AudioEngine({ win: window, settings: settings.sound });
const liveSound = new LiveSound({ output: audio, speed: () => settings.speed });
const unlockAudio = () => audio.unlock();
window.addEventListener('pointerdown', unlockAudio, { capture: true });
window.addEventListener('keydown', unlockAudio, { capture: true });

// ------------------------------------------------------------ DI 組裝

const container = new Container();
registerCore(container, {
  mode: settings.mode,
  seed: settings.seed,
  humanSeat: 0,
  viewer: 0,
  speed: settings.speed,
  autoPlay: settings.autoPlay,
  oneClickDiscard: settings.oneClick,
  rules: { rounds: settings.rounds },
  // 你的座位那一格是代打（照標準打法），另外三家照選的打法
  bots: [0, 1, 2, 3].map((seat) => (seat === 0 ? 'standard' : settings.botStyle)),
});
registerHeadless(container);
registerRendered(container, {
  // 第一次進入有畫面模式時才建立畫布
  createView: (c) => {
    const view = new CanvasView({ container: stage, fixedScale: settings.oneToOne ? 1 : null });
    view.onHit((hit) => {
      if (!replay) c.resolve(TOKENS.session).handleHit(hit);
    });
    view.onHover((hit) => {
      if (!replay) c.resolve(TOKENS.session).handleHover(hit);
    });
    view.onPresent((frame, events) => {
      if (!replay) liveSound.present(frame, events);
    });
    return view;
  },
});

/** @type {Session} */
const session = container.resolve(TOKENS.session);
session.setVideoFx(settings.videoFx);
session.setPeek(settings.peek);
/** @type {HumanController} */
const human = container.resolve(TOKENS.human);
/** @type {MemoryEventLog} */
const eventLog = container.resolve(TOKENS.eventLog);
human.setTimersEnabled(settings.timer);
applyRealOptions();

/** 把實戰模式的各項開關套到 session 與人類控制器 */
function applyRealOptions() {
  session.setRealMode({ realCounter: settings.realMode, handAgain: settings.realMode, claimRaise: settings.claimRaise, popupChance: settings.popups ? POPUP_CHANCE : 0 });
  human.discardGapMs = settings.discardGap ? DISCARD_GAP_MS : 0;
}

/** 有畫面模式的畫布（還沒建立時為 null） @returns {CanvasView|null} */
function canvasView() {
  return container.isBuilt(viewToken('rendered')) ? /** @type {CanvasView} */ (container.resolve(viewToken('rendered'))) : null;
}

// ------------------------------------------------------------ 工具列

const modeButtons = { rendered: $('mode-rendered'), headless: $('mode-headless') };
const speedSelect = /** @type {HTMLSelectElement} */ ($('speed'));
const pauseButton = $('pause');
const autoPlayBox = /** @type {HTMLInputElement} */ ($('auto-play'));
const timerBox = /** @type {HTMLInputElement} */ ($('timer'));
const oneClickBox = /** @type {HTMLInputElement} */ ($('one-click'));
const oneToOneBox = /** @type {HTMLInputElement} */ ($('one-to-one'));
const videoFxBox = /** @type {HTMLInputElement} */ ($('video-fx'));
const peekBox = /** @type {HTMLInputElement} */ ($('peek'));
const realModeBox = /** @type {HTMLInputElement} */ ($('real-mode'));
const claimRaiseBox = /** @type {HTMLInputElement} */ ($('claim-raise'));
const discardGapBox = /** @type {HTMLInputElement} */ ($('discard-gap'));
const popupsBox = /** @type {HTMLInputElement} */ ($('popups'));
const botStyleSelect = /** @type {HTMLSelectElement} */ ($('bot-style'));
const seedInput = /** @type {HTMLInputElement} */ ($('seed'));
const roundsSelect = /** @type {HTMLSelectElement} */ ($('rounds'));
const overlayFile = /** @type {HTMLInputElement} */ ($('overlay-file'));
const overlayOpacity = /** @type {HTMLInputElement} */ ($('overlay-opacity'));
const statusLine = $('status');
const soundBoxes = {
  music: /** @type {HTMLInputElement} */ ($('sound-music')),
  sfx: /** @type {HTMLInputElement} */ ($('sound-sfx')),
  voice: /** @type {HTMLInputElement} */ ($('sound-voice')),
};
const soundVolume = /** @type {HTMLInputElement} */ ($('sound-volume'));

speedSelect.value = String(settings.speed);
autoPlayBox.checked = settings.autoPlay;
timerBox.checked = settings.timer;
oneClickBox.checked = settings.oneClick;
oneToOneBox.checked = settings.oneToOne;
videoFxBox.checked = settings.videoFx;
peekBox.checked = settings.peek;
realModeBox.checked = settings.realMode;
claimRaiseBox.checked = settings.claimRaise;
discardGapBox.checked = settings.discardGap;
popupsBox.checked = settings.popups;
for (const [value, label] of Object.entries(BOT_STYLE_NAMES)) botStyleSelect.add(new Option(label, value));
botStyleSelect.value = settings.botStyle;
seedInput.value = settings.seed;
roundsSelect.value = String(settings.rounds);
overlayOpacity.value = String(settings.overlayOpacity);
syncSoundControls();

function syncSoundControls() {
  soundBoxes.music.checked = settings.sound.music;
  soundBoxes.sfx.checked = settings.sound.sfx;
  soundBoxes.voice.checked = settings.sound.voice;
  soundVolume.value = String(Math.round(settings.sound.volume * 100));
}

/** @param {Partial<import('../audio/engine.js').SoundSettings>} patch */
function setSound(patch) {
  audio.setSettings(patch);
  settings.sound = { ...audio.settings };
  saveSettings(settings);
  syncSoundControls();
}

/** @param {'rendered'|'headless'} mode */
function setMode(mode) {
  if (replay) stopReplay({ resume: true });
  try {
    session.setMode(mode);
  } catch (error) {
    alert(/** @type {Error} */ (error).message);
  }
}

function syncControls() {
  const mode = session.mode;
  modeButtons.rendered.setAttribute('aria-pressed', String(mode === 'rendered'));
  modeButtons.headless.setAttribute('aria-pressed', String(mode === 'headless'));
  stage.classList.toggle('dimmed', mode === 'headless');
  if (mode === 'headless') liveSound.stop();
  pauseButton.textContent = session.gate.paused ? '繼續' : '暫停';
  autoPlayBox.checked = session.autoPlay;
  settings.mode = mode;
  settings.autoPlay = session.autoPlay;
  saveSettings(settings);
}

modeButtons.rendered.addEventListener('click', () => setMode('rendered'));
modeButtons.headless.addEventListener('click', () => setMode('headless'));
speedSelect.addEventListener('change', () => {
  settings.speed = Number(speedSelect.value);
  session.setSpeed(settings.speed);
  saveSettings(settings);
});
pauseButton.addEventListener('click', () => session.togglePause());
$('step').addEventListener('click', () => session.step());
autoPlayBox.addEventListener('change', () => session.setAutoPlay(autoPlayBox.checked));
timerBox.addEventListener('change', () => {
  settings.timer = timerBox.checked;
  human.setTimersEnabled(settings.timer);
  saveSettings(settings);
});
oneClickBox.addEventListener('change', () => {
  settings.oneClick = oneClickBox.checked;
  human.oneClickDiscard = settings.oneClick;
  saveSettings(settings);
});
videoFxBox.addEventListener('change', () => {
  settings.videoFx = videoFxBox.checked;
  session.setVideoFx(settings.videoFx);
  saveSettings(settings);
});
botStyleSelect.addEventListener('change', () => {
  settings.botStyle = botStyleSelect.value;
  // 另外三家電腦馬上換打法（下一次出牌就生效）；你的代打不變
  /** @type {Array<{setStyle?: (style: string) => void}>} */
  const agents = container.resolve(TOKENS.agents);
  agents.forEach((agent, seat) => {
    if (seat !== 0) agent.setStyle?.(settings.botStyle);
  });
  saveSettings(settings);
});
realModeBox.addEventListener('change', () => {
  // 總開關：打開時一次打開各項，並改成點兩下出牌、照影片的動作列（吃碰槓聽胡、吃法選單、再玩一局）；關掉時各項回到預設
  const on = realModeBox.checked;
  settings.realMode = on;
  settings.claimRaise = on;
  settings.discardGap = on;
  settings.popups = on;
  settings.oneClick = !on;
  if (on) settings.videoFx = true;
  claimRaiseBox.checked = on;
  discardGapBox.checked = on;
  popupsBox.checked = on;
  oneClickBox.checked = settings.oneClick;
  videoFxBox.checked = settings.videoFx;
  human.oneClickDiscard = settings.oneClick;
  session.setVideoFx(settings.videoFx);
  applyRealOptions();
  saveSettings(settings);
});
for (const [box, key] of /** @type {const} */ ([[claimRaiseBox, 'claimRaise'], [discardGapBox, 'discardGap'], [popupsBox, 'popups']])) {
  box.addEventListener('change', () => {
    settings[key] = box.checked;
    applyRealOptions();
    saveSettings(settings);
  });
}
peekBox.addEventListener('change', () => {
  settings.peek = peekBox.checked;
  session.setPeek(settings.peek);
  saveSettings(settings);
});
oneToOneBox.addEventListener('change', () => {
  settings.oneToOne = oneToOneBox.checked;
  for (const view of activeViews()) view.setFixedScale(settings.oneToOne ? 1 : null);
  saveSettings(settings);
});
for (const key of /** @type {const} */ (['music', 'sfx', 'voice'])) {
  soundBoxes[key].addEventListener('change', () => setSound({ [key]: soundBoxes[key].checked }));
}
soundVolume.addEventListener('input', () => setSound({ volume: Number(soundVolume.value) / 100 }));
// 種子欄有沒有被你改過：改過就照你輸入的種子開（重打同一將），沒改就換新種子
let seedEdited = false;
seedInput.addEventListener('input', () => { seedEdited = true; });
$('new-match').addEventListener('click', () => {
  if (replay) stopReplay({ resume: false });
  lastPlay = null;
  const typed = seedInput.value.trim();
  const seed = seedEdited && typed ? typed : randomSeed();
  seedEdited = false;
  seedInput.value = seed;
  settings.seed = seed;
  settings.rounds = Number(roundsSelect.value);
  saveSettings(settings);
  void session.newMatch({ seed, rules: { rounds: settings.rounds } });
});
seedInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') $('new-match').click();
});

$('overlay-pick').addEventListener('click', () => overlayFile.click());
overlayFile.addEventListener('change', () => {
  const file = overlayFile.files?.[0];
  if (!file) return;
  if (overlayUrl) URL.revokeObjectURL(overlayUrl);
  overlayUrl = URL.createObjectURL(file);
  for (const view of activeViews()) view.setOverlay({ src: overlayUrl, opacity: Number(overlayOpacity.value) / 100 });
  overlayFile.value = '';
});
overlayOpacity.addEventListener('input', () => {
  settings.overlayOpacity = Number(overlayOpacity.value);
  saveSettings(settings);
  if (overlayUrl) for (const view of activeViews()) view.setOverlay({ src: overlayUrl, opacity: settings.overlayOpacity / 100 });
});
$('overlay-clear').addEventListener('click', () => {
  for (const view of activeViews()) view.setOverlay(null);
  if (overlayUrl) URL.revokeObjectURL(overlayUrl);
  overlayUrl = null;
});

$('download-log').addEventListener('click', () => {
  download(`omg-sandbox-${session.config.seed}.ndjson`, eventLog.toNdjson(), 'application/x-ndjson');
});
$('capture').addEventListener('click', async () => {
  const view = replay?.view ?? canvasView();
  if (!view) return alert('目前沒有畫面可以擷取（請先切到有畫面模式）');
  const blob = await view.captureFrame();
  download(`omg-sandbox-${session.config.seed}-${Date.now()}.png`, blob, 'image/png');
});
$('ground-truth').addEventListener('click', () => {
  const truth = api.getGroundTruth();
  if (!truth) return alert('尚未開局');
  download(`omg-sandbox-${session.config.seed}-truth.json`, JSON.stringify(truth, null, 2), 'application/json');
});

document.addEventListener('keydown', (event) => {
  const target = /** @type {HTMLElement} */ (event.target);
  if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (replay) {
    const step = event.shiftKey ? 0.1 : 1;
    if (event.key === ' ') replay.player.toggle();
    else if (event.key === 'ArrowLeft') replay.player.seek(replay.player.time - step);
    else if (event.key === 'ArrowRight') replay.player.seek(replay.player.time + step);
    else if (event.key === 'Escape') stopReplay({ resume: true });
    else return;
    event.preventDefault();
    return;
  }
  if (event.key === 'h' || event.key === 'H') setMode(session.mode === 'rendered' ? 'headless' : 'rendered');
  else if (event.key === 'p' || event.key === 'P') session.togglePause();
  else if (event.key === '.') session.step();
  else return;
  event.preventDefault();
});

// ------------------------------------------------------------ 狀態列與無畫面面板

const fmt = (/** @type {number} */ n) => Math.round(n).toLocaleString('en-US');

/** 最近約兩秒的局數取樣，用來算即時速率 @type {Array<{t:number, hands:number}>} */
const samples = [];
/** @param {number} hands */
function handsPerSecond(hands) {
  const now = performance.now();
  samples.push({ t: now, hands });
  while (samples.length > 2 && now - samples[0].t > 2000) samples.shift();
  const first = samples[0];
  const dt = (now - first.t) / 1000;
  return dt > 0.2 ? (hands - first.hands) / dt : 0;
}

function renderStatus() {
  const s = session.status();
  const st = s.stats;
  const wins = st.wins.reduce((a, b) => a + b, 0);
  const perSecond = handsPerSecond(st.hands).toFixed(1);
  const parts = [
    `<span class="mode">${s.mode === 'rendered' ? '有畫面' : '無畫面'}</span>`,
    `種子 ${escapeHtml(s.matchSeed ?? s.seed)}`,
    `第 ${s.matchSerial} 將 第 ${s.handNumber} 局`,
    `已完成 ${st.matches} 將 ${st.hands} 局（胡 ${wins}、流局 ${st.draws}）`,
    `平均 ${wins ? (st.taiTotal / wins).toFixed(1) : '0'} 台`,
    `每秒 ${perSecond} 局`,
    s.paused ? '已暫停' : '',
    s.error ? `<span class="error">錯誤：${escapeHtml(s.error)}</span>` : '',
    '<span>快捷鍵 <kbd>H</kbd> 切換模式 <kbd>P</kbd> 暫停 <kbd>.</kbd> 單步</span>',
  ];
  statusLine.innerHTML = parts.filter(Boolean).join('<span aria-hidden="true">·</span>');

  if (s.mode === 'headless') {
    $('headless-progress').textContent = `第 ${s.matchSerial} 將第 ${s.handNumber} 局進行中；已完成 ${st.matches} 將、${st.hands} 局，每秒 ${perSecond} 局`;
    const names = container.resolve(TOKENS.config).names;
    $('headless-table').innerHTML = [
      '<tr><th>座位</th><th>胡</th><th>自摸</th><th>放槍</th><th>累計輸贏</th></tr>',
      ...[0, 1, 2, 3].map((i) => `<tr><td>${escapeHtml(names[i])}</td><td>${st.wins[i]}</td><td>${st.selfDraws[i]}</td><td>${st.dealIns[i]}</td><td>${fmt(st.totals[i])}</td></tr>`),
    ].join('');
  }
}

/** @param {string} text */
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

session.onChange((type) => {
  if (type === 'mode' || type === 'pause' || type === 'autoPlay' || type === 'newMatch') syncControls();
  if (type === 'error') renderStatus();
});
setInterval(renderStatus, 250);

// ------------------------------------------------------------ 劇本重播

const replaySelect = /** @type {HTMLSelectElement} */ ($('replay-script'));
const replayPlay = /** @type {HTMLButtonElement} */ ($('replay-play'));
const replaySeek = /** @type {HTMLInputElement} */ ($('replay-seek'));
const replayTime = $('replay-time');
const replayExit = /** @type {HTMLButtonElement} */ ($('replay-exit'));
for (const script of Object.values(SCRIPTS)) {
  const option = document.createElement('option');
  option.value = script.id;
  option.textContent = script.title;
  replaySelect.append(option);
}

/** 目前在畫面上的畫布（一般牌局的，加上重播中的） @returns {CanvasView[]} */
function activeViews() {
  return /** @type {CanvasView[]} */ ([canvasView(), replay?.view].filter((v) => v != null));
}

/** @param {number} t */
const clockText = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

function syncReplay() {
  const active = replay !== null;
  replayPlay.disabled = !active;
  replaySeek.disabled = !active;
  replayExit.disabled = !active;
  stage.classList.toggle('replaying', active);
  if (!replay) {
    replaySelect.value = '';
    replayPlay.textContent = '播放';
    replayTime.textContent = '--';
    return;
  }
  const { player, id } = replay;
  replaySelect.value = id;
  replayPlay.textContent = player.playing ? '暫停' : '播放';
  if (document.activeElement !== replaySeek) {
    replaySeek.value = String(Math.round(((player.time - player.start) / (player.end - player.start)) * 1000));
  }
  replayTime.textContent = `${clockText(player.time)} / ${clockText(player.end)}`;
}

/**
 * 開始重播劇本（一般牌局先停下來，結束重播後可以接著打）。
 * @param {string} id
 * @param {{at?: number|null, play?: boolean, rate?: number}} [options]
 */
async function startReplay(id, { at = null, play = true, rate = 1 } = {}) {
  const model = new ReplayModel(scriptById(id));
  if (replay) stopReplay({ resume: false });
  await session.stop();
  if (session.mode !== 'rendered') session.setMode('rendered');
  return openReplay(model, { at, play, rate }).player;
}

/**
 * 開一個重播畫布蓋在一般牌局的畫布上（一般牌局的畫布藏起來、聲音先停），不動牌局迴圈。
 * @param {ReplayModel} model @param {{at?: number|null, play?: boolean, rate?: number}} options
 */
function openReplay(model, { at = null, play = true, rate = 1 }) {
  const id = model.script.id;
  const live = canvasView();
  if (live) live.canvas.style.visibility = 'hidden';
  const view = new CanvasView({ container: stage, fixedScale: settings.oneToOne ? 1 : null, animate: false });
  if (overlayUrl) view.setOverlay({ src: overlayUrl, opacity: settings.overlayOpacity / 100 });
  const player = new ReplayPlayer({ model, view, clock: container.resolve(TOKENS.clock) });
  player.setRate(rate);
  liveSound.suspend();
  const sound = new ReplaySound({ output: audio, cues: replayCues(model), music: replayMusic(model) });
  const opened = { id, player, view, sound, scene: null };
  replay = opened;
  player.onChange((p) => {
    syncReplay();
    sound.update(p);
  });
  player.seek(at ?? model.start);
  if (play) player.play();
  syncReplay();
  return opened;
}

/** @param {{resume?: boolean}} [options] resume：接著打原本的牌局 */
function stopReplay({ resume = true } = {}) {
  if (!replay) return;
  replay.player.dispose();
  replay.sound.dispose();
  replay.view.dispose();
  const scene = replay.scene;
  replay = null;
  liveSound.resume();
  const live = canvasView();
  if (live) live.canvas.style.visibility = '';
  syncReplay();
  // 照劇本打的開場、結尾播完（或按了結束）：牌局迴圈還在等，交回給它
  if (scene) {
    scene.done();
    session.refresh();
    return;
  }
  if (resume) {
    void session.start().catch((error) => console.error(error));
    session.refresh();
  }
}

// ------------------------------------------------------------ 照影片自己打

const playSelect = /** @type {HTMLSelectElement} */ ($('play-script'));
const playState = $('play-state');
for (const script of Object.values(SCRIPTS)) {
  const option = document.createElement('option');
  option.value = script.id;
  option.textContent = script.title;
  playSelect.append(option);
}

/**
 * 照劇本自己打：用劇本同一副牌、同樣的骰子與門風開一將，第一局別家照劇本打，你坐下方自己打。
 * 你每一步跟劇本一樣就一直照劇本走；不一樣之後三家改由電腦判斷（見 core/taiwan/script.js 的 ScriptGuide）。
 * @param {string} id
 */
function startPlay(id) {
  const script = scriptById(id);
  lastPlay = null;
  if (replay) stopReplay({ resume: false });
  if (session.mode !== 'rendered') session.setMode('rendered');
  playSelect.value = id;
  seedInput.value = script.id;
  void session.newMatch({ seed: script.id, rules: { ...script.rules }, scenario: scriptMatchOptions(script), guide: new ScriptGuide(script) })
    .catch((error) => console.error(error));
}

/** 上一局照劇本打的狀態（那一局打完、收起劇本後還顯示，直到下一次開打或新的一將） @type {ReturnType<Session['guideState']>} */
let lastPlay = null;

/** 工具列上照劇本打的狀態 */
function renderPlayState() {
  const now = session.guideState();
  if (now) lastPlay = now;
  const g = now ?? lastPlay;
  if (!g) {
    playState.textContent = '--';
    playState.title = '';
    return;
  }
  const prefix = now ? '' : '上一局';
  if (g.done) playState.textContent = `${prefix}跟影片一樣打完了`;
  else if (g.onTrack) playState.textContent = now ? '照影片中' : '--';
  else {
    const at = g.left?.t != null ? `（影片 ${clockText(g.left.t)}）` : '';
    playState.textContent = now ? `已離開影片${at}` : `上一局離開了影片${at}`;
  }
  playState.title = g.left?.reason ?? '';
}
$('play-start').addEventListener('click', () => startPlay(playSelect.value));

/**
 * 照劇本打時照影片播一段，播完回到牌局：開場是劇本開頭到開打（抓位、擲骰、配牌），
 * 結尾是最後一步（胡牌）到劇本結束（胡牌過場、結算、全開看牌）。速度跟著牌局。
 * @param {'opening'|'ending'} kind
 * @returns {import('../runtime/session.js').GuideScene}
 */
function guideScene(kind) {
  return (script, signal) => new Promise((resolve) => {
    if (replay) stopReplay({ resume: false });
    const model = new ReplayModel(script);
    const s = /** @type {any} */ (script);
    const last = scriptSteps(script).filter((step) => step.verb !== 'cancel').at(-1);
    const from = kind === 'opening' ? model.start : (last?.t ?? model.end);
    const to = kind === 'opening' ? Number(s.playAt ?? script.dealAt) : model.end;
    const opened = openReplay(model, { at: from, play: true, rate: session.status().speed });
    opened.scene = { done: resolve };
    const close = () => setTimeout(() => { if (replay === opened) stopReplay(); }, 0);
    opened.player.onChange((p) => { if (p.time >= to - 1e-3) close(); });
    signal.addEventListener('abort', () => { if (replay === opened) stopReplay({ resume: false }); }, { once: true });
  });
}
session.setGuideScenes({ opening: guideScene('opening'), ending: guideScene('ending') });
setInterval(renderPlayState, 250);

/** 影片特效在動時逐格重畫（放大圈、金字、聽牌圓章、倒數圓盤的箭頭）；重播時由重播自己畫 */
function fxTick() {
  if (!replay && session.fxMoving()) session.refresh();
  requestAnimationFrame(fxTick);
}
requestAnimationFrame(fxTick);

replaySelect.addEventListener('change', () => {
  if (replaySelect.value) void startReplay(replaySelect.value);
  else stopReplay({ resume: true });
});
replayPlay.addEventListener('click', () => replay?.player.toggle());
replayExit.addEventListener('click', () => stopReplay({ resume: true }));
replaySeek.addEventListener('input', () => {
  if (!replay) return;
  const { player } = replay;
  player.seek(player.start + (Number(replaySeek.value) / 1000) * (player.end - player.start));
});

// ------------------------------------------------------------ 影片比對

/** @type {VideoComparer|null} */
let comparer = null;

/** 比對前先確定在重播（預設影片第一局，停在原地） @param {string} [id] */
async function ensureReplay(id) {
  if (!replay || (id && replay.id !== id)) await startReplay(id ?? 'video-hand1', { play: false });
  replay?.player.pause();
}

function videoComparer() {
  comparer ??= new VideoComparer({
    frames: new VideoFrames({ doc: document }),
    render: (t) => {
      if (!replay) return null;
      replay.player.pause();
      replay.player.seek(t);
      return replay.view.captureImageData();
    },
  });
  return comparer;
}

/** @param {import('./video-compare.js').Sample} s */
const sampleText = (s) => ({ t: s.t, score: Math.round(s.score * 1000) / 1000, counted: s.counted, failures: s.failures.map(describe) });

// ------------------------------------------------------------ 給外部程式的 API

const api = {
  container,
  session,
  /** 目前狀態（可 JSON 序列化） */
  getState() {
    return { status: session.status(), frame: session.frame() };
  },
  /** 目前畫面每個元素的類型、內容與邏輯座標（1150×720 座標系） */
  getGroundTruth() {
    if (replay) return replay.view.groundTruth();
    const frame = session.frame();
    return frame ? groundTruth(buildScene(frame)) : null;
  },
  /** @param {'rendered'|'headless'} mode */
  setMode: (mode) => session.setMode(mode),
  /** @param {import('../core/contracts.js').Action} action */
  act: (action) => session.act(action),
  /**
   * 重開一將。scenario 可固定第一局的莊家、配牌與摸牌順序，例如
   * {dealer: 0, hands: ['123m 456m 789m 123p 456p 9s'], draws: '9s'}（莊家第一張就自摸）。
   * @param {{seed?: string, rounds?: number, scenario?: import('../core/taiwan/wall.js').WallScript}} [options]
   */
  newMatch: ({ seed, rounds, scenario } = {}) => {
    const matchSeed = seed ?? session.config.seed;
    seedInput.value = matchSeed;
    if (rounds) roundsSelect.value = String(rounds);
    return session.newMatch({
      seed: matchSeed,
      rules: rounds ? { rounds } : undefined,
      scenario: scenario ? { startingDealer: scenario.dealer ?? 0, wallOrders: [buildWall({ seed: matchSeed, ...scenario })] } : undefined,
    });
  },
  pause: () => session.pause(),
  resume: () => session.resume(),
  step: () => session.step(),
  /** @param {number} speed */
  setSpeed: (speed) => session.setSpeed(speed),
  /** @param {boolean} on */
  setAutoPlay: (on) => session.setAutoPlay(on),
  /** 目前畫面的 PNG（Blob） */
  captureFrame: () => (replay?.view ?? canvasView())?.captureFrame() ?? null,
  /**
   * 照劇本自己打（例如 sandbox.playScript('video-hand1')）：同一副牌，別家照影片打，你坐下方自己打。
   * @param {string} id
   */
  playScript: (id) => startPlay(id),
  /** 照劇本打的狀態：還照著影片嗎、在哪一步離開；沒有在照劇本打時為 null */
  guideState: () => session.guideState(),
  /** 可以重播的劇本 */
  scripts: () => Object.values(SCRIPTS).map((s) => ({ id: s.id, title: s.title, start: s.source?.start ?? s.dealAt, end: s.source?.end ?? null })),
  /**
   * 照影片時間重播劇本，例如 sandbox.replay('video-hand1', {at: 44, play: false})。
   * @param {string} [id] @param {{at?: number|null, play?: boolean, rate?: number}} [options]
   */
  replay: async (id = 'video-hand1', options = {}) => {
    await startReplay(id, options);
    return api.replayState();
  },
  /** 重播狀態（沒有在重播時為 null） */
  replayState: () => (replay
    ? { id: replay.id, time: replay.player.time, playing: replay.player.playing, rate: replay.player.rate, start: replay.player.start, end: replay.player.end }
    : null),
  /** @param {number} t 跳到影片第 t 秒 */
  replaySeek: (t) => {
    replay?.player.seek(t);
    return api.replayState();
  },
  replayPlay: () => {
    replay?.player.play();
    return api.replayState();
  },
  replayPause: () => {
    replay?.player.pause();
    return api.replayState();
  },
  /** @param {number} rate */
  replayRate: (rate) => {
    replay?.player.setRate(rate);
    return api.replayState();
  },
  /** 第 t 秒的畫面資料（不必先跳過去） @param {number} t */
  replayFrame: (t) => (replay ? replay.player.model.frameAt(t) : null),
  /**
   * 暫停、跳到第 t 秒，回傳那一格的 PNG（data URL）；比對工具逐格截圖用。
   * @param {number} t @param {{scale?: number}} [options]
   */
  replayCapture: (t, { scale = 1 } = {}) => {
    if (!replay) return null;
    replay.player.pause();
    replay.player.seek(t);
    return replay.view.captureDataURL({ scale });
  },
  /** @param {{resume?: boolean}} [options] */
  replayStop: (options) => stopReplay(options),
  /**
   * 跟參考影片逐元素比對（伺服器要用 --video 啟動）。重播可以早或晚 tolerance 秒（預設 0.1）。
   * 例如 await sandbox.compare.run({from: 20.5, to: 98, step: 0.5})
   */
  compare: {
    /** @param {number} t @param {{id?: string, tolerance?: number}} [options] */
    at: async (t, { id, tolerance } = {}) => {
      await ensureReplay(id);
      return sampleText(await videoComparer().at(t, { tolerance }));
    },
    /**
     * skip：不比的時段 [起, 迄]；不寫就跳過劇本裡牌桌整個被蓋住的時候（戰況面板，見 coveredSpans）
     * @param {{id?: string, from: number, to: number, step?: number, tolerance?: number, target?: number, skip?: Array<[number, number]>}} options
     */
    run: async ({ id, target, skip, ...options }) => {
      await ensureReplay(id);
      const c = videoComparer();
      await c.run({ ...options, skip: skip ?? (replay ? coveredSpans(scriptById(replay.id)) : []) });
      return summarize(c.last, { target, skipped: c.skipped });
    },
    /** 上一次 run 的第 t 秒（全部計分元素的細節） @param {number} t */
    sample: (t) => comparer?.last.find((s) => Math.abs(s.t - t) < 1e-6) ?? null,
    /** 第 t 秒的影片像素（data URL；除錯用） @param {number} t */
    videoFrame: async (t) => {
      const frames = /** @type {VideoFrames} */ (videoComparer().frames);
      await frames.imageAt(t);
      return frames.canvas.toDataURL('image/png');
    },
  },
  /** NDJSON 事件紀錄 */
  getLog: () => eventLog.toNdjson(),
  /** 聲音：狀態、重播的聲音時間表與最近放過的聲音、開關 */
  audio: {
    state: () => audio.state(),
    unlock: () => audio.unlock(),
    /** 重播整局的聲音時間表（影片秒數） */
    cues: () => (replay ? replay.sound.cues.map((c) => ({ ...c })) : null),
    /** 重播中最近放過的聲音（time = 放的那一刻的影片秒數，at = 時間表上的秒數） */
    fired: () => (replay ? replay.sound.fired.slice() : null),
    /** 引擎最近放過的聲音（performance.now 毫秒） */
    history: () => audio.history.slice(),
    /** @param {Partial<import('../audio/engine.js').SoundSettings>} patch */
    set: (patch) => {
      setSound(patch);
      return audio.state();
    },
  },
};
/** @type {any} */ (window).sandbox = api;

syncControls();
renderStatus();
void session.start().catch((error) => {
  console.error(error);
  renderStatus();
});
if (session.mode === 'rendered') session.refresh();
