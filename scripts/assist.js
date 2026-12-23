#!/usr/bin/env node
// @ts-check
/**
 * 看沙盒畫面打牌的舊指令：換成現在的程式去跑，自己不做事。
 *
 *   node scripts/assist.js                   → node scripts/live.js --site sandbox --watch    只顯示建議
 *   node scripts/assist.js --auto            → node scripts/live.js --site sandbox --click    自動點
 *   node scripts/assist.js --verify …        → node scripts/sandbox-verify.js …              跟直接接後端的電腦比對
 */
const [node, , ...rest] = process.argv;
if (rest.includes('--verify')) {
  process.argv = [node, 'scripts/sandbox-verify.js', ...rest.filter((k) => k !== '--verify' && k !== '--auto')];
  await import('./sandbox-verify.js');
} else {
  process.argv = [node, 'scripts/live.js', '--site', 'sandbox', rest.includes('--auto') ? '--click' : '--watch', ...rest.filter((k) => k !== '--auto')];
  await import('./live.js');
}
