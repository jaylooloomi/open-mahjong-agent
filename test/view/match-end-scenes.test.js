// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/replay.js';
import { VIDEO_HAND1 } from '../../src/core/scripts/video-hand1.js';
import { buildScene } from '../../src/view/scene.js';
import { MATCH_END_LAYOUT } from '../../src/view/match-end-scenes.js';

const model = new ReplayModel(VIDEO_HAND1);
const players = [0, 1, 2, 3].map((s) => ({ name: `P${s}`, coins: 1000 * s, score: [3500, -2400, 200, -1300][s], wins: s }));
/** @param {Record<string, any>} matchEnd */
const sceneWith = (matchEnd) => {
  const frame = model.frameAt(60);
  return buildScene({ ...frame, ui: { ...frame.ui, matchEnd: { players, winners: [0], table: '500底/200台', age: 0.5, ...matchEnd } } });
};

test('一將結束的總結算：四張卡片、最終贏家、只有「再玩一局」可以按', () => {
  const { items, hits } = sceneWith({ stage: 'summary', countdown: 12 });
  assert.equal(items.filter((i) => i.gt?.type === 'matchEndCard').length, 4);
  assert.ok(items.some((i) => i.type === 'text' && i.text === '最終贏家'));
  assert.ok(items.some((i) => i.type === 'text' && i.text === '12'));
  const next = hits.filter((h) => h.target.kind === 'matchEndNext');
  assert.equal(next.length, 1);
  const again = MATCH_END_LAYOUT.buttons.find((b) => b.id === 'again');
  assert.equal(next[0].x, again?.x);
});

test('等待配桌的讀取字與配桌畫面：等的人數、按鈕不能按', () => {
  const loading = sceneWith({ stage: 'loading', countdown: null });
  assert.ok(loading.items.some((i) => i.gt?.type === 'matchLoading'));
  assert.equal(loading.hits.some((h) => h.target.kind === 'matchEndNext'), false);
  const matching = sceneWith({ stage: 'matching', waiting: 2 });
  assert.ok(matching.items.some((i) => i.type === 'text' && i.text === '等待 2 人'));
  assert.ok(matching.items.some((i) => i.type === 'text' && i.text === '500底/200台'));
  assert.equal(matching.items.some((i) => i.gt?.type === 'matchEndCard'), false);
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
