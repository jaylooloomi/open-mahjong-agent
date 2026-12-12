import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StatsLog, formatStats, runStats } from '../../src/cli/bot-stats.js';

test('電腦打法統計：看四家手牌跑滿指定局數，輸贏總和為 0、各項次數合理', async () => {
  const log = new StatsLog((seat) => `座${seat}`);
  await runStats({ kinds: ['new', 'new', 'new', 'new'], hands: 12, seed: 'stats-test', peek: true, rounds: 1, log });
  assert.equal(log.hands, 12);
  const lines = [...log.lines.values()];
  assert.equal(lines.length, 4);
  assert.equal(lines.reduce((sum, l) => sum + l.total, 0), 0, '輸贏總和為 0');
  const wins = lines.reduce((sum, l) => sum + l.wins, 0);
  assert.equal(wins + log.draws, 12, '每局不是有人胡就是流局');
  assert.ok(lines.reduce((sum, l) => sum + l.dealIns, 0) <= wins);
  for (const l of lines) {
    assert.equal(l.hands, 12);
    assert.ok(l.selfDraws <= l.wins && l.readyWins <= l.readyHands && l.claimWins <= l.claimHands);
  }
  assert.match(formatStats(log), /共 12 局/);
});
