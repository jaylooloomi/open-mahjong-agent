import fs from 'node:fs';
const files = process.argv.slice(2);
const all = files.flatMap((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
const byHand = new Map();
for (const r of all) { if (!byHand.has(r.h)) byHand.set(r.h, []); byHand.get(r.h).push(r); }
let added = 0, skipped = 0;
for (const [h, rs] of byHand) {
  const p = new URL(`../../src/core/taiwan/scripts/video-hand${h}.js`, import.meta.url);
  const lines = fs.readFileSync(p, 'utf8').split('\n');
  for (const r of rs) {
    const F = 59.711; r.path = r.path.filter(([t]) => Math.round(t * F) < Math.round(r.at * F));
    if (r.path.length < 3) { skipped++; continue; }
    const i = lines.findIndex((l) => {
      const m = l.match(/^\s*\[([^,]+), 0, '(discard|discardReady)', '([^']*)'/);
      return m && Math.abs(Function(`return (${m[1]})`)() - r.at) < 1e-6;
    });
    if (i < 0) throw new Error(`找不到 ${h} ${r.at}`);
    if (lines[i].includes('dragPath')) continue;
    const dp = `dragPath: [${r.path.map(([t, x, y]) => `[${t.toFixed(3)}, ${x}, ${y}]`).join(', ')}]`;
    const m = lines[i].match(/^(\s*\[[^,]+, 0, '(?:discard|discardReady)', '[^']*')(, \{ (.*?) \})?\](.*)$/);
    if (!m) throw new Error(`格式不認得 ${lines[i]}`);
    lines[i] = m[2] ? `${m[1]}, { ${m[3]}, ${dp} }]${m[4]}` : `${m[1]}, { ${dp} }]${m[4]}`;
    added++;
  }
  fs.writeFileSync(p, lines.join('\n'));
}
console.log({ added, skipped });
