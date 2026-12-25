// @ts-check
/**
 * 保護規則，一條一個檔，照編號順序執行。都是實戰吃過虧的，搬移時一條都不能少。
 * stage：intent 改掉或擋下電腦的決定；memory／view 決定記憶怎麼用；click 擋下要點的地方；capture 截圖失敗。
 */
import * as g01 from './g01-self-draw.js';
import * as g02 from './g02-claim-win.js';
import * as g03 from './g03-no-pass-after-win.js';
import * as g04 from './g04-ready-concealed-kong.js';
import * as g05 from './g05-wait-for-draw.js';
import * as g06 from './g06-ready-added-kong.js';
import * as g07 from './g07-ready-confirmed.js';
import * as g08 from './g08-new-hand.js';
import * as g09 from './g09-melds-twice.js';
import * as g10 from './g10-after-claim.js';
import * as g11 from './g11-stakes.js';
import * as g12 from './g12-never-pay.js';
import * as g13 from './g13-capture-retry.js';
import * as g14 from './g14-min-coins.js';
import * as g15 from './g15-cancel-auto.js';

/** @typedef {import('../table-state.js').Intent} Intent */
/** @typedef {{now:number, readyWait:number, stakes:import('../table-state.js').StakesRule|null, minCoins:number, once?:boolean, live?:boolean, scroll?:boolean, pace?:number, autoDrop?:boolean, isWin?:(counts:number[], need:number) => boolean, winSoon?:number}} Settings  stakes：null 是這種麻將不分底台；isWin、winSoon 見 games.js；live：真的會點（false 只顯示建議）；scroll：選桌清單可以捲動；pace：這桌想牌時間比較短，等待時間乘上這個 */
/** 回原本的 intent＝不管；回 null＝這種動作不能做，重想一個；回別的 intent＝改做那個 @typedef {(intent:Intent, view:import('../view.js').View, memory:import('../memory.js').Memory, o:Settings) => Intent|null} IntentPolicy */

export const POLICIES = Object.freeze([g01, g02, g03, g04, g05, g06, g07, g08, g09, g10, g11, g12, g13, g14, g15]);
/** @type {readonly {id:string, title:string, apply:IntentPolicy}[]} */
export const INTENT_POLICIES = Object.freeze([g01, g02, g03, g04, g05, g06, g07, g11, g14, g15]);
