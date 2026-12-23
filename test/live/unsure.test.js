// @ts-check
/** 看不清楚時的保守做法（F3）：搬自舊主控 Advisor.fallback 的測試。先等，等太久就打剛摸的那張、不吃不碰，免得超時被代打。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createController } from '../../src/live/controller.js';
import { X, fakeTable, runFor, table } from './helpers.js';

test('輪到自己、手牌一直認不全、看得到剛摸的那張：先等，等太久就打剛摸的那張', async () => {
  const fake = fakeTable({ look: () => table({ hand: '1m 2m 3m ? 5p 6p 7p 7p 9p 1s 2s 3s E E N C', drawn: '5p', prompt: 'turn', wall: 40 }) });
  const c = createController({ adapter: fake.adapter, io: fake.io });
  await runFor(c, fake, 1500);
  assert.deepEqual(fake.clicks, [], '先等看清楚');
  await runFor(c, fake, 4000);
  assert.equal(fake.clicks[0]?.x, 2000, '摸牌的位置');
});

test('別人打的牌能吃碰、手牌卻認不全：按「不要」', async () => {
  const fake = fakeTable({ look: () => table({ hand: '1m 2m 3m ? 5p 6p 7p 7p 9p 1s 2s 3s E E N C', prompt: 'claim', buttons: 'chow pong pass', last: [3, '7p'], wall: 40 }) });
  await runFor(createController({ adapter: fake.adapter, io: fake.io }), fake, 2000);
  assert.equal(fake.clicks[0]?.x, X.pass);
});
