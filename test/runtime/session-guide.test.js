// @ts-check
/**
 * 照劇本「自己打」接在 Session 上：別家照影片打，你代打或逾時就照影片那一步；你打得不一樣就離開影片，
 * 之後三家改由電腦判斷。照影片打的只有這一將的第一局，打完收起來，你的出牌限時換回來。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeuristicBot } from '../../src/ai/taiwan/bots.js';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, ScriptGuide, scriptMatchOptions } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { kindOf } from '../../src/core/tiles.js';
import { InvariantAuditor } from '../../src/runtime/auditor.js';
import { MemoryEventLog } from '../../src/runtime/event-log.js';
import { HumanController, HumanSeatAgent } from '../../src/runtime/human.js';
import { ImmediateScheduler } from '../../src/runtime/scheduler.js';
import { Session } from '../../src/runtime/session.js';
import { FakeClock, waitFor } from './fake-clock.js';

/** 記下最後一格畫面、別家倒數圓盤出現過的秒數的假畫面 */
class RecordingView {
  constructor() {
    /** @type {any} */
    this.last = null;
    this.frames = 0;
    /** @type {Set<string>} 別家倒數圓盤（座位:秒數） */
    this.botTimers = new Set();
  }
  /** @param {any} frame */
  present(frame) {
    this.frames++;
    this.last = frame;
    const t = frame.ui.turnTimer;
    if (t && t.seat !== 0) this.botTimers.add(`${t.seat}:${t.seconds}`);
  }
}

/** 結果裡跟劇本比的欄位（牌局紀錄 history 與 observe().result 的形狀不同） @param {any} r */
const outcome = (r) => ({ type: r.type, winner: r.winner, loser: r.loser, winType: r.winType, tai: r.tai, deltas: r.deltas, netDeltas: r.netDeltas });

/** 劇本直接跑完的結果（重播的走法） */
function scriptedResult() {
  const match = new Match({ rules: createRules(VIDEO_HAND1.rules), seed: VIDEO_HAND1.id, ...scriptMatchOptions(VIDEO_HAND1) });
  const hand = match.startHand();
  const cursor = new ScriptCursor(VIDEO_HAND1);
  while (hand.phase !== 'end') {
    for (const r of cursor.resolve(hand.pending(), (seat) => hand.players[seat].drawn)) hand.submit(r.seat, r.action);
  }
  return outcome(match.observe(0).result);
}

/** @param {{mode: 'rendered'|'headless', clock: FakeClock}} options */
function build({ mode, clock }) {
  const views = { rendered: new RecordingView(), headless: new RecordingView() };
  const bots = [0, 1, 2, 3].map((seat) => new HeuristicBot({ name: `bot${seat}`, seed: `bot-${seat}` }));
  /** @type {Session|null} */
  let session = null;
  const human = new HumanController({ seat: 0, clock, turnSeconds: 15, claimSeconds: 8, autoDiscardMs: 600 });
  const humanAgent = new HumanSeatAgent({ controller: human, fallback: bots[0], isManual: () => /** @type {Session} */ (session).isManual() });
  const agents = [humanAgent, bots[1], bots[2], bots[3]];
  session = new Session({
    createMatch: ({ seed, rules, ...scenario }) => new Match({ rules: createRules(rules), seed, ...scenario }),
    agents,
    modeProvider: (m) => ({ view: views[/** @type {'rendered'|'headless'} */ (m)], scheduler: new ImmediateScheduler() }),
    eventLog: new MemoryEventLog(),
    clock,
    config: {
      mode, seed: 'guide-test', humanSeat: 0, viewer: 0, matchLimit: 1,
      settlementSeconds: 0, matchEndSeconds: 0, autoPlay: false, speed: 1, rules: { rounds: 1 },
    },
    human,
    humanAgent,
    auditor: new InvariantAuditor(),
  });
  return { session, human, views };
}

/** @param {Session} session */
const startPlay = (session) => session.newMatch({
  seed: VIDEO_HAND1.id, rules: { ...VIDEO_HAND1.rules }, scenario: scriptMatchOptions(VIDEO_HAND1), guide: new ScriptGuide(VIDEO_HAND1),
});

test('無畫面（你也交給電腦）：第一局四家都照影片打，結果跟重播一樣；打完收起劇本、限時換回來', async () => {
  const clock = new FakeClock();
  const { session, human } = build({ mode: 'headless', clock });
  /** @type {Array<ReturnType<Session['guideState']>>} */
  const states = [];
  session.onChange((type) => { if (type === 'guide') states.push(session.guideState()); });
  await startPlay(session);
  const match = /** @type {Match} */ (session.match);
  assert.ok(match.history.length >= 2, '一將打了好幾局');
  assert.deepEqual(outcome(match.history[0]), scriptedResult(), '第一局跟重播一樣');
  const before = states.find((s) => s && s.onTrack);
  assert.ok(before, '開打時在照影片');
  const last = states.filter(Boolean).at(-1);
  assert.ok(last?.onTrack && last.done, '第一局照影片打完');
  assert.equal(session.guideState(), null, '第二局起照常');
  assert.equal(human.turnSeconds, 15, '出牌限時換回來');
  assert.equal(human.claimSeconds, 8);
});

test('你自己打但一直不動：照影片的限時（5 秒）一到就照影片那一步，整局跟影片一樣', async () => {
  const clock = new FakeClock();
  const { session, human, views } = build({ mode: 'rendered', clock });
  const running = startPlay(session);
  let sawVideoLook = false;
  for (let guard = 0; (session.match?.history.length ?? 0) < 1; guard++) {
    assert.ok(guard < 400, '跑不完');
    await waitFor(() => human.waiting || (session.match?.history.length ?? 0) >= 1);
    // 第一局打完、牌局已經接著打第二局：不算
    if ((session.match?.history.length ?? 0) >= 1) break;
    const ui = views.rendered.last?.ui;
    if (ui?.video?.room === VIDEO_HAND1.room) sawVideoLook = true;
    if (human.waiting) {
      assert.equal(human.turnSeconds, Number(VIDEO_HAND1.turnSeconds ?? 5), '限時照影片');
      clock.advance(1000);
    }
  }
  const match = /** @type {Match} */ (session.match);
  assert.deepEqual(outcome(match.history[0]), scriptedResult(), '逾時都照影片那一步，結果跟影片一樣');
  assert.ok(sawVideoLook, '畫面照影片顯示場次與四家資料');
  for (const seat of [1, 2, 3]) assert.ok(views.rendered.botTimers.has(`${seat}:5`), `座位${seat} 想牌時有倒數圓盤`);
  await session.stop();
  await running;
});

test('你第一次打牌就打不一樣：離開影片、跳出提示，別家改由電腦判斷，牌局照樣打完', async () => {
  const clock = new FakeClock();
  const { session, human } = build({ mode: 'rendered', clock });
  const running = startPlay(session);
  /** @type {string[]} */
  const toasts = [];
  human.onToast((text) => toasts.push(text));
  // 等到輪到你出牌（不是吃碰）
  for (let guard = 0; ; guard++) {
    assert.ok(guard < 400, '一直沒輪到你出牌');
    await waitFor(() => human.waiting);
    if (human.active?.req.kind === 'turn') break;
    clock.advance(1000);
  }
  const active = /** @type {NonNullable<typeof human.active>} */ (human.active);
  const planned = /** @type {any} */ (active.hint);
  assert.equal(planned?.type, 'discard', '劇本這一步是打牌');
  const other = active.req.options.find((o) => o.type === 'discard' && !o.ready && kindOf(/** @type {any} */ (o).tile) !== kindOf(planned.tile));
  assert.ok(other, '手上有別種牌可以打');
  human.finish(other);
  await waitFor(() => session.guideState()?.onTrack === false);
  const state = session.guideState();
  assert.equal(state?.left?.seat, 0);
  assert.match(String(state?.left?.reason), /劇本是 打/);
  assert.ok(session.ui().toast?.includes('跟影片打的不一樣'), '跳出提示');
  // 之後你也一直不動：逾時照一般的規則（打剛摸的牌、放棄吃碰），直到這一局打完
  for (let guard = 0; (session.match?.history.length ?? 0) < 1; guard++) {
    assert.ok(guard < 600, '離開影片之後打不完');
    await waitFor(() => human.waiting || (session.match?.history.length ?? 0) >= 1);
    if ((session.match?.history.length ?? 0) >= 1) break;
    clock.advance(1000);
  }
  assert.ok(toasts.some((t) => t.startsWith('逾時，自動')), '離開影片之後逾時照一般規則');
  assert.ok(!toasts.includes('逾時，照影片那一步'), '離開影片之後不再照影片');
  await session.stop();
  await running;
});
