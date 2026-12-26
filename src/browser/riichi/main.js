// @ts-check
/** 日麻沙盒的瀏覽器入口：接上牌局流程、畫布、滑鼠、聲音和設定。主控台可以用 window.riichi */
import { BOT_STYLE_NAMES, createBot } from '../../ai/riichi/bots.js';
import { AudioEngine } from '../../audio/engine.js';
import { kindOf } from '../../core/tiles.js';
import { DEFAULT_OPTIONS, RiichiTable } from '../../runtime/riichi/table.js';
import { adviceView } from '../../view/riichi/advice.js';
import { HEIGHT, WIDTH, buildScene, hitAt } from '../../view/riichi/scene.js';
import { RiichiPainter } from '../../view/riichi/painter.js';

const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const STORE = 'riichi-sandbox';
/** 記得上次的設定；讀不到（無痕、file://）就用預設 */
function load() { try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {}; } catch { return {}; } }
const saved = load(), params = new URLSearchParams(location.search);
const settings = { speed: 1, timer: true, rounds: 2, sound: true, opponent: 'standard', advice: false, ...saved };
if (!(settings.opponent in BOT_STYLE_NAMES)) settings.opponent = 'standard';
function save() { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* 存不了就算了 */ } }

const audio = new AudioEngine({ settings: { music: false, sfx: settings.sound, voice: settings.sound } });
const painter = new RiichiPainter($('table'));
const PAN = [0, 0.6, 0, -0.6], SAY = /** @type {Record<string,string>} */ ({ chow: '吃', pong: '碰', kong: '槓', concealedKong: '槓', addedKong: '槓' });
let dirty = true;

/** 牌局事件 → 聲音 @param {any[]} events */
function sounds(events) {
  for (const e of events) {
    const pan = PAN[e.seat] ?? 0, play = (/** @type {string} */ n, o = {}) => audio.play(n, { pan, ...o });
    if (e.type === 'handStart') play('deal');
    else if (e.type === 'draw' && e.seat === 0) play('draw');
    else if (e.type === 'ready') { play('ready'); audio.speak('立直', { seat: e.seat }); }
    else if (e.type === 'discard') play('discard');
    else if (SAY[e.type]) { play('callout'); audio.speak(SAY[e.type], { seat: e.seat }); }
    else if (e.type === 'win') { play(e.data.winType === 'tsumo' ? 'tsumo' : 'fanfare'); audio.speak(e.data.winType === 'tsumo' ? '自摸' : '和', { seat: e.seat }); }
    else if (e.type === 'exhaustiveDraw') play('drawGame');
  }
}

/** 第 0 個替你打、給你建議，一律用標準；另外三家照選的打法 */
function lineup() { return ['standard', settings.opponent, settings.opponent, settings.opponent].map((kind) => createBot(kind)); }

const table = new RiichiTable({
  bots: lineup(), options: { ...DEFAULT_OPTIONS, speed: settings.speed, timer: settings.timer, advice: settings.advice },
  onChange: () => { dirty = true; }, onEvents: sounds, onError: (e) => { $('error').textContent = `程式出錯：${e?.message ?? e}`; $('error').hidden = false; console.error(e); },
});

// ---------------------------------------------------------------- 畫面
/** 滑鼠在哪（邏輯座標） @type {{x:number, y:number}|null} */
let mouse = null;
/** @type {ReturnType<typeof buildScene>|null} */
let scene = null;

function resize() {
  const box = $('stage').getBoundingClientRect(), width = Math.max(320, Math.min(box.width, (box.height * WIDTH) / HEIGHT));
  painter.resize(width, globalThis.devicePixelRatio || 1);
  dirty = true;
}

/** 指著哪一張、打掉它聽什麼；沒指著就看現在聽什麼 @param {any} f */
function pointed(f) {
  const act = mouse && scene ? hitAt(scene.hits, mouse.x, mouse.y) : null, tile = act?.type === 'tile' ? act.tile : null, mine = f?.obs.seats[0];
  const turn = f?.ask?.req.kind === 'turn';
  const waits = !f || f.over ? null : tile !== null && turn && act.ok ? table.waitsAfter(tile) : mine.drawn === null ? table.waitsAfter(null) : mine.ready.declared ? table.waitsAfter(mine.drawn) : null;
  return { hover: tile, hoverKind: tile === null ? null : kindOf(tile), waits, act };
}

/** 正在顯示的建議 @type {any} */
let shown = null;
/** 右邊那一欄：輪到你時更新；打完之後留著變暗，方便回頭看 @param {any} a */
function showAdvice(a) {
  $('advice').classList.toggle('past', !a);
  $('advice-head').textContent = a || !shown ? '打牌建議' : '打牌建議（上一手）';
  if (!a || a === shown) return;
  shown = a;
  const v = adviceView(a), cell = (/** @type {string} */ tag, /** @type {string} */ text, name = '') => { const e = document.createElement(tag); e.textContent = text; e.className = name; return e; };
  $('advice-title').textContent = v.title;
  $('advice-note').textContent = v.note;
  $('advice-cols').replaceChildren(...(v.rows.length ? v.head : []).map((t) => cell('th', t)));
  $('advice-rows').replaceChildren(...v.rows.map((r) => {
    const tr = document.createElement('tr');
    tr.className = r.best ? 'best' : '';
    tr.title = r.detail;
    tr.append(cell('td', r.name, r.suit), cell('td', r.score), cell('td', r.rate, r.risky ? 'risky' : ''), cell('td', r.shape || r.detail));
    return tr;
  }));
}

/** 打開或關掉建議欄：牌桌的大小會跟著變 */
function layoutAdvice() {
  $('advice').hidden = !settings.advice;
  document.body.classList.toggle('advised', settings.advice);
  if (!settings.advice) shown = null;
  else if (!shown) { $('advice-title').textContent = '輪到你時顯示'; $('advice-note').textContent = ''; $('advice-cols').replaceChildren(); $('advice-rows').replaceChildren(); }
  resize();
}

function paint() {
  const f = table.frame();
  // 有東西在動才重畫：輪到誰的燈、箭頭、喊字、飛牌一直在動，所以牌局中每次都畫
  if (f && (dirty || !f.screen)) {
    const ui = pointed(f);
    scene = buildScene(f, ui);
    painter.draw(scene);
    showAdvice(f.advice);
    painter.canvas.style.cursor = ui.act && (ui.act.type !== 'tile' || ui.act.ok) ? 'pointer' : 'default';
    dirty = false;
  }
  requestAnimationFrame(paint);
}

// ---------------------------------------------------------------- 滑鼠、鍵盤
/** @param {PointerEvent} e */
function spot(e) { const r = painter.canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) * WIDTH) / r.width, y: ((e.clientY - r.top) * HEIGHT) / r.height }; }

/** @param {any} act */
function perform(act) {
  if (!act) return false;
  if (act.type === 'tile') return table.discard(act.tile);
  if (act.type === 'press') return table.press(act.id);
  if (act.type === 'choose') return table.choose(act.n);
  if (act.type === 'next') return table.next();
  if (act.type === 'toggle') { table.set({ [act.key]: !(/** @type {any} */ (table.options)[act.key]) }); return true; }
  return false;
}

painter.canvas.addEventListener('pointermove', (e) => { mouse = spot(e); dirty = true; });
painter.canvas.addEventListener('pointerleave', () => { mouse = null; dirty = true; });
painter.canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  audio.unlock();
  mouse = spot(e);
  // 用現在的畫面判斷：按鈕可能剛出現或剛消失
  const f = table.frame();
  if (f) perform(hitAt(buildScene(f, {}).hits, mouse.x, mouse.y));
  if (e.pointerType !== 'mouse') mouse = null;
  dirty = true;
});
addEventListener('resize', resize);
addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !/INPUT|SELECT|BUTTON/.test(/** @type {any} */ (e.target).tagName) && table.next()) e.preventDefault(); });

// ---------------------------------------------------------------- 設定
function sync() {
  $('speed').value = String(settings.speed); $('timer').checked = settings.timer; $('sound').checked = settings.sound; $('rounds').value = String(settings.rounds);
  $('opponent').value = settings.opponent; $('advise').checked = settings.advice;
  $('peek').checked = table.options.peek; $('auto').checked = table.options.autoPlay;
}
$('gear').addEventListener('click', () => { audio.unlock(); $('panel').hidden = !$('panel').hidden; sync(); });
$('speed').addEventListener('change', () => { settings.speed = Number($('speed').value); table.set({ speed: settings.speed }); save(); });
$('timer').addEventListener('change', () => { settings.timer = $('timer').checked; table.set({ timer: settings.timer }); save(); });
$('sound').addEventListener('change', () => { settings.sound = $('sound').checked; audio.setSettings({ sfx: settings.sound, voice: settings.sound }); save(); });
for (const [value, label] of Object.entries(BOT_STYLE_NAMES)) $('opponent').add(new Option(label, value));
$('opponent').addEventListener('change', () => { settings.opponent = $('opponent').value; table.bots = lineup(); save(); });
$('advise').addEventListener('change', () => { settings.advice = $('advise').checked; table.set({ advice: settings.advice }); layoutAdvice(); save(); });
$('peek').addEventListener('change', () => table.set({ peek: $('peek').checked }));
$('auto').addEventListener('change', () => table.set({ autoPlay: $('auto').checked }));
$('rounds').addEventListener('change', () => { settings.rounds = Number($('rounds').value); save(); });
$('restart').addEventListener('click', () => { start({ seed: $('seed').value.trim() || undefined }); $('panel').hidden = true; });

/** 開一場 @param {{seed?:string, rounds?:number, wallOrders?:number[][], startingDealer?:number, scores?:number[]}} [o] */
function start({ seed = `${Date.now().toString(36)}`, rounds = settings.rounds, ...rest } = {}) {
  $('error').hidden = true;
  $('seed').placeholder = `這一場：${seed}`;
  void table.play({ seed, rules: { rounds }, ...rest });
}

/** 給主控台、自動測試用 */
/** @type {any} */ (globalThis).riichi = { table, start, settings, scene: () => scene, state: () => table.frame(), act: perform };
layoutAdvice();
sync();
if (params.has('auto')) table.set({ autoPlay: true });
start({ seed: params.get('seed') ?? undefined, ...(params.has('rounds') ? { rounds: Number(params.get('rounds')) } : {}) });
requestAnimationFrame(paint);
