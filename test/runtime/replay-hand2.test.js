// @ts-check
/**
 * 劇本重播（影片第二局）：第二局逐格對影片時量到的細節——
 * 按住要打的牌時牌河同種牌變淺青、拖起的位置照手指、聽牌的大字提示時間。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPLAY_TIMING } from '../../src/runtime/timing.js';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { snapToFrame } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND2 } from '../../src/core/taiwan/scripts/video-hand2.js';
import { kindOf, labelOf } from '../../src/core/tiles.js';
import { buildScene } from '../../src/view/scene.js';
import * as L from '../../src/view/layout.js';
import { THEME } from '../../src/view/theme.js';

const model = new ReplayModel(VIDEO_HAND2);
const at = (/** @type {number} */ t) => /** @type {any} */ (model.frameAt(t));
const label = (/** @type {number} */ id) => labelOf(kindOf(id));
const fr = (/** @type {number} */ t) => snapToFrame(VIDEO_HAND2, t);
const FRAME = 1 / 59.711;

test('按住要打的牌前 2 格，牌河裡同種的牌就染淺青（影片 148.716 拿起西風，左家牌河的西風先變色）', () => {
  const pick = fr(148.716);
  assert.ok(Math.abs(REPLAY_TIMING.sameKindLead - 2 * FRAME) < 1e-12);
  const before = at(pick - 3 * FRAME);
  assert.ok(before.ui.sameKind == null, '再早一格還沒變色');
  const lead = at(pick - 1.5 * FRAME);
  assert.equal(labelOf(lead.ui.sameKind), 'W');
  assert.equal(lead.ui.drag ?? null, null, '還沒拿起來');
  const holding = at(pick + 0.2);
  assert.equal(labelOf(holding.ui.sameKind), 'W');
  const river = buildScene(holding).items.filter((it) => it.gt?.area === 'river');
  const west = river.filter((it) => label(it.tileId) === 'W');
  assert.ok(west.length >= 1, '牌河裡有西風');
  assert.ok(west.every((it) => it.tint === THEME.tile.sameKind));
  assert.ok(river.filter((it) => label(it.tileId) !== 'W').every((it) => it.tint === undefined), '別種的牌不變色');
});

test('拖起的那張停在手指的位置（劇本的 lift、liftX），再直線移到放開處', () => {
  const pick = fr(148.716);
  const holding = at(pick + 0.2);
  assert.equal(label(holding.ui.drag.tile), 'W');
  assert.equal(holding.ui.drag.move, 0, '停 0.42 秒');
  assert.equal(holding.ui.drag.lift, 470);
  assert.equal(holding.ui.drag.liftX, 975.5);
  const drag = buildScene(holding).items.filter((it) => it.gt?.area === 'drag');
  assert.equal(drag.length, 1);
  assert.equal(drag[0].x + L.HAND_DRAG.tileW / 2, 975.5);
  assert.equal(drag[0].y + L.HAND_DRAG.tileH / 2, 470);
  const done = at(pick + 0.42 + 0.07 + 0.05);
  assert.equal(done.ui.drag.move, 1);
  const end = buildScene(done).items.find((it) => it.gt?.area === 'drag');
  assert.deepEqual([end.x + L.HAND_DRAG.tileW / 2, end.y + L.HAND_DRAG.tileH / 2], [996.5, 348]);
});

test('聽牌的大字提示：對家 174.34 打二萬聽牌，當格出現、54.5 格後收起，不等別的喊聲', () => {
  const t0 = fr(174.34);
  const mid = at(t0 + 0.5);
  assert.equal(mid.ui.callout?.kind, 'ready');
  assert.equal(mid.ui.callout?.seat, 2);
  assert.ok(Math.abs(mid.ui.callout.age - 0.5) < 1e-6, '打出當格起算');
  assert.ok(Math.abs(REPLAY_TIMING.readyCalloutSeconds - 54.5 * FRAME) < 1e-12);
  const gone = at(t0 + REPLAY_TIMING.readyCalloutSeconds + 0.01);
  assert.notEqual(gone.ui.callout?.kind, 'ready');
  // 畫面：外框、亮邊、漸層字三層，都在對家的位置
  const items = buildScene(mid).items.filter((it) => it.type === 'text' && it.text === '聽' && it.gt?.area === 'callout');
  assert.ok(items.length >= 1);
  const spot = L.READY_CALLOUT.spots[L.POSITION.TOP];
  assert.ok(items.every((it) => Math.abs(it.x - (spot.cx + L.READY_CALLOUT.dx)) < 1e-9 && Math.abs(it.y - (spot.cy + L.READY_CALLOUT.dy)) < 1e-9));
});

test('下家第 7 張捨牌還在同一排（影片 183 秒南在 x 589）', () => {
  const spots = L.riverPositions(L.POSITION.RIGHT, 7);
  assert.deepEqual([spots[6].x, spots[6].y], [589, 318]);
  const frame = at(183);
  const right = frame.observation.seats[1].discards.filter((/** @type {any} */ d) => !d.claimed);
  assert.equal(right.length, 7);
  assert.equal(label(right[6].tile), 'S');
});
