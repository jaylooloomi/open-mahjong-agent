// @ts-check
/**
 * 按完之後看畫面確認有沒有成功。手牌、副露、聽牌手都等這裡確認了才改；沒成功就重按，最多再按 2 次。
 * 依據都是畫面上看得到的：摸牌消失、手牌變少、副露變多、剩餘張數變少、按鈕列消失。看不到結果就當作沒做成，
 * 之後照畫面重新判斷（真的打出去、吃到了，memory.js 會從手牌的變化看出來）。
 */
import { missingOne, settle, wholeHand } from './memory.js';
import { isReady } from './policies/g07-ready-confirmed.js';
import { restAfterClaim } from './policies/g10-after-claim.js';
import { alike, isHeld, litButton, plain, sorted, SURE, takeOne, without } from './table-state.js';

/** @typedef {import('./memory.js').Memory} Memory */
/** @typedef {import('./memory.js').Pending} Pending */
/** @typedef {import('./table-state.js').TableState} TableState */
/** @typedef {'ok'|'lost'|'wait'|'again'|'choose'} Verdict  lost：沒做成或看不到結果（不改記憶，照現在的畫面重新決定）；again：還沒反應，可以再按；choose：跳出吃法選擇框 */

/** 吃碰之後一直看不出結果，過這麼久就當作沒吃到 */
const GIVE_UP = 8000;
/** 看到聽鈕按下去了：比看不出來的多等這麼久，還沒看到「聽」標記才更正成沒報成 */
const SEEN = 18000;
/** 按到了、在等別家決定：最多等這麼久（每家想的時間約 10 秒） */
const HOLD = 30000;
/** 牌剛離開時畫面會閃：同樣的結果要連續看到兩次（手牌讀得完整時一次就夠） */
const TWICE = 2;
/** 要回答的鈕（取消、關閉、取消代打不算） */
const ASKING = new Set(['chow', 'pong', 'kong', 'win', 'ready']);

/** 現在亮著哪些要回答的鈕（確定是的才算） @param {TableState} s @param {boolean} [ready] 報聽後：不太確定的槓鈕也算（只跳出右下角小框的加槓） */
export const asksOf = (s, ready = false) => (s.buttons ?? []).filter((b) => b.lit && ASKING.has(b.action) && (b.score >= SURE || b.byText || (ready && b.action === 'kong'))).map((b) => b.action).sort();
/** 不是自己按出來的新鈕：畫面已經換了一個問題，再按就會把新的機會（甚至胡）按掉 @param {Pending} p @param {TableState} s @param {Memory} m */
const newAsk = (p, s, m) => { const old = p.asks; return old != null && asksOf(s, m.ready != null).some((a) => !old.includes(a)); };

/**
 * @param {Pending} p @param {TableState} s 這張截圖（沒有用記憶補過的） @param {Memory} m 已經看過這張截圖的記憶
 * @param {{now:number, retry:number, choiceWait:number, discard?:number, key?:string}} o discard：打牌隔多久才再按一次（動畫比較慢）；key：現在問的是什麼（跟按的時候不一樣，就是換了一個問題） @returns {Verdict}
 */
export function verdict(p, s, m, { now, retry, choiceWait, discard = retry, key }) {
  const { intent, before } = p, idle = now - p.at, slow = idle >= (p.step === 'main' && intent.type === 'discard' ? discard : retry) ? 'again' : 'wait';
  // 離開牌桌（彈窗、認不得的畫面）：看不到結果，不能當成功。例外：胡完的慶祝畫面就是認不得的畫面；到了結算、大廳，胡和「不要」都不會再問了
  if (s.screen !== 'table') {
    if (idle < retry) return 'wait';
    const over = s.screen !== 'popup' && s.screen !== 'unknown';
    return (over && (intent.type === 'pass' || intent.type === 'abort')) || (intent.type === 'win' && s.screen !== 'popup') ? 'ok' : 'lost';
  }
  // 剩餘張數讀錯一次不算數：用記憶過濾過的
  const prompt = s.prompt?.value ?? 'none', hand = s.hand?.value ?? null, drawn = s.drawn?.value ?? null, wall = s.wall?.value == null ? null : m.wall;
  const drew = wall != null && before.wall != null && wall < before.wall, total = hand ? hand.length + (drawn ? 1 : 0) : null, had = before.hand.length + (before.drawn ? 1 : 0);

  // 最右邊換成別張牌了：上次的已經做完、又摸了一張，不能再按。還看不清楚（多半是摸牌動畫，或打出去的牌正在自己面前放大）就先等，太久就重新決定
  const blur = retry + (intent.type === 'discard' ? discard : retry);
  const other = drawn !== null && drawn !== '' && before.drawn !== '' && drawn !== before.drawn;

  if (p.step === 'ready') {
    // 摸到的牌能胡、能槓，鈕晚一點才跳出來：重新決定
    if (newAsk(p, s, m)) return 'lost';
    const b = s.buttons?.find((x) => x.action === 'ready');
    if (b?.pressed) return 'ok';
    // 看不出有沒有按下（或按完鈕就不見了）：等一下就繼續，成不成功看自己頭上的「聽」標記
    return b?.pressed == null ? (idle >= retry / 2 ? 'ok' : 'wait') : idle >= 2 * retry ? 'again' : 'wait'; // 鈕變得慢：太早再按一次就變成取消
  }
  switch (intent.type) {
    case 'discard': {
      // 別人已經打了下一張在問；自己的按鈕列還留著、只是被認成等吃碰的排法時，摸牌還在手上
      if (prompt === 'claim' && !drawn) return hand == null || total == null || total < had ? 'ok' : slow;
      // 已經又輪到自己（中間漏看了）
      if (drew && drawn) return 'ok';
      // 按的時候就看不清楚摸到哪張：現在看清楚了，不一定是新摸的，重新決定
      if (other && before.drawn === '?') return 'lost';
      if (other) return drawn === '?' ? (idle >= blur ? 'lost' : 'wait') : ++p.seen >= TWICE ? 'ok' : 'wait';
      if (newAsk(p, s, m)) return 'lost';
      if (prompt !== 'none' || drawn || drawn == null) return drawn == null ? 'wait' : slow;
      // 吃碰後最右邊那張可能本來就不在摸牌的位置：手牌要真的少一張
      if (total != null && total >= had) return slow;
      // 剛好少一張才一次就算；只讀到右邊一截時張數也可能很像，要連續兩次
      return (hand != null && missingOne([...before.hand, ...(before.drawn ? [before.drawn] : [])], hand) != null) || ++p.seen >= TWICE ? 'ok' : 'wait';
    }
    case 'chow': case 'pong': case 'kong': {
      const need = intent.type === 'kong' ? 3 : 2, used = intent.type === 'chow' ? intent.tiles.find((t) => t !== intent.claimed) : intent.tile;
      const count = (/** @type {string[]} */ ts) => ts.filter((t) => used != null && alike(t, used)).length, clear = hand != null && total != null && !hand.includes('?');
      // 詢問消失過、現在又在問：是下一張牌了（剩餘張數讀不到時只能這樣看），再按就是沒想過就吃
      if (prompt === 'none' && !asksOf(s).length) p.gone = true;
      if (prompt === 'claim') {
        // 按過的那顆變暗：還是同一次詢問（按下去時按鈕列會閃一下）
        const held = isHeld(s, intent.type);
        if (!held && ((p.gone && idle >= retry) || (drew && need === 2) || newAsk(p, s, m))) return 'lost';
        // 明槓：剩餘張數先變少、按鈕列還沒收掉，是正在補牌
        if (!held && (drew || p.gone)) return idle >= 2 * retry ? 'lost' : 'wait';
        if (intent.type === 'chow' && intent.choice.of > 1 && p.step === 'main') {
          const boxes = s.choices?.value?.length ?? 0;
          if (boxes === intent.choice.of) return 'choose';
          // 吃法的數目跟想的不一樣：不亂選
          if (boxes) return idle >= choiceWait ? 'lost' : 'wait';
          if (idle < choiceWait) return 'wait';
        }
        if (held) return now - p.since >= HOLD ? 'lost' : 'wait';
        return now - p.since >= GIVE_UP ? 'lost' : slow;
      }
      if (m.own.read.length > before.own) return 'ok';
      // 手牌少了該少的張數，而且用掉的那幾張不在了（只讀到右邊一截時張數也會剛好）
      if (clear && count([...hand, drawn ?? '']) < count(before.hand) && (total === before.hand.length - need || (need === 3 && total === before.hand.length - 2))) return 'ok';
      // 手牌讀得完整、一張都沒少，又摸了牌：沒吃到
      if (clear && drawn && total > before.hand.length) return 'lost';
      if (need === 2) {
        // 手牌讀不全，但輪到自己、又沒有人摸過牌：一定是吃碰成功了
        if (drawn && wall != null && wall === before.wall) return 'ok';
        // 有人摸牌了、手牌卻沒變少：別人先碰走或胡走了
        if (drew) return 'lost';
      } else if (drew) {
        // 明槓會補一張：剩餘張數本來就會少。手牌都還在才是沒槓到；讀不全就再等一下
        if (clear && total >= before.hand.length) return 'lost';
        if (drawn && idle >= 2 * retry) return 'ok';
      }
      return now - p.since >= GIVE_UP ? 'lost' : 'wait';
    }
    case 'concealedKong': case 'addedKong': {
      // 槓完會補一張：自己的回合裡剩餘張數只會因為這樣變少。沒看到補進來的牌、或暗槓後手牌一張沒少：是被代打打掉、下家摸牌了
      const mine = drawn || prompt === 'turn', kept = intent.type === 'concealedKong' && hand != null && !hand.includes('?') && hand.length >= before.hand.length;
      if ((drew && mine && !kept) || m.own.read.some((g) => g.length === 4 && g.includes(plain(intent.tile ?? ''))) || m.own.read.length > before.own) return 'ok';
      // 剩餘張數讀不到時看手牌：剛好少了槓掉的那幾張、又補進一張別的牌
      if (hand && drawn && drawn !== intent.tile && left([...before.hand, ...(before.drawn ? [before.drawn] : [])], intent.tile, intent.type === 'addedKong' ? 1 : 4)?.join() === sorted(hand).join()) return 'ok';
      if (newAsk(p, s, m)) return 'lost';
      // 只有摸牌換了：可能是認錯，不算槓成；但也可能是補進來的，不能再按一次
      if (other) return idle >= blur ? 'lost' : 'wait';
      if (litButton(s, 'kong')) return slow;
      return now - p.since >= GIVE_UP / 2 ? 'lost' : 'wait';
    }
    // 有人摸了牌、或亮的鈕變了：已經是下一次詢問，再按就會把新的機會（甚至胡）按掉
    case 'pass': return prompt !== 'claim' || drew || (key != null && key !== p.key) ? 'ok' : slow;
    case 'win': case 'abort': return litButton(s, intent.type) ? slow : 'ok';
    default: return 'ok';
  }
}

/** 槓完手上剩的（不含補進來的）：牌還在移動、讀不全時用它補；算不出來回 null @param {string[]} hand @param {string|null} tile @param {number} n */
function left(hand, tile, n) {
  /** @type {string[]|null} */
  let rest = tile ? [...hand] : null;
  for (let i = 0; i < n; i++) rest = rest && takeOne(rest, /** @type {string} */ (tile));
  return rest && wholeHand(rest) ? sorted(rest) : null;
}

/** 確認成功了：這時才改記憶 @param {Memory} m @param {Pending} p @param {TableState} s @param {number} now */
export function commit(m, p, s, now) {
  const { intent, before } = p, all = sorted([...before.hand, ...(before.drawn ? [before.drawn] : [])]);
  switch (intent.type) {
    case 'discard': {
      // 畫面讀得到剩下的手牌就以它為準（真的打出去的可能不是想打的那張）
      const hand = s.prompt?.value === 'none' ? s.hand?.value ?? null : null, gone = hand && missingOne(all, hand);
      // 看手牌少了一張時可能已經記過了
      if (before.thrown == null || m.thrown.length === before.thrown) m.thrown.push(gone ?? intent.tile);
      if (m.ready) return;
      const rest = gone ? hand : without(all, intent.tile);
      if (!rest) return;
      const whole = wholeHand(rest), melds = whole ? (m.size - rest.length) / 3 : m.own.known.length;
      // 打的時候沒看清楚摸到哪張：不能當成看清楚的 17 張
      settle(m, rest, all.includes('?') ? null : all);
      // 手牌本來就沒讀全：不記殘缺的，下次重讀
      if (!whole) m.tiles = null;
      if (!intent.ready || !p.pressed) return;
      // 聽鈕按成了才進入報聽狀態（鈕變得慢時可能又被按掉，還是要等「聽」標記）；看不出來就先存疑，看到標記才算（syncReady）
      const got = { tiles: whole ? sorted(rest) : null, melds };
      if (isReady({ pressed: p.pressed === true, badge: m.badges[0] })) m.ready = { ...got, doubt: now + SEEN }; else m.doubt = { ...got, at: now };
      return;
    }
    case 'chow': case 'pong': {
      const tiles = intent.type === 'chow' ? intent.tiles : [intent.tile, intent.tile, intent.tile], claimed = intent.type === 'chow' ? intent.claimed : intent.tile;
      m.claim = { kind: intent.type, claimed, tiles, rest: restAfterClaim(before.hand, tiles, claimed), at: now, confirmed: true };
      m.own.known.push(tiles.map(plain));
      m.tiles = m.turn = m.asked = m.doubt = null;
      return;
    }
    case 'kong':
      m.own.known.push(Array(4).fill(plain(intent.tile)));
      m.tiles = left(before.hand, intent.tile, 3);
      m.turn = m.asked = m.doubt = null;
      return;
    case 'concealedKong':
      if (!intent.tile) return;
      m.own.known.push([plain(intent.tile), 'back', 'back', 'back']);
      if (m.ready) m.ready = { ...m.ready, tiles: m.ready.tiles && m.ready.tiles.filter((t) => !alike(t, intent.tile ?? '')), melds: m.ready.melds + 1 };
      else { m.tiles = left(all, intent.tile, 4); m.turn = m.claim = null; }
      return;
    case 'addedKong': {
      const g = m.own.known.find((x) => x.length === 3 && x.every((t) => alike(t, intent.tile ?? '')));
      if (g) g.push(plain(intent.tile ?? ''));
      if (!m.ready) { m.tiles = left(all, intent.tile, 1); m.turn = m.claim = null; }
      return;
    }
  }
}
