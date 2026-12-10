// @ts-check
/**
 * 本沙盒的原創配色與字型。只放純資料，畫面層各處共用。
 * 不使用參考遊戲的角色、背景、牌背顏色或按鈕外觀。
 */

export const FONTS = Object.freeze({
  ui: '"Microsoft JhengHei","PingFang TC","Noto Sans TC","Heiti TC",sans-serif',
  tile: '"DFKai-SB","BiauKai","KaiTi","STKaiti","Kaiti TC",serif',
  /** 倒數數字：粗的無襯線阿拉伯數字（影片鬧鐘上的「4」筆畫約 6 px） */
  num: 'Arial,"Helvetica Neue",Helvetica,sans-serif',
});

export const THEME = Object.freeze({
  background: Object.freeze({ outer: '#071b22', inner: '#0f3b40' }),
  felt: Object.freeze({ center: '#1f6b5f', mid: '#17534c', edge: '#0c3133', rim: '#0a2629' }),
  /** 桌框：深胡桃木色，內緣一條金線 */
  rim: Object.freeze({ top: '#6e4a30', mid: '#4b3121', bottom: '#2a1b12', highlight: 'rgba(255,224,178,0.22)', inlay: 'rgba(212,168,75,0.62)' }),
  /** 牌牆：牌背藍、側邊牌面米色；留牌整墩變暗 */
  wall: Object.freeze({
    face: Object.freeze(['#3a6cb5', '#24488a']),
    back: '#162d57',
    cream: '#efeeea',
    dimFace: Object.freeze(['#243655', '#1a2944']),
    dimBack: '#101b30',
    dimCream: '#66706f',
    line: 'rgba(2,8,20,0.62)',
  }),
  /** 牌：白色牌面（立牌上緣一條淺灰斜面、平放的牌下緣一條淺灰前緣），牌背是本沙盒的藍色 */
  tile: Object.freeze({
    face: '#fbfbfa',
    faceShade: '#e6e6e3',
    bevel: Object.freeze(['#dcdde1', '#efeff1']),
    front: Object.freeze(['#ebebe9', '#d6d6d3']),
    outline: 'rgba(20,30,40,0.55)',
    back: '#1f3d73',
    backLight: '#2f5aa0',
    backDark: '#13284f',
    shadow: 'rgba(0,0,0,0.32)',
    // 量自參考影片：可以吃碰時不能用的牌蓋 41% 黑；別家的回合整排手牌蓋一層灰（暗部也被提亮）
    dim: 'rgba(0,0,0,0.41)',
    idle: 'rgba(126,130,106,0.37)',
    // 按住要打的牌時，牌河裡一樣的牌：牌面 (253,248,251) 變成 (175,237,246)（影片第二局 149.0 秒左家的西風）
    sameKind: 'rgba(0,212,234,0.31)',
    // 全開看牌時你聽的牌：牌面乘上這個顏色（影片第三局白 (252,254,251) → 金 (249,230,165)，筒子的黑綠紅不變淡）
    gold: 'rgb(252,231,166)',
    selected: '#6ff2c8',
    latest: '#5fd7ff',
    win: '#ffd166',
  }),
  /** 牌面圖案的墨色（取自參考影片牌面：黑、紅、綠） */
  ink: Object.freeze({
    black: '#0e0908',
    red: '#c2050e',
    green: '#187f28',
  }),
  panel: Object.freeze({
    fill: 'rgba(12,20,28,0.9)',
    fillSoft: 'rgba(12,20,28,0.72)',
    border: '#d4a84b',
    text: '#eef2f5',
    muted: '#9fb0bd',
    gold: '#f2c86b',
    positive: '#7ee2a8',
    negative: '#ff8a80',
  }),
  accent: Object.freeze({ mint: '#6ff2c8', cyan: '#5fd7ff', amber: '#ffb74d' }),
  /** 動作鈕（取自參考影片的顏色）：吃碰槓橘、聽藍、胡／自摸桃紅加金框、取消紅、不能按的深灰 */
  buttons: Object.freeze({
    chow: Object.freeze(['#ffb36a', '#f55100']),
    pong: Object.freeze(['#ffb36a', '#f55100']),
    kong: Object.freeze(['#ffb36a', '#f55100']),
    ready: Object.freeze(['#58d6f7', '#0281e6']),
    win: Object.freeze(['#f26db3', '#c31057']),
    /** 別家打的牌可以胡時第五顆鈕是綠的「胡」（影片第十八局第 140020 格：上緣 (55,180,91)、下半 (0,148,50)）；自摸才是粉紅 */
    ron: Object.freeze(['#37b45b', '#009432']),
    winRing: '#f6e959',
    disabled: Object.freeze(['rgba(74,71,71,0.88)', 'rgba(30,31,28,0.88)']),
    disabledText: '#c8c3c0',
    cancel: Object.freeze(['#f23d06', '#c41f1c']),
  }),
});

/**
 * 每個座位的原創頭像與所在地（純裝飾，跟著座位走；旁觀或換座時仍是同一個角色）。
 * 頭像是自行用幾何圖形畫的動物角色，與參考畫面的人物無關。
 * gloom：輸了的時候卡片頭頂烏雲怎麼出來（照參考影片同一個座位的時間與位置，第一局逐格量）：
 *   style flash = 出現那格最暗、退淡再慢慢加深（上家、對家），ramp = 0.27 秒內直接加深到底（下家）；
 *   dy = 烏雲往下移幾 px（對家的比較低、下家的比較高），k = 深淺倍數，w = 寬度倍數（對家的比較窄）。
 */
export const SEAT_LOOKS = Object.freeze([
  Object.freeze({ avatar: 'cat', location: '台北市', outfit: '#3d7f9e', gloom: Object.freeze({ style: 'flash', dy: 0, k: 1, w: 1 }) }),
  Object.freeze({ avatar: 'tiger', location: '新北市', outfit: '#2f4f7f', gloom: Object.freeze({ style: 'ramp', dy: -8, k: 0.7, w: 1 }) }),
  Object.freeze({ avatar: 'rabbit', location: '台中市', outfit: '#7b5cc0', gloom: Object.freeze({ style: 'flash', dy: 12, k: 0.9, w: 0.85 }) }),
  Object.freeze({ avatar: 'panda', location: '高雄市', outfit: '#2e8b6e', gloom: Object.freeze({ style: 'flash', dy: 0, k: 1, w: 1 }) }),
]);

/**
 * 這個座位的人物：一般牌局配桌換了對手時用 ui.looks（動物、衣服、地區），否則用預設的 SEAT_LOOKS。
 * @param {Record<string, any>} ui @param {number} seat
 */
export function lookOf(ui, seat) {
  const base = SEAT_LOOKS[seat] ?? SEAT_LOOKS[0];
  const own = /** @type {Array<Record<string, any>|null>|undefined} */ (ui?.looks)?.[seat];
  return own ? { ...base, ...own } : base;
}

/** 組 canvas font 字串。 */
export function font(/** @type {number} */ size, /** @type {'ui'|'tile'|'num'} */ family = 'ui', /** @type {string|number} */ weight = 'normal') {
  return `${weight} ${Math.round(size * 100) / 100}px ${FONTS[family]}`;
}
