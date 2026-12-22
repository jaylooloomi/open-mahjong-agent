// 背景執行緒：一直讀上家／下家／對家副露（一次要好幾秒），讀完回傳；主程式打牌時完全不用等
import { parentPort } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { train } from './hand.mjs';
import { makeReader } from './reader.mjs';
import { readLeftMelds, readRightMelds3 } from './sidemelds.mjs';
const T = train(JSON.parse(readFileSync('output/real/labels.json', 'utf8')), 'output/real/shots');
const R = makeReader(T);
parentPort.on('message', ({ width, height, data }) => {
  const im = { width, height, data: new Uint8ClampedArray(data) };
  const t0 = Date.now();
  let L = [], Rt = [], Tp = [];
  try { L = readLeftMelds(T, im).groups; Rt = readRightMelds3(T, im).groups; Tp = R.readTopMelds(im); } catch (e) { parentPort.postMessage({ error: String(e) }); return; }
  parentPort.postMessage({ L, R: Rt, T: Tp, ms: Date.now() - t0 });
});
parentPort.postMessage({ ready: true });
