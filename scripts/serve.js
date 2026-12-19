#!/usr/bin/env node
// @ts-check
/**
 * 零依賴的本機靜態伺服器：提供專案根目錄
 * （/ → index.html 單檔版，/dev.html → 直接載入 src/ 模組的開發版，/preview.html → 畫面預覽）。
 *
 *   node scripts/serve.js [--port 8790] [--host 127.0.0.1] [--overlay <圖片路徑或資料夾>] [--video <影片路徑或資料夾>] [--collect <資料夾>]
 *
 * --overlay 只供比例校準：把指定的圖片放在 /__overlay.png，預覽頁可半透明疊在畫面上比對。
 * --video 只供比對：把參考影片放在 /__video（支援分段讀取，瀏覽器才能拖時間軸），
 *   重播時可並排、疊圖，或逐秒打分（見 docs/compare.md）。
 * 圖片與影片都直接從原路徑讀取，不會複製進專案。給資料夾時取裡面檔名排序第一個相符的檔案
 *（例如 --video doc --overlay doc：doc/ 裡的影片與參考圖，不必寫出檔名）。
 * --collect 只供畫面辨識收樣本：瀏覽器 POST /__collect/<檔名> 的內容存進該資料夾（檔名只能是英數字、-、_、.）。
 */
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.ndjson': 'application/x-ndjson; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
});

const OVERLAY_PATH = '/__overlay.png';
const VIDEO_PATH = '/__video';
const COLLECT_PREFIX = '/__collect/';
/** 收樣本時一個檔案的上限 */
const COLLECT_MAX = 32 * 1024 * 1024;

/** --video 給資料夾時找的副檔名 */
export const VIDEO_EXTS = Object.freeze(['.mp4', '.webm']);
/** --overlay 給資料夾時找的副檔名 */
export const IMAGE_EXTS = Object.freeze(['.png', '.jpg', '.jpeg', '.webp']);

/**
 * --video／--overlay 的路徑：是檔案就照用；是資料夾就取裡面檔名排序第一個副檔名相符的檔案。
 * 路徑不存在或資料夾裡沒有相符的檔案時丟出錯誤（啟動時就說，不要等到瀏覽器要檔才 404）。
 * @param {string|null} target @param {readonly string[]} exts
 * @returns {Promise<string|null>}
 */
export async function resolveMedia(target, exts) {
  if (!target) return null;
  let info;
  try {
    info = await stat(target);
  } catch {
    throw new Error(`找不到：${target}`);
  }
  if (!info.isDirectory()) return target;
  const names = (await readdir(target, { withFileTypes: true }))
    .filter((d) => d.isFile() && exts.includes(path.extname(d.name).toLowerCase()))
    .map((d) => d.name)
    .sort();
  if (names.length === 0) throw new Error(`${target} 裡沒有 ${exts.join('／')} 檔`);
  return path.join(target, names[0]);
}

/** @param {string} file */
const mimeOf = (file) => MIME[/** @type {keyof typeof MIME} */ (path.extname(file).toLowerCase())] ?? 'application/octet-stream';

/**
 * @param {{root?: string, overlay?: string|null, video?: string|null, collect?: string|null}} [options]
 * @returns {http.Server}
 */
export function createStaticServer({ root = ROOT, overlay = null, video = null, collect = null } = {}) {
  const base = path.resolve(root);
  return http.createServer((req, res) => {
    serve(req, res, base, { overlay, video, collect }).catch((err) => {
      if (!res.headersSent) send(res, 500, `伺服器錯誤：${err instanceof Error ? err.message : String(err)}`);
      else res.destroy();
    });
  });
}

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {string} base
 * @param {{overlay: string|null, video: string|null, collect?: string|null}} extras
 */
async function serve(req, res, base, { overlay, video, collect = null }) {
  if (req.method === 'POST' && collect && (req.url ?? '').startsWith(COLLECT_PREFIX)) {
    await saveCollected(req, res, collect);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    send(res, 405, '只支援 GET／HEAD');
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    send(res, 400, '網址格式錯誤');
    return;
  }
  if (pathname.includes('\0')) {
    send(res, 400, '網址格式錯誤');
    return;
  }
  if (pathname === OVERLAY_PATH) {
    if (!overlay) {
      send(res, 404, '沒有指定參考圖（啟動時加 --overlay <png 路徑>）');
      return;
    }
    await sendFile(req, res, overlay);
    return;
  }
  if (pathname === VIDEO_PATH) {
    if (!video) {
      send(res, 404, '沒有指定參考影片（啟動時加 --video <影片路徑>）');
      return;
    }
    await sendFile(req, res, video);
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = path.resolve(base, `.${pathname}`);
  const relative = path.relative(base, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    send(res, 403, '不允許存取專案以外的檔案');
    return;
  }
  if (relative.split(path.sep).some((part) => part.startsWith('.'))) {
    send(res, 403, '不提供隱藏檔');
    return;
  }
  let info;
  try {
    info = await stat(file);
  } catch {
    send(res, 404, `找不到：${pathname}`);
    return;
  }
  if (info.isDirectory()) {
    res.statusCode = 301;
    res.setHeader('Location', `${pathname}/`);
    res.end();
    return;
  }
  await sendFile(req, res, file);
}

/**
 * --collect：把 POST 內容存成 <資料夾>/<檔名>。
 * @param {http.IncomingMessage} req @param {http.ServerResponse} res @param {string} dir
 */
async function saveCollected(req, res, dir) {
  const name = (req.url ?? '').slice(COLLECT_PREFIX.length);
  if (!/^[\w.-]{1,100}$/.test(name) || name.startsWith('.')) {
    send(res, 400, '檔名只能是英數字、-、_、.');
    return;
  }
  /** @type {Buffer[]} */
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > COLLECT_MAX) {
      send(res, 413, '檔案太大');
      return;
    }
    parts.push(chunk);
  }
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), Buffer.concat(parts));
  send(res, 200, 'ok');
}

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {string} file
 */
async function sendFile(req, res, file) {
  let info;
  try {
    info = await stat(file);
  } catch {
    send(res, 404, '找不到檔案');
    return;
  }
  if (!info.isFile()) {
    send(res, 404, '找不到檔案');
    return;
  }
  const range = parseRange(req.headers.range, info.size);
  if (range === 'unsatisfiable') {
    res.setHeader('Content-Range', `bytes */${info.size}`);
    send(res, 416, '要求的範圍超出檔案');
    return;
  }
  res.statusCode = range ? 206 : 200;
  res.setHeader('Content-Type', mimeOf(file));
  res.setHeader('Content-Length', range ? range.end - range.start + 1 : info.size);
  if (range) res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${info.size}`);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  await new Promise((resolve, reject) => {
    const stream = createReadStream(file, range ?? {});
    stream.on('error', reject);
    res.on('close', () => {
      stream.destroy();
      resolve(undefined);
    });
    stream.pipe(res);
  });
}

/**
 * 解析 Range 標頭（只支援單一段，影片拖時間軸夠用）：bytes=a-b、bytes=a-、bytes=-n。
 * 沒有或看不懂時回傳 null（送整個檔案）；超出檔案回傳 'unsatisfiable'。
 * @param {string|undefined} header @param {number} size
 * @returns {{start: number, end: number}|null|'unsatisfiable'}
 */
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const n = Number(m[2]);
    if (n === 0 || size === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || end < start) return 'unsatisfiable';
  return { start, end };
}

/**
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {string} message
 */
function send(res, status, message) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(`${message}\n`);
}

/** @param {string[]} argv */
export function parseArgs(argv) {
  const options = { port: 8790, host: '127.0.0.1', overlay: /** @type {string|null} */ (null), video: /** @type {string|null} */ (null), collect: /** @type {string|null} */ (null) };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${arg} 後面缺少值`);
      return v;
    };
    if (arg === '--port') options.port = Number(value());
    else if (arg === '--host') options.host = value();
    else if (arg === '--overlay') options.overlay = path.resolve(value());
    else if (arg === '--video') options.video = path.resolve(value());
    else if (arg === '--collect') options.collect = path.resolve(value());
    else if (arg === '--help' || arg === '-h') {
      console.log('用法：node scripts/serve.js [--port 8790] [--host 127.0.0.1] [--overlay <圖片路徑或資料夾>] [--video <影片路徑或資料夾>] [--collect <資料夾>]');
      process.exit(0);
    } else throw new Error(`不認得的參數：${arg}`);
  }
  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) throw new Error('--port 必須是 0..65535 的整數');
  return options;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
    options.video = await resolveMedia(options.video, VIDEO_EXTS);
    options.overlay = await resolveMedia(options.overlay, IMAGE_EXTS);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(2);
  }
  const server = createStaticServer({ overlay: options.overlay, video: options.video, collect: options.collect });
  server.on('error', (err) => {
    const code = /** @type {NodeJS.ErrnoException} */ (err).code;
    console.error(code === 'EADDRINUSE' ? `連接埠 ${options.port} 已被占用，改用 --port 指定其他連接埠` : `伺服器錯誤：${err.message}`);
    process.exit(1);
  });
  server.listen(options.port, options.host, () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : options.port;
    const host = options.host.includes(':') ? `[${options.host}]` : options.host;
    console.log(`麻將沙盒：http://${host}:${port}/`);
    console.log(`開發版（直接載入 src/ 模組，改程式後重新整理即可）：http://${host}:${port}/dev.html`);
    console.log(`畫面預覽：http://${host}:${port}/preview.html`);
    if (options.overlay) console.log(`參考圖：${options.overlay} → /__overlay.png（只供校準）`);
    if (options.video) console.log(`參考影片：${options.video} → /__video（只供比對）`);
    if (options.collect) console.log(`收樣本：POST /__collect/<檔名> → ${options.collect}`);
  });
  const stop = () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
