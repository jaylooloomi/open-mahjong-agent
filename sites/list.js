// @ts-check
/** 可以「開啟」的網站：怎麼稱呼、登入頁在哪、遊戲視窗的標題、接手時用什麼選項打。還沒有轉接層的網站也能先列進來，只會開視窗。 */

/**
 * @typedef {Object} SiteEntry
 * @property {string} id          sites/ 底下的資料夾
 * @property {string[]} names     稱呼，第一個拿來顯示
 * @property {string} url         登入、進遊戲的那一頁
 * @property {string} title       遊戲視窗的標題開頭（跟轉接層的 window.title 一樣）；還不知道就是空字串
 * @property {string[]} options   接手時給 scripts/live.js 的選項；使用者自己寫的優先
 * @property {boolean} [modes]    選單上能不能選打多大的桌
 * @property {string} [icon]      官方圖示（App Store）：選單直接從那裡載入，不存進 repo；載不到就畫自己的
 */
/** @type {readonly SiteEntry[]} */
export const SITES = Object.freeze([
  { id: 'godcome', names: ['神來也', 'gamesofa'], url: 'https://www.gamesofa.com/mj/', title: '神來也麻將', options: ['--stakes', 'max'], modes: true, icon: 'https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/9c/56/a5/9c56a558-eb0a-363a-d573-88f8d4b01471/AppIcon-1x_U007emarketing-0-11-0-85-220-0.png/512x512bb.jpg' },
  { id: 'mingxing', names: ['明星三缺一', '三缺一', 'gametower'], url: 'https://www.gametower.com.tw/Games/FreePlay/Mj/star31/', title: '', options: [], icon: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/b2/56/34/b25634c5-7d61-f298-3bea-e0ec29f5678a/StarMJ-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg' },
  { id: 'sandbox', names: ['沙盒'], url: 'http://127.0.0.1:8790/', title: '台灣十六張麻將沙盒', options: [] },
]);

/** 3 缺 1、三缺一都有人寫；空白、大小寫不管 @param {string} s */
const plain = (s) => s.toLowerCase().replace(/\s/g, '').replace(/3/g, '三').replace(/1/g, '一');

/** 這句話說的是哪個網站（「開啟神來也」）；沒說到、或說到兩個都回 null，不猜 @param {string} said @param {readonly SiteEntry[]} [sites] */
export function findSite(said, sites = SITES) {
  const text = plain(said), hits = sites.filter((s) => [s.id, ...s.names].some((n) => text.includes(plain(n))));
  return hits.length === 1 ? hits[0] : null;
}
