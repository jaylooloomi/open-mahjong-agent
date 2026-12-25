// 日本麻將規則：包一層 @kobalab/majiang-core 的 rule()。
// 預設值照 majiang-core 1.4.1（MIT）的日麻規則；這裡只負責「哪些開關可以調」。
import Majiang from '@kobalab/majiang-core';

// 目前的研究只會用到的幾個開關（完整清單見 majiang-core/lib/rule.js）。
export const RIICHI_RULE_KEYS = Object.freeze([
  '場数',              // 0: 一局戦, 1: 東風戦, 2: 東南戦, 4: 一荘戦
  '赤牌',              // { m, p, s }：各花色赤五的枚數
  'クイタンあり',      // 食い断ち
  '喰い替え許可レベル', // 0 / 1 / 2
  '途中流局あり',
  '流し満貫あり',
  'ノーテン罰あり',
  '最大同時和了数',    // 1: 頭ハネ, 2: ダブロン, 3: トリロン
  '連荘方式',          // 0..3
  'ノーテン宣言あり',
  '一発あり',
  '裏ドラあり',
  'カンドラあり',
  'カン裏あり',
  '役満の複合あり',
  'ダブル役満あり',
  '数え役満あり',
  '切り上げ満貫あり',
]);

// 回傳完整的 majiang-core 規則物件。只接受 RIICHI_RULE_KEYS 內的鍵，
// 其他鍵直接報錯，避免拼錯的開關被靜默忽略。
export function riichiRule(overrides = {}) {
  for (const key of Object.keys(overrides)) {
    if (!RIICHI_RULE_KEYS.includes(key)) {
      throw new Error(`未知的日麻規則開關：${key}`);
    }
  }
  return Majiang.rule(overrides);
}
