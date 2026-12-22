// 背景執行緒：讀副露。每條執行緒只負責一家（workerData.seat：L 上家、R 下家、T 對家、O 自己），三家同時讀，主程式打牌時完全不用等
import { parentPort, workerData } from 'node:worker_threads';
import { makeReader } from './reader.mjs';
import { readLeftMelds, readRightMelds3 } from './sidemelds.mjs';
import { trainCached } from './tcache.mjs';
import { readMelds } from './hand.mjs';
const T = trainCached();
const seat = workerData?.seat ?? 'all';
const R = seat === 'T' || seat === 'all' ? makeReader(T) : null;
const READ = { L: (im) => readLeftMelds(T, im).groups, R: (im) => readRightMelds3(T, im).groups, T: (im) => R.readTopMelds(im), O: (im) => readMelds(T, im).map((g) => g.map((x) => x.label)) };
parentPort.on('message', ({ width, height, data, gen, sig }) => {
  const im = { width, height, data: new Uint8ClampedArray(data) };
  const t0 = Date.now(); const out = {};
  try { for (const k of seat === 'all' ? ['L', 'R', 'T'] : [seat]) out[k] = READ[k](im); } catch (e) { parentPort.postMessage({ error: String(e), gen }); return; }
  parentPort.postMessage({ ...out, ms: Date.now() - t0, gen, sig });
});
parentPort.postMessage({ ready: true });
