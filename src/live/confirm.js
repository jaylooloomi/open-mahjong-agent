// @ts-check
/**
 * 按完之後看畫面確認有沒有成功。手牌、副露、聽牌手都等這裡確認了才改；沒成功就重按，最多再按 2 次。
 * 依據都是畫面上看得到的：摸牌消失、手牌變少、副露變多、剩餘張數變少、按鈕列消失。
 */
import { missingOne, settle } from './memory.js';
import { restAfterClaim } from './policies/g10-after-claim.js';
import { litButton, sorted, without } from './table-state.js';

/** @typedef {import('./memory.js').Memory} Memory */
/** @typedef {import('./memory.js').Pending} Pending */
/** @typedef {import('./table-state.js').TableState} TableState */
/** @typedef {'ok'|'lost'|'wait'|'again'|'choose'} Verdict  lost：沒做成（被別人搶走）；again：還沒反應，可以再按；choose：跳出吃法選擇框 */

/** 吃碰之後一直看不出結果，過這麼久就當作沒吃到 */
const GIVE_UP = 8000;
/** 牌剛離開時畫面會閃：同樣的結果要連續看到兩次（手牌讀得完整時一次就夠） */
const TWICE = 2;

/**
 * @param {Pending} p @param {TableState} s 這張截圖（沒有用記憶補過的） @param {Memory} m
 * @param {{now:number, retry:number, choiceWait:number, key?:string}} o key：現在畫面長怎樣（跟按的時候不一樣，就是換了一個問題） @returns {Verdict}
 */
export function verdict(p, s, m, { now, retry, choiceWait, key }) {
  const { intent, before } = p, idle = now - p.at, slow = idle >= retry ? 'again' : 'wait';
  // 離開牌桌：這局打完了
  if (s.screen !== 'table') return idle >= retry ? 'ok' : 'wait';
  const prompt = s.prompt?.value ?? 'none', hand = s.hand?.value ?? null, drawn = s.drawn?.value ?? null, wall = s.wall?.value ?? null;
  const drew = wall != null && before.wall != null && wall < before.wall, total = hand ? hand.length + (drawn ? 1 : 0) : null;

  if (p.step === 'ready') {
    const b = s.buttons?.find((x) => x.action === 'ready');
    if (b?.pressed) return 'ok';
    // 看不出有沒有按下（或按完鈕就不見了）：等一下就繼續，成不成功看自己頭上的「聽」標記
    return b?.pressed == null ? (idle >= retry / 2 ? 'ok' : 'wait') : slow;
  }
  switch (intent.type) {
    case 'discard': {
      if (prompt === 'claim') return 'ok';
      // 已經又輪到自己（中間漏看了）
      if (drew && drawn) return 'ok';
      if (prompt === 'turn' || drawn || drawn == null) return drawn == null ? 'wait' : slow;
      const whole = hand != null && hand.length % 3 === 1;
      // 吃碰後最右邊那張可能本來就不在摸牌的位置：手牌要真的少一張
      if (!before.drawn && hand && hand.length >= before.hand.length) return slow;
      return whole || ++p.seen >= TWICE ? 'ok' : 'wait';
    }
    case 'chow': case 'pong': case 'kong': {
      const need = intent.type === 'kong' ? 3 : 2;
      if (m.own.read.length > before.own) return 'ok';
      if (prompt !== 'claim') {
        if (total != null && hand && !hand.includes('?') && (total === before.hand.length - need || (need === 3 && total === before.hand.length - 2))) return 'ok';
        // 手牌讀不全，但輪到自己、又沒有人摸過牌：一定是吃碰成功了
        if (need === 2 && drawn && wall != null && wall === before.wall) return 'ok';
      }
      // 有人摸牌了、手牌卻沒變少：別人先碰走或胡走了
      if (drew || now - p.since >= GIVE_UP) return 'lost';
      if (intent.type === 'chow' && intent.choice.of > 1 && p.step === 'main') {
        if (s.choices?.value?.length === intent.choice.of) return 'choose';
        if (prompt === 'claim' && idle < choiceWait) return 'wait';
      }
      return prompt === 'claim' ? slow : 'wait';
    }
    case 'concealedKong': case 'addedKong': {
      // 槓完會補一張：自己的回合裡剩餘張數只會因為這樣變少
      if (drew || m.own.read.some((g) => g.length === 4 && g.includes(intent.tile ?? '')) || m.own.read.length > before.own) return 'ok';
      if (litButton(s, 'kong')) return slow;
      return now - p.since >= GIVE_UP / 2 ? 'lost' : 'wait';
    }
    // 有人摸了牌、或亮的鈕變了：已經是下一次詢問，再按就會把新的機會（甚至胡）按掉
    case 'pass': return prompt !== 'claim' || drew || (key != null && key !== p.key) ? 'ok' : slow;
    case 'win': return litButton(s, 'win') ? slow : 'ok';
    default: return 'ok';
  }
}

/** 確認成功了：這時才改記憶 @param {Memory} m @param {Pending} p @param {TableState} s @param {number} now */
export function commit(m, p, s, now) {
  const { intent, before } = p, all = sorted([...before.hand, ...(before.drawn ? [before.drawn] : [])]);
  switch (intent.type) {
    case 'discard': {
      if (m.ready) return;
      // 畫面讀得到剩下的手牌就以它為準（真的打出去的可能不是想打的那張）
      const hand = s.prompt?.value === 'none' ? s.hand?.value ?? null : null;
      const rest = hand && missingOne(all, hand) ? hand : without(all, intent.tile);
      if (!rest) return;
      const melds = (16 - rest.length) / 3;
      settle(m, rest);
      // 聽鈕真的按成了才進入報聽狀態
      if (intent.ready && p.pressed) m.ready = { tiles: sorted(rest), melds, ...(p.pressed === 'maybe' ? { doubt: now } : {}) };
      return;
    }
    case 'chow': case 'pong': {
      const tiles = intent.type === 'chow' ? intent.tiles : [intent.tile, intent.tile, intent.tile], claimed = intent.type === 'chow' ? intent.claimed : intent.tile;
      m.claim = { kind: intent.type, claimed, tiles, rest: restAfterClaim(before.hand, tiles, claimed), at: now, confirmed: true };
      m.own.known.push([...tiles]);
      m.tiles = m.turn = m.asked = null;
      return;
    }
    case 'kong':
      m.own.known.push(Array(4).fill(intent.tile));
      m.tiles = m.turn = m.asked = null;
      return;
    case 'concealedKong':
      if (!intent.tile) return;
      m.own.known.push([intent.tile, 'back', 'back', 'back']);
      if (m.ready) m.ready = { ...m.ready, tiles: m.ready.tiles && m.ready.tiles.filter((t) => t !== intent.tile), melds: m.ready.melds + 1 };
      else m.tiles = m.turn = null;
      return;
    case 'addedKong': {
      const g = m.own.known.find((x) => x.length === 3 && x.every((t) => t === intent.tile));
      if (g) g.push(/** @type {string} */ (intent.tile));
      if (!m.ready) m.tiles = m.turn = null;
      return;
    }
  }
}
