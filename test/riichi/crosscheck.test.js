// @ts-check
/** 跟 majiang-core 逐步對照。majiang-core 是開發用套件：沒有 npm install 就跳過 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

const lab = await import('../../scripts/riichi-lab/crosscheck.js').catch((e) => { if (e.code === 'ERR_MODULE_NOT_FOUND' && /@kobalab/.test(e.message)) return null; throw e; });

test('同一副牌山、同樣的決定：每一步的合法動作、每一局的點數、最後的名次都一樣', { skip: !lab && '沒有安裝 @kobalab/majiang-core' }, () => {
  const stats = /** @type {any} */ (lab).crosscheck({ matches: 12, seed: 'test' });
  assert.ok(stats.hands > 40 && stats.steps > 3000, JSON.stringify(stats));
});
