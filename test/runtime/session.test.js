import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeuristicBot } from '../../src/ai/taiwan/bots.js';
import { Match } from '../../src/core/taiwan/match.js';
import { buildWall } from '../../src/core/taiwan/wall.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { InvariantAuditor } from '../../src/runtime/auditor.js';
import { MemoryEventLog } from '../../src/runtime/event-log.js';
import { HumanController, HumanSeatAgent } from '../../src/runtime/human.js';
import { ImmediateScheduler } from '../../src/runtime/scheduler.js';
import { Session } from '../../src/runtime/session.js';
import { CHAT_PHRASES } from '../../src/core/contracts.js';
import { scriptMatchOptions } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { FakeClock, waitFor } from './fake-clock.js';

/** 記錄收到幾格畫面的假畫面 */
class RecordingView {
  constructor(name) {
    this.name = name;
    this.frames = 0;
    this.events = 0;
    this.last = null;
  }
  present(frame, events) {
    this.frames++;
    this.events += events.length;
    this.last = frame;
  }
}

const BASE_CONFIG = {
  mode: 'headless', seed: 'session-test', humanSeat: null, viewer: -1, matchLimit: 1,
  settlementSeconds: 0, matchEndSeconds: 0, autoPlay: false, speed: 1, rules: { rounds: 1 },
};

/**
 * 直接用建構參數組裝 Session（不經過 profiles，證明 Session 只依賴注入的介面）。
 * 兩個模式都用不停頓的排程器，讓測試跑得快。
 */
function build({ config = {}, withHuman = false, clock = null } = {}) {
  const cfg = { ...BASE_CONFIG, ...config };
  const views = { rendered: new RecordingView('rendered'), headless: new RecordingView('headless') };
  const schedulers = { rendered: new ImmediateScheduler(), headless: new ImmediateScheduler() };
  const log = new MemoryEventLog();
  const bots = [0, 1, 2, 3].map((seat) => new HeuristicBot({ name: `bot${seat}`, seed: `bot-${seat}` }));
  let session = null;
  let human = null;
  let humanAgent = null;
  const agents = bots.slice();
  if (withHuman) {
    human = new HumanController({ seat: 0, turnSeconds: 0, claimSeconds: 0 });
    humanAgent = new HumanSeatAgent({ controller: human, fallback: bots[0], isManual: () => session.isManual() });
    agents[0] = humanAgent;
  }
  session = new Session({
    createMatch: ({ seed, rules, ...scenario }) => new Match({ rules: createRules(rules), seed, ...scenario }),
    agents,
    modeProvider: (mode) => ({ view: views[mode], scheduler: schedulers[mode] }),
    eventLog: log,
    clock: clock ?? { now: () => performance.now(), setTimeout, clearTimeout },
    config: cfg,
    human,
    humanAgent,
    auditor: new InvariantAuditor(),
  });
  return { session, views, log, human };
}

test('無畫面：四家電腦跑完指定將數，輸贏總和為 0，不變量全程成立', async () => {
  const { session, views, log } = build({ config: { matchLimit: 2 } });
  await session.start();
  const { stats } = session.status();
  assert.equal(stats.matches, 2);
  assert.ok(stats.hands >= 8, `至少 8 局，實際 ${stats.hands}`);
  assert.equal(stats.totals.reduce((a, b) => a + b, 0), 0);
  assert.equal(stats.wins.reduce((a, b) => a + b, 0) + stats.draws, stats.hands);
  assert.ok(stats.wins.reduce((a, b) => a + b, 0) > 0, '應該有人胡牌');
  assert.ok(views.headless.frames > 0);
  assert.equal(views.rendered.frames, 0);
  const records = log.lines.map((line) => JSON.parse(line));
  assert.equal(records.filter((r) => r.t === 'matchEnd').length, 2);
  assert.equal(records.filter((r) => r.t === 'handEnd').length, stats.hands);
  assert.equal(session.auditor.hands, stats.hands);
});

test('快速聊天：聊天鈕開關選單，選一句在自己旁邊冒出對話框、時間到消失；點別處收起選單', async () => {
  const clock = new FakeClock();
  const { session, views, human } = build({ config: { mode: 'rendered', humanSeat: 0, viewer: 0 }, withHuman: true, clock });
  const done = session.start();
  await waitFor(() => human.waiting);
  const chat = () => views.rendered.last.ui.chat;
  session.handleHit({ kind: 'chat' });
  assert.equal(chat().open, true);
  session.handleHit({ kind: 'chat' });
  assert.equal(chat().open, false);
  session.handleHit({ kind: 'chat' });
  session.handleHit({ kind: 'chatPhrase', index: 1 });
  assert.equal(chat().open, false, '選了就收起');
  assert.deepEqual(chat().bubbles.filter((b) => b.seat === 0), [{ seat: 0, text: CHAT_PHRASES[1] }]);
  // 同一家再說一句，取代上一句
  session.handleHit({ kind: 'chatPhrase', index: 2 });
  assert.deepEqual(chat().bubbles.filter((b) => b.seat === 0), [{ seat: 0, text: CHAT_PHRASES[2] }]);
  clock.advance(5000);
  assert.deepEqual(chat().bubbles, [], '幾秒後對話框消失');
  session.handleHit({ kind: 'chat' });
  session.handleHit(null);
  assert.equal(chat().open, false, '點空白處收起選單');
  session.setAutoPlay(true);
  await done;
});

test('電腦吃、碰、槓、聽時在旁邊喊出來；觀看者自己不喊，無畫面模式不喊', async () => {
  /** @param {'rendered'|'headless'} mode */
  const run = async (mode) => {
    const clock = new FakeClock();
    const { session, views } = build({ config: { mode, viewer: 0, matchLimit: 1 }, clock });
    const seen = new Set();
    const view = views[mode];
    const present = view.present.bind(view);
    view.present = (frame, events) => {
      for (const b of frame.ui.chat?.bubbles ?? []) seen.add(`${b.seat}:${b.text}`);
      present(frame, events);
    };
    await session.start();
    return [...seen];
  };
  const rendered = await run('rendered');
  assert.ok(rendered.some((b) => /^[123]:(吃|碰|槓|聽)！$/.test(b)), `有喊聲：${rendered.join(' ')}`);
  assert.ok(!rendered.some((b) => b.startsWith('0:')), '觀看者自己不喊');
  assert.deepEqual(await run('headless'), []);
});

test('同一個種子得到完全相同的紀錄', async () => {
  const a = build();
  const b = build();
  await a.session.start();
  await b.session.start();
  assert.ok(a.log.size > 100);
  assert.equal(a.log.toNdjson(), b.log.toNdjson());
  const c = build({ config: { seed: 'another-seed' } });
  await c.session.start();
  assert.notEqual(a.log.toNdjson(), c.log.toNdjson());
});

/** 人類座位：出牌打剛摸的牌，其餘放棄 */
function simpleHumanMove(human) {
  const req = human.active.req;
  if (req.kind !== 'turn') return { type: 'pass' };
  const drawn = human.active.obs.seats[0].drawn;
  return req.options.find((o) => o.type === 'discard' && !o.ready && o.tile === drawn)
    ?? req.options.find((o) => o.type === 'discard' && !o.ready);
}

test('有畫面中途切到無畫面：電腦接手人類座位、牌局不重開；再切回來由人類繼續', async () => {
  const { session, views, human, log } = build({ config: { mode: 'rendered', humanSeat: 0, viewer: 0, rules: { rounds: 2 } }, withHuman: true });
  const done = session.start();
  // 有畫面：等人類決定，手動打幾步
  for (let i = 0; i < 3; i++) {
    await waitFor(() => human.waiting);
    const frame = views.rendered.last;
    assert.equal(frame.ui.mode, 'rendered');
    assert.equal(frame.observation.viewer, 0);
    assert.ok(frame.observation.seats[0].hand, '看得到自己的手牌');
    assert.equal(frame.observation.seats[1].hand, null, '看不到別人的手牌');
    session.act(simpleHumanMove(human));
  }
  await waitFor(() => human.waiting);
  const match = session.match;
  const handNumber = match.handNumber;
  const renderedFrames = views.rendered.frames;
  const humanDecisions = log.lines.filter((l) => l.includes('"t":"decision"') && l.includes('"seat":0')).length;

  session.setMode('headless');
  assert.equal(session.mode, 'headless');
  await waitFor(() => views.headless.frames > 20);
  assert.equal(session.match, match, '同一將');
  assert.ok(session.match.handNumber >= handNumber);
  assert.equal(views.headless.last.ui.mode, 'headless');
  assert.equal(views.headless.last.observation.seats[0].autoPlay, true);

  session.setMode('rendered');
  await waitFor(() => human.waiting);
  assert.ok(views.rendered.frames > renderedFrames, '切回來會重畫');
  assert.equal(session.status().stats.matches, 0, '仍是同一將');
  session.act(simpleHumanMove(human));
  session.setAutoPlay(true);
  await done;
  const { stats } = session.status();
  assert.equal(stats.matches, 1);
  assert.equal(stats.totals.reduce((a, b) => a + b, 0), 0);
  const after = log.lines.filter((l) => l.includes('"t":"decision"') && l.includes('"seat":0')).length;
  assert.ok(after > humanDecisions);
});

test('暫停會停在下一步之前；單步只前進一輪決定；newMatch 換種子重開', async () => {
  const { session } = build({ config: { matchLimit: null } });
  session.pause();
  const running = session.start();
  await waitFor(() => session.match?.hand && session.gate.waiters.length === 1);
  const before = session.status().stats.decisions;
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.equal(session.status().stats.decisions, before);
  session.step();
  await waitFor(() => session.gate.waiters.length === 1 && session.status().stats.decisions > before);
  const stepped = session.status().stats.decisions - before;
  assert.ok(stepped >= 1 && stepped <= 3, `單步前進 ${stepped} 個決定`);
  assert.equal(session.status().paused, true);

  const restarted = session.newMatch({ seed: 'fresh-seed' });
  await waitFor(() => session.match?.seed === 'fresh-seed' && session.status().stats.hands >= 1);
  await session.stop();
  await running;
  await restarted;
  assert.equal(session.status().running, false);
});

test('Session 不依賴具體畫面：切到沒有註冊的模式會丟錯且狀態不變', () => {
  const log = new MemoryEventLog();
  const session = new Session({
    createMatch: ({ seed, rules }) => new Match({ rules: createRules(rules), seed }),
    agents: [0, 1, 2, 3].map(() => new HeuristicBot()),
    modeProvider: (mode) => {
      if (mode !== 'headless') throw new Error('這個環境沒有註冊有畫面模式');
      return { view: new RecordingView('headless'), scheduler: new ImmediateScheduler() };
    },
    eventLog: log,
    clock: { now: () => 0, setTimeout, clearTimeout },
    config: BASE_CONFIG,
  });
  assert.throws(() => session.setMode('rendered'), /沒有註冊有畫面模式/);
  assert.equal(session.mode, 'headless');
});

test('stop() 之後再 start() 從同一局接著打，不會重開或重複結算', async () => {
  const { session, log } = build({ config: { matchLimit: 1 } });
  const running = session.start();
  await waitFor(() => session.status().stats.decisions > 30);
  await session.stop();
  await running;
  const match = session.match;
  const handNumber = match.handNumber;
  const handsDone = session.status().stats.hands;
  await session.start();
  assert.equal(session.match, match);
  assert.ok(match.handNumber >= handNumber);
  const { stats } = session.status();
  assert.equal(stats.matches, 1);
  const handEnds = log.lines.filter((l) => l.includes('"t":"handEnd"')).length;
  assert.equal(handEnds, stats.hands);
  assert.ok(stats.hands >= handsDone);
  assert.equal(stats.totals.reduce((a, b) => a + b, 0), 0);
});

test('固定牌序：莊家第一張就自摸，人類看到「自摸」按鈕，按下後結算為天胡', async () => {
  const { session, human, views } = build({ config: { mode: 'rendered', humanSeat: 0, viewer: 0, matchLimit: null }, withHuman: true });
  const wall = buildWall({ dealer: 0, hands: ['1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4p 5p 6p 9s'], draws: '9s', seed: 'heaven' });
  const running = session.newMatch({ seed: 'heaven', scenario: { startingDealer: 0, wallOrders: [wall] } });
  await waitFor(() => human.waiting);
  assert.equal(human.ui.buttons.win, true);
  assert.equal(human.ui.buttons.winLabel, '自摸');
  assert.equal(views.rendered.last.ui.buttons.win, true);
  human.handleHit({ kind: 'button', button: 'win' });
  await waitFor(() => session.match.history.length >= 1);
  const result = session.match.history[0];
  assert.equal(result.type, 'win');
  assert.equal(result.winner, 0);
  assert.equal(result.winType, 'tsumo');
  assert.equal(result.tai, 24, '天胡 24 台');
  await session.stop();
  await running;
});

test('劇本模式（打出後先等摸牌）：Session 自己摸牌、不拿去問電腦，固定門風，照樣打完一將', async () => {
  const { session, log } = build({ config: { matchLimit: 1, rules: { rounds: 1 } } });
  await session.newMatch({ seed: 'script-live', scenario: scriptMatchOptions(VIDEO_HAND1) });
  const decisions = log.lines.map((l) => JSON.parse(l)).filter((l) => l.t === 'decision');
  assert.ok(decisions.length > 50);
  assert.equal(decisions.filter((d) => d.kind === 'draw').length, 0, '摸牌不是決定');
  const draws = log.lines.map((l) => JSON.parse(l)).filter((l) => l.t === 'event' && l.type === 'draw');
  assert.ok(draws.length > 20, '照樣有摸牌事件');
  const { stats } = session.status();
  assert.equal(stats.matches, 1);
  assert.equal(stats.totals.reduce((a, b) => a + b, 0), 0);
  assert.deepEqual(session.match.view().names, VIDEO_HAND1.players.map((p) => p.name));
  assert.deepEqual(session.match.hand.players.map((p) => p.wind), VIDEO_HAND1.seatWinds, '門風整將固定');
});

test('胡牌過場中途換將：上一將留下的過場狀態清掉，新的一將手牌照常（不畫成胡牌整排）', async () => {
  const { session } = build({ config: { matchLimit: null } });
  session.pause();
  const running = session.start();
  await waitFor(() => session.match?.hand && session.gate.waiters.length === 1);
  // 模擬停在胡牌過場與全開看牌中途
  session.winFx = /** @type {any} */ ({ kind: 'ron', at: 0, stages: [], starts: { settlement: 4 } });
  session.revealFx = /** @type {any} */ ({ at: 0, wall: null });
  session.settlementView = 'reveal';
  const restarted = session.newMatch({ seed: 'after-win' });
  await waitFor(() => session.match?.seed === 'after-win');
  assert.equal(session.winFx, null);
  assert.equal(session.revealFx, null);
  assert.equal(session.settlementView, 'list');
  await session.stop();
  await running;
  await restarted;
});

test('看四家手牌：畫面翻開別家的暗手，座位與視角不變', () => {
  const { session } = build({ config: { viewer: 0, humanSeat: 0 }, withHuman: true });
  const match = new Match({ rules: createRules({ rounds: 1 }), seed: 'peek-test' });
  match.startHand();
  session.match = match;
  const hidden = session.frame();
  for (const s of [1, 2, 3]) assert.equal(hidden.observation.seats[s].hand, null, `座位 ${s} 平常看不到`);
  session.setPeek(true);
  const open = session.frame();
  for (const s of [1, 2, 3]) assert.ok(Array.isArray(open.observation.seats[s].hand) && open.observation.seats[s].hand.length >= 16, `座位 ${s} 翻開`);
  assert.equal(open.observation.viewer, 0, '座位與視角不變');
});

for (const [label, config, expected] of [
  ['看四家手牌只翻開畫面：電腦與代打照樣看不到別家暗手', { peek: true, matchLimit: 1 }, 0],
  ['研究用 botsPeek：無畫面也照樣跑完一將，電腦拿到的觀察裡別家暗手是翻開的', { botsPeek: true, matchLimit: 1 }, 3],
  ['研究用 botsPeek next：電腦只看得到下家的暗手', { botsPeek: 'next', matchLimit: 1 }, 1],
]) test(label, async () => {
  const { session } = build({ config });
  /** @type {number[]} */
  const visible = [];
  let onlyNext = true;
  for (const agent of session.agents) {
    const decide = agent.decide.bind(agent);
    agent.decide = (obs, req) => {
      const open = obs.seats.filter((s) => s.seat !== req.seat && Array.isArray(s.hand));
      visible.push(open.length);
      if (expected === 1 && open[0]?.seat !== (req.seat + 1) % 4) onlyNext = false;
      return decide(obs, req);
    };
  }
  await session.start();
  assert.equal(session.status().stats.matches, 1);
  assert.ok(visible.length > 0 && visible.every((n) => n === expected), `每次決定看得到 ${expected} 家的暗手`);
  assert.ok(onlyNext, '翻開的是下家');
});

test('回大廳選底台：底台表有交給畫面，點一列就用那個底台；沒有底台的麻將直接略過', async () => {
  const stakes = [{ base: 500, perTai: 200 }, { base: 100, perTai: 20 }];
  const { session, human } = build({ config: { mode: 'rendered', humanSeat: 0, viewer: 0, stakes }, withHuman: true });
  session.setVideoFx(true);
  const done = session.start();
  await waitFor(() => human.waiting);

  session.matchEndFx = { stage: 'summary', at: 0, players: [{ coins: 1e6 }] };
  const scene = session.lobbyScene(new AbortController().signal);
  await waitFor(() => session.waitingFor === 'lobby');
  assert.deepEqual(session.frame().ui.matchEnd.lobby.stakes, stakes);
  session.lobbyHit({ kind: 'lobbyTable', index: 0 });
  await scene;
  assert.equal(session.config.rules.base, 500);

  session.config.stakes = undefined;
  await session.lobbyScene(new AbortController().signal);
  assert.equal(session.config.rules.base, 500, '沒有底台可選就不動規則');
  session.matchEndFx = null;
  session.stop();
  await done;
});
