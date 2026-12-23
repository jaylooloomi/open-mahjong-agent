// 樣板快取：train() 要讀幾百張截圖、算好幾秒；算一次存成檔案，之後各執行緒直接讀檔。
// 樣板圖或標註有改（內容指紋不同）就自動重算。
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { tilesStamp } from '../../sites/godcome/assets.js';
import { DATA } from './paths.mjs';
import { train } from './hand.mjs';
const FILE = `${DATA}/cache/templates.bin`;
export function trainCached() {
  const stamp = `${tilesStamp()}|v2`;
  if (existsSync(FILE)) {
    try {
      const buf = readFileSync(FILE); const hl = buf.readUInt32LE(0); const head = JSON.parse(buf.subarray(4, 4 + hl).toString('utf8'));
      if (head.stamp === stamp) {
        const data = new Float64Array(buf.buffer.slice(buf.byteOffset + 4 + hl + ((8 - ((4 + hl) % 8)) % 8)));
        const T = {}; let off = 0; for (const [lab, n] of head.counts) { T[lab] = []; for (let i = 0; i < n; i++) { T[lab].push(data.subarray(off, off + head.L)); off += head.L; } }
        return T;
      }
    } catch { /* 壞掉就重算 */ }
  }
  const T = train();
  const counts = Object.entries(T).map(([k, v]) => [k, v.length]); const L = Object.values(T)[0][0].length;
  const head = Buffer.from(JSON.stringify({ stamp, counts, L }), 'utf8'); const pad = (8 - ((4 + head.length) % 8)) % 8;
  const flat = new Float64Array(counts.reduce((a, [, n]) => a + n, 0) * L); let off = 0; for (const vs of Object.values(T)) for (const v of vs) { flat.set(v, off); off += L; }
  const len = Buffer.alloc(4); len.writeUInt32LE(head.length);
  // 先寫暫存檔再改名：好幾條執行緒同時算也不會讀到寫一半的檔
  const tmp = `${FILE}.${process.pid}.${Math.random().toString(36).slice(2)}`; writeFileSync(tmp, Buffer.concat([len, head, Buffer.alloc(pad), Buffer.from(flat.buffer)])); renameSync(tmp, FILE);
  return T;
}
