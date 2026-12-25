// @ts-check
/**
 * 日麻桌的鏡頭：把桌上的位置換成畫面上的點。長度以一張牌的寬為 1，x 往右、y 往對家、z 往上，原點在桌子正中間。
 * 每一家看桌子的方向不同，at() 用「從那一家看過去」的座標：u 往右、v 往自己（越大離桌子中間越遠）。
 */

/** 畫面大小（邏輯座標），實際會等比例縮放 */
export const WIDTH = 1280;
export const HEIGHT = 720;
/** 牌的寬、高、厚 */
export const TILE = Object.freeze({ w: 1, h: 1.35, d: 0.72 });

/** 鏡頭位置、看著哪裡、放大多少、對準畫面的哪一點 */
const EYE = [0, -23, 27], LOOK = [0, -0.4, 0], ZOOM = 1130, CENTER = [WIDTH / 2, 318];

/** @typedef {[number, number, number]} P3 */
/** @typedef {[number, number]} P2 */

const unit = (/** @type {number[]} */ a) => { const n = Math.hypot(a[0], a[1], a[2]); return a.map((x) => x / n); };
const cross = (/** @type {number[]} */ a, /** @type {number[]} */ b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const FORWARD = unit([LOOK[0] - EYE[0], LOOK[1] - EYE[1], LOOK[2] - EYE[2]]), RIGHT = unit(cross(FORWARD, [0, 0, 1])), UP = cross(RIGHT, FORWARD);

/** 桌上的點 → 畫面上的點 @param {number[]} p @returns {P2} */
export function project(p) {
  const d = [p[0] - EYE[0], p[1] - EYE[1], p[2] - EYE[2]], z = dot(d, FORWARD);
  return [CENTER[0] + (ZOOM * dot(d, RIGHT)) / z, CENTER[1] - (ZOOM * dot(d, UP)) / z];
}

/** 離鏡頭多遠：遠的先畫 @param {number[]} p */
export const distance = (p) => Math.hypot(p[0] - EYE[0], p[1] - EYE[1], p[2] - EYE[2]);

/** 某一家眼中的位置 → 桌上的點 @param {number} seat @param {number} u @param {number} v @param {number} [z] @returns {P3} */
export function at(seat, u, v, z = 0) {
  return seat === 0 ? [u, -v, z] : seat === 1 ? [v, u, z] : seat === 2 ? [-u, v, z] : [-v, -u, z];
}

/** 這一面（四個角，照順序）朝著鏡頭 @param {P2[]} q */
export const facing = (q) => q.reduce((s, [x, y], i) => { const [a, b] = q[(i + 1) % q.length]; return s + x * b - a * y; }, 0) > 0;
