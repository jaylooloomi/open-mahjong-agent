// 樣板快取：train() 要讀幾百張截圖、算好幾秒；算一次存成檔案，之後各執行緒直接讀檔。
// labels.json 或 shots 資料夾有變（修改時間）就自動重算。
import { readFileSync, writeFileSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { train } from './hand.mjs';
const FILE = 'output/real/cache/templates.bin';
export function trainCached(labelsPath = 'output/real/labels.json', dir = 'output/real/shots') {
  const stamp = `${statSync(labelsPath).mtimeMs}|${statSync(dir).mtimeMs}|v1`;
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
  const T = train(JSON.parse(readFileSync(labelsPath, 'utf8')), dir);
  const counts = Object.entries(T).map(([k, v]) => [k, v.length]); const L = Object.values(T)[0][0].length;
  const head = Buffer.from(JSON.stringify({ stamp, counts, L }), 'utf8'); const pad = (8 - ((4 + head.length) % 8)) % 8;
  const flat = new Float64Array(counts.reduce((a, [, n]) => a + n, 0) * L); let off = 0; for (const vs of Object.values(T)) for (const v of vs) { flat.set(v, off); off += L; }
  const len = Buffer.alloc(4); len.writeUInt32LE(head.length); mkdirSync('output/real/cache', { recursive: true });
  writeFileSync(FILE, Buffer.concat([len, head, Buffer.alloc(pad), Buffer.from(flat.buffer)]));
  return T;
}
