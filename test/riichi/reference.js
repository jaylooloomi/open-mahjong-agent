// @ts-check
/** 用「已知答案」的一手牌檢查計分（資料由 scripts/riichi/reference.py 產生） */
import { createRules } from '../../src/core/riichi/rules.js';
import { payments, scoreWin } from '../../src/core/riichi/scoring.js';

const FULL = createRules(), PLAIN = createRules({ doubleYakuman: false, openTanyao: false });

/** 對方的役名 → 我們的 */
const NAMES = /** @type {Record<string, string>} */ ({
  'Menzen Tsumo': '門前清自摸和', Riichi: '立直', 'Double Riichi': '兩立直', Ippatsu: '一發', Chankan: '搶槓', 'Rinshan Kaihou': '嶺上開花', 'Haitei Raoyue': '海底摸月', 'Houtei Raoyui': '河底撈魚',
  Pinfu: '平和', Tanyao: '斷么九', Iipeiko: '一盃口', Ryanpeikou: '二盃口', 'Yakuhai (chun)': '役牌 中', 'Yakuhai (hatsu)': '役牌 發', 'Yakuhai (haku)': '役牌 白',
  'Yakuhai (seat wind east)': '自風 東', 'Yakuhai (seat wind south)': '自風 南', 'Yakuhai (seat wind west)': '自風 西', 'Yakuhai (seat wind north)': '自風 北', 'Yakuhai (round wind east)': '場風 東', 'Yakuhai (round wind south)': '場風 南',
  'Sanshoku Doujun': '三色同順', Ittsu: '一氣通貫', Chantai: '混全帶么九', Chiitoitsu: '七對子', 'San Ankou': '三暗刻', 'San Kantsu': '三槓子', 'Sanshoku Doukou': '三色同刻', Toitoi: '對對和', Honroutou: '混老頭', 'Shou Sangen': '小三元',
  Honitsu: '混一色', Junchan: '純全帶么九', Chinitsu: '清一色', Dora: '寶牌', 'Aka Dora': '赤寶牌', 'Ura Dora': '裏寶牌',
});

/** 一手的差異；一樣就回傳 null @param {any} row */
export function compare(row) {
  const { c, w, m, f, r } = row, rules = f.n ? PLAIN : FULL;
  const got = scoreWin({
    rules, concealed: c, winTile: w, tsumo: !!f.t, seatWind: f.s, roundWind: f.o, riichi: f.l ?? 0, ippatsu: !!f.i, rinshan: !!f.k, robKong: !!f.q, lastTile: !!f.h, dora: f.d, ura: f.u,
    melds: m.map((/** @type {[string, number[]]} */ [t, tiles]) => ({ type: t === 'chi' ? 'chow' : t === 'pon' ? 'pong' : 'kong', kong: t === 'ankan' ? 'concealed' : t === 'minkan' ? 'exposed' : t === 'kakan' ? 'added' : null, tiles })),
  });
  if (!got || !r) return got || r ? { got, want: r } : null;
  // 座位：贏家照自風坐，莊家是東
  const pay = payments({ base: got.base, winner: f.s, loser: f.t ? null : (f.s + 1) % 4, dealer: 0 }).map((p) => p.amount).sort((a, b) => b - a);
  const want = f.t ? (f.s === 0 ? [r[2], r[2], r[2]] : [r[2], r[3], r[3]]) : [r[2]];
  const names = got.items.filter((i) => !i.yakuman).map((i) => i.name).sort().join(), wantNames = r[4].map((/** @type {string} */ y) => NAMES[y.replace(/ \d+$/, '')]).sort().join();
  const same = got.han === r[0] && (got.yakuman > 0 || got.fu === r[1]) && pay.join() === want.join() && (got.yakuman > 0 || names === wantNames);
  return same ? null : { got: [got.han, got.fu, pay, got.items.map((i) => i.name)], want: r };
}
