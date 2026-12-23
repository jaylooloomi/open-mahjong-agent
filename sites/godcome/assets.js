// @ts-check
/**
 * 神來也的樣板（都在 assets/，從截圖裁下來的小圖；index.json 記每張原本的位置）。
 * 裁切圖貼回 1053×812 的原位再給辨識程式用，座標就跟整張截圖一樣。
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { loadPng, placeAt } from '../../platform/png.js';

/** @typedef {import('../../src/assist/image.js').Image} Image */
/** @typedef {{file:string, at:[number, number], hand:(string|null)[], drawn:string|null, pop?:{cx:number, cy:number, label:string}}} TileShot */

const DIR = new URL('./assets/', import.meta.url);
/** 視窗內容區大小：所有位置都是在這個大小量的 */
export const FRAME = Object.freeze({ width: 1053, height: 812 });

/** @type {{tiles: TileShot[], glyphs: Record<string, {file:string, at?:[number, number]}>}} */
export const INDEX = JSON.parse(readFileSync(new URL('index.json', DIR), 'utf8'));

/** @type {Map<string, Image>} */
const cache = new Map();

/** 一張字形樣板，貼回整張畫面的原位 @param {string} name @returns {Image} */
export function glyph(name) {
  let im = cache.get(name);
  if (!im) {
    const g = INDEX.glyphs[name];
    if (!g?.at) throw new Error(`沒有這個樣板：${name}`);
    im = placeAt(loadPng(new URL(g.file, DIR)), g.at, FRAME.width, FRAME.height);
    cache.set(name, im);
  }
  return im;
}

/** 原尺寸的小圖（大廳、選桌頁的縮圖，莊家方塊） @param {string} name @returns {Image} */
export const picture = (name) => loadPng(new URL(INDEX.glyphs[name].file, DIR));

/** 學牌面用的手牌截圖（標註在 index.json） @returns {{im: Image, shot: TileShot}[]} */
export const tileShots = () => INDEX.tiles.map((shot) => ({ im: placeAt(loadPng(new URL(shot.file, DIR)), shot.at, FRAME.width, FRAME.height), shot }));

/** 樣板 JSON（數字、花） @param {string} name */
export const readJson = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8'));

/** 牌面樣板來源的指紋：圖或標註有改就要重算快取 */
export function tilesStamp() {
  const h = createHash('sha1').update(JSON.stringify(INDEX.tiles));
  for (const t of INDEX.tiles) h.update(readFileSync(new URL(t.file, DIR)));
  return h.digest('hex');
}
