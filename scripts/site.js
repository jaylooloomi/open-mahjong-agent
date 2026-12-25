// @ts-check
/** 介紹網站：把 site/ 和兩個單檔沙盒放在一起，產生可以直接上傳的 output/site/。用法：node scripts/site.js */
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (/** @type {string} */ p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), OUT = at('output/site');
rmSync(OUT, { recursive: true, force: true });
cpSync(at('site'), OUT, { recursive: true });
mkdirSync(`${OUT}/play`);
for (const f of ['index.html', 'riichi.html']) cpSync(at(f), `${OUT}/play/${f}`);
console.log(OUT);
