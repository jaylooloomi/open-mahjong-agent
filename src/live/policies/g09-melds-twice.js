// @ts-check
/**
 * G9：副露連續兩次讀到才算；同一局內只增不減，碰會變成槓。
 * 自己的副露讀到的也一樣要兩次；剛按的吃碰槓、讀到的就是那一組，一次就算（不拖慢確認）。確認過的另外記在 memory.own.known，只增不減。
 */
import { alike, plain, sorted } from '../table-state.js';

export const id = 'G9', title = '副露讀到兩次才算、只增不減', stage = 'memory';

/** @param {string[][]} groups */
function tally(groups) {
  /** @type {Map<string, number>} */
  const c = new Map();
  for (const g of groups) c.set(g.join(), (c.get(g.join()) ?? 0) + 1);
  return c;
}

/**
 * @param {string[][]} known 已經確認的 @param {string[][]} read 這次讀到的 @param {string[][]} last 上次讀到的
 * @returns {string[][]}
 */
export function stick(known, read, last) {
  const now = tally(read), before = tally(last), old = tally(known);
  /** 連續兩次都讀到幾組 */
  const sure = (/** @type {string} */ key) => Math.min(now.get(key) ?? 0, before.get(key) ?? 0);
  /** @type {string[][]} */
  const out = [];
  for (const key of new Set([...old.keys(), ...now.keys()])) {
    const g = key.split(','), kong = [...g, g[0]].join();
    // 碰變成槓：原本那組碰不留；已經是槓、第四張被蓋住只看到三張，也不多記一組碰
    if (g.length === 3 && g[0] === g[1] && (old.has(kong) || sure(kong))) continue;
    for (let i = 0; i < Math.max(old.get(key) ?? 0, sure(key)); i++) out.push(g);
  }
  return out;
}

/** 這組是不是剛按的那個動作做出來的 @param {import('../table-state.js').Intent|undefined} intent @param {string[]} g */
function madeBy(intent, g) {
  switch (intent?.type) {
    // 吃進來的那張可能放在中間
    case 'chow': return sorted(g).join() === sorted(intent.tiles.map(plain)).join();
    case 'pong': return g.length === 3 && g.every((t) => alike(t, intent.tile));
    case 'kong': case 'addedKong': return g.length === 4 && g.every((t) => alike(t, intent.tile ?? ''));
    // 自己的暗槓可能只看得到牌背
    case 'concealedKong': return g.length === 4 && g.every((t) => t === 'back' || alike(t, intent.tile ?? ''));
    default: return false;
  }
}

/**
 * 自己的副露：多出來的那幾組要連續兩次讀到，或就是剛按的吃碰槓；少了就是少了（之前認錯）。
 * @param {string[][]} old 目前記的 @param {string[][]} read 這次讀到的 @param {string[][]} last 上次讀到的 @param {import('../table-state.js').Intent} [intent] 正在等結果的動作 @returns {string[][]}
 */
export function stickOwn(old, read, last, intent) {
  const had = tally(old);
  const extra = read.filter((g) => { const n = had.get(g.join()) ?? 0; had.set(g.join(), n - 1); return n <= 0; });
  const made = extra.filter((g) => madeBy(intent, g));
  if (read.join('|') === last.join('|') || made.length === extra.length) return read;
  // 別組這次認得不一樣：只加上剛做的那組（碰變成槓就換掉原本的碰）
  return made.length ? [...old.filter((g) => !made.some((k) => k.length === 4 && k.slice(0, 3).join() === g.join())), ...made] : old;
}
