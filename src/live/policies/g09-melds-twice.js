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
  const before = new Set(last.map((g) => g.join())), sure = tally(read.filter((g) => before.has(g.join()))), old = tally(known);
  /** @type {string[][]} */
  const out = [];
  for (const key of new Map([...old, ...sure]).keys()) {
    const g = key.split(',');
    // 碰變成槓：原本那組碰不留
    if (g.length === 3 && g[0] === g[1] && sure.has([...g, g[0]].join())) continue;
    for (let i = 0; i < Math.max(old.get(key) ?? 0, sure.get(key) ?? 0); i++) out.push(g);
  }
  return out;
}
