// 舊主控 play.mjs 用的：調成神來也的大小。play.mjs 在重構階段 7 刪掉時一起刪
import { fitWindow as fit } from '../../platform/windows/resize.js';
import { FRAME } from '../../sites/godcome/layout.js';
export const fitWindow = (s, h, log = console.log) => fit(s, h, FRAME, log);
