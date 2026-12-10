// @ts-check
/**
 * 配桌後換的對手（本沙盒自己取的名字、稱號、地區；頭像用牌桌上的動物、換衣服顏色）。
 * 參考影片一將結束、配桌之後多半換一批對手，新桌開場前有一張新對手的出場字卡（影片 760.1–762.35 秒）。
 * 每桌三家，依你的下家、對家、上家排。
 */
export const OPPONENT_TABLES = Object.freeze([
  Object.freeze([
    Object.freeze({ name: '阿哲', title: '牌桌常客', location: '桃園市', avatar: 'rabbit', outfit: '#b0473c' }),
    Object.freeze({ name: '小葵', title: '清一色獵人', location: '台南市新營區', avatar: 'tiger', outfit: '#5c7a2e' }),
    Object.freeze({ name: '大衛', title: '連莊達人', location: '新竹市', avatar: 'panda', outfit: '#6a4c9c' }),
  ]),
  Object.freeze([
    Object.freeze({ name: '米亞', title: '聽牌高手', location: '嘉義市', avatar: 'panda', outfit: '#c07a2a' }),
    Object.freeze({ name: '老周', title: '自摸王', location: '宜蘭縣', avatar: 'rabbit', outfit: '#2e6f8b' }),
    Object.freeze({ name: '琪琪', title: '花牌收藏家', location: '屏東縣', avatar: 'tiger', outfit: '#8b2e5a' }),
  ]),
  Object.freeze([
    Object.freeze({ name: '阿杰', title: '槓上開花', location: '基隆市', avatar: 'tiger', outfit: '#3c5a8b' }),
    Object.freeze({ name: '小雨', title: '門清派', location: '花蓮縣', avatar: 'panda', outfit: '#9c6a2e' }),
    Object.freeze({ name: '浩浩', title: '新手上路', location: '苗栗縣', avatar: 'rabbit', outfit: '#2e8b4c' }),
  ]),
  Object.freeze([
    Object.freeze({ name: '小晴', title: '摸牌達人', location: '澎湖縣', avatar: 'cat', outfit: '#7a8b2e' }),
    Object.freeze({ name: '阿宏', title: '一炮雙響', location: '台東縣', avatar: 'tiger', outfit: '#2e7a8b' }),
    Object.freeze({ name: '小蓮', title: '牌運亨通', location: '彰化縣', avatar: 'rabbit', outfit: '#c0607a' }),
  ]),
  Object.freeze([
    Object.freeze({ name: '阿凱', title: '聽牌快手', location: '雲林縣', avatar: 'panda', outfit: '#8b5a2e' }),
    Object.freeze({ name: '小美', title: '牌桌女王', location: '南投縣', avatar: 'cat', outfit: '#b03c6e' }),
    Object.freeze({ name: '阿德', title: '單吊專家', location: '金門縣', avatar: 'tiger', outfit: '#2e5a8b' }),
  ]),
  Object.freeze([
    Object.freeze({ name: '小翔', title: '槓牌高手', location: '高雄市', avatar: 'rabbit', outfit: '#d0742e' }),
    Object.freeze({ name: '阿偉', title: '對對胡迷', location: '台北市', avatar: 'panda', outfit: '#4a7ab0' }),
    Object.freeze({ name: '小萱', title: '花牌公主', location: '新北市', avatar: 'cat', outfit: '#d0a82e' }),
  ]),
  Object.freeze([
    Object.freeze({ name: '小晨', title: '海底撈月', location: '台南市', avatar: 'cat', outfit: '#3a8fc0' }),
    Object.freeze({ name: '阿琳', title: '胡牌高手', location: '桃園市', avatar: 'rabbit', outfit: '#c0393b' }),
    Object.freeze({ name: '阿峰', title: '見習牌友', location: '新竹縣', avatar: 'panda', outfit: '#e08a2e' }),
  ]),
]);

/** 第 n 次配桌（1 起）的對手；0 是一開始的那桌（用預設的名字與頭像，回傳 null） @param {number} n */
export function opponentsOf(n) {
  if (n <= 0) return null;
  return OPPONENT_TABLES[(n - 1) % OPPONENT_TABLES.length];
}
