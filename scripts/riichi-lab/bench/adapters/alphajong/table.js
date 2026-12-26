// 給 AlphaJong 看的假牌桌：它在瀏覽器裡會去讀的那些遊戲物件，用收到的 mjai 事件自己拼出來。
// 只有介面（屬性名稱照 AlphaJong 的 doc/ 和它讀取的地方），不含它的程式碼，也不連任何遊戲。
// 只收得到 mjai 給的資訊：別家的手牌只有張數，內容一律沒有。

const HONORS = ['E', 'S', 'W', 'N', 'P', 'F', 'C'];   // 雀魂的字牌：1z～7z ＝ 東南西北白發中
const WINDS = ['E', 'S', 'W', 'N'];
const ORDER = [1, 0, 2, 3];                            // 手牌從左到右是萬筒索字；type 的編號是筒 0 萬 1 索 2 字 3

/** 動作編號（AlphaJong 的 doc/ 有列） */
export const OPS = { none: 0, dapai: 1, eat: 2, peng: 3, an_gang: 4, ming_gang: 5, add_gang: 6, liqi: 7, zimo: 8, rong: 9, jiuzhongjiupai: 10, babei: 11 };

/** mjai 牌名 → 雀魂牌名，例如 5mr → 0m、P → 5z */
export function nameOf(pai) {
  const h = HONORS.indexOf(pai);
  if (h >= 0) return `${h + 1}z`;
  if (!/^([1-9][mps]|5[mps]r)$/.test(pai)) throw new RangeError(`不認得的牌：${pai}`);
  return pai.endsWith('r') ? `0${pai[1]}` : pai;
}
/** mjai 牌名 → 遊戲的牌物件；每一張都是新的（AlphaJong 會在上面加自己的欄位） */
export function tileOf(pai) {
  const name = nameOf(pai);
  return { index: name[0] === '0' ? 5 : Number(name[0]), type: 'pmsz'.indexOf(name[1]), dora: name[0] === '0', pai, toString: () => name };
}
const compare = (a, b) => ORDER[a.type] - ORDER[b.type] || a.index - b.index || Number(b.dora) - Number(a.dora);

class Player {
  constructor(seat) {
    this.seat = seat; this.hand = []; this.score = 0; this._choose_pai = null;
    this.liqibang = { _activeInHierarchy: false };
    this.container_ming = { mings: [] };
    this.container_babei = { pais: [] };
    this.container_qipai = new River(this);
  }
}
/** 牌河：最後一張另外放，被吃碰走就拿掉。別家的 AddQiPai 會被 AlphaJong 包一層，用來追蹤每次切牌 */
class River {
  constructor(player) { this.player = player; this.clear(); }
  clear() { this.pais = []; this.last_pai = null; this.last_is_liqi = false; }
  AddQiPai(tile, riichi, tsumogiri) {
    void tsumogiri;
    if (this.last_pai) this.pais.push(this.last_pai);
    this.last_pai = { val: tile }; this.last_is_liqi = riichi;
  }
}

export class Table {
  /** @param {number} me 自己的座位 @param {(a:{kind:string, [k:string]:any})=>void} act AlphaJong 送出動作時叫這個 */
  constructor(me, act) {
    this.me = me; this.act = act; this.drawn = null; this.pending = false;
    const players = [0, 1, 2, 3].map((local) => new Player((me + local) % 4)), table = this;
    players[0].DoDiscardTile = function () { table.done({ kind: 'dahai', tile: this._choose_pai.val, tsumogiri: this._choose_pai.val === table.drawn }); table.desk.WhenDoOperation(); };
    this.desk = {
      active: true, gameEndResult: null, players, oplist: [], dora: [], left_tile_count: 0, lastqipai: null, auto_hule: false, hangupCount: 0,
      index_player: 0, index_ju: 0, index_change: 0, index_ben: 0,
      // mode 2 = 半莊；房間 0 = 不是段位戰，AlphaJong 就不會用「這個段位的人比較弱」去調整
      game_config: { mode: { mode: 2 }, meta: { mode_id: 0 } },
      localPosition2Seat: (local) => (me + local) % 4, seat2LocalPosition: (seat) => (seat - me + 4) % 4,
      setAutoHule(on) { this.auto_hule = on; }, WhenDoOperation() { this.oplist = []; },
    };
  }

  done(action) { if (!this.pending) throw new Error(`沒有輪到自己卻送出動作：${action.kind}`); this.pending = false; this.act(action); }
  at(seat) { return this.desk.players[(seat - this.me + 4) % 4]; }
  /** 自己的手牌拿掉幾張並重新排好；要摸切時拿剛摸的那張 */
  pull(p, pais, drawn = false) {
    for (const pai of pais) {
      let i = p.hand.findIndex((h) => h.val.pai === pai && (h.val === this.drawn) === drawn);
      if (i < 0) i = p.hand.findIndex((h) => h.val.pai === pai);
      if (i < 0) throw new Error(`手上沒有 ${pai}`);
      p.hand.splice(i, 1);
    }
    this.drawn = null;
    p.hand.sort((a, b) => compare(a.val, b.val));
  }
  /** 拿掉手上的牌；別家只有張數 */
  drop(e, pais) {
    const p = this.at(e.actor);
    if (e.actor === this.me) this.pull(p, pais); else p.hand.splice(0, pais.length);
    return p;
  }

  /** @param {any} e mjai 事件 */
  on(e) {
    const { desk } = this;
    switch (e.type) {
      case 'start_kyoku':
        Object.assign(desk, { oplist: [], dora: [tileOf(e.dora_marker)], left_tile_count: 70, lastqipai: null, index_player: e.oya, index_ju: e.oya, index_change: WINDS.indexOf(e.bakaze), index_ben: e.honba });
        this.drawn = null; this.riichi = -1;
        for (const p of desk.players) {
          p.score = e.scores[p.seat]; p.liqibang._activeInHierarchy = false; p.container_ming.mings = []; p.container_qipai.clear(); p._choose_pai = null;
          p.hand = p.seat === this.me ? e.tehais[p.seat].map((x) => ({ val: tileOf(x), valid: true })).sort((a, b) => compare(a.val, b.val)) : Array.from({ length: 13 }, () => ({}));
        }
        break;
      case 'tsumo': {
        const p = this.at(e.actor);
        desk.left_tile_count--; desk.index_player = e.actor;
        if (e.actor === this.me) { this.drawn = tileOf(e.pai); p.hand.push({ val: this.drawn, valid: true }); } else p.hand.push({});
        break;
      }
      case 'reach': this.riichi = e.actor; break;
      case 'dahai': {
        const p = this.at(e.actor);
        desk.index_player = e.actor;
        // 別家：手切拿掉舊的一張（剛摸的留著），摸切拿掉剛摸的。AlphaJong 靠這個判斷手牌有沒有變過
        if (e.actor === this.me) this.pull(p, [e.pai], e.tsumogiri); else if (e.tsumogiri) p.hand.pop(); else p.hand.shift();
        p.container_qipai.AddQiPai(tileOf(e.pai), this.riichi === e.actor, e.tsumogiri);
        desk.lastqipai = p.container_qipai.last_pai;
        this.riichi = -1;
        break;
      }
      case 'reach_accepted': { const p = this.at(e.actor); p.score -= 1000; p.liqibang._activeInHierarchy = true; break; }
      case 'chi': case 'pon': case 'daiminkan':
        this.drop(e, e.consumed).container_ming.mings.push({ pais: [...e.consumed, e.pai].map(tileOf), from: [...e.consumed.map(() => e.actor), e.target] });
        this.at(e.target).container_qipai.last_pai = null; desk.index_player = e.actor;
        break;
      case 'ankan':
        this.drop(e, e.consumed).container_ming.mings.push({ pais: e.consumed.map(tileOf), from: e.consumed.map(() => e.actor) });
        break;
      case 'kakan': {
        const tile = tileOf(e.pai), m = this.drop(e, [e.pai]).container_ming.mings.find((x) => x.pais.length === 3 && x.pais.every((t) => t.type === tile.type && t.index === tile.index));
        m.pais.push(tile); m.from.push(e.actor);
        break;
      }
      case 'dora': desk.dora.push(tileOf(e.dora_marker)); break;
      default: break; // hora、ryukyoku、end_kyoku：下一局的 start_kyoku 會全部重設
    }
  }

  /** 把 possible_actions 變成遊戲給玩家的選項 */
  offer(possible) {
    const of = (type) => possible.filter((a) => a.type === type), names = (a) => a.consumed.map(nameOf).join('|'), list = [];
    const add = (type, combination = []) => list.push({ type, combination });
    const win = of('hora')[0], cuts = of('dahai');
    // 能胡排第一個：AlphaJong 每局開始會打開遊戲的「自動和牌」，有得胡一定先胡
    if (win) add(win.target === this.me ? OPS.zimo : OPS.rong);
    if (cuts.length) add(OPS.dapai);
    if (of('chi').length) add(OPS.eat, of('chi').map(names));
    if (of('pon').length) add(OPS.peng, of('pon').map(names));
    if (of('ankan').length) add(OPS.an_gang, of('ankan').map(names));
    if (of('daiminkan').length) add(OPS.ming_gang, of('daiminkan').map(names));
    if (of('kakan').length) add(OPS.add_gang, of('kakan').map((a) => [...a.consumed, a.pai].map(nameOf).join('|')));
    if (of('reach').length) add(OPS.liqi, [...new Set(of('reach')[0].candidates.map((c) => nameOf(c.pai)))]);
    if (of('ryukyoku').length) add(OPS.jiuzhongjiupai);
    for (const h of this.at(this.me).hand) h.valid = cuts.some((c) => c.pai === h.val.pai && c.tsumogiri === (h.val === this.drawn));
    this.desk.oplist = list; this.pending = true;
  }
  /** 這次的選項收掉（沒有動作時） */
  withdraw() { this.desk.oplist = []; this.pending = false; }

  /** AlphaJong 送給伺服器的訊息 */
  send(channel, name, data) {
    if (channel !== 'FastTest') throw new Error(`沒有處理的訊息：${channel}`);
    if (name === 'inputChiPengGang') this.done(data.cancel_operation ? { kind: 'none' } : { kind: 'call', type: data.type, index: data.index });
    else if (name === 'inputOperation' && data.type === OPS.liqi) this.done({ kind: 'reach', name: data.tile, tsumogiri: data.moqie });
    else if (name === 'inputOperation' && data.type === OPS.jiuzhongjiupai) this.done({ kind: 'call', type: data.type, index: 0 });
    else throw new Error(`沒有處理的訊息：${name} ${JSON.stringify(data)}`);
  }
}

const CALLS = { [OPS.eat]: 'chi', [OPS.peng]: 'pon', [OPS.an_gang]: 'ankan', [OPS.ming_gang]: 'daiminkan', [OPS.add_gang]: 'kakan', [OPS.zimo]: 'hora', [OPS.rong]: 'hora', [OPS.jiuzhongjiupai]: 'ryukyoku' };
/** 動作 → possible_actions 裡的一個；立直回傳兩段 @returns {any[]} */
export function answer(action, possible) {
  const pick = (list, name, tsumogiri) => { const same = list.filter((c) => nameOf(c.pai) === name); return same.find((c) => c.tsumogiri === tsumogiri) ?? same[0]; };
  let out;
  if (action.kind === 'none') out = possible.find((a) => a.type === 'none');
  else if (action.kind === 'call') out = possible.filter((a) => a.type === CALLS[action.type])[action.index];
  else if (action.kind === 'dahai') out = pick(possible.filter((a) => a.type === 'dahai'), action.tile.toString(), action.tsumogiri);
  else {
    const reach = possible.find((a) => a.type === 'reach'), cut = pick(reach?.candidates ?? [], action.name, action.tsumogiri);
    if (cut) return [{ type: 'reach', actor: reach.actor }, { type: 'dahai', actor: reach.actor, ...cut }];
  }
  if (!out) throw new Error(`對不到合法動作：${JSON.stringify(action)}`);
  return [out];
}
