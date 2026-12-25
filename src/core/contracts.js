// @ts-check
/**
 * 邏輯層與渲染層之間的資料契約（只有型別說明與常數，沒有執行邏輯）。
 *
 * 規則：
 *   - src/core、src/ai 只產生這些純資料，不碰 DOM、計時器或畫布。
 *   - src/view 只讀這些資料產生畫面，不修改牌局狀態。
 *   - 兩邊透過 runtime 層組裝，實作由 DI 容器注入（見 src/di）。
 *
 * 座位 seat 是 0..3 的固定編號，行牌順序 0→1→2→3→0（逆時針）。
 * 對觀看者 viewer 而言：下家 = (viewer+1)%4 坐右邊，對家 = (viewer+2)%4 坐上方，
 * 上家 = (viewer+3)%4 坐左邊。畫面相對位置 = (seat - viewer + 4) % 4：0 下、1 右、2 上、3 左。
 */

export const PHASE = Object.freeze({
  DEAL: 'deal',
  TURN: 'turn',
  CLAIM: 'claim',
  ROB_KONG: 'robKong',
  END: 'end',
});

export const ACTION = Object.freeze({
  DISCARD: 'discard',
  TSUMO: 'tsumo',
  CONCEALED_KONG: 'concealedKong',
  ADDED_KONG: 'addedKong',
  RON: 'ron',
  PONG: 'pong',
  KONG: 'kong',
  CHOW: 'chow',
  PASS: 'pass',
  DRAW: 'draw',
});

/** 快速聊天的固定短句（runtime 依序號送出，畫面列成選單）。 */
export const CHAT_PHRASES = Object.freeze(['快一點啦！', '這把我要胡了', '好牌！', '手氣真好', '再來一將', '謝謝放槍～']);
/** 快速聊天的貼圖（影片特效開著時出現在短句下面）：選單上的字與三張一組的貼圖（圖案見 view/stickers.js） */
export const CHAT_STICKERS = Object.freeze([
  Object.freeze({ label: '貼圖：神來了', kinds: Object.freeze(['god', 'tile', 'come']) }),
  Object.freeze({ label: '貼圖：好久喔', kinds: Object.freeze(['long', 'feed', 'grr']) }),
  Object.freeze({ label: '貼圖：打牌囉', kinds: Object.freeze(['play', 'come', 'tile']) }),
  Object.freeze({ label: '貼圖：哭哭', kinds: Object.freeze(['cry', 'grr', 'feed']) }),
]);

/**
 * @typedef {(
 *   {type:'discard', tile:number, ready?:boolean} |
 *   {type:'tsumo'} |
 *   {type:'concealedKong', kind:number} |
 *   {type:'addedKong', kind:number} |
 *   {type:'ron'} |
 *   {type:'pong'} |
 *   {type:'kong'} |
 *   {type:'chow', base:number} |
 *   {type:'pass'} |
 *   {type:'draw'}
 * )} Action
 * discard 的 ready=true 表示打出這張牌同時宣告聽牌。
 * chow 的 base 是順子最小的牌種，例如吃成 345 萬時 base = 2（3m 的牌種）。
 * kong 是槓別人打出的牌（明槓）；concealedKong 暗槓；addedKong 加槓（補槓）。
 * draw 只在牌局開了 drawStep 時出現：由執行環境決定何時讓下一家摸牌，不會交給 Agent。
 */

/**
 * @typedef {Object} DecisionRequest
 * @property {'turn'|'claim'|'robKong'|'draw'} kind  turn：自己摸牌或吃碰後；claim：別人打牌後；robKong：別人加槓時可搶槓；draw：等下一家摸牌（drawStep）
 * @property {number} seat
 * @property {Action[]} options               所有合法動作（含 pass，turn 時不含 pass）
 * @property {number|null} tile               claim / robKong 時可取的那張牌 id
 * @property {number|null} fromSeat           claim / robKong 時出牌或加槓的座位
 * @property {number[]} forbiddenDiscards     吃碰後不能打的牌 id（已從 options 排除，供畫面標示）
 */

/**
 * @typedef {Object} MeldView
 * @property {'chow'|'pong'|'kong'} type
 * @property {'exposed'|'concealed'|'added'|null} kong  槓的種類；非槓為 null
 * @property {(number|null)[]} tiles  實體牌 id，順序即畫面由左到右；null = 對其他人蓋住的暗槓牌
 * @property {number|null} claimedTile  從別人取得的那張牌 id（暗槓為 null）
 * @property {number|null} fromSeat     那張牌來自哪個座位
 */

/**
 * @typedef {Object} DiscardView
 * @property {number} tile
 * @property {boolean} claimed        已被吃碰槓胡拿走（畫面上通常不再顯示或淡化）
 * @property {boolean} readyDeclared  打這張時宣告聽牌（畫面可橫放或標記）
 * @property {boolean} [fromDrawn]   打的是剛摸的那張（摸切）；false = 從手牌裡打（手切，吃碰後打的也算）。畫面上看得到，電腦可以參考
 */

/**
 * @typedef {Object} SeatView
 * @property {number} seat
 * @property {string} name
 * @property {number} wind              門風 0 東 1 南 2 西 3 北
 * @property {boolean} isDealer
 * @property {number} score             本將累計輸贏
 * @property {number} concealedCount    暗手張數（含剛摸到的牌）
 * @property {number[]|null} hand       暗手實體 id（已排序，不含 drawn）；看不到時為 null
 * @property {number|null} drawn        剛摸到的牌 id（只有自己或公開時可見）
 * @property {boolean} hasDrawnTile     是否有一張分開放的「剛摸／待打」牌（所有人可見，供版面留空位）
 * @property {MeldView[]} melds         明牌組，依成立順序
 * @property {number[]} flowers         花牌 id，依取得順序
 * @property {DiscardView[]} discards   牌河，依打出順序
 * @property {{declared:boolean, earth:boolean}} ready  是否已宣告聽牌；earth = 地聽
 * @property {boolean} autoPlay         是否由電腦代打
 */

/**
 * @typedef {Object} TaiItem
 * @property {string} name   台數名稱，例如「門清自摸」「碰碰胡」
 * @property {number} tai
 */

/**
 * @typedef {Object} Payment
 * @property {number} from
 * @property {number} to
 * @property {number} tai       這筆付款的總台數（含莊家台）
 * @property {number} amount    底 + 台 × 台價
 */

/**
 * @typedef {Object} HandResult
 * @property {'win'|'draw'} type
 * @property {number|null} winner
 * @property {'tsumo'|'ron'|'robKong'|'eightFlowers'|'robFlower'|null} winType
 * @property {number|null} loser        放槍、被搶槓或被七搶一的座位；自摸為 null
 * @property {number|null} tile         胡的那張牌 id
 * @property {TaiItem[]} items          不含莊家台的牌型明細
 * @property {number} tai               items 合計
 * @property {number} dealerTai         莊家與連莊台（1 + 2×連莊數），莊家有參與的那筆付款才加
 * @property {Payment[]} payments
 * @property {number[]} deltas          四家這局輸贏（未扣抽成，四家加總為零）
 * @property {number} fee               贏家被抽走的金額（rules.feePercent）
 * @property {number[]} netDeltas       扣掉抽成後的輸贏（畫面上的「幣」）
 * @property {Array<{hand:number[], melds:MeldView[], flowers:number[]}>} revealed  四家亮牌
 */

/**
 * @typedef {Object} HistoryEntry
 * @property {number} handNumber
 * @property {number} roundWind
 * @property {number} roundHand
 * @property {number} dealer
 * @property {number} dealerStreak
 * @property {'win'|'draw'} type
 * @property {number|null} winner
 * @property {number|null} loser
 * @property {string|null} winType
 * @property {number} tai
 * @property {number[]} deltas
 * @property {number[]} netDeltas
 */

/**
 * @typedef {Object} MatchView
 * @property {string[]} names
 * @property {number[]} scores           本將累計
 * @property {number[]} netScores        本將累計（扣掉抽成）
 * @property {number} startingChips      起始籌碼（畫面顯示 籌碼 = 起始 + 累計）
 * @property {number} handNumber         第幾局（1 起算）
 * @property {number} roundWind          圈風 0 東..3 北
 * @property {number} roundHand          這一圈的第幾局 0..3（東局、南局、西局、北局）
 * @property {number} dealer
 * @property {number} dealerStreak       連莊數
 * @property {number} base               底
 * @property {number} perTai             每台
 * @property {number} roundsTotal        這一將共幾圈
 * @property {boolean} over
 * @property {string} seed
 * @property {HistoryEntry[]} history
 */

/**
 * 牌牆。牌牆第 i 張（0 最先被摸）放在開門後第 ⌊i/2⌋ 墩；head ≤ i < tail 的牌還在桌上，
 * i ≥ tail − reserve 的是留牌。畫面用 core/wall-view.js 的 wallStacks() 換算成四面牌牆的每一墩。
 * @typedef {Object} WallView
 * @property {number} remaining   還在牌牆上的張數（含留牌）
 * @property {number} drawable    還能摸的張數（畫面上的剩餘牌數）= remaining − reserve
 * @property {number} reserve     留牌張數（16 + 槓數）
 * @property {number} total       牌牆總張數（144）
 * @property {number} head        下一張從牌頭摸的牌在牌牆的位置
 * @property {number} tail        牌尾（補花、槓從 tail − 1 往回取）
 * @property {number[]} dice      莊家擲的三顆骰子
 * @property {number} breakSeat   開門的那面牌牆在誰面前
 * @property {number} breakStack  牌頭第一墩在那面牌牆的序號（從牆主人右手端數）
 */

/**
 * @typedef {Object} Observation
 * @property {number} viewer            觀看座位；-1 = 旁觀（全部公開）
 * @property {'deal'|'turn'|'claim'|'robKong'|'draw'|'end'} phase
 * @property {number} turnSeat          目前行動的座位
 * @property {WallView} wall
 * @property {SeatView[]} seats         依座位編號 0..3
 * @property {{seat:number, tile:number}|null} lastDiscard  最近一張仍在牌河上的捨牌
 * @property {DecisionRequest|null} request   viewer 目前要做的決定
 * @property {HandResult|null} result
 * @property {MatchView} match
 */

/**
 * 給畫面層的介面狀態（由 runtime 的人類控制器維護，畫面只讀）。
 * @typedef {Object} UiState
 * @property {'rendered'|'headless'} mode
 * @property {number|null} selectedTile   手牌中被選起（上浮）的牌 id
 * @property {number|null} hoverTile
 * @property {'none'|'main'|'variants'|'ready'} promptMode
 *   none：沒有動作列；main：顯示 吃碰槓聽胡＋取消；variants：顯示吃或槓的選項；ready：正在選要打哪張來宣告聽牌
 * @property {{chow:boolean, pong:boolean, kong:boolean, ready:boolean, win:boolean, winLabel:'胡'|'自摸', cancel:boolean}} buttons
 * @property {Array<{id:string, label:string, kinds:number[], action:Action}>} variants  吃／槓的可選組合
 * @property {{index:number, age:number}} [variantChosen]  重播：在吃法框裡點下第幾個、點下之後幾秒（那框先暗、之後三框都暗）
 * @property {boolean} [readyToggle]  重播：喊聽之後聽鈕換成「取消聽」（又亮起來，到提示列滑出）
 * @property {boolean} [winHandsCovered]  重播：別家自摸、還沒攤牌（你的手牌照常立著）
 * @property {Array<{tile:number, waits:Array<{kind:number, remaining:number}>}>} readyCandidates  打出後可聽牌的牌與聽張
 * @property {number[]} selectableTiles   目前可點選打出的手牌 id
 * @property {{seat:number, seconds:number, fade?:number, shake?:number|null, appear?:number}|null} timer  fade：放棄吃碰後、倒數走完（seconds 0）鬧鐘淡掉的進度（0..1，留在桌面正中）；shake：你的倒數翻成 2 之後幾秒（鬧鐘左右搖）；appear：鬧鐘淡入時的不透明度（0..1）
 * @property {boolean} autoPlay           代打
 * @property {boolean} showScoreboard     戰況面板
 * @property {boolean} showSettings
 * @property {{result:HandResult, countdown:number|null, fade?:number}|null} settlement  局末結算面板（fade：重播全開看牌開頭淡掉時的透明度）
 * @property {number[]} [ratings]  四家的戰力（一般牌局；結算面板時還是這一局之前的）
 * @property {string|null} toast          短暫提示文字
 * @property {boolean} paused
 * @property {string} speedLabel
 * @property {{tile:number, fromSeat:number, progress:number}|null} discardAnimation  捨牌飛行動畫（0..1）
 * @property {{open:boolean, bubbles:Array<{seat:number, text:string}>}} [chat]
 * @property {boolean} [handAgain]   實戰模式：結算畫面有「再玩一局」，按了才開下一局
 * @property {boolean} [realCounter]  實戰模式：牌牆剩餘張數改成藍底框白字
 * @property {boolean} [claimRaise]   實戰模式：吃碰選單出現時用得到的牌抬高
 * @property {{kind:'ad'|'confirm'}|null} [popup]   實戰模式：開新局前的廣告／確認框（關掉才能繼續）
 *   快速聊天：open = 短句選單打開；bubbles = 目前在各家旁邊的對話框（自己說的話、別家吃碰槓聽的喊聲）
 *
 * 以下只有劇本重播（runtime/taiwan/replay.js）才有：
 * @property {number} [time]               影片秒數
 * @property {'intro'|'play'|'winGrab'|'winText'|'winShow'|'winPush'|'winCutIn'|'settlement'|'reveal'} [stage]  重播進行到哪一段
 * @property {{seat:number, seconds:number, shake?:number|null, appear?:number, fade?:number|null}|null} [turnTimer]  四家的出牌倒數（從摸牌起 5 秒）；shake、appear 同 timer；
 *   別家倒數走完還沒出手時 seconds 是 0、fade 是淡掉的進度（0 → 1）
 * @property {number} [arrowBob]  別家倒數圓盤的箭頭推出去多少（0 = 收到最內、1 = 推到最外；照影片時間每秒擺一次）
 * @property {{seat:number, tile:number, age:number, from?:[number, number]|null, flyIn?:number, flyOut?:number|null}|null} [discardPop]
 *   剛打出的牌放大在出牌那家旁邊：from 出現的位置，flyIn 從那裡飛到放大圈位置的進度（0..1），
 *   flyOut 飛回牌河的進度（0..1；還沒開始飛是 null）
 * @property {number} [pointerAge]  最新那張捨牌落進牌河後過了幾秒（指標上下跳）
 * @property {{tile:number, move:number, to:[number, number], lift?:number|null, liftX?:number|null}|null} [drag]
 *   你正拖著要打的那張牌：先停在原位上方（牌中心 y = lift、x = liftX，沒有就用預設高度、原位中心），move 是移到放開的地方 to（牌的中心）的進度（0..1）
 * @property {{lifted?:number, spread?:number, closing?:number, prevMain?:number[], prevExtra?:number|null, removed?:number, insert?:number}|null} [handMotion]
 * @property {{seat:number, slot:number, from?:number[], before:{hand:number[]|null, drawn:number|null, concealedCount:number, hasDrawnTile:boolean, meldCount:number}, progress:number}|null} [rackMotion]
 *   別家打出後的牌架：slot 是打出的那張在打之前牌架裡的位置（剛摸的那張排最後），progress 0 = 留空格、1 = 合攏完；
 *   from（重播）：劇本量的起飛位置，有的話改用牌架上離它最近的那一格
 *   手牌的動畫，兩種擇一：lifted = 拖起來那張留下空位、spread 兩邊讓開的進度；
 *   closing = 打出後合攏的進度（prevMain／prevExtra 是打出前的手牌，removed 打出的那張；insert：摸到的那張從另放的位置滑進手牌的進度，畫在手牌底下）
 * @property {{prevMain:number[], prevExtra:number|null, prevMelds:number, slide:number}|null} [meldIn]
 *   重播：你吃碰（明槓）之後手牌滑到新的位置：prevMain／prevExtra 是喊之前的手牌、prevMelds 那時的副露數，slide 滑動的進度（0..1）；
 *   新的那組副露一開始就在最後的位置，喊之前在它左緣以左的牌壓在它底下、其他的蓋在它上面
 * @property {number|null} [sameKind]  你按住要打的牌（重播）是哪一種：牌河裡一樣的牌染成淺青色
 * @property {number} [promptOffset]  提示列往右移出的比例（0 = 在定位，1 = 整個在畫面右邊外面；滑進來、滑出去）
 * @property {string} [promptKind]  提示列滑出時，原本是哪一種請求的提示列（turn、claim……）
 * @property {boolean} [promptLeaving]  提示列是打出牌之後滑出的（說明收掉、五顆鈕平均排開）
 * @property {'cancel'|'ready'|'chow'|'pong'|'kong'|null} [pressed]  重播：被按下的那顆鈕（放棄吃碰前「取消」暗下來的那幾格；按下聽／補聽、吃碰、補槓之後到提示列滑出）
 * @property {{tile:number, age:number, win?:boolean}|null} [autoDraw]  重播：聽牌之後你摸到的那張由一隻手拿著（age：摸牌後幾秒；win：摸到的是胡牌，帶金光與粉紅爆光）
 * @property {{seat:number, kind:string, age:number, from?:[number, number]}|null} [callout]  吃碰槓聽的喊聲大字（from：從這裡飛到定位）
 * @property {Array<{seat:number, kind:string, age:number, from?:[number, number]}>} [otherCallouts]  別家還沒收的喊聲大字（比 callout 早，畫在下面）
 * @property {{kind?:'tsumo'|'ron', age:number, stage:string, stageAge:number, starts?:Record<string, number>}|null} [winSequence]  自摸／胡牌之後的動畫（kind：你自摸或別家胡；age 從胡牌起算，stageAge 從這一段開始起算；starts：每一段從胡牌起算的開始時間）
 * @property {Array<Array<[number|null, number|null]>>|null} [revealWall]  全開看牌時剩下的牌牆：依座位、每家 18 墩的 [上層, 下層] 牌 id（摸掉的是 null）
 * @property {{kind?:'seatDraw'|'dice', stage:'seatDraw'|'info'|'deal'|'empty'|'dice', rel:number, dealt:number, counter:number|null, status?:'previous'|'current'}|null} [intro]
 *   開場：第一局抓位、玩家資訊、配牌；第二局起空桌、玩家資訊、擲骰、配牌（kind = dice）。rel 從配牌完成起算，dealt = 配了幾輪，
 *   counter = 剩餘張數滑入進度，status = 狀態列是上一局開局的讀數（previous）還是這一局
 * @property {{k:number, from:Record<number, number>}|null} [sort]  補花理牌：你的牌從配牌的槽位（from，16 起是右邊另放的位置）滑到理好的位置的進度
 * @property {number} [clear]  全開看牌之後淡成空桌的進度（0..1；1 = 只剩空桌）
 * @property {{seat:number, kinds:string[], age:number, left:number, fadeIn?:number, fadeOut?:number, ghost?:boolean}|null} [stickers]  某家傳的貼圖（三張一組直排；淡入、淡出的秒數；ghost：收起後留下的半透明殘影）
 * @property {{alpha:number}|null} [statusPanel]  牌局中途按「戰況」打開的四家資料面板（alpha：淡入淡出的不透明度）
 * @property {'ready'|'lateReady'} [readyStyle]  聽的提示列：ready = 整列附說明，lateReady = 補聽／補槓
 * @property {Array<Record<string, unknown>>} [statusPlayers]  一般牌局（影片特效）戰況面板的四家資料（名字、幣、分、胡牌次數）
 * @property {{age:number}|null} [drawSequence]  流局（影片特效）：桌面變暗、浪花與「流局」大字，age 是流局後幾秒
 * @property {{dice?:number[], winds?:Record<string, string>, seats?:Record<string, number>, pins?:Record<string, {text:string, icon:boolean}>}} [seatDrawSpec]  一般牌局第一局抓位：開門骰子、各位置的門風、抓位前誰坐哪、所在地標籤
 * @property {Array<Record<string, any>|null>} [looks]  一般牌局配桌換了對手：各座位的人物（動物、衣服、地區、稱號），null 用預設
 * @property {{age:number, seat:number, name:string, location:string, title:string}|null} [opponentCard]  新對手出場字卡
 * @property {Record<string, any>|null} [matchEnd]  一將結束（影片特效）：stage summary／loading／matching、age、countdown、players、winners、waiting、table
 * @property {Record<string, any>} [introSpec]  一般牌局（影片特效）開場的時間與位置覆寫（擲骰開場）
 * @property {boolean} [fx]  一般牌局照影片畫打牌特效（runtime/live-fx.js 給；跟重播一樣不標牌河的「聽」、畫聽牌圓章）
 * @property {boolean} [handIdle]  手牌要不要蓋灰（不給就照「是不是你的回合」決定；重播在你出牌前一刻先變灰）
 * @property {Record<number, number>} [readyAges]  各家宣告聽牌後過了幾秒（聽牌圓章的彈出與跳動）
 * @property {{id:string, players:Array<Record<string, unknown>>, seatDraw:Record<string, unknown>|null, reward?:number, intro?:Record<string, unknown>|null, previous?:Record<string, unknown>|null, dice?:number[]|null}} [replay]
 * @property {{id:string, room?:string|null, players:Array<Record<string, unknown>>, reward?:number}|null} [video]  照劇本「自己打」時畫面照影片顯示的資料
 *   （場次、四家資料、所在地；沒有沙盒的名牌與頭像光暈）。一般牌局的流程照常，不帶重播的時間軸
 *   劇本的玩家資料（reward：結算面板的牌局獎勵張數；intro：開場畫面時間的覆寫；previous：換局前狀態列的讀數；dice：開門骰子）
 */

/**
 * runtime 交給畫面層的一格畫面資料。
 * @typedef {Object} Frame
 * @property {Observation} observation
 * @property {UiState} ui
 */

/**
 * 畫面點擊結果（畫面層 hitTest 回傳，runtime 的人類控制器處理）。
 * @typedef {(
 *   {kind:'handTile', tile:number} |
 *   {kind:'button', button:'chow'|'pong'|'kong'|'ready'|'win'|'cancel'} |
 *   {kind:'variant', id:string} |
 *   {kind:'top', id:'autoPlay'|'scoreboard'|'settings'|'mode'|'pause'} |
 *   {kind:'settlementNext'} |
 *   {kind:'matchEndNext'} |
 *   {kind:'handAgain'} |
 *   {kind:'popup', button:'close'|'ok'|'cancel'} |
 *   {kind:'matchEndLobby'} |
 *   {kind:'lobbyTable', index:number} |
 *   {kind:'lobbySeconds', value:number|null} |
 *   {kind:'lobbyScroll', delta:number} |
 *   {kind:'lobbyBack'} |
 *   {kind:'closePanel'} |
 *   {kind:'chat'} |
 *   {kind:'chatPhrase', index:number} |
 *   {kind:'chatSticker', index:number} |
 *   {kind:'dragMove', tile:number, x:number, y:number} |
 *   {kind:'dropTile', tile:number} |
 *   {kind:'dragCancel'} |
 *   null
 * )} HitTarget
 */

/**
 * 畫面層實作的介面（NullView、CanvasView、TextView）。
 * @typedef {Object} ViewPort
 * @property {string} name
 * @property {(frame: Frame, events: GameEvent[]) => (void|Promise<void>)} present  畫出最新狀態；可播放事件動畫，結束後 resolve
 * @property {boolean} [needsFrames]  false 表示不需要 Frame（NullView），runtime 可略過組裝畫面資料
 * @property {() => void} [dispose]
 */

/**
 * 牌局事件（可序列化，寫入 NDJSON）。
 * @typedef {Object} GameEvent
 * @property {number} seq
 * @property {string} type  handStart | deal | flower | draw | discard | ready | chow | pong | kong | concealedKong | addedKong | robKong | win | exhaustiveDraw | settlement | matchEnd | pass
 * @property {number} [seat]
 * @property {number} [tile]
 * @property {Record<string, unknown>} [data]
 */

export {};
