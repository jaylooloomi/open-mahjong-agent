// @ts-check
/**
 * 日本麻將（四人立直麻將）的規則設定。預設照雀魂四人段位戰的半莊（官方說明 https://mahjongsoul.com/news/46）。
 * 各地規則不同的地方都做成開關，說明見 docs/riichi-rules.md。
 */
export const DEFAULT_RULES = Object.freeze({
  startingPoints: 25000,      // 開始的點數
  targetPoints: 30000,        // 打完時第一名要到這個點數，否則延長
  returnPoints: 25000,        // 返點：算總分時扣掉的點數；頭名賞 = (返點 − 開始) × 4
  uma: Object.freeze([15, 5, -5, -15]), // 順位點（千點），依名次
  rounds: 2,                  // 打幾圈：1 = 東風戰、2 = 半莊
  extraRound: true,           // 沒有人到返點就再打一圈，有人到了馬上結束
  bust: true,                 // 有人負分就結束
  dealerStop: true,           // 最後一局莊家第一名而且到 targetPoints，胡牌或聽牌就結束
  multipleRonKeepsDealer: true, // 延長時一炮多響、莊家也胡：有人到 targetPoints 也先讓莊家連莊
  redFives: true,             // 五萬、五筒、五條各一張赤寶牌
  openTanyao: true,           // 食斷：吃碰過也算斷么九
  ura: true,                  // 裏寶牌
  ippatsu: true,              // 一發
  kongDora: true,             // 槓寶牌（每槓多翻一張）
  heavenlyBest: true,         // 天和：拿最高分的那張當作胡的牌；關掉就是最後摸的那張
  doubleYakuman: true,        // 國士十三面、四暗刻單騎、純正九蓮、大四喜算兩倍役滿
  countedYakuman: true,       // 十三翻以上算役滿（累計役滿）；關掉就是三倍滿
  roundUpMangan: false,       // 切上滿貫：四翻三十符、三翻六十符算滿貫
  multipleRon: 3,             // 同時最多幾家胡同一張：1 = 只有最近的下家、2 = 三家胡就流局、3 = 都算
  robConcealedKong: true,     // 國士無雙可以搶暗槓
  forbidSwapCalling: true,    // 禁止食替
  abortiveDraws: true,        // 途中流局：九種九牌、四風連打、四家立直、四槓散了
  nagashiMangan: true,        // 流局滿貫
  liability: true,            // 包牌：大三元、大四喜
  notenPenalty: 3000,         // 流局時沒聽牌的人合計付多少
});

/** @typedef {{-readonly [K in keyof typeof DEFAULT_RULES]: typeof DEFAULT_RULES[K] extends boolean ? boolean : typeof DEFAULT_RULES[K] extends number ? number : readonly number[]}} RiichiRules */

/** @param {Partial<RiichiRules>} [overrides] @returns {Readonly<RiichiRules>} */
export function createRules(overrides = {}) {
  for (const [key, value] of Object.entries(overrides)) {
    if (!(key in DEFAULT_RULES)) throw new RangeError(`未知的規則項目：${key}`);
    const base = /** @type {any} */ (DEFAULT_RULES)[key];
    if (typeof base === 'boolean' && typeof value !== 'boolean') throw new RangeError(`規則 ${key} 必須是 true 或 false`);
    if (typeof base === 'number' && !(Number.isInteger(value) && Number(value) >= 0)) throw new RangeError(`規則 ${key} 必須是非負整數`);
  }
  const rules = { ...DEFAULT_RULES, ...overrides };
  if (rules.rounds < 1 || rules.rounds > 4) throw new RangeError('rounds 必須介於 1..4');
  if (rules.multipleRon < 1 || rules.multipleRon > 3) throw new RangeError('multipleRon 必須介於 1..3');
  if (rules.uma.length !== 4 || rules.uma.reduce((a, b) => a + b, 0) !== 0) throw new RangeError('uma 必須是四個數字、合計為 0');
  return Object.freeze({ ...rules, uma: Object.freeze([...rules.uma]) });
}
