// 等到「不是輪到自己、也沒有吃碰選單」才結束（給重開前用）：最多等 60 秒
import { Screen } from '../../platform/windows/screen.js'; import { buttons } from './buttons.mjs'; import { trainCached } from './tcache.mjs'; import { makeReader } from './reader.mjs';
const R = makeReader(trainCached()); const s = new Screen(); const h = await s.findWindow('神來也麻將'); const t0 = Date.now();
while (Date.now() - t0 < 60000) { const im = (await s.captureWindow(h)).img; if (!buttons(im) && !R.readHand(im).drawn) { console.log('可以重開'); process.exit(0); } await new Promise((r) => setTimeout(r, 200)); }
console.log('等太久'); process.exit(1);
