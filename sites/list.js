// @ts-check
/** 可以「開啟」的網站：怎麼稱呼、登入頁在哪、遊戲視窗的標題、接手時用什麼選項打。還沒有轉接層的網站也能先列進來，只會開視窗。 */

/**
 * @typedef {Object} SiteEntry
 * @property {string} id          sites/ 底下的資料夾
 * @property {string[]} names     稱呼，第一個拿來顯示
 * @property {string} url         登入、進遊戲的那一頁
 * @property {string} [play]      直接進遊戲的那一頁（登入過才進得去，沒登入會自己轉到登入頁）；沒寫就開 url
 * @property {string} [home]      官網標題的開頭：從登入頁回到這裡就是登入完了
 * @property {string} title       遊戲視窗的標題開頭（跟轉接層的 window.title 一樣）；還不知道就是空字串
 * @property {string[]} options   接手時給 scripts/live.js 的選項；使用者自己寫的優先
 * @property {boolean} [next]     還不能自動打，但排在下一個支援
 * @property {boolean} [solo]     使用者自己玩的：只開視窗，不自動接手（要看畫面打就另外跑 scripts/live.js）
 * @property {boolean} [riichi]   日本麻將：選單上另外一排
 * @property {boolean} [modes]    選單上能不能選打多大的桌
 * @property {string} [icon]      官方圖示（App Store）：選單直接從那裡載入，不存進 repo；載不到就畫自己的
 */
/** @type {readonly SiteEntry[]} */
export const SITES = Object.freeze([
  { id: 'godcome', names: ['神來也', 'gamesofa'], url: 'https://www.gamesofa.com/mj/', play: 'https://www.gamesofa.com/mj/html5_pc/?openGame=5', home: '麻將│神來也16張麻將', title: '神來也麻將', options: ['--stakes', 'min'], modes: true, icon: 'https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/9c/56/a5/9c56a558-eb0a-363a-d573-88f8d4b01471/AppIcon-1x_U007emarketing-0-11-0-85-220-0.png/512x512bb.jpg' },
  { id: 'mingxing', names: ['明星三缺一', '三缺一', 'gametower'], url: 'https://www.gametower.com.tw/Games/FreePlay/Mj/star31/', title: '', options: [], next: true, icon: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/b2/56/34/b25634c5-7d61-f298-3bea-e0ec29f5678a/StarMJ-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg' },
  { id: 'sandbox', names: ['沙盒'], url: 'http://127.0.0.1:8790/', title: '台灣十六張麻將沙盒', options: [] },
  // 日本麻將：練習用的沙盒可以自己玩；線上遊戲還不能自動打，先放入口
  { id: 'riichisandbox', names: ['日麻沙盒', '日本麻將沙盒'], url: 'http://127.0.0.1:8790/riichi.html', title: '日本麻將沙盒', options: [], solo: true, riichi: true },
  { id: 'majsoul', names: ['雀魂', 'maj-soul'], url: 'https://game.maj-soul.com/1/', title: '', options: [], riichi: true, icon: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/e6/24/a0/e624a044-8015-10a9-6e81-6a5716d1d50d/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg' },
  { id: 'tenhou', names: ['天鳳'], url: 'https://tenhou.net/3/', title: '', options: [], riichi: true, icon: 'https://is1-ssl.mzstatic.com/image/thumb/Purple116/v4/8a/7a/87/8a7a8776-0fbd-9607-e3d4-4a35db51a806/AppIcon-0-0-1x_U007emarketing-0-10-0-85-220.png/512x512bb.jpg' },
  { id: 'riichicity', names: ['麻雀一番街', '一番街'], url: 'https://www.mahjong-jp.com/', title: '', options: [], riichi: true, icon: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/a7/e0/5c/a7e05c5c-c44f-5ae5-0220-1dfad6396f47/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg' },
  { id: 'segamj', names: ['MJ 麻雀', 'セガ', 'sega'], url: 'https://sega-mj.com/', title: '', options: [], riichi: true, icon: 'https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/42/2e/fc/422efced-4c0f-bb69-085a-573ae62b376d/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg' },
  { id: 'konamimfc', names: ['麻雀格闘倶楽部', '麻雀格鬥俱樂部', 'konami'], url: 'https://p.eagate.573.jp/game/eacloud/p/common/top.html', title: '', options: [], riichi: true, icon: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/74/10/2a/74102a37-553c-55f2-14db-6c60965b81c2/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg' },
]);

/** 3 缺 1、三缺一都有人寫；空白、大小寫不管 @param {string} s */
const plain = (s) => s.toLowerCase().replace(/\s/g, '').replace(/3/g, '三').replace(/1/g, '一');

/** 這句話說的是哪個網站（「開啟神來也」）；沒說到、或說到兩個都回 null，不猜。「日麻沙盒」裡面也有「沙盒」：取比較長的那個 @param {string} said @param {readonly SiteEntry[]} [sites] */
export function findSite(said, sites = SITES) {
  const text = plain(said), hits = sites.flatMap((site) => { const said = [site.id, ...site.names].map(plain).filter((n) => text.includes(n)).sort((a, b) => b.length - a.length)[0]; return said ? [{ site, said }] : []; });
  // 拿掉比較長的名字之後還說得到，才算真的說了兩個
  const own = hits.filter((h) => hits.every((o) => o === h || !o.said.includes(h.said) || text.split(o.said).join(' ').includes(h.said)));
  return own.length === 1 ? own[0].site : null;
}
