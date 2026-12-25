// @ts-check
/**
 * 照劇本「自己打」（ScriptGuide）：同一副牌牆，別家照劇本打；你每一步跟劇本一樣就一直照劇本走，
 * 一不一樣就離開劇本，之後別家交回電腦判斷。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, ScriptGuide, sameMove, scriptMatchOptions } from '../../src/core/taiwan/script.js';
import { SCRIPTS } from '../../src/core/taiwan/scripts/index.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { idsOfKind, kindFromLabel, kindOf } from '../../src/core/tiles.js';

/** @param {any} script */
function start(script) {
  const match = new Match({ rules: createRules(script.rules), seed: script.id, ...scriptMatchOptions(script) });
  const hand = match.startHand();
  hand.drainEvents();
  return { match, hand };
}

/** 劇本直接跑完的結果（重播用的走法） @param {any} script */
function scriptedResult(script) {
  const { match, hand } = start(script);
  const cursor = new ScriptCursor(script);
  while (hand.phase !== 'end') {
    for (const r of cursor.resolve(hand.pending(), (seat) => hand.players[seat].drawn)) hand.submit(r.seat, r.action);
  }
  return match.observe(0).result;
}

test('每一步都照劇本打：六局都一直照劇本走到底，結果跟重播一樣', () => {
  for (const script of Object.values(SCRIPTS)) {
    const { match, hand } = start(script);
    const guide = new ScriptGuide(script);
    for (let guard = 0; hand.phase !== 'end'; guard++) {
      assert.ok(guard < 1000, `${script.id} 跑不完`);
      const requests = hand.pending();
      const planned = guide.plan(requests, (seat) => hand.players[seat].drawn);
      assert.ok(planned, `${script.id}：照劇本打卻離開劇本（${guide.left?.reason}）`);
      const actions = requests.map((req) => /** @type {any} */ (planned.get(req.seat)));
      requests.forEach((req, i) => hand.submit(req.seat, actions[i]));
      guide.follow(requests, actions);
    }
    assert.ok(guide.onTrack && guide.done, `${script.id} 走完劇本`);
    assert.deepEqual(match.observe(0).result, scriptedResult(script), `${script.id} 結果跟重播一樣`);
  }
});

test('你第一次出牌打得跟影片不一樣：離開劇本，記下那一步；之後不再照劇本，牌局照樣打得完', () => {
  const { hand } = start(VIDEO_HAND1);
  const guide = new ScriptGuide(VIDEO_HAND1);
  let deviated = false;
  for (let guard = 0; hand.phase !== 'end'; guard++) {
    assert.ok(guard < 1000, '跑不完');
    const requests = hand.pending();
    const planned = guide.plan(requests, (seat) => hand.players[seat].drawn);
    const actions = requests.map((req) => {
      const plan = planned?.get(req.seat);
      if (!deviated && plan && req.seat === 0 && req.kind === 'turn' && plan.type === 'discard') {
        // 換打另一種牌
        const other = req.options.find((o) => o.type === 'discard' && !o.ready && kindOf(/** @type {any} */ (o).tile) !== kindOf(/** @type {any} */ (plan).tile));
        assert.ok(other, '手上有別種牌可以打');
        deviated = true;
        return other;
      }
      if (plan) return plan;
      // 離開劇本之後：簡單的電腦（能放棄就放棄，不然打第一張）
      return req.options.find((o) => o.type === 'pass') ?? req.options.find((o) => o.type === 'draw') ?? req.options.find((o) => o.type === 'discard') ?? req.options[0];
    });
    requests.forEach((req, i) => hand.submit(req.seat, actions[i]));
    const wasOnTrack = guide.onTrack;
    guide.follow(requests, actions);
    if (deviated && wasOnTrack) {
      assert.equal(guide.onTrack, false, '換打別張就離開劇本');
      assert.equal(guide.left?.seat, 0);
      assert.ok(typeof guide.left?.t === 'number' && guide.left.t > 0, '記下影片那一步的時間');
      assert.match(String(guide.left?.reason), /劇本是 打/);
    }
  }
  assert.ok(deviated, '有換打過');
  assert.equal(guide.onTrack, false);
  assert.equal(guide.done, false);
  assert.equal(guide.plan(hand.pending()), null, '離開之後不再照劇本');
});

test('同種牌打哪一張都算跟劇本一樣；不同牌、不同動作、聽與不聽都不一樣', () => {
  const [a, b] = idsOfKind(kindFromLabel('5p'));
  const other = idsOfKind(kindFromLabel('6p'))[0];
  assert.ok(sameMove({ type: 'discard', tile: a }, { type: 'discard', tile: b }));
  assert.ok(!sameMove({ type: 'discard', tile: a }, { type: 'discard', tile: other }));
  assert.ok(!sameMove({ type: 'discard', tile: a }, { type: 'discard', tile: a, ready: true }));
  assert.ok(!sameMove({ type: 'pass' }, { type: 'pong' }));
  assert.ok(sameMove({ type: 'chow', base: 3 }, { type: 'chow', base: 3 }));
  assert.ok(!sameMove({ type: 'chow', base: 3 }, { type: 'chow', base: 4 }));
});

test('同一批請求問兩次（牌局中途停下、接著打）：劇本不會多走一步', () => {
  const { hand } = start(VIDEO_HAND1);
  const guide = new ScriptGuide(VIDEO_HAND1);
  for (let guard = 0; hand.phase !== 'end'; guard++) {
    assert.ok(guard < 1000, '跑不完');
    const requests = hand.pending();
    const drawnOf = (/** @type {number} */ seat) => hand.players[seat].drawn;
    const first = guide.plan(requests, drawnOf);
    const again = guide.plan(requests, drawnOf);
    assert.deepEqual(again, first);
    assert.ok(again);
    const actions = requests.map((req) => /** @type {any} */ (again.get(req.seat)));
    requests.forEach((req, i) => hand.submit(req.seat, actions[i]));
    guide.follow(requests, actions);
  }
  assert.ok(guide.onTrack && guide.done);
});

test('劇本的節奏：gapOf 是這一家這一步離上一個真的動作（摸、打、吃碰槓胡）幾秒', () => {
  const { hand } = start(VIDEO_HAND1);
  const guide = new ScriptGuide(VIDEO_HAND1);
  let checked = 0;
  for (let guard = 0; hand.phase !== 'end'; guard++) {
    assert.ok(guard < 1000, '跑不完');
    const requests = hand.pending();
    const planned = guide.plan(requests, (seat) => hand.players[seat].drawn);
    assert.ok(planned);
    if (requests[0].kind === 'turn' && guide.lastAt != null) {
      const gap = guide.gapOf(requests[0].seat);
      assert.ok(gap != null && gap >= 0 && gap < 30, `第 ${guard} 批的間隔 ${gap}`);
      checked++;
    }
    const actions = requests.map((req) => /** @type {any} */ (planned.get(req.seat)));
    requests.forEach((req, i) => hand.submit(req.seat, actions[i]));
    guide.follow(requests, actions);
  }
  assert.ok(checked > 20, `檢查了 ${checked} 次出牌`);
});
