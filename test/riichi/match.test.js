// 日麻對局包裝（scripts/riichi-lab，研究用、不進遊戲程式）的測試：規則開關檢查、一局戦能跑完。
// 只跑一局（場数 0），避免 npm test 太慢。
import { test } from 'node:test';
import assert from 'node:assert/strict';

// majiang 是開發用套件：沒有 npm install 就跳過
const missing = (e) => { if (e.code === 'ERR_MODULE_NOT_FOUND' && /@kobalab/.test(e.message)) return {}; throw e; };
const { default: AI } = await import('@kobalab/majiang-ai').catch(missing);
const { riichiRule, RIICHI_RULE_KEYS } = await import('../../scripts/riichi-lab/rule.js').catch(missing);
const { playRiichiMatch } = await import('../../scripts/riichi-lab/match.js').catch(missing);
const skip = AI && playRiichiMatch ? false : '沒有安裝 @kobalab 的套件';

test('riichiRule：預設值是日麻規則，覆寫會生效', { skip }, () => {
  const r = riichiRule();
  assert.equal(r['場数'], 2);
  assert.equal(r['赤牌'].m, 1);
  const r2 = riichiRule({ '場数': 0, '赤牌': { m: 0, p: 0, s: 0 } });
  assert.equal(r2['場数'], 0);
  assert.equal(r2['赤牌'].p, 0);
});

test('riichiRule：未知的開關會報錯，不會被靜默忽略', { skip }, () => {
  assert.throws(() => riichiRule({ '不存在的開關': 1 }), /未知的日麻規則開關/);
  assert.ok(RIICHI_RULE_KEYS.includes('場数'));
});

test('playRiichiMatch：四家 AI 打完一局戦，排名與點數合理', { timeout: 120000, skip }, () => {
  const players = [new AI(), new AI(), new AI(), new AI()];
  const res = playRiichiMatch({ players, rule: { '場数': 0 } });

  assert.deepEqual([...res.rank].sort(), [1, 2, 3, 4]);
  assert.equal(res.point.length, 4);
  assert.ok(res.hands >= 1); // 莊家連莊會再打一局，不一定剛好 1 局
  assert.equal(res.defen.reduce((a, b) => a + b, 0), 100000);
  // majiang-core 回傳的是 toFixed(1) 字串（單位：千點），總和應為 0（容許捨入誤差）
  const sum = res.point.reduce((a, b) => a + Number(b), 0);
  assert.ok(Math.abs(sum) < 0.05, `點數總和應為 0，實際 ${sum}`);
});

test('playRiichiMatch：座位數不是 4 會報錯', { skip }, () => {
  assert.throws(() => playRiichiMatch({ players: [new AI()] }), /正好 4 個/);
});
