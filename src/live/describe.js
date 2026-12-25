// @ts-check
/** 給人看的文字：提示框上的幾個字、把紀錄轉成一行中文。分析工具只讀紀錄，不讀這裡的文字。 */

/** @typedef {import('./table-state.js').Intent} Intent */
/** @typedef {import('./controller.js').Entry} Entry */

const SUIT = /** @type {Record<string, string>} */ ({ m: '萬', p: '筒', s: '條' }), HONOR = /** @type {Record<string, string>} */ ({ E: '東', S: '南', W: '西', N: '北', C: '中', F: '發', P: '白' });
const WINDS = '東南西北', SEATS = ['自己', '下家', '對家', '上家'];
/** 7s → 七條 @param {string|null|undefined} t */
export const tileName = (t) => (!t ? '' : t[0] === '0' ? `赤五${SUIT[t[1]]}` : /^[1-9][mps]$/.test(t) ? '一二三四五六七八九'[Number(t[0]) - 1] + SUIT[t[1]] : HONOR[t] ?? t);

/** 提示框上的字，越短越好；牌桌外的動作不顯示 @param {Intent} intent @param {{prompt?:string}} [view] */
export function labelOf(intent, view) {
  switch (intent.type) {
    case 'discard': return `${intent.ready ? '聽' : '打'} ${tileName(intent.tile)}`;
    case 'chow': return '吃';
    case 'pong': return '碰';
    case 'kong': case 'concealedKong': case 'addedKong': return '槓';
    case 'win': return view?.prompt === 'claim' ? '胡' : '自摸';
    case 'abort': return '流局';
    case 'pass': return '不要';
    default: return '';
  }
}

/** 完整一點的說明（寫在紀錄畫面） @param {Intent} i @param {string} [prompt] */
function full(i, prompt) {
  switch (i.type) {
    case 'discard': return `${i.ready ? '報聽，打' : '打'} ${tileName(i.tile)}`;
    case 'chow': return `吃 ${tileName(i.claimed)}（${i.tiles.join(' ')}${i.choice.of > 1 ? `，${i.choice.of} 種吃法選第 ${i.choice.index + 1} 種` : ''}）`;
    case 'pong': return `碰 ${tileName(i.tile)}`;
    case 'kong': return `槓 ${tileName(i.tile)}`;
    case 'concealedKong': return `暗槓 ${tileName(i.tile)}`;
    case 'addedKong': return `加槓 ${tileName(i.tile)}`;
    case 'win': return prompt === 'claim' ? '胡' : '自摸';
    case 'pass': return `不要${i.reason ? `（${i.reason}）` : ''}`;
    case 'abort': return '九種九牌，流局';
    case 'ready': return '按「聽」';
    case 'again': return '再玩一局';
    case 'bigger': return '玩大局';
    case 'back': return '返回，重新選桌';
    case 'close': return '關閉';
    case 'pickTable': return i.stakes ? `選桌 ${i.stakes.base}底${i.stakes.perTai}台` : '選桌';
    case 'scroll': return `選桌清單往${i.down ? '下' : '上'}捲`;
    case 'cancelAuto': return '取消代打';
    case 'wait': return `等：${i.reason}`;
  }
}

const list = (/** @type {string[]} */ xs) => xs.map((x) => `[${x}]`).join(' ');
/** @param {any} s 決定當時的牌面 */
const board = (s) => [
  `手 ${s.hand ?? '讀不到'}${s.drawn ? ` 摸 ${s.drawn}` : ''}`, s.own.length ? `副露 ${list(s.own)}` : '', s.lit.length ? `亮 ${s.lit.join(',')}` : '',
  `剩 ${s.wall ?? '?'}`, s.roundWind != null ? `${WINDS[s.roundWind]}風圈` : '', s.seatWind != null ? `門風${WINDS[s.seatWind]}` : '', s.dealer ? `莊 ${SEATS[s.dealer[0]]}${s.dealer[1] ? `連${s.dealer[1]}` : ''}` : '',
  s.badges.some(Boolean) ? `報聽 ${SEATS.filter((_, i) => s.badges[i]).join('、')}` : '', ...[1, 2, 3].map((i) => (s.melds[i - 1].length ? `${SEATS[i]}副露 ${list(s.melds[i - 1])}` : '')), ...[0, 1, 2, 3].map((i) => (s.rivers[i] ? `${SEATS[i]}河 ${s.rivers[i]}` : '')),
].filter(Boolean).join('｜');

/** 一筆紀錄 → 一行中文；不用給人看的回空字串 @param {Entry} e */
export function lineOf(e) {
  const why = e.policies?.length ? `　保護規則 ${e.policies.map((/** @type {any} */ p) => `${p.id}（原本：${full(p.from, e.state?.prompt)}）`).join('、')}` : '';
  switch (e.t) {
    case 'decision': return `${e.click ? '' : '建議 '}${full(e.intent, e.state?.prompt)}${why}${e.state ? `　${board(e.state)}` : ''}　${e.ms} 毫秒`;
    case 'confirm': return e.ok ? (e.tries > 1 ? `  ${full(e.intent)}：按了 ${e.tries} 次才成功` : '') : `  ${full(e.intent)}：${e.why ?? '沒反應'}`;
    case 'wait': return `  ${e.reason}${why}`;
    case 'stuck': return `  輪到自己很久了還沒動作　${board(e.state)}`;
    case 'missing': return `  要${full(e.intent)}，但畫面上找不到要點的地方`;
    case 'newHand': return `第 ${e.hand} 局開始，剩 ${e.wall ?? '?'} 張`;
    case 'handEnd': { const d = e.coins[1] - e.coins[0]; return `寄幣 ${e.coins[0]} → ${e.coins[1]}（${d > 0 ? '+' : ''}${d}）${e.ready ? '，已報聽' : e.tenpai ? '，聽過牌' : e.tenpai === false ? '，沒聽牌' : ''}`; }
    case 'broke': return `沒有打得起的桌了${e.coins == null ? '' : `（寄幣 ${e.coins}）`}：換下一個帳號`;
    case 'tenpai': return `聽牌${e.waits ? `，聽 ${e.waits.map(tileName).join('、')}` : '，聽什麼看不出來'}${e.wall != null ? `　剩 ${e.wall} 張` : ''}`;
    case 'coins': return `寄幣 ${e.coins[0]} → ${e.coins[1]}（不是這局的輸贏，或這局已經記過）`;
    case 'matchEnd': return `一將結束（打到第 ${e.hand} 局），寄幣 ${e.coins ?? '看不到'}`;
    case 'note': return e.text;
    case 'error': return `出錯：${e.text}`;
    default: return '';
  }
}
