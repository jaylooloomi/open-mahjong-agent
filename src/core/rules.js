// @ts-check
/**
 * 規則設定。預設值依神來也麻將公開的規則說明（台數簡表、行牌禁制、流局與連莊）整理，
 * 未明載的細節在 docs/rules.md 說明取捨。所有數值都可在建立牌局時覆寫。
 */

/** 台數表（單位：台） */
export const DEFAULT_TAI = Object.freeze({
  dealer: 1,             // 莊家
  streakPer: 2,          // 連N拉N：每連一次 +2
  selfDraw: 1,           // 自摸
  concealed: 1,          // 門清
  concealedSelfDraw: 3,  // 門清自摸（一摸三，取代門清與自摸）
  ready: 1,              // 宣告聽牌
  earthReady: 4,         // 地聽（取代門清與聽牌）
  earthReadySelfDraw: 2, // 地聽時自摸計 2 台
  roundWind: 1,          // 圈風刻（與門風刻合成「東風牌」等一項）
  seatWind: 1,           // 門風刻
  dragon: 1,             // 三元牌刻：紅中、青發、白板各 1
  flower: 1,             // 花牌：自己門風的花每張 1
  flowerSet: 2,          // 花槓（春夏秋冬或梅蘭菊竹一整組）
  allSequences: 2,       // 平胡
  allTriplets: 4,        // 碰碰胡
  mixedSuit: 4,          // 湊一色
  pureSuit: 8,           // 清一色
  allHonors: 8,          // 字一色
  smallDragons: 4,       // 小三元
  bigDragons: 8,         // 大三元
  smallWinds: 8,         // 小四喜
  bigWinds: 16,          // 大四喜
  threeConcealed: 2,     // 三暗刻
  fourConcealed: 5,      // 四暗刻
  fiveConcealed: 8,      // 五暗刻
  allClaimed: 2,         // 全求人
  halfClaimed: 1,        // 半求人
  middleWait: 1,         // 中洞
  edgeWait: 1,           // 邊張
  singleWait: 1,         // 單吊
  robKong: 1,            // 搶槓
  kongBloom: 1,          // 槓上開花（含補花摸到胡）
  lastTileDraw: 1,       // 海底撈月
  lastTileDiscard: 1,    // 河底撈魚（預設不採用，見 riverBottom）
  heavenly: 24,          // 天胡
  earthly: 16,           // 地胡
  human: 8,              // 人胡
  eightFlowers: 8,       // 八仙過海
  robFlower: 8,          // 七搶一
  openingFlowers: 4,     // 配牌花胡（開局補花階段即成立八仙或七搶一）
});

export const DEFAULT_RULES = Object.freeze({
  base: 100,                 // 底（同神來也「馬上玩」100 底 50 台）
  perTai: 50,                // 每台
  startingChips: 100000,     // 起始籌碼（只影響顯示）
  rounds: 4,                 // 一將幾圈（1 = 只打東風圈）
  reserveTiles: 16,          // 留牌（八墩）
  reservePerKong: 1,         // 每槓多留一張
  maxDealerStreak: 9,        // 連九後下莊
  endgameClaimLimit: 3,      // 剩餘可摸 ≤ 此數時不能吃、碰、明槓
  forbidKongFromUpper: true, // 不能明槓上家打出的牌
  forbidKongAfterClaim: true,// 吃碰後同一巡不能開槓
  forbidSwapCalling: true,   // 吃後不能打同絡、碰後不能打同張
  passedWinRule: true,       // 過水：放棄胡牌後，到自己下一次打牌前不能胡別人的牌
  passedPongRule: true,      // 過水不碰：放棄碰某張牌後，到自己下一次打牌前不能再碰同一種牌（影片第十五局）
  ownDiscardClaimRule: true, // 自己剛打出的牌，到下一次打牌前不能吃碰同一種牌（影片第十六局）
  allowReady: true,          // 可宣告聽牌
  flowerWins: true,          // 八仙過海、七搶一
  riverBottom: false,        // 河底撈魚
  feePercent: 0,             // 贏家抽成百分比（參考影片為 15：自摸 3,500 實得 2,975）
  tai: DEFAULT_TAI,
});

/**
 * @typedef {typeof DEFAULT_RULES} Rules
 */

/**
 * 合併使用者設定與預設值，並檢查數值範圍。
 * @param {Partial<Omit<Rules,'tai'>> & {tai?: Partial<typeof DEFAULT_TAI>}} [overrides]
 * @returns {Rules}
 */
export function createRules(overrides = {}) {
  const { tai: taiOverrides, ...rest } = overrides;
  for (const key of Object.keys(rest)) {
    if (!(key in DEFAULT_RULES)) throw new RangeError(`未知的規則項目：${key}`);
  }
  for (const key of Object.keys(taiOverrides ?? {})) {
    if (!(key in DEFAULT_TAI)) throw new RangeError(`未知的台數項目：${key}`);
  }
  const rules = { ...DEFAULT_RULES, ...rest, tai: Object.freeze({ ...DEFAULT_TAI, ...(taiOverrides ?? {}) }) };
  const intFields = ['base', 'perTai', 'startingChips', 'rounds', 'reserveTiles', 'reservePerKong', 'maxDealerStreak', 'endgameClaimLimit', 'feePercent'];
  for (const field of intFields) {
    const value = /** @type {any} */ (rules)[field];
    if (!Number.isInteger(value) || value < 0) throw new RangeError(`規則 ${field} 必須是非負整數`);
  }
  if (rules.rounds < 1 || rules.rounds > 4) throw new RangeError('rounds 必須介於 1..4');
  if (rules.reserveTiles > 60) throw new RangeError('reserveTiles 過大');
  if (rules.feePercent > 100) throw new RangeError('feePercent 必須介於 0..100');
  return Object.freeze(rules);
}
