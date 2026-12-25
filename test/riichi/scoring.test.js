// @ts-check
/** 計分：跟獨立開發的 Python mahjong 算出來的答案一樣（資料怎麼來見 scripts/riichi/reference.py） */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compare } from './reference.js';

test('600 手已知答案：翻、符、點數、役都一樣', () => {
  const rows = readFileSync(new URL('./reference.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(rows.length, 600);
  for (const row of rows) assert.equal(compare(row), null, JSON.stringify(row));
});
