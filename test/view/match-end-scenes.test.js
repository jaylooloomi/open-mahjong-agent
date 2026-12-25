// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STAKES } from '../../src/core/taiwan/stakes.js';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { buildScene } from '../../src/view/scene.js';
import { MATCH_END_LAYOUT } from '../../src/view/match-end-scenes.js';

const model = new ReplayModel(VIDEO_HAND1);
const players = [0, 1, 2, 3].map((s) => ({ name: `P${s}`, coins: 1000 * s, score: [3500, -2400, 200, -1300][s], wins: s }));
/** @param {Record<string, any>} matchEnd */
const sceneWith = (matchEnd) => {
  const frame = model.frameAt(60);
  return buildScene({ ...frame, ui: { ...frame.ui, matchEnd: { players, winners: [0], table: '500底/200台', age: 0.5, ...matchEnd } } });
};

test('一將結束的總結算：四張卡片、最終贏家、「再玩一局」與「回大廳」可以按', () => {
  const { items, hits } = sceneWith({ stage: 'summary', countdown: 12 });
  assert.equal(items.filter((i) => i.gt?.type === 'matchEndCard').length, 4);
  assert.ok(items.some((i) => i.type === 'text' && i.text === '最終贏家'));
  assert.ok(items.some((i) => i.type === 'text' && i.text === '12'));
  const next = hits.filter((h) => h.target.kind === 'matchEndNext');
  assert.equal(next.length, 1);
  const again = MATCH_END_LAYOUT.buttons.find((b) => b.id === 'again');
  assert.equal(next[0].x, again?.x);
  const lobby = hits.filter((h) => h.target.kind === 'matchEndLobby');
  assert.equal(lobby.length, 1);
  assert.equal(lobby[0].x, MATCH_END_LAYOUT.buttons.find((b) => b.id === 'lobby')?.x);
});

test('回大廳選底台（影片 874.6–876 秒的位置）：四列底台、玩得起的才能點、目前的那列框起來、秒數勾選框、捲動', () => {
  const Y = MATCH_END_LAYOUT.lobby;
  const { items, hits } = sceneWith({ stage: 'lobby', lobby: { stakes: STAKES, coins: 30000, current: 3, seconds: 5, scroll: 0 } });
  assert.ok(items.some((i) => i.gt?.type === 'lobby'));
  assert.ok(items.some((i) => i.type === 'text' && i.text === '自選底台' && i.x === 575));
  const rows = items.filter((i) => i.gt?.type === 'lobbyTable');
  assert.deepEqual(rows.map((r) => r.y), [255, 367, 479, 591]);
  assert.deepEqual(rows.map((r) => r.gt.label), ['50000底/20000台', '30000底/10000台', '12000底/4000台', '5000底/2000台']);
  // 30000 幣：底 5000 以下玩得起（底的 4 倍）
  assert.deepEqual(rows.map((r) => r.gt.enabled), [false, false, false, true]);
  assert.deepEqual(hits.filter((h) => h.target.kind === 'lobbyTable').map((h) => h.target.index), [3]);
  assert.equal(rows[3].lineWidth, 3, '目前的底台框起來');
  assert.deepEqual(items.filter((i) => i.gt?.type === 'lobbySeconds').map((i) => i.gt.enabled), [false, false, true, false]);
  assert.deepEqual(hits.filter((h) => h.target.kind === 'lobbySeconds').map((h) => h.target.value), Y.choices.slice());
  assert.deepEqual(hits.filter((h) => h.target.kind === 'lobbyScroll').map((h) => h.target.delta), [1]);
  assert.equal(hits.filter((h) => h.target.kind === 'lobbyBack').length, 1);
  const down = sceneWith({ stage: 'lobby', lobby: { stakes: STAKES, coins: 30000, current: 5, seconds: null, scroll: 3 } });
  assert.deepEqual(down.items.filter((i) => i.gt?.type === 'lobbyTable').map((r) => r.gt.index), [3, 4, 5, 6]);
  assert.deepEqual(down.hits.filter((h) => h.target.kind === 'lobbyScroll').map((h) => h.target.delta), [-1]);
});

test('幣不夠下一將的人：卡片正下方寫「金額不足」（影片第九局之後的那一將結算）', () => {
  const short = players.map((p, s) => ({ ...p, short: s === 1 || s === 2 }));
  const { items } = sceneWith({ stage: 'summary', countdown: 12, players: short });
  const marks = items.filter((i) => i.gt?.type === 'matchShort');
  assert.deepEqual(marks.map((m) => m.gt.seat).sort(), [1, 2]);
  const card = MATCH_END_LAYOUT.others[1];
  assert.ok(marks.some((m) => Math.abs(m.x - (card.x + card.w / 2)) < 1), '對家那張卡片正下方');
});

test('等待配桌的讀取字與配桌畫面：等的人數、按鈕不能按', () => {
  const loading = sceneWith({ stage: 'loading', countdown: null });
  assert.ok(loading.items.some((i) => i.gt?.type === 'matchLoading'));
  assert.equal(loading.hits.some((h) => h.target.kind === 'matchEndNext'), false);
  const matching = sceneWith({ stage: 'matching', age: 0.3 });
  assert.ok(matching.items.some((i) => i.type === 'text' && i.text === '500底/200台'));
  assert.equal(matching.items.some((i) => i.gt?.type === 'matchEndCard'), false);
  assert.equal(matching.hits.some((h) => h.target.kind === 'matchEndNext'), false);
});

test('配桌照影片 756.963–760.0 秒：上、左、右依序坐下，等的人數 3→2→1→開桌 1 秒，說明淡入，最後暗下來寫讀取中', () => {
  const at = (/** @type {number} */ age) => sceneWith({ stage: 'matching', age }).items;
  const texts = (/** @type {number} */ age) => at(age).filter((i) => i.type === 'text').map((i) => i.text);
  const seats = (/** @type {number} */ age) => at(age).filter((i) => i.gt?.type === 'matchSeat').map((i) => i.gt.label);
  assert.deepEqual(seats(0.5), ['等待玩家入桌', '等待玩家入桌', '等待玩家入桌']);
  assert.deepEqual(seats(0.55), ['已入桌', '等待玩家入桌', '等待玩家入桌']);
  assert.deepEqual(seats(0.6), ['已入桌', '已入桌', '等待玩家入桌']);
  assert.deepEqual(seats(1.2), ['已入桌', '已入桌', '已入桌']);
  for (const [age, label, n] of [[0.5, '等待', '3'], [0.55, '等待', '2'], [0.6, '等待', '1'], [1.2, '開桌', '1'], [2.2, '開桌', '0']]) {
    const t = texts(/** @type {number} */ (age));
    assert.ok(t.includes(/** @type {string} */ (label)) && t.includes(/** @type {string} */ (n)), `${age}`);
  }
  const box = at(1).find((i) => i.gt?.type === 'matchSeat');
  assert.deepEqual([box?.x, box?.y, box?.w, box?.h], [430, 200, 290, 98]);
  assert.equal(texts(1.5).some((t) => t.includes('底台')), false);
  assert.equal(texts(1.8).some((t) => t.includes('底台')), true);
  assert.equal(texts(2.0).includes('讀取中…'), false);
  assert.equal(texts(2.2).includes('讀取中…'), true);
  assert.equal(texts(3.0).includes('讀取中…'), false);
  assert.equal(MATCH_END_LAYOUT.matching.seconds, 3.04);
});

test('新對手出場字卡：大字、名字、地區、稱號，人物照 ui.looks；最後 0.1 秒淡出', () => {
  const frame = model.frameAt(60);
  const card = { age: 1, seat: 2, name: '小葵', location: '新營', title: '獵人' };
  const looks = [null, null, { avatar: 'tiger', outfit: '#123456' }, null];
  const items = buildScene({ ...frame, ui: { ...frame.ui, opponentCard: card, looks } }).items;
  assert.ok(items.some((i) => i.gt?.type === 'opponentCard'));
  for (const text of ['新對手登場', '小葵', '新營', '獵人']) assert.ok(items.some((i) => i.type === 'text' && i.text === text), text);
  assert.ok(items.some((i) => i.type === 'avatar' && i.kind === 'tiger' && i.outfit === '#123456'));
  const late = buildScene({ ...frame, ui: { ...frame.ui, opponentCard: { ...card, age: 2.2 } } }).items.find((i) => i.gt?.type === 'opponentCard');
  assert.ok(late && late.alpha < 1);
});
