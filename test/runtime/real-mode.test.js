// 實戰模式：讓沙盒在行為上跟實戰一致（點兩下出牌有最短間隔、吃碰牌抬高、開局彈窗）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeuristicBot } from '../../src/ai/taiwan/bots.js';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { kindFromLabel, kindOf } from '../../src/core/tiles.js';
import { MemoryEventLog } from '../../src/runtime/event-log.js';
import { HumanController } from '../../src/runtime/human.js';
import { ImmediateScheduler } from '../../src/runtime/scheduler.js';
import { Session } from '../../src/runtime/session.js';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { buildScene, POPUP } from '../../src/view/scene.js';
import { newHand } from '../core/helpers.js';
import { FakeClock } from './fake-clock.js';

test('出牌點兩下：第二下離選起不到間隔不算，過了間隔才打出；間隔 0 維持原本行為', () => {
  const clock = new FakeClock();
  const human = new HumanController({ seat: 0, clock, turnSeconds: 0, claimSeconds: 0, discardGapMs: 300 });
  const engine = newHand({ dealer: 0, hands: ['1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4p 5p 6p 9s'], draws: 'E 1s 1s 1s 2s' });
  const done = [];
  human.begin(engine.observe(0), /** @type {any} */ (engine.requestFor(0)), (a) => done.push(a));
  const tile = engine.players[0].hand.find((id) => kindOf(id) === kindFromLabel('1m'));
  human.handleHit({ kind: 'handTile', tile });
  assert.equal(human.ui.selectedTile, tile);
  clock.advance(100);
  human.handleHit({ kind: 'handTile', tile });
  assert.equal(done.length, 0, '點太快不算');
  assert.equal(human.ui.selectedTile, tile, '牌還是選起的');
  clock.advance(250);
  human.handleHit({ kind: 'handTile', tile });
  assert.deepEqual(done, [{ type: 'discard', tile }]);
});

test('吃碰選單：預設只變暗；開 claimRaise 時用得到的牌抬高、其他不動', () => {
  const frame = new ReplayModel(VIDEO_HAND1).frameAt(44.0);
  const handTiles = (ui) => buildScene({ ...frame, ui: { ...frame.ui, ...ui } }).items
    .filter((it) => it.type === 'tile' && it.gt && it.gt.area === 'hand');
  const plain = handTiles({});
  const raised = handTiles({ claimRaise: true });
  const lifted = raised.filter((it, i) => it.y < plain[i].y);
  assert.equal(lifted.length, 2, '兩張白板抬高');
  assert.ok(lifted.every((it) => !it.dim), '抬高的是亮的');
  assert.equal(new Set(plain.map((it) => it.y)).size, 1, '預設不抬高');
});

test('牌牆剩餘張數：實戰模式藍底框白字，數字是可摸張數；預設維持原本深色', () => {
  const frame = new ReplayModel(VIDEO_HAND1).frameAt(30);
  const look = (ui) => {
    const items = buildScene({ ...frame, ui: { ...frame.ui, ...ui } }).items;
    const i = items.findIndex((it) => it.gt?.type === 'counter');
    const text = items.slice(0, i).reverse().find((it) => it.type === 'text');
    const box = items.slice(0, i).reverse().find((it) => it.type === 'roundRect' && it.w === items[i].w);
    return { label: items[i].gt.label, text: text.text, color: text.color, fill: box.fill };
  };
  const real = look({ realCounter: true });
  assert.equal(real.text, String(frame.observation.wall.drawable));
  assert.equal(real.label, real.text);
  assert.equal(real.color, '#ffffff');
  assert.equal(real.fill, '#1f5fbf');
  assert.notEqual(look({}).fill, '#1f5fbf');
});

test('開局彈窗：畫出 X／確定或確定／取消，點了才繼續；機率 0 不跳', async () => {
  const scene = (kind) => {
    const frame = new ReplayModel(VIDEO_HAND1).frameAt(30);
    return buildScene({ ...frame, ui: { ...frame.ui, popup: { kind } } });
  };
  const targets = (kind) => scene(kind).hits.map((h) => h.target).filter((t) => t.kind === 'popup').map((t) => t.button);
  assert.deepEqual(targets('ad'), ['close', 'ok']);
  assert.deepEqual(targets('confirm'), ['ok', 'cancel']);
  assert.ok(POPUP.close.x + POPUP.close.w <= POPUP.x + POPUP.w);

  const scheduler = new ImmediateScheduler();
  /** @type {any} */ (scheduler).realtime = true;
  const make = (popupChance) => new Session({
    createMatch: ({ seed, rules }) => new Match({ rules: createRules(rules), seed }),
    agents: [0, 1, 2, 3].map(() => new HeuristicBot()),
    modeProvider: () => ({ view: { present() {} }, scheduler }),
    eventLog: new MemoryEventLog(),
    clock: { now: () => 0, setTimeout, clearTimeout },
    config: {
      mode: 'rendered', seed: 'popup', humanSeat: 0, viewer: 0, matchLimit: 1, settlementSeconds: 0, matchEndSeconds: 0,
      autoPlay: false, speed: 1, popupChance, popupRandom: () => 0.1,
    },
  });
  const signal = new AbortController().signal;
  const off = make(0);
  await off.maybePopup(/** @type {any} */ ({ hand: {} }), signal);
  assert.equal(off.popup, null);

  const on = make(1);
  let closed = false;
  const waiting = on.maybePopup(/** @type {any} */ ({ hand: {} }), signal).then(() => { closed = true; });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(on.popup, { kind: 'ad' });
  assert.equal(on.ui().popup?.kind, 'ad');
  assert.equal(closed, false, '沒關掉就停著');
  on.handleHit({ kind: 'popup', button: 'close' });
  await waiting;
  assert.equal(closed, true);
  assert.equal(on.popup, null);
});

test('每局結算「再玩一局」：實戰模式畫出按鈕且點得到；預設沒有', async () => {
  const { buildFixture } = await import('../../src/view/fixtures.js');
  const { hitTest } = await import('../../src/view/hit-test.js');
  const { HAND_AGAIN } = await import('../../src/view/scene.js');
  const frame = buildFixture('settlement');
  const on = buildScene({ ...frame, ui: { ...frame.ui, handAgain: true } });
  assert.deepEqual(hitTest(on, HAND_AGAIN.x + 10, HAND_AGAIN.y + 10), { kind: 'handAgain' });
  const off = buildScene(frame);
  assert.ok(!off.hits.some((h) => h.target?.kind === 'handAgain'));
});

test('每局結算「再玩一局」：自己操作時按了才走、點結算面板不算；代打時不生效', () => {
  const scheduler = new ImmediateScheduler();
  const session = new Session({
    createMatch: ({ seed, rules }) => new Match({ rules: createRules(rules), seed }),
    agents: [0, 1, 2, 3].map(() => new HeuristicBot()),
    modeProvider: () => ({ view: { present() {} }, scheduler }),
    eventLog: new MemoryEventLog(),
    clock: { now: () => 0, setTimeout, clearTimeout },
    config: { mode: 'rendered', seed: 'again', humanSeat: 0, viewer: 0, matchLimit: 1, settlementSeconds: 5, matchEndSeconds: 0, autoPlay: false, speed: 1, handAgain: true },
  });
  let released = 0;
  session.waitingFor = 'settlement';
  session.continueWaiter = () => { released++; };
  session.handleHit({ kind: 'settlementNext' });
  assert.equal(released, 0, '點結算面板不算');
  session.handleHit({ kind: 'handAgain' });
  assert.equal(released, 1);
  assert.equal(session.handAgainOn(), true);
  session.autoPlay = true;
  assert.equal(session.handAgainOn(), false, '代打時照常自動繼續');
});
