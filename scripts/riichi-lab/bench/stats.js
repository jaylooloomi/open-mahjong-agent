// 每副牌山一筆成績；誤差都以牌山為單位（同一副牌山的四場互相有關）。
const sum = (rows, f) => rows.reduce((x, r) => x + f(r), 0);
const games = (r) => r.rank.reduce((a, b) => a + b, 0);

export const METRICS = {
  每局輸贏: [(r) => r.ev, (r) => r.hands], 平均名次: [(r) => r.rank.reduce((a, c, i) => a + c * (i + 1), 0), games],
  胡牌: [(r) => 100 * r.win, (r) => r.hands], 自摸: [(r) => 100 * r.tsumo, (r) => r.hands], 放槍: [(r) => 100 * r.deal, (r) => r.hands],
  平均打點: [(r) => r.points, (r) => r.win], 平均失點: [(r) => r.lost, (r) => r.deal], 立直: [(r) => 100 * r.riichi, (r) => r.hands], 副露: [(r) => 100 * r.open, (r) => r.hands], 平均總分: [(r) => r.total, games],
};

/** 比值與每副牌山的影響量（用來算誤差、成對比較） */
function ratio(rows, [f, g]) {
  const G = sum(rows, g), m = G ? sum(rows, f) / G : 0, n = rows.length;
  return { m, parts: rows.map((r) => (G ? ((f(r) - m * g(r)) * n) / G : 0)) };
}
const seOf = (parts) => (parts.length > 1 ? Math.sqrt(parts.reduce((x, v) => x + v * v, 0) / (parts.length * (parts.length - 1))) : 0);

export const measure = (rows) => Object.fromEntries(Object.entries(METRICS).map(([k, fg]) => { const { m, parts } = ratio(rows, fg); return [k, [m, seOf(parts)]]; }));

/** a − b；同一副牌山配成一對 */
export function compare(a, b) {
  const other = new Map(b.map((r) => [r.wall, r])), left = a.filter((r) => other.has(r.wall)), right = left.map((r) => other.get(r.wall));
  if (!left.length) throw new Error('兩邊沒有共同的牌山');
  return { walls: left.length, ...Object.fromEntries(Object.entries(METRICS).map(([k, fg]) => { const x = ratio(left, fg), y = ratio(right, fg); return [k, [x.m - y.m, seOf(x.parts.map((v, i) => v - y.parts[i]))]]; })) };
}

export function faultsOf(rows) {
  const out = { decisions: sum(rows, (r) => r.decisions), illegal: 0, timeout: 0, crash: 0, error: 0, fill: {} };
  for (const { faults: f } of rows) if (f) {
    for (const k of ['illegal', 'timeout', 'crash', 'error']) out[k] += f[k];
    for (const [k, n] of Object.entries(f.fill)) out.fill[k] = (out.fill[k] ?? 0) + n;
  }
  out.badRate = (out.illegal + out.timeout + out.crash + out.error) / Math.max(1, out.decisions);
  return out;
}

export function summarize(rows) {
  return { walls: rows.length, matches: sum(rows, games), hands: sum(rows, (r) => r.hands), ...measure(rows), 名次: [0, 1, 2, 3].map((i) => sum(rows, (r) => r.rank[i])), 每次毫秒: sum(rows, (r) => r.time) / Math.max(1, sum(rows, (r) => r.decisions)), 最慢毫秒: Math.max(0, ...rows.map((r) => r.slow)), 出錯: faultsOf(rows) };
}
