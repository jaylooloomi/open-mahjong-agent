// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStaticServer, parseArgs, resolveMedia, ROOT, VIDEO_EXTS, IMAGE_EXTS } from '../../scripts/serve.js';

/** @param {import('node:http').Server} server */
async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return `http://127.0.0.1:${address.port}`;
}

/** @param {import('node:http').Server} server */
function close(server) {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(() => resolve(undefined)));
}

test('靜態伺服器：/ 給 index.html、ES 模組是 text/javascript、擋住專案外與隱藏檔', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mahjong-serve-'));
  const site = path.join(dir, 'site');
  await mkdir(path.join(site, 'src'), { recursive: true });
  await writeFile(path.join(site, 'index.html'), '<!DOCTYPE html><title>ok</title>');
  await writeFile(path.join(site, 'src', 'a.js'), 'export const a = 1;');
  await writeFile(path.join(site, '.secret'), 'no');
  await writeFile(path.join(dir, 'outside.txt'), 'no');
  const overlay = path.join(dir, 'ref.png');
  await writeFile(overlay, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const server = createStaticServer({ root: site, overlay });
  const base = await listen(server);
  t.after(async () => {
    await close(server);
    await rm(dir, { recursive: true, force: true });
  });

  /** @param {string} p */
  const get = async (p) => {
    const res = await fetch(base + p);
    const body = await res.text();
    return { status: res.status, type: res.headers.get('content-type') ?? '', cache: res.headers.get('cache-control'), body };
  };
  const index = await get('/');
  assert.equal(index.status, 200);
  assert.match(index.type, /^text\/html/);
  assert.match(index.body, /<title>ok<\/title>/);
  assert.equal(index.cache, 'no-store');
  const mod = await get('/src/a.js');
  assert.equal(mod.status, 200);
  assert.match(mod.type, /^text\/javascript/);
  assert.equal((await get('/..%2foutside.txt')).status, 403);
  assert.equal((await get('/%2e%2e/outside.txt')).status, 404);
  assert.equal((await get('/.secret')).status, 403);
  assert.equal((await get('/missing.js')).status, 404);
  const png = await get('/__overlay.png');
  assert.equal(png.status, 200);
  assert.equal(png.type, 'image/png');
  const post = await fetch(`${base}/`, { method: 'POST' });
  await post.text();
  assert.equal(post.status, 405);
});

test('沒有指定參考圖時 /__overlay.png 是 404；預設根目錄是專案', async (t) => {
  const server = createStaticServer();
  const base = await listen(server);
  t.after(() => close(server));
  const res = await fetch(`${base}/__overlay.png`);
  await res.text();
  assert.equal(res.status, 404);
  const preview = await fetch(`${base}/preview.html`);
  assert.equal(preview.status, 200);
  assert.match(await preview.text(), /src\/view\/preview\.js/);
  const layout = await fetch(`${base}/src/view/layout.js`);
  await layout.text();
  assert.match(layout.headers.get('content-type') ?? '', /^text\/javascript/);
  assert.equal(path.basename(ROOT), path.basename(path.resolve(import.meta.dirname, '..', '..')));
});

test('參考影片 /__video：分段讀取（拖時間軸）、HEAD、超出範圍 416；沒指定時 404', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mahjong-video-'));
  const video = path.join(dir, 'ref.mp4');
  await writeFile(video, Buffer.from('0123456789'));
  const server = createStaticServer({ root: dir, video });
  const bare = createStaticServer({ root: dir });
  const base = await listen(server);
  const bareBase = await listen(bare);
  t.after(async () => {
    await close(server);
    await close(bare);
    await rm(dir, { recursive: true, force: true });
  });
  /** @param {Record<string, string>} [headers] @param {string} [method] */
  const get = async (headers = {}, method = 'GET') => {
    const res = await fetch(`${base}/__video`, { headers, method });
    return { status: res.status, body: await res.text(), headers: res.headers };
  };
  const whole = await get();
  assert.equal(whole.status, 200);
  assert.equal(whole.body, '0123456789');
  assert.equal(whole.headers.get('content-type'), 'video/mp4');
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  const mid = await get({ Range: 'bytes=2-5' });
  assert.equal(mid.status, 206);
  assert.equal(mid.body, '2345');
  assert.equal(mid.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(mid.headers.get('content-length'), '4');
  assert.equal((await get({ Range: 'bytes=7-' })).body, '789');
  assert.equal((await get({ Range: 'bytes=-3' })).body, '789');
  assert.equal((await get({ Range: 'bytes=8-99' })).body, '89');
  const head = await get({ Range: 'bytes=0-0' }, 'HEAD');
  assert.equal(head.status, 206);
  assert.equal(head.body, '');
  const over = await get({ Range: 'bytes=10-' });
  assert.equal(over.status, 416);
  assert.equal(over.headers.get('content-range'), 'bytes */10');
  assert.equal((await get({ Range: 'items=1-2' })).status, 200);
  const none = await fetch(`${bareBase}/__video`);
  await none.text();
  assert.equal(none.status, 404);
});

test('--collect：POST /__collect/<檔名> 存進資料夾；檔名不合規則 400；沒指定時不收', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mahjong-collect-'));
  const server = createStaticServer({ root: dir, collect: path.join(dir, 'samples') });
  const bare = createStaticServer({ root: dir });
  const base = await listen(server);
  const bareBase = await listen(bare);
  t.after(async () => {
    await close(server);
    await close(bare);
    await rm(dir, { recursive: true, force: true });
  });
  const ok = await fetch(`${base}/__collect/a_0001.json`, { method: 'POST', body: '{"x":1}' });
  await ok.text();
  assert.equal(ok.status, 200);
  assert.equal(await readFile(path.join(dir, 'samples', 'a_0001.json'), 'utf8'), '{"x":1}');
  const bad = await fetch(`${base}/__collect/..%2Fx.json`, { method: 'POST', body: 'x' });
  await bad.text();
  assert.equal(bad.status, 400);
  const off = await fetch(`${bareBase}/__collect/a.json`, { method: 'POST', body: 'x' });
  await off.text();
  assert.equal(off.status, 405);
});

test('命令列參數', () => {
  assert.deepEqual(parseArgs([]), { port: 8790, host: '127.0.0.1', overlay: null, video: null, collect: null });
  const o = parseArgs(['--port', '9000', '--host', '0.0.0.0', '--overlay', 'x.png', '--video', 'v.mp4', '--collect', 'out']);
  assert.equal(o.port, 9000);
  assert.equal(o.host, '0.0.0.0');
  assert.equal(o.overlay, path.resolve('x.png'));
  assert.equal(o.video, path.resolve('v.mp4'));
  assert.equal(o.collect, path.resolve('out'));
  assert.throws(() => parseArgs(['--port']), /缺少值/);
  assert.throws(() => parseArgs(['--port', 'abc']), /--port/);
  assert.throws(() => parseArgs(['--what']), /不認得/);
});

test('--video／--overlay 給資料夾：取檔名排序第一個副檔名相符的檔案；給檔案照用；找不到就啟動時報錯', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mahjong-media-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, 'notes.pdf'), 'x');
  await writeFile(path.join(dir, 'b.mp4'), 'x');
  await writeFile(path.join(dir, 'a.MP4'), 'x');
  await writeFile(path.join(dir, 'shot.png'), 'x');
  await mkdir(path.join(dir, 'clip.mp4'));
  const empty = path.join(dir, 'empty');
  await mkdir(empty);

  assert.equal(await resolveMedia(null, VIDEO_EXTS), null);
  assert.equal(await resolveMedia(dir, VIDEO_EXTS), path.join(dir, 'a.MP4'), '大寫副檔名也算；資料夾 clip.mp4 不算');
  assert.equal(await resolveMedia(dir, IMAGE_EXTS), path.join(dir, 'shot.png'));
  assert.equal(await resolveMedia(path.join(dir, 'b.mp4'), VIDEO_EXTS), path.join(dir, 'b.mp4'), '給檔案就照用');
  await assert.rejects(resolveMedia(empty, VIDEO_EXTS), /沒有 \.mp4／\.webm 檔/);
  await assert.rejects(resolveMedia(path.join(dir, 'missing'), IMAGE_EXTS), /找不到/);
});
