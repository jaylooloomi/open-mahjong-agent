// 比對執行緒：收到一批特徵向量，回傳每個的最像牌（跟 classify 一模一樣，只是分到多條執行緒一起算）
import { parentPort, workerData } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { train, classify } from './hand.mjs';
const T = train(JSON.parse(readFileSync('output/real/labels.json', 'utf8')), 'output/real/shots');
parentPort.on('message', ({ id, buf, L }) => {
  const a = new Float64Array(buf), n = a.length / L, out = [];
  for (let i = 0; i < n; i++) { const r = classify(T, a.subarray(i * L, (i + 1) * L)); out.push([r.label, r.score, r.margin]); }
  parentPort.postMessage({ id, out });
});
parentPort.postMessage({ ready: true });
