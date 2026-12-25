// @ts-check
/**
 * 聲音時間表（audio/cues.js）與播放同步（audio/director.js）。
 *
 * 影片第一局的音軌量到的時間（docs/video-hand1.md 的「聲音」，量法：窄頻能量追蹤與頻譜圖逐格看）：
 *   - 你摸牌後的「叮」（668 Hz 純音）：26.82、35.50、58.96、68.58、79.12、96.96 秒響起
 *   - 提示列的鈴聲（4436 + 2358 Hz 同時響）：43.83、45.11、58.95、95.45、96.95 秒
 *   （起音用 1024／512 點的窄頻追蹤量，偵測偏差拿我們自己的混音校正過）
 *   - 每張捨牌（倒數消失那一刻）之後：0.435 秒牌落進牌河喀一聲、0.68 秒報牌開口（25 次出牌的平均包絡）
 *   - 自摸：98.05 秒一道刷聲、98.2 秒喊「自摸」、98.48 秒重擊；過場：100.45–104.6 秒一整片連續的歡呼噪音
 *   - 推倒整排（99.6）、全開看牌（105.3）沒有明顯的音效
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUDIO_TIMING, LIVE_MUSIC_LEAD, LiveCues, cuesBetween, eventCues, handMusicForm, panOf, replayCues, replayMusic, spokenTile } from '../../src/audio/cues.js';
import { LiveSound, ReplaySound } from '../../src/audio/director.js';
import { SAMPLE_RATE } from '../../src/audio/dsp.js';
import { TSUMO_HIT, renderSound } from '../../src/audio/sfx.js';
import { AudioEngine, MUSIC_LEVEL } from '../../src/audio/engine.js';
import { fullSecondsOf } from '../../src/audio/music.js';
import { scriptSteps, snapToFrame } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { kindFromLabel } from '../../src/core/tiles.js';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { buildFixture, defaultUi } from '../../src/view/fixtures.js';

const model = new ReplayModel(VIDEO_HAND1);
const cues = replayCues(model);
const plan = replayMusic(model);
/** @param {string} sound */
const timesOf = (sound) => cues.filter((c) => c.sound === sound).map((c) => Math.round(c.at * 1000) / 1000);
/** @param {string} voice */
const voiceTimes = (voice) => cues.filter((c) => c.voice === voice).map((c) => Math.round(c.at * 1000) / 1000);
const tileId = (/** @type {string} */ label) => kindFromLabel(label) * 4;
/** 劇本的秒數對齊到影片的格子（第 k 格 = k / 59.711 秒） @param {number} t */
const frame = (t) => snapToFrame(VIDEO_HAND1, t);
/** @param {number} t */
const r3 = (t) => Math.round(t * 1000) / 1000;

test('時間表依時間排序、都落在重播範圍內', () => {
  assert.ok(cues.length > 90);
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].at >= cues[i - 1].at);
  assert.ok(cues.every((c) => c.at >= model.start && c.at <= model.end));
  assert.ok(cues.every((c) => c.sound || c.voice));
});

test('開場：骰子落盤、四張風牌擺上再飛走、牌牆長出、四輪配牌、補花理牌（照開場動畫的時間）', () => {
  assert.deepEqual(timesOf('dice'), [15.65]);
  assert.deepEqual(timesOf('place').slice(0, 4), [16.55, 16.65, 16.95, 17.15]);
  assert.deepEqual(timesOf('swish'), [17.45, 17.65, 17.85, 18.05]);
  assert.deepEqual(timesOf('wall'), [18.08]);
  assert.deepEqual(timesOf('deal'), [19.05, 19.4, 19.7, 19.97]);
  // 補花理牌：花牌消失那一格（第 1210 格）
  assert.deepEqual(timesOf('sort'), [20.264]);
});

test('每張捨牌：放大圈飛回牌河落下時喀一聲（倒數消失後 0.435 秒，劇本寫了 out 的是 out 後 0.1 秒），再 0.1 秒報牌（語音合成再晚約 0.15 秒出聲，對上影片的 0.68 秒）', () => {
  const steps = scriptSteps(VIDEO_HAND1).filter((s) => s.verb.startsWith('discard'));
  const landing = (/** @type {typeof steps[number]} */ s) => (s.motion?.out !== undefined ? s.motion.out + 0.1 : s.t + 0.435);
  assert.deepEqual(timesOf('discard'), steps.map((s) => r3(landing(s))));
  assert.equal(steps.filter((s) => s.motion?.out !== undefined).length, 6);
  // 早起飛的那幾次都只早一兩格（影片 59.7 fps）
  for (const s of steps) {
    if (s.motion?.out === undefined) continue;
    const early = s.t + 0.335 - s.motion.out;
    assert.ok(early > 0.005 && early < 0.045, String(s.t));
  }
  assert.ok(Math.abs(AUDIO_TIMING.replayLanding - 0.435) < 1e-9);
  assert.equal(voiceTimes('發財')[0], r3(frame(22.469) + 0.535));
  assert.deepEqual(voiceTimes('紅中'), [r3(frame(29.169) + 0.535)]);
  assert.deepEqual(voiceTimes('白板'), [r3(frame(43.469) + 0.535)]);
  assert.equal(voiceTimes('四條')[0], r3(frame(45.851) + 0.535));
  assert.ok(Math.abs(AUDIO_TIMING.replayLanding + AUDIO_TIMING.voiceDelay + 0.15 - 0.68) < 0.05);
});

test('你摸牌後的「叮」六次都對上影片量到的時間（±0.05 秒），別家摸牌不出聲', () => {
  const measured = [26.82, 35.5, 58.96, 68.58, 79.12, 96.96];
  const dings = timesOf('ding');
  assert.equal(dings.length, 6, '你摸了 6 次牌');
  dings.forEach((d, i) => assert.ok(Math.abs(d - measured[i]) <= 0.05, `影片 ${measured[i]} 秒的叮，我們 ${d}`));
  assert.deepEqual(timesOf('draw'), [26.5, 35.17, 58.62, 68.27, 78.8, 96.62].map((t) => r3(frame(t))));
});

test('提示列的鈴聲：可以碰、吃、胡與要不要聽時響，補聽補槓的小提示列不響（影片 68.3、78.8 沒有），打完牌滑走的提示列不響', () => {
  const alerts = timesOf('alert');
  // 吃碰胡：提示列出現後 0.35 秒；你的回合（摸牌、碰完）：跟「叮」同時，0.32 秒
  assert.deepEqual(alerts, [frame(43.469) + 0.35, frame(44.78) + 0.32, frame(58.62) + 0.32, frame(95.119) + 0.35, frame(96.62) + 0.32].map(r3));
  const measured = [43.83, 45.11, 58.95, 95.45, 96.95];
  alerts.forEach((a, i) => assert.ok(Math.abs(a - measured[i]) <= 0.05, `影片 ${measured[i]} 秒的鈴聲，我們 ${a}`));
  assert.ok(!alerts.some((a) => (a > 68.2 && a < 69) || (a > 78.7 && a < 79.5)));
});

test('吃碰槓聽：金字出現時一擊，0.2 秒後喊出來', () => {
  assert.deepEqual(timesOf('kong'), [r3(frame(30.668))]);
  assert.deepEqual(voiceTimes('槓'), [r3(frame(30.668) + 0.2)]);
  assert.deepEqual(timesOf('callout'), [44.78, 61.69, 71.33].map((t) => r3(frame(t))));
  assert.deepEqual(voiceTimes('碰'), [44.78, 61.69].map((t) => r3(frame(t) + 0.2)));
  assert.deepEqual(voiceTimes('吃'), [r3(frame(71.33) + 0.2)]);
  // 聽的大字跟打牌同時出現：鈴聲、喊「聽」跟著大字，報牌等牌落進牌河、喊完「聽」
  assert.deepEqual(timesOf('ready'), [r3(frame(73.469))]);
  assert.deepEqual(voiceTimes('聽'), [r3(frame(73.469) + 0.2)]);
  assert.deepEqual(voiceTimes('五筒'), [r3(frame(73.469) + 0.885)], '聽牌那張在喊完「聽」之後才報');
  assert.deepEqual(voiceTimes('補花'), [r3(frame(91.39) + 0.2)], '一次補兩張花只喊一聲');
});

test('自摸之後：按下、大字刷聲與定格重擊＋喊「自摸」、過場鞭炮與掌聲、結算錢幣（推牌與全開看牌影片沒有音效）', () => {
  const win = frame(97.72);
  assert.ok(Math.abs(win - 97.72) < 0.009);
  assert.deepEqual(timesOf('tap'), [r3(win)]);
  assert.deepEqual(timesOf('tsumo'), [r3(win + 0.28)]);
  assert.ok(Math.abs(timesOf('tsumo')[0] + TSUMO_HIT - 98.48) <= 0.05, '影片 98.48 秒重擊');
  assert.ok(Math.abs(voiceTimes('自摸')[0] + 0.15 - 98.2) <= 0.05, '影片 98.2 秒開口');
  // 橫幅第 5982 格（0.28 + 1.587 + 0.586 秒）後 0.276 秒歡呼；結算面板第 6134 格（再 2.546 秒）後 0.33 秒錢幣聲
  assert.deepEqual(timesOf('fanfare'), [r3(win + 2.729)]);
  assert.ok(Math.abs(timesOf('fanfare')[0] - 100.45) <= 0.01, '影片 100.45 起歡呼');
  assert.ok(Math.abs(timesOf('fanfare')[0] + renderSound('fanfare').length / SAMPLE_RATE - 104.6) <= 0.15, '影片的歡呼到 104.6 秒');
  assert.deepEqual(timesOf('coins'), [r3(win + 5.329)]);
  assert.deepEqual(cues.filter((c) => c.at > 99 && c.at < 100.4), [], '推倒整排（99.6）沒有音效');
  assert.deepEqual(cues.filter((c) => c.at > 104), [], '全開看牌（105.3）沒有音效');
});

test('貼圖跳出來時「啵」一聲，聲像在傳貼圖的上家（左邊）', () => {
  const stickers = cues.filter((c) => c.sound === 'sticker');
  assert.deepEqual(stickers.map((c) => c.at), VIDEO_HAND1.stickers.map((s) => s[0]));
  assert.ok(stickers.every((c) => c.pan === -0.5));
});

test('報牌的說法與聲像', () => {
  assert.equal(spokenTile(tileId('5m')), '五萬');
  assert.equal(spokenTile(tileId('1s')), '一條');
  assert.equal(spokenTile(tileId('E')), '東風');
  assert.equal(spokenTile(tileId('C')), '紅中');
  assert.equal(spokenTile(tileId('F')), '發財');
  assert.equal(spokenTile(tileId('P')), '白板');
  assert.deepEqual([0, 1, 2, 3].map((s) => panOf(s, 0)), [0, 0.5, 0.08, -0.5]);
  assert.equal(panOf(1, 1), 0);
  assert.equal(panOf(0, -1), 0);
});

test('一般牌局的事件：喀聲等飛牌落桌，你摸牌才叮，開局不逐張喊補花，放槍喊「胡」', () => {
  const discard = eventCues([{ seq: 1, type: 'discard', seat: 2, tile: tileId('3p'), data: { ready: false } }], { viewer: 0, landing: 0.15 });
  assert.deepEqual(discard.map((c) => [c.at, c.sound ?? c.voice]), [[0.15, 'discard'], [0.25, '三筒']]);
  assert.deepEqual(eventCues([{ seq: 1, type: 'draw', seat: 1, tile: 4 }], { viewer: 0 }), []);
  assert.deepEqual(eventCues([{ seq: 1, type: 'draw', seat: 0, tile: 4 }], { viewer: 0 }).map((c) => c.sound), ['draw', 'ding']);
  const opening = eventCues([
    { seq: 1, type: 'handStart' }, { seq: 2, type: 'flower', seat: 0, tile: 136 }, { seq: 3, type: 'draw', seat: 0, tile: 8, data: { fromBack: true, opening: true } },
  ], { viewer: 0 });
  assert.deepEqual(opening.map((c) => c.sound ?? c.voice), ['deal', 'deal', 'sort']);
  const ron = eventCues([{ seq: 1, type: 'win', seat: 3, tile: 8, data: { winType: 'ron' } }], { viewer: 0 });
  assert.deepEqual(ron.map((c) => c.sound ?? c.voice), ['tsumo', '胡']);
  assert.deepEqual(eventCues([{ seq: 1, type: 'win', seat: 3, data: { winType: 'tsumo' } }], { viewer: 0, win: false }), []);
});

test('一般牌局的介面變化：提示列出現響一次（游標移動不重複響）、碰完換成聽的提示列再響、結算面板出現有錢幣聲', () => {
  const live = new LiveCues();
  const claim = buildFixture('claim');
  const idle = { ...claim, ui: defaultUi() };
  assert.deepEqual(live.next(idle, []), []);
  assert.deepEqual(live.next(claim, []).map((c) => c.sound), ['alert']);
  assert.deepEqual(live.next({ ...claim, ui: { ...claim.ui, hoverTile: 3 } }, []), [], '同一個提示列不再響');
  const readyPrompt = { ...buildFixture('turn'), ui: defaultUi({ promptMode: 'main', buttons: { ready: true, cancel: true } }) };
  const afterPong = live.next(readyPrompt, [{ seq: 9, type: 'pong', seat: 0, tile: 8 }]);
  assert.ok(afterPong.some((c) => c.sound === 'alert'), '碰完之後換成要不要聽的提示列');
  const settle = buildFixture('settlement');
  assert.ok(live.next(settle, []).some((c) => c.sound === 'coins'));
  assert.ok(!live.next(settle, []).some((c) => c.sound === 'coins'), '同一個面板只響一次');
});

test('cuesBetween 取 from < at ≤ to', () => {
  const list = [{ at: 1 }, { at: 2 }, { at: 2 }, { at: 3 }];
  assert.deepEqual(cuesBetween(list, 1, 2).map((c) => c.at), [2, 2]);
  assert.deepEqual(cuesBetween(list, 0, 0.5), []);
  assert.deepEqual(cuesBetween(list, 2, 10).map((c) => c.at), [3]);
});

test('配樂段落照影片：最後一輪配牌後 0.2 秒從頭開始完整編制（影片 20.17），114 拍後退成輕柔段（影片 74.45）', () => {
  assert.equal(AUDIO_TIMING.musicAfterDeal, 0.2);
  assert.ok(Math.abs(plan.start - 20.174) <= 0.03, `配樂從 ${plan.start} 秒開始`);
  assert.equal(plan.fullFrom, 0);
  assert.equal(plan.fullTo, fullSecondsOf());
  assert.ok(Math.abs(plan.start + plan.fullTo - 74.45) <= 0.05, `${plan.start + plan.fullTo} 秒退成輕柔段`);
  assert.ok(plan.start > model.start, '開場動畫時播循環尾段（輕柔），配完牌才接到第 0 秒');
  assert.deepEqual(handMusicForm(), { fullFrom: 0, fullTo: fullSecondsOf() });
  assert.ok(Math.abs(LIVE_MUSIC_LEAD - 0.42) < 1e-9, '一般牌局：第二下配牌（0.22）後 0.2 秒');
  assert.ok(MUSIC_LEVEL > 0.5 && MUSIC_LEVEL < 1.5);
});

/** 假的輸出端：記下每個呼叫 */
function fakeOutput() {
  /** @type {Array<[string, ...unknown[]]>} */
  const calls = [];
  return {
    calls,
    play: (/** @type {string} */ name, /** @type {unknown} */ o) => calls.push(['play', name, o]),
    speak: (/** @type {string} */ text, /** @type {unknown} */ o) => calls.push(['speak', text, o]),
    startMusic: (/** @type {number} */ offset, /** @type {unknown} */ form) => calls.push(['startMusic', offset, form]),
    stopMusic: () => calls.push(['stopMusic']),
    silence: () => calls.push(['silence']),
  };
}

test('重播同步：照影片秒數放聲音（每個只放一次），配樂位置跟著影片秒數；跳時間不補放、暫停就停', () => {
  const out = fakeOutput();
  const sound = new ReplaySound({ output: out, cues, music: plan });
  const form = { fullFrom: 0, fullTo: plan.fullTo };
  sound.update({ time: 22.0, playing: true, rate: 1 });
  assert.deepEqual(out.calls, [['startMusic', 22.0 - plan.start, form]]);
  for (let t = 22.0; t <= 23.2; t += 1 / 30) sound.update({ time: t, playing: true, rate: 1 });
  const played = out.calls.filter((c) => c[0] === 'play' || c[0] === 'speak').map((c) => c[1]);
  assert.deepEqual(played, ['discard', '發財']);
  // 提前排好、帶上精確延遲：排的那一刻 + 延遲 = 時間表上的秒數
  for (const f of sound.fired) {
    assert.ok(Math.abs(f.time + f.delay - f.at) < 1e-9, `${f.sound ?? f.voice} 準時`);
    assert.ok(f.delay > 0 && f.delay <= 0.1);
  }

  out.calls.length = 0;
  sound.update({ time: 60.0, playing: true, rate: 1 });
  assert.deepEqual(out.calls, [['silence'], ['startMusic', 60.0 - plan.start, form]], '往後跳：不補放 23–60 秒的聲音，配樂換到新位置（段落照位置）');

  out.calls.length = 0;
  sound.update({ time: 60.4, playing: false, rate: 1 });
  assert.deepEqual(out.calls, [['silence'], ['stopMusic']]);

  out.calls.length = 0;
  sound.update({ time: 60.4, playing: true, rate: 2 });
  sound.update({ time: 60.55, playing: true, rate: 2 });
  const fast = out.calls.filter((c) => c[0] === 'play');
  assert.deepEqual(fast.map((c) => c[1]), ['discard'], '2 倍速照樣放音效（60.49 南風落進牌河）');
  assert.ok(Math.abs(/** @type {any} */ (fast[0][2]).delay - (frame(60.06) + 0.435 - 60.4) / 2) < 1e-9, '延遲照倍速換算成牆鐘秒數');
  assert.ok(!out.calls.some((c) => c[0] === 'startMusic'), '2 倍速不放配樂');
  sound.update({ time: 60.6, playing: true, rate: 1 });
  assert.deepEqual(out.calls.at(-1), ['startMusic', 60.6 - plan.start, form], '回到 1 倍速配樂接上');
  sound.dispose();
  assert.deepEqual(out.calls.slice(-2), [['stopMusic'], ['silence']]);
});

test('一般牌局的聲音：配樂每局配完牌後從頭開始（中途加入先放輕柔段）、無畫面時停掉，倍速超過 2 倍不念語音', () => {
  const out = fakeOutput();
  let speed = 1;
  const live = new LiveSound({ output: out, speed: () => speed });
  const frame = buildFixture('longRivers');
  const discard = [{ seq: 1, type: 'discard', seat: 1, tile: tileId('9p'), data: {} }];
  live.present(frame, discard);
  live.present(frame, []);
  const starts = () => out.calls.filter((c) => c[0] === 'startMusic').map((c) => c.slice(1));
  assert.deepEqual(starts(), [[0, { fullFrom: Infinity }]], '一局中間開始：只放旋律層');
  assert.ok(out.calls.some((c) => c[0] === 'speak' && c[1] === '九筒'));
  live.present(frame, [{ seq: 2, type: 'handStart' }]);
  live.present(frame, []);
  assert.deepEqual(starts().at(-1), [-LIVE_MUSIC_LEAD, handMusicForm()], '新的一局：從循環尾段起播，配完牌接到第 0 秒、完整編制');
  assert.equal(starts().length, 2);
  out.calls.length = 0;
  speed = 4;
  live.present(frame, discard);
  assert.ok(out.calls.some((c) => c[0] === 'play' && c[1] === 'discard'));
  assert.ok(!out.calls.some((c) => c[0] === 'speak'));
  out.calls.length = 0;
  live.present({ ...frame, ui: { ...frame.ui, mode: 'headless' } }, []);
  assert.deepEqual(out.calls, [['stopMusic'], ['silence']]);
  live.suspend();
  out.calls.length = 0;
  live.present(frame, discard);
  assert.deepEqual(out.calls, [], '重播中一般牌局不出聲');
});

/** 假的 WebAudio：記下每個音量參數的排程與每個聲源的起播 */
function fakeAudioWindow() {
  /** @type {Array<unknown[]>} */
  const log = [];
  let ids = 0;
  const param = (/** @type {string} */ id) => ({
    value: 1,
    setValueAtTime: (/** @type {number} */ v, /** @type {number} */ t) => log.push([id, 'set', v, t]),
    linearRampToValueAtTime: (/** @type {number} */ v, /** @type {number} */ t) => log.push([id, 'ramp', v, t]),
    setTargetAtTime: (/** @type {number} */ v, /** @type {number} */ t, /** @type {number} */ tau) => log.push([id, 'target', v, t, tau]),
    cancelScheduledValues: () => {},
  });
  class FakeContext {
    currentTime = 10;
    state = 'running';
    sampleRate = 48000;
    destination = {};
    createGain() {
      const id = `gain${ids++}`;
      return { id, gain: param(id), connect: () => {} };
    }
    createBufferSource() {
      /** @type {any} */
      const src = { buffer: null, loop: false, connect: () => {}, stop: () => {} };
      src.start = (/** @type {number} */ t, /** @type {number} */ offset) => log.push(['start', src.buffer.name, t, offset, src.loop]);
      return src;
    }
  }
  return { log, win: { AudioContext: FakeContext, setTimeout: () => 0, clearTimeout: () => {} } };
}

test('引擎的配樂段落：兩層同時從同一個位置起播，節奏層照配樂位置排好開關（負的位置先播循環尾段）', () => {
  const { log, win } = fakeAudioWindow();
  const engine = new AudioEngine({ win });
  assert.equal(engine.unlock(), true);
  engine.musicBuffers = { melody: { name: 'melody', duration: 30 }, rhythm: { name: 'rhythm', duration: 30 } };
  const rhythmLog = () => log.filter((e) => e[0] === engine.music?.rhythmGain.id).map((e) => e.slice(1));
  const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 1e-9;

  log.length = 0;
  engine.startMusic(-0.42, { fullFrom: 0, fullTo: 54.29 });
  const starts = log.filter((e) => e[0] === 'start');
  assert.deepEqual(starts.map((e) => [e[1], e[2], e[4]]), [['melody', 10, true], ['rhythm', 10, true]]);
  assert.ok(starts.every((e) => near(/** @type {number} */ (e[3]), 29.58)), '兩層從循環尾段的同一個位置起播');
  const r = rhythmLog();
  assert.deepEqual(r[0], ['set', 0, 10], '配完牌之前只有旋律層');
  assert.equal(r[1][0], 'target');
  assert.equal(r[1][1], 1);
  assert.ok(near(/** @type {number} */ (r[1][2]), 10.42), '0.42 秒後節奏層進來');
  assert.equal(r[2][1], 0);
  assert.ok(near(/** @type {number} */ (r[2][2]), 10 + 0.42 + 54.29), '114 拍後退掉');

  log.length = 0;
  engine.startMusic(60, { fullFrom: 0, fullTo: 54.29 });
  assert.deepEqual(rhythmLog(), [['set', 0, 10]], '跳到輕柔段：只有旋律層，不再排開關');
  log.length = 0;
  engine.startMusic(10, { fullFrom: 0, fullTo: 54.29 });
  const mid = rhythmLog();
  assert.deepEqual(mid[0], ['set', 1, 10]);
  assert.ok(near(/** @type {number} */ (mid[1][2]), 10 + 44.29));
  log.length = 0;
  engine.startMusic(3);
  assert.deepEqual(rhythmLog(), [['set', 1, 10]], '沒給段落：一直是完整編制');
  engine.stopMusic();
  assert.equal(engine.music, null);
});

test('沒有 WebAudio 的環境（Node）：引擎安靜地什麼都不做', () => {
  const engine = new AudioEngine({ win: {} });
  assert.equal(engine.available, false);
  assert.equal(engine.unlock(), false);
  engine.play('discard');
  engine.speak('碰');
  engine.startMusic(3);
  engine.stopMusic();
  engine.silence();
  assert.deepEqual(engine.state(), {
    available: false, unlocked: false, context: null, sampleRate: null, musicReady: false, musicPlaying: false, musicFull: null, soundsReady: 0, voice: null,
    settings: { music: true, sfx: true, voice: true, volume: 0.7 },
  });
});
