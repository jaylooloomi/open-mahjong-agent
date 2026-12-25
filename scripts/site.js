// @ts-check
/** 介紹網站：把 site/ 和兩個單檔沙盒放在一起，產生可以直接上傳的 output/site/。用法：node scripts/site.js */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (/** @type {string} */ p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), OUT = at('output/site');
rmSync(OUT, { recursive: true, force: true });
cpSync(at('site'), OUT, { recursive: true });
// 素材網址帶上內容的版本：改版後瀏覽器不會拿暫存的舊樣式配新網頁
const version = (/** @type {string} */ file) => createHash('sha256').update(readFileSync(`${OUT}/assets/${file}`)).digest('hex').slice(0, 10);
for (const page of ['index.html', 'en/index.html']) {
  const html = readFileSync(`${OUT}/${page}`, 'utf8');
  writeFileSync(`${OUT}/${page}`, html.replace(/(assets\/([\w.-]+))"/g, (_, url, file) => `${url}?v=${version(file)}"`));
}
mkdirSync(`${OUT}/play`);
for (const f of ['index.html', 'riichi.html']) cpSync(at(f), `${OUT}/play/${f}`);
console.log(OUT);
