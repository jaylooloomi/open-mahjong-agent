// @ts-check
/**
 * 日本麻將的資料型別（只有說明）。共用的部分見 ../contracts.js，這裡是多出來或不一樣的：
 *
 * 觀察（Observation）多 dora（翻開的寶牌指示牌 id）；seats[] 的 ready 多 double、ippatsu，多 furiten（自己看得到）；
 * match 多 honba、deposits、points（四家現在的點數）、placement（打完後的名次與總分）。
 */

/**
 * @typedef {(
 *   {type:'discard', tile:number, ready?:boolean} | {type:'tsumo'} | {type:'abort'} | {type:'concealedKong', kind:number} | {type:'addedKong', kind:number} |
 *   {type:'ron'} | {type:'pong'} | {type:'kong'} | {type:'chow', base:number, tiles?:number[]} | {type:'pass'} | {type:'draw'}
 * )} Action   chow 的 tiles 可以指定用哪兩張（有赤寶牌時）；不給就先用赤的
 *
 * @typedef {{type:'chow'|'pong'|'kong', kong:'exposed'|'concealed'|'added'|null, tiles:number[], claimedTile:number|null, fromSeat:number|null}} Meld
 *
 * @typedef {Object} Player
 * @property {number} seat
 * @property {number} wind
 * @property {number[]} hand
 * @property {number|null} drawn
 * @property {Meld[]} melds
 * @property {{tile:number, claimed:boolean, readyDeclared:boolean, fromDrawn:boolean}[]} discards
 * @property {{declared:boolean, double:boolean, ippatsu:boolean}} ready
 * @property {boolean} paid            立直棒放了沒
 * @property {boolean} passed          同巡振聽
 * @property {boolean} passedForever   立直後放過
 * @property {number} drawCount
 * @property {{seat:number, yaku:string}|null} liable  包牌
 *
 * @typedef {{seat:number, score:import('./scoring.js').Score, payments:{from:number,to:number,amount:number}[], points:number, liable:number|null}} WinDetail
 *
 * @typedef {Object} HandResult
 * @property {'win'|'draw'} type
 * @property {string|null} reason      流局的原因
 * @property {number|null} winner      好幾家一起胡時是最靠近放槍者的下家；全部在 wins
 * @property {'tsumo'|'ron'|'robKong'|null} winType
 * @property {number|null} loser
 * @property {number|null} tile
 * @property {import('./scoring.js').YakuItem[]} items
 * @property {number} tai              翻數
 * @property {number} dealerTai
 * @property {WinDetail[]} wins
 * @property {{from:number,to:number,amount:number}[]} payments
 * @property {number[]} deltas         四家這局的點數變動（含自己放的立直棒、收走的立直棒）
 * @property {number[]} netDeltas
 * @property {number} fee
 * @property {number} collected        贏家收走幾根立直棒
 * @property {number} honba
 * @property {number[]} dora
 * @property {number[]} ura
 * @property {boolean[]} shown         誰的手牌亮出來
 * @property {boolean[]} tenpai
 * @property {number[]} [nagashi]
 * @property {{hand:number[], melds:Meld[], flowers:number[]}[]} revealed
 */
export {};
