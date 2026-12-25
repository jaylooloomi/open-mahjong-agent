// @ts-check
/**
 * 產生單檔版網頁：台麻沙盒 index.html、日麻沙盒 riichi.html。把瀏覽器入口與它 import 到的所有模組，
 * 包成一段行內 script，放進開發版網頁（dev.html、riichi.dev.html）的版面裡。
 *
 * 為什麼要單檔：直接雙擊 HTML（file://）或在 App 裡點開（靜態快照，網址是 data:）時，
 * 瀏覽器不會載入相對路徑的 ES 模組，畫面就只剩工具列。單檔版不需要伺服器也能玩。
 *
 * 每個模組包成一個函式，import／export 改成同一份模組表上的取用，分層與 DI 結構原封不動。
 * 只支援本專案用到的寫法：具名／命名空間／純副作用 import，以及 export function/class/const/let 與 export { }。
 *
 *   node scripts/build.js            產生每一頁
 *   node scripts/build.js --check    只檢查每一頁是否為最新（不寫檔），過期時結束碼 1
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TEMPLATE = 'dev.html';
export const OUTPUT = 'index.html';
export const ENTRY = 'src/browser/main.js';

/** 每一頁：從哪個版面、哪個入口，產生哪個檔案。各頁互不相干 */
export const PAGES = Object.freeze([{ template: TEMPLATE, output: OUTPUT, entry: ENTRY }, { template: 'riichi.dev.html', output: 'riichi.html', entry: 'src/browser/riichi/main.js' }]);
const DEV_ONLY = /[ \t]*<!-- dev-only -->[\s\S]*?<!-- \/dev-only -->\n?/g;
const banner = (/** @type {string} */ template) => `<!-- 這個檔案由 scripts/build.js 從 ${template} 與 src/ 產生，請勿直接修改；改完程式執行 npm run build。 -->`;

// import 子句不會含引號或分號，用 [^;'"] 避免跨到下一行的 import
const IMPORT_RE = /^import\s+(?:([^;'"]*?)\s+from\s+)?['"]([^'"]+)['"][ \t]*;?[ \t]*(?:\/\/.*)?$/gm;
const EXPORT_LIST_RE = /^export\s*\{([^}]*)\}\s*(?:from\s+['"]([^'"]+)['"])?[ \t]*;?[ \t]*(?:\/\/.*)?$/gm;
const EXPORT_DECL_RE = /^export\s+(async\s+function\*?|function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm;
const NAME_RE = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/;

/** @param {string} id @param {string} spec */
function resolveSpecifier(id, spec) {
  if (!spec.startsWith('.')) throw new Error(`${id}：只支援相對路徑的 import，遇到「${spec}」`);
  return relative(ROOT, resolve(ROOT, dirname(id), spec)).split(sep).join('/');
}

/**
 * 把一個 ES 模組改寫成函式主體。
 * @param {string} id   以專案根目錄為基準的路徑，例如 src/core/tiles.js
 * @param {string} code
 * @returns {{body: string, deps: string[], names: string[], wants: [string, string][]}} names：匯出了什麼；wants：從哪個模組拿了什麼
 */
export function transformModule(id, code) {
  /** @type {string[]} */
  const deps = [];
  /** @type {Array<[string, string]>} 匯出名稱 → 取值運算式 */
  const exported = [];
  /** @type {[string, string][]} */
  const wants = [];
  const req = (/** @type {string} */ dep) => `__require(${JSON.stringify(dep)})`;

  let body = code.replace(IMPORT_RE, (_, clause, spec) => {
    const dep = resolveSpecifier(id, spec);
    deps.push(dep);
    if (!clause) return `${req(dep)};`;
    const text = clause.trim();
    const ns = text.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
    if (ns) return `const ${ns[1]} = ${req(dep)};`;
    const named = text.match(/^\{([^}]*)\}$/);
    if (!named) throw new Error(`${id}：不支援的 import 寫法「${text}」（預設匯入或混合寫法）`);
    const parts = named[1].split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
      const m = s.match(NAME_RE);
      if (!m) throw new Error(`${id}：看不懂的 import 名稱「${s}」`);
      wants.push([dep, m[1]]);
      return m[2] ? `${m[1]}: ${m[2]}` : m[1];
    });
    return `const { ${parts.join(', ')} } = ${req(dep)};`;
  });

  body = body.replace(EXPORT_LIST_RE, (_, list, from) => {
    const source = from ? req(resolveSpecifier(id, from)) : null;
    if (from) deps.push(resolveSpecifier(id, from));
    for (const item of list.split(',').map((/** @type {string} */ s) => s.trim()).filter(Boolean)) {
      const m = item.match(NAME_RE);
      if (!m) throw new Error(`${id}：看不懂的 export 名稱「${item}」`);
      exported.push([m[2] ?? m[1], source ? `${source}.${m[1]}` : m[1]]);
    }
    return '';
  });

  body = body.replace(EXPORT_DECL_RE, (_, kind, name) => {
    exported.push([name, name]);
    return `${kind} ${name}`;
  });

  const leftover = body.match(/^(import|export)\b.*$/m);
  if (leftover) throw new Error(`${id}：打包器不支援這一行：${leftover[0]}`);
  if (/\bimport\.meta\b|\bimport\s*\(/.test(body.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))) {
    throw new Error(`${id}：打包器不支援 import.meta 與動態 import()`);
  }

  // 匯出用 getter：與 ES 模組一樣是即時綁定，函式宣告會提升，宣告順序不影響
  const getters = exported.map(([name, expr]) => `  ${JSON.stringify(name)}: { enumerable: true, get: () => ${expr} },`).join('\n');
  return { body: `Object.defineProperties(exports, {\n${getters}\n});\n${body}`, deps, names: exported.map(([name]) => name), wants };
}

/**
 * 從入口收集所有模組並包成一支 script（立即執行函式）。
 * @param {string} [entry]
 * @returns {{code: string, modules: string[]}}
 */
export function buildBundle(entry = ENTRY) {
  /** @type {Map<string, ReturnType<typeof transformModule>>} */
  const modules = new Map();
  const pending = [entry];
  while (pending.length) {
    const id = /** @type {string} */ (pending.shift());
    if (modules.has(id)) continue;
    const mod = transformModule(id, readFileSync(join(ROOT, id), 'utf8').replace(/\r\n/g, '\n'));
    modules.set(id, mod);
    pending.push(...mod.deps);
  }
  assertAcyclic(modules);
  // 拿了對方沒有匯出的名字（例如 export const A = 1, B = 2 只認得 A）：瀏覽器裡會默默變成 undefined，這裡就擋下
  for (const [id, m] of modules) for (const [dep, name] of m.wants) if (!modules.get(dep)?.names.includes(name)) throw new Error(`${id}：${dep} 沒有匯出 ${name}（一個 export const 只能宣告一個名字）`);

  const ids = [...modules.keys()].sort();
  // 模組主體不縮排：多行樣板字串的內容才會與原始碼完全相同
  const defs = ids.map((id) => {
    const body = /** @type {{body: string}} */ (modules.get(id)).body;
    return `// ── ${id}\ndefine(${JSON.stringify(id)}, function (exports, __require) {\n'use strict';\n${body}\n});`;
  });
  const code = [
    '(function () {',
    "  'use strict';",
    '  var factories = new Map();',
    '  var cache = new Map();',
    '  function define(id, factory) { factories.set(id, factory); }',
    '  function __require(id) {',
    '    if (cache.has(id)) return cache.get(id);',
    "    var factory = factories.get(id);",
    "    if (!factory) throw new Error('找不到模組：' + id);",
    '    var exports = {};',
    '    cache.set(id, exports);',
    '    factory(exports, __require);',
    '    return exports;',
    '  }',
    ...defs,
    `  __require(${JSON.stringify(entry)});`,
    '})();',
  ].join('\n');
  return { code, modules: ids };
}

/** 模組之間不能循環 import（分層架構本來就不該有） @param {Map<string, {deps: string[]}>} modules */
function assertAcyclic(modules) {
  /** @type {Map<string, 'visiting'|'done'>} */
  const state = new Map();
  /** @param {string} id @param {string[]} path */
  const visit = (id, path) => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'visiting') throw new Error(`模組循環 import：${[...path, id].join(' → ')}`);
    state.set(id, 'visiting');
    for (const dep of modules.get(id)?.deps ?? []) visit(dep, [...path, id]);
    state.set(id, 'done');
  };
  for (const id of modules.keys()) visit(id, []);
}

/** 產生一頁的完整內容 @param {{template:string, entry:string}} [page] */
export function buildHtml({ template: name, entry } = PAGES[0]) {
  const template = readFileSync(join(ROOT, name), 'utf8').replace(/\r\n/g, '\n'), tag = `<script type="module" src="./${entry}"></script>`;
  if (!template.includes(tag)) throw new Error(`${name} 裡找不到 ${tag}`);
  const { code } = buildBundle(entry);
  const inline = `<script>\n${code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}\n</script>`;
  return template
    .replace(DEV_ONLY, '')
    .replace('<!DOCTYPE html>\n', `<!DOCTYPE html>\n${banner(name)}\n`)
    .replace(tag, () => inline);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  for (const page of PAGES) {
    const html = buildHtml(page), target = join(ROOT, page.output);
    if (process.argv.includes('--check')) {
      let current = '';
      try { current = readFileSync(target, 'utf8').replace(/\r\n/g, '\n'); } catch { /* 沒有檔案就是過期 */ }
      if (current === html) { console.log(`${page.output} 是最新的`); continue; }
      console.error(`${page.output} 不是最新的，請執行 npm run build`);
      process.exitCode = 1;
    } else {
      writeFileSync(target, html);
      console.log(`已產生 ${page.output}（${Math.round(Buffer.byteLength(html) / 1024)} KB）`);
    }
  }
}
