// 測試用的壞策略：illegal 亂答、crash 當掉、hang 不回答、text 回傳不是 JSON、ok 一律摸切／跳過
import { createInterface } from 'node:readline';
const mode = process.argv[2];
let n = 0;
createInterface({ input: process.stdin }).on('line', (line) => {
  const e = JSON.parse(line);
  if (e.type !== 'request_action') return;
  n++;
  const cuts = e.possible_actions.filter((a) => a.type === 'dahai'), ok = cuts.length ? cuts.find((a) => a.tsumogiri) ?? cuts[0] : { type: 'none' };
  if (n === 3) {
    if (mode === 'crash') process.exit(3);
    if (mode === 'hang') return;
    if (mode === 'text') { console.log('hello'); return; }
    if (mode === 'illegal') { console.log(JSON.stringify({ type: 'dahai', pai: '9z', tsumogiri: false, seq: e.seq })); return; }
    if (mode === 'error') { console.log(JSON.stringify({ type: 'error', message: 'x', seq: e.seq })); return; }
  }
  console.log(JSON.stringify({ ...ok, seq: e.seq, ...(mode === 'fill' ? { fill: '測試' } : {}) }));
});
