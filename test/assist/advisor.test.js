// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Advisor } from '../../src/assist/advisor.js';

const EMPTY = '·';
/** @param {Record<string, string>} marks */
const screen = (marks) => /** @type {any} */ ({
  hand: ['1m', '2m', '3m', '3m'], drawn: null, melds: [[], [], [], []], flowers: [[], [], [], []], rivers: [[], [], [], []],
  pop: { position: 1, label: '1p' }, minScore: 1,
  marks: { 'btn.chow': '吃-', 'btn.pong': '碰-', 'btn.kong': '槓-', 'btn.ready': '聽-', 'btn.win': '胡-', cancel: EMPTY, ...marks },
});

test('Advisor：搶槓（胡鈕發光認成暗的、只有取消亮）建議胡', () => {
  const a = new Advisor(/** @type {any} */ (null));
  assert.equal(a.decide(screen({ cancel: '取消' }))?.action.type, 'ron');
});

test('Advisor：胡鈕亮著但手牌認不準、算不出能胡時，照畫面建議胡', () => {
  const a = new Advisor(/** @type {any} */ (null));
  assert.equal(a.decide(screen({ 'btn.win': '胡', cancel: '取消' }))?.action.type, 'ron');
});
