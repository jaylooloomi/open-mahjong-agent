// @ts-check
/** 台灣麻將打出來的牌局要跟「標準答案」一模一樣（見 taiwan.js） */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CASES, expected, fingerprint } from './taiwan.js';

const want = expected();
for (const { name, config } of CASES) test(`台灣麻將跟標準答案一樣：${name}`, async () => assert.deepEqual(await fingerprint(config), want[name]));
test('標準答案沒有多也沒有少', () => assert.deepEqual(Object.keys(want), CASES.map((c) => c.name)));
