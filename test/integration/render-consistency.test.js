// @ts-check
/**
 * 畫面與牌局一致：以「有畫面」模式跑完整一將，但透過 DI 換掉兩個 token——
 * 畫面換成「檢查用畫面」、排程換成全速——其餘（Session、規則、電腦玩家、場景建構器）都是正式實作。
 * Session 每送出一幀，就用正式的場景建構器建場景、取真值，逐項比對牌局狀態：
 * 剩餘張數、四家牌河、花牌、副露、手牌（自己的明牌、別家的牌背張數）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LABELS, kindOf } from '../../src/core/tiles.js';
import { createHeadlessContainer } from '../../src/di/profiles.js';
import { TOKENS, schedulerToken, viewToken } from '../../src/di/tokens.js';
import { ImmediateScheduler } from '../../src/runtime/scheduler.js';
import { buildScene, displayMeld, groundTruth } from '../../src/view/scene.js';

/** @typedef {import('../../src/core/contracts.js').Frame} Frame */
/** @typedef {ReturnType<typeof groundTruth>[number]} Truth */

/** @param {number} id */
const label = (id) => LABELS[kindOf(id)];

/**
 * @param {Truth[]} truth @param {string} area @param {number} seat
 * @returns {string[]}
 */
function labelsAt(truth, area, seat) {
  return truth.filter((t) => t.type === 'tile' && t.area === area && t.seat === seat).sort((a, b) => a.index - b.index).map((t) => t.label);
}

/**
 * 比對一幀；回傳不一致的描述（空陣列 = 一致）。
 * @param {Frame} frame
 * @returns {string[]}
 */
function compare(frame) {
  const obs = frame.observation;
  const truth = groundTruth(buildScene(frame));
  const problems = [];
  /** @param {string} what @param {unknown} actual @param {unknown} expected */
  const expect = (what, actual, expected) => {
    try {
      assert.deepEqual(actual, expected);
    } catch {
      problems.push(`${what}：畫面 ${JSON.stringify(actual)}，牌局 ${JSON.stringify(expected)}`);
    }
  };

  expect('剩餘張數', truth.find((t) => t.type === 'counter')?.label, String(obs.wall.drawable));
  const bottomSeat = obs.viewer === -1 ? 0 : obs.viewer;

  for (const seat of obs.seats) {
    const s = seat.seat;
    // 可以吃碰時，那張牌從牌河移到桌面上方放大顯示（area = 'claim'）：接回牌河最後面再比
    const river = labelsAt(truth, 'river', s);
    const lifted = truth.find((t) => t.type === 'tile' && t.area === 'claim' && t.seat === s);
    if (lifted) river.push(lifted.label);
    expect(`座位 ${s} 牌河`, river, seat.discards.filter((d) => !d.claimed).map((d) => label(d.tile)));
    expect(`座位 ${s} 花牌`, labelsAt(truth, 'flower', s), seat.flowers.map(label));

    const melds = truth.filter((t) => t.type === 'tile' && t.area === 'meld' && t.seat === s).sort((a, b) => a.index - b.index).map((t) => [t.index, t.label]);
    // 畫面照影片的擺法：吃進來的那張放在順子中間（displayMeld）
    const expectedMelds = seat.melds.map(displayMeld).flatMap((m, k) => m.tiles.map((id, j) => [k * 4 + j, id == null || (m.kong === 'concealed' && j < 3) ? 'back' : label(id)]));
    expect(`座位 ${s} 副露`, melds, expectedMelds);

    const visible = Array.isArray(seat.hand) ? [...seat.hand, ...(seat.drawn != null ? [seat.drawn] : [])].map(label) : null;
    if (s === bottomSeat) {
      // 自己（下方）：手牌加上分開放的那張，依序就是暗手
      expect(`座位 ${s} 手牌`, [...labelsAt(truth, 'hand', s), ...labelsAt(truth, 'drawn', s)], visible);
    } else {
      // 別家：看得到就比牌面，看不到就比牌背張數
      expect(`座位 ${s} 暗手`, labelsAt(truth, 'rack', s), visible ?? new Array(seat.concealedCount).fill('back'));
    }
  }
  return problems;
}

/**
 * 跑完整一將，每一幀都比對。
 * @param {{seed: string, viewer: number, rounds?: number}} options
 */
async function runChecked({ seed, viewer, rounds = 1 }) {
  const c = createHeadlessContainer({ mode: 'rendered', seed, viewer, matchLimit: 1, rules: { rounds } });
  const stats = { frames: 0, checked: 0, phases: new Set(), melds: 0, flowers: 0, kongs: 0 };
  /** @type {string[]} */
  const problems = [];
  c.register(schedulerToken('rendered'), (c) => new ImmediateScheduler({ clock: c.resolve(TOKENS.clock) }));
  c.register(viewToken('rendered'), () => ({
    name: 'consistency-check',
    needsFrames: true,
    /** @param {Frame} frame */
    present(frame) {
      stats.frames++;
      assert.equal(frame.ui.mode, 'rendered');
      const obs = frame.observation;
      if (obs.phase !== 'turn' && obs.phase !== 'claim' && obs.phase !== 'robKong') return;
      stats.checked++;
      stats.phases.add(obs.phase);
      for (const seat of obs.seats) {
        stats.melds = Math.max(stats.melds, seat.melds.length);
        stats.flowers = Math.max(stats.flowers, seat.flowers.length);
        stats.kongs += seat.melds.filter((m) => m.type === 'kong').length > 0 ? 1 : 0;
      }
      if (problems.length < 5) {
        const found = compare(frame);
        if (found.length) problems.push(`第 ${obs.match.handNumber} 局 ${obs.phase}（剩 ${obs.wall.drawable}）：${found.join('；')}`);
      }
    },
  }));
  const session = c.resolve(TOKENS.session);
  await session.start();
  assert.equal(session.error, null);
  return { stats, problems, hands: session.status().stats.hands };
}

test('自己座位的視角：每一幀畫面上的牌都與牌局狀態相同', async () => {
  for (const seed of ['consistency-a', 'consistency-b', 'consistency-c']) {
    // 打兩圈：電腦打法改了、某個種子很快胡完時，比對的幀數也夠
    const { stats, problems, hands } = await runChecked({ seed, viewer: 0, rounds: 2 });
    assert.deepEqual(problems, [], `種子 ${seed}`);
    assert.ok(hands >= 4, `種子 ${seed} 只打了 ${hands} 局`);
    assert.ok(stats.checked > 200, `種子 ${seed} 只比對了 ${stats.checked} 幀`);
    assert.ok(stats.phases.has('claim') && stats.phases.has('turn'));
    assert.ok(stats.melds >= 1 && stats.flowers >= 1, '應該涵蓋副露與花牌');
  }
});

test('旁觀視角（四家全開）：每一幀畫面上的牌都與牌局狀態相同', async () => {
  const { stats, problems } = await runChecked({ seed: 'consistency-open', viewer: -1 });
  assert.deepEqual(problems, []);
  assert.ok(stats.checked > 200);
});
