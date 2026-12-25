// @ts-check
/**
 * docs/refactor.md 的 R2、R4：src/live 不寫網站名稱、座標、顏色、樣板，也不自己拿時間與亂數。
 * 這裡只管「一段程式有沒有違規」；掃哪些檔、規則自己有沒有失靈，在 architecture.test.js。
 */

/** 網站的別名（中文名、英文網域）：資料夾名稱會自動加進來，新網站要在這裡補上別名 @type {Record<string, string[]>} */
export const ALIASES = { godcome: ['gamesofa', '神來也'], sandbox: ['沙盒'], riichisandbox: ['日麻沙盒'], mingxing: ['明星'] };
/** 不能出現的名稱 @param {string[]} sites sites/ 底下的資料夾 */
export const namesOf = (sites) => [...new Set([...sites, ...Object.entries(ALIASES).flat(2)])];

/** 「/」前面是這些就是正規表示式，不是除號 */
const BEFORE_REGEX = /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\breturn|\bcase|=>)\s*$/;

/**
 * 把程式拆成「程式碼」與「字串內容」：去掉註解與正規表示式，字串在程式碼裡留成 ''；樣板字串 ${…} 裡面的算程式碼。
 * @param {string} source @returns {{code:string, strings:string[]}}
 */
export function split(source) {
  let code = '', i = 0;
  /** @type {string[]} */
  const strings = [];
  /** @param {string} quote */
  const text = (quote) => {
    let got = '';
    for (i++; i < source.length && source[i] !== quote; i++) {
      if (source[i] === '\\') { got += source[++i]; continue; }
      if (quote === '`' && source[i] === '$' && source[i + 1] === '{') { i += 2; code += '('; walk('}'); code += ')'; continue; }
      got += source[i];
    }
    i++;
    strings.push(got);
    code += "''";
  };
  /** @param {string} end 遇到這個（同一層的）就停在它上面；空字串是一直到結尾 */
  const walk = (end) => {
    for (let depth = 0; i < source.length;) {
      const c = source[i], two = source.slice(i, i + 2);
      if (c === end && depth === 0) return;
      if (two === '//') { while (i < source.length && source[i] !== '\n') i++; continue; }
      if (two === '/*') { i = source.indexOf('*/', i + 2) + 2; if (i < 2) i = source.length; code += ' '; continue; }
      if (c === "'" || c === '"' || c === '`') { text(c); continue; }
      if (c === '/' && BEFORE_REGEX.test(code.slice(-12))) {
        for (let set = false, j = i + 1; j < source.length; j++) {
          if (source[j] === '\\') j++; else if (source[j] === '[') set = true; else if (source[j] === ']') set = false; else if (source[j] === '/' && !set) { i = j + 1; break; }
        }
        code += "''";
        continue;
      }
      if (c === '{') depth++;
      if (c === '}') depth--;
      code += c;
      i++;
    }
  };
  walk('');
  return { code, strings };
}

/** 牌種、張數用得到的最大數字（34 種牌）；再大的只能是等多久 */
const COUNT = 34;
const BOX = '(?:x|y|w|h|dx|dy|width|height|left|right|top|bottom)';
/** 常數名稱像位置、大小、顏色：就算是整百也不是毫秒 */
const PLACE = /(?:^|_)(?:X|Y|W|H|LEFT|RIGHT|TOP|BOTTOM|WIDTH|HEIGHT|SIZE|RADIUS|OFFSET|ROWS?|COLS?|POS|SPOT|AREA|R|G|B|RGB|COLOR)\d*(?:_|$)/;
/** 沒有底線、黏在後面的（BUTTONX、TILESIZE）；X、Y 結尾的一般單字除外，漏了哪個字就加進來 */
const STUCK_ON = /(?:X|Y|SIZE|WIDTH|HEIGHT|RADIUS|OFFSET)\d*$/, WORD = /(?:MAX|EVERY|DELAY|RETRY|READY|STEADY|LOBBY|PLAY|STAY|KEY|ANY|ONLY|EMPTY)$/;
const placed = (/** @type {string} */ name) => PLACE.test(name) || (STUCK_ON.test(name) && !WORD.test(name));
const NUMBER = /(?<![\w$.])(?:0[xob][\da-f_]+|\d[\d_]*(?:\.\d+)?(?:e\d+)?)/gi;

/** 在程式碼裡找 @type {[string, RegExp][]} */
const IN_CODE = [
  // 0 不算（起點、還沒有值）
  ['座標', new RegExp(`(?<![\\w$])${BOX}\\s*:\\s*-?(?!0\\b(?!\\.))\\d`, 'g')],
  ['座標', new RegExp(`(?<![\\w$])${BOX}\\s*(?:=(?![=>])|[-+*%]|[<>]=?|[!=]==?)\\s*-?\\d{2,}`, 'g')],
  ['座標', new RegExp(`\\d{2,}\\s*(?:[-+*%]|[<>]=?|[!=]==?)\\s*(?:[\\w$]+\\??\\.)+${BOX}\\b`, 'g')],
  ['座標', /\b(?:click|wheel)\s*(?:\?\.)?\(\s*-?\d/g],
  // 一位數不算：迴圈也會用 r
  ['顏色', /(?<![\w$.])[rgb]\s*[<>]=?\s*-?\d{2}|\d{2}\s*[<>]=?\s*[rgb](?![\w$(.])/g],
  ['顏色', /(?<![\w$.])0x[\da-f]+/gi],
  ['像素', /\.data\b|\bsubarray\b|\bgetImageData\b/g],
  ['樣板', /\b(?:templates?|assets)\b/gi],
  // 前面有「.」也算：global.setTimeout、self.performance.now()
  ['時間', /(?<![\w$])(?:Date|performance|setTimeout|setInterval|setImmediate|queueMicrotask|requestAnimationFrame|process|globalThis)\b/g],
  ['亂數', /\b(?:random\w*|crypto|getRandomValues)\b/g],
];
/** 在字串裡找 @type {[string, RegExp][]} */
const IN_TEXT = [
  ['顏色', /#(?:[\da-f]{3,4}){1,2}\b|\b(?:rgb|hsl)a?\(/gi],
  ['樣板', /[.#]{4,}|[01]{8,}|[A-Za-z\d+/]{40,}|\bassets\b|\.(?:png|json|bin)\b/g],
  ['亂數', /^(?:random|getRandomValues)$/g],
];

/** 一段程式違反了哪些；沒有就是空的 @param {string} source @param {string[]} names @returns {string[]} */
export function violations(source, names) {
  const { code, strings } = split(source), bad = [], lower = source.toLowerCase();
  for (const n of names) if (lower.includes(n.toLowerCase())) bad.push(`網站名稱 ${n}`);
  for (const [what, re] of IN_CODE) for (const m of code.matchAll(re)) bad.push(`${what} ${m[0].trim()}`);
  for (const [what, re] of IN_TEXT) for (const s of strings) for (const m of s.matchAll(re)) bad.push(`${what} ${m[0]}`);
  // 剩下的大數字：只准「大寫常數 = 整百毫秒」與換算成秒的 1000；WALL 是還沒讀到剩餘張數時先當幾張
  const rest = code.replace(/\b([A-Z][A-Z\d_]*) = (\d+)(?=\s*[;,\n])/g, (all, name, n) => (name === 'WALL' || (Number(n) % 100 === 0 && !placed(name)) ? '' : all)).replace(/[*/] 1000\b/g, '');
  for (const m of rest.matchAll(NUMBER)) if (Number(m[0].replaceAll('_', '')) > COUNT) bad.push(`像座標的數字 ${m[0]}`);
  // 一串數字（兩個以上、有大於 8 的）：座標或顏色；座位、副露組數不會這麼大
  for (const m of rest.matchAll(/\[\s*-?\d+(?:\s*,\s*-?\d+)+\s*\]/g)) if (Math.max(...(m[0].match(/\d+/g) ?? []).map(Number)) > 8) bad.push(`像座標的數字 ${m[0]}`);
  return bad;
}
