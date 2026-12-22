// 牌河格子（視窗座標，左上角）：每格 32×44，間距 33；排距 36
export const RIVER = {
  0: { x0: 231, dir: 1, rows: [539, 503] },
  3: { x0: 286, dir: 1, rows: [426, 462, 498] },
  1: { x0: 737, dir: -1, rows: [426, 462, 498] },
  2: { x0: 661, dir: -1, rows: [352, 388] },
};
export const cells = (seat, n = 12) => RIVER[seat].rows.flatMap((y, r) => Array.from({ length: n }, (_, i) => ({ seat, r, i, x: RIVER[seat].x0 + RIVER[seat].dir * 33 * i, y })));
