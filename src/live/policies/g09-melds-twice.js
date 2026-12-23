// @ts-check
/** G9：副露連續兩次讀到才算；同一局內只增不減，碰會變成槓。 */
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
