#!/usr/bin/env node
// @ts-check
/**
 * 日麻沙盒的認牌樣板：開看不見的瀏覽器讓電腦亂打，一邊拍畫布、一邊記下當時畫了什麼，再把同一種牌、字平均成樣板。
 *
 *   node scripts/riichisandbox-train.js collect --dir output/riichi-view/train --shots 60 --seed a [--width 1280] [--port 9511] [--fuzz]
 *   node scripts/riichisandbox-train.js train --dir output/riichi-view/train        寫進 sites/riichisandbox/assets/templates.json
 *   node scripts/riichisandbox-train.js test --dir output/riichi-view/test          用轉接層認一次，跟當時的牌局比
 *
 * --fuzz：不打牌，隨機擺桌面。collect 可以同時跑好幾支（--port、--seed 不同）。答案只用來學樣板和驗證，打牌時完全不看。
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadPng } from '../platform/png.js';
import { createAdapter } from '../sites/riichisandbox/index.js';
import { NEXT, flatQuad, labelOf } from '../sites/riichisandbox/layout.js';
import { findCanvas, isFace, sampleGlyph, sampleLabel, sampleTile, wayOf } from '../sites/riichisandbox/look.js';
import { isRedFive } from '../src/core/riichi/tiles.js';
import { LABELS, kindOf } from '../src/core/tiles.js';
import { FIELDS, RIICHI_FIELDS } from '../src/live/table-state.js';
import { Browser } from './assist/cdp.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), OUT = path.join(ROOT, 'sites/riichisandbox/assets/templates.json');
const [mode, ...argv] = process.argv.slice(2), opt = (/** @type {string} */ k, /** @type {string} */ d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const DIR = path.resolve(opt('--dir', 'output/riichi-view/train'));
const nameOf = (/** @type {number} */ id) => (isRedFive(id) ? `0${LABELS[kindOf(id)][1]}` : LABELS[kindOf(id)]);
const sleep = (/** @type {number} */ ms) => new Promise((r) => { setTimeout(r, ms); });

/** 在頁面裡跑：等畫完一格，回傳畫布、這一格畫了什麼、牌局 */
const GRAB = `new Promise((done) => requestAnimationFrame(() => {
  const s = riichi.scene(), f = riichi.table.frame(), a = f.ask;
  done({ png: document.getElementById('table').toDataURL('image/png'), scene: { hud: s.hud.filter((h) => h.type !== 'avatar'), marks: s.marks, boxes: s.boxes.filter((b) => b.print) },
    truth: { hand: f.obs.seats[0].hand, drawn: f.obs.seats[0].drawn, seats: f.obs.seats.map((p) => ({ melds: p.melds, discards: p.discards, ready: p.ready.declared, wind: p.wind })), last: f.obs.lastDiscard, flying: !!f.flying && f.now - f.flying.at < 400, calls: f.calls.some((c) => f.now - c.at < 1300),
      wall: f.obs.wall.drawable, dora: f.obs.dora, match: { roundWind: f.obs.match.roundWind, roundHand: f.obs.match.roundHand, honba: f.obs.match.honba, deposits: f.obs.match.deposits, points: f.obs.match.points }, over: f.over, revealed: f.revealed, screen: f.screen && f.screen.type,
      ask: a && { kind: a.req.kind, tile: a.req.tile, from: a.req.fromSeat, mode: a.mode, buttons: a.buttons.map((b) => b.id), variants: a.variants.map((v) => v.tiles), selectable: [...a.selectable] } } });
}))`;

/** 隨機擺一張桌面（在頁面裡跑）：每種牌、每種副露、每個數字、每顆按鈕都要有足夠的樣本，真的牌局裡有些很少出現 */
const FUZZ = `(() => {
  const real = riichi.table.frame.bind(riichi.table), int = (n) => Math.floor(Math.random() * n);
  riichi.table.frame = () => window.F ?? real();
  window.shuffle = (n) => {
    // 每十張有一張是整場結束的面板：真的牌局要打很久才看得到一次
    if (n % 10 === 9) { const pts = [int(500), int(400), int(300)].map((x) => x * 100); pts.push(100000 - pts[0] - pts[1] - pts[2]); window.F = { ...real(), now: performance.now(), over: true, screen: { type: 'final', at: performance.now() - 5000, placement: pts.map((points, i) => ({ seat: i, rank: i + 1, points, total: (points - 25000) / 1000 })) } }; document.getElementById('table').dispatchEvent(new PointerEvent('pointermove')); return; }
    const f = real(), deck = Array.from({ length: 136 }, (_, i) => i).sort(() => Math.random() - .5), take = (n) => deck.splice(0, n).sort((a, b) => a - b);
    const pull = (ids) => { for (const id of ids) deck.splice(deck.indexOf(id), 1); return ids; }, kinds = [...Array(34).keys()].sort(() => Math.random() - .5);
    const meld = (seat) => {
      if (Math.random() < .4) { for (let t = 0; t < 60; t++) { const b = int(3) * 9 + int(7), got = [b, b + 1, b + 2].map((k) => deck.find((id) => id >> 2 === k)); if (got.every((x) => x !== undefined)) { pull(got); return { type: 'chow', kong: null, tiles: got, claimedTile: got[int(3)], fromSeat: (seat + 3) % 4 }; } } }
      for (const k of kinds) { const ids = deck.filter((id) => id >> 2 === k), kong = ids.length === 4 && Math.random() < .6; if (ids.length < 3) continue; const t = pull(ids.slice(0, kong ? 4 : 3)), claimedTile = t[int(3)], fromSeat = (seat + 1 + int(3)) % 4; return { type: kong ? 'kong' : 'pong', kong: kong ? ['exposed', 'added', 'concealed'][int(3)] : null, tiles: t, claimedTile, fromSeat }; }
    };
    const scores = [int(500), int(500), int(500)].map((x) => x * 100 - (Math.random() < .2 ? 12000 : 0)), deposits = int(10), wind = int(4);
    scores.push(100000 - deposits * 1000 - scores[0] - scores[1] - scores[2]);
    const seats = f.obs.seats.map((p, seat) => {
      const melds = Array.from({ length: Math.random() < .4 ? 0 : int(5) }, () => meld(seat));
      return { ...p, melds, wind: (wind + seat) % 4, hasDrawnTile: false, concealedCount: 13 - 3 * melds.length };
    });
    for (const p of seats) { const declared = Math.random() < .4, n = 3 + int(17), at = declared ? int(n) : -1; p.discards = deck.splice(0, Math.min(n, Math.max(0, deck.length - 18))).map((tile, i) => ({ tile, claimed: false, readyDeclared: i === at, fromDrawn: false })); p.ready = { ...p.ready, declared }; }
    const me = seats[0], r = Math.random(), mode = r < .6 ? 'main' : r < .8 ? 'variants' : 'ready', kong = Math.random() < .3, drawn = mode === 'main' ? Math.random() < .5 : mode === 'ready' || kong; me.hand = take(13 - 3 * me.melds.length); me.drawn = drawn ? take(1)[0] : null;
    const all = ['chow', 'pong', 'kong', 'ready', 'abort', 'ron', 'tsumo'].filter(() => Math.random() < .35), LABELS = { chow: '吃', pong: '碰', kong: '槓', ready: '立直', ron: '和', tsumo: '自摸', abort: '流局', pass: '跳過' };
    const pool = [...me.hand, ...seats[1].discards.map((d) => d.tile)];
    const variants = mode === 'variants' ? Array.from({ length: 2 + int(kong ? 2 : 4) }, () => { const id = pool[int(pool.length)]; return { tiles: kong ? Array(4).fill((id >> 2) * 4 + 1) : [id, pool[int(pool.length)]] }; }) : [];
    const last = Math.random() < .7 ? int(4) : -1, tile = seats[Math.max(0, last)].discards.at(-1)?.tile;
    window.F = { ...f, now: performance.now(), over: false, screen: null, calls: [], flying: null, doraKinds: [int(34)], points: scores, bank: int(20000),
      ask: mode === 'main' && !all.length && Math.random() < .5 ? null : { req: { kind: drawn ? 'turn' : 'claim', tile: null }, mode, buttons: all.length ? [...all, 'pass'].map((id) => ({ id, label: LABELS[id] })) : [], variants, selectable: new Set([...me.hand, me.drawn].filter(() => Math.random() < .8)), base: int(5000) },
      obs: { ...f.obs, seats, dora: take(1 + int(5)), lastDiscard: last < 0 || tile === undefined ? null : { seat: last, tile }, wall: { ...f.obs.wall, drawable: int(71) }, match: { ...f.obs.match, roundWind: int(4), roundHand: int(4), honba: int(13), deposits, points: scores } } };
  };
})()`;

async function collect() {
  mkdirSync(DIR, { recursive: true });
  const seed = opt('--seed', 'a'), shots = Number(opt('--shots', '60')), width = Number(opt('--width', '1280')), port = Number(opt('--port', '9511'));
  const b = await Browser.launch({ url: `${pathToFileURL(path.join(ROOT, 'riichi.html')).href}?seed=${seed}`, port, profile: path.join(ROOT, `output/riichi-view/profile-${port}`), headless: true });
  try {
    await b.call('Emulation.setDeviceMetricsOverride', { width, height: Math.round((width * 9) / 16), deviceScaleFactor: 1, mobile: false });
    while (!await b.eval('!!(window.riichi && riichi.scene())').catch(() => false)) await sleep(100);
    const widths = await b.eval(`(() => { const c = document.createElement('canvas').getContext('2d'), of = (w) => { c.font = w + ' 100px "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", system-ui, sans-serif'; return Object.fromEntries([...'0,- 東南西北局餘本場立直棒'].map((x) => [x, c.measureText(x).width / 100])); }; return { panel: of(700), hud: of(500) }; })()`);
    writeFileSync(path.join(DIR, 'widths.json'), JSON.stringify(widths));
    // 一半的場次用很愛吃碰槓的電腦：副露、牌河少一張的情況才夠多
    await b.eval(`window.greedy = { decide: (o, r) => { const c = r.options.filter((x) => /kong|pong|chow/i.test(x.type)); return (Math.random() < .5 && c[c.length - 1]) || (r.kind === 'turn' ? r.options.find((x) => x.type === 'discard' && Math.random() < .3) || r.options.find((x) => x.type === 'discard') : { type: 'pass' }); } }; window.real = riichi.table.bots; riichi.table.set({ speed: 5, timer: false }); 0`);
    let n = 0, game = 0;
    const save = async () => { const got = await b.eval(GRAB), base = path.join(DIR, `${seed}-${width}-${String(n++).padStart(3, '0')}`); writeFileSync(`${base}.png`, Buffer.from(got.png.split(',')[1], 'base64')); writeFileSync(`${base}.json`, JSON.stringify({ scene: got.scene, truth: got.truth })); };
    if (argv.includes('--fuzz')) { await b.eval(`${FUZZ}, 0`); while (n < shots) { await b.eval(`shuffle(${n}), 0`); await save(); } console.log(`${seed}：${n} 張`); return; }
    const next = () => b.eval(`riichi.table.bots = ${game % 2 ? 'real' : '[real[0], greedy, greedy, greedy]'}; riichi.start({ seed: ${JSON.stringify(`${seed}-`)} + ${game++}, rounds: ${1 + (game % 2)}, scores: [${[-3100, 7900, -12400, 7600].map((x) => x * (game % 3))}] }); 0`);
    await next();
    for (let step = 0; n < shots; step++) {
      await sleep(30);
      const now = await b.eval('({ ask: !!riichi.table.ask, screen: !!riichi.table.screen })');
      if ((now.ask || now.screen) ? Math.random() < 0.35 : Math.random() < 0.06) {
        await save();
      }
      if (step % 400 === 399) await next();
      await b.eval(`(() => { const t = riichi.table, a = t.ask, r = Math.random(); if (t.screen) return r < .6 && t.next(); if (!a) return; if (a.mode === 'variants') return r < .5 && t.choose(Math.floor(Math.random() * a.variants.length));
        if (a.mode === 'ready') return r < .5 && t.discard([...a.selectable][0]); const b = a.buttons.filter((x) => x.id !== 'pass'); if (b.length && r < .5) return t.press(b[Math.floor(Math.random() * b.length)].id); if (a.req.kind !== 'turn') return r < .8 && t.press('pass');
        const best = t.bots[0] && real[0].decide(t.match.observe(0), a.req); if (best.type === 'discard') t.discard(best.tile); else t.discard([...a.selectable].pop()); })(), 0`);
    }
    console.log(`${seed}：${n} 張`);
  } finally { b.close(); }
}

/** @returns {{file:string, im:import('../src/vision/color.js').Image, scene:any, truth:any}[]} */
const load = (keep = (/** @type {number} */ _i) => true) => readdirSync(DIR).filter((f) => f.endsWith('.png')).filter((_, i) => keep(i)).map((f) => ({ file: f, im: loadPng(path.join(DIR, f)), ...JSON.parse(readFileSync(path.join(DIR, f.replace('.png', '.json')), 'utf8')) }));

function train() {
  /** @type {Record<string, Record<string, {sum:Float64Array, n:number}>>} */
  const groups = {};
  const add = (/** @type {string} */ g, /** @type {string} */ name, /** @type {Float32Array} */ v) => { const t = ((groups[g] ??= {})[name] ??= { sum: new Float64Array(v.length), n: 0 }); v.forEach((x, i) => { t.sum[i] += x; }); t.n++; };
  const widths = JSON.parse(readFileSync(path.join(DIR, 'widths.json'), 'utf8'));
  /** 一段字拆成一個一個 @param {any} im @param {any} p @param {string} g @param {'panel'|'hud'} font @param {number[]} m @param {string} text @param {boolean} left */
  const letters = (im, p, g, font, m, text, left) => {
    const ws = [...text].map((c) => widths[font][/\d/.test(c) ? '0' : c]);
    let x = left ? 0 : -ws.reduce((a, b) => a + b, 0) / 2;
    [...text].forEach((c, i) => { if (c !== ' ') add(g, c, sampleGlyph(im, p, m, x, ws[i])); x += ws[i]; });
  };
  for (const { im, scene, truth } of load()) {
    const p = findCanvas(im);
    if (!p) throw new Error('找不到畫布');
    if (truth.screen) { const b = scene.hud.at(-1); add('next', b.label, sampleLabel(im, p, labelOf(NEXT, 100))); continue; }
    const covers = scene.hud.filter((/** @type {any} */ h) => ['box', 'button', 'tile', 'toggle'].includes(h.type)), shouts = scene.hud.filter((/** @type {any} */ h) => h.type === 'shout'), arrow = scene.marks.filter((/** @type {any} */ m) => m.type === 'pointer');
    const hidden = (/** @type {number[][]} */ q) => q.some(([x, y]) => covers.some((/** @type {any} */ c) => x > c.x - 3 && x < c.x + c.w + 3 && y > c.y - 3 && y < c.y + c.h + 3) || shouts.some((/** @type {any} */ s) => Math.abs(x - s.x) < 190 && Math.abs(y - s.y) < 80) || arrow.some((/** @type {any} */ a) => Math.abs(x - a.x) < 28 && Math.abs(y - a.y) < 34));
    for (const h of scene.hud) {
      if (h.type === 'tile' && !h.back && (h.tile != null || h.kind != null) && h.w > 35) { const f = sampleTile(im, p, flatQuad(h)); if (isFace(f)) add('tile', h.kind != null ? LABELS[h.kind] : nameOf(h.tile), f.ink); }
      if (h.type === 'button') add('button', h.label, sampleLabel(im, p, labelOf(h, 70)));
      if (h.type === 'text' && /^(本場|立直棒) \d+$/.test(h.text)) letters(im, p, 'hud', 'hud', [h.size, 0, 0, h.size, h.x, h.y - h.size * 0.36], h.text, true);
    }
    for (const b of scene.boxes) if (!hidden(b.print.pts)) { const way = wayOf(b.print.pts), f = sampleTile(im, p, b.print.pts); if (isFace(f)) add(`tile${way}`, b.print.red ? `0${LABELS[b.print.kind][1]}` : LABELS[b.print.kind], f.ink); }
    for (const m of scene.marks) if (m.type === 'lying') {
      const [a, b] = m.m, way = wayOf([[0, 0], [a, b]]);
      letters(im, p, `panel${way}`, 'panel', [...m.m.slice(0, 4).map((/** @type {number} */ x) => x * m.size), m.m[4], m.m[5]], m.text, false);
    }
  }
  const out = { widths, groups: Object.fromEntries(Object.entries(groups).sort().map(([g, set]) => [g, Object.fromEntries(Object.entries(set).sort().map(([name, { sum, n }]) => {
    const v = [...sum].map((x) => x / n), top = Math.max(...v.map(Math.abs)) || 1;
    return [name, Buffer.from(v.map((x) => Math.round(g.startsWith('tile') ? x * 255 : 128 + (x / top) * 127))).toString('base64')];
  }))])) };
  writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
  for (const [g, set] of Object.entries(groups)) console.log(`${g}：${Object.keys(set).length} 種，最少 ${Math.min(...Object.values(set).map((t) => t.n))} 張（${Object.entries(set).filter(([, t]) => t.n < 3).map(([k]) => k).join(' ')}）`);
}

/** 這張畫面應該讀到什麼 @param {any} t */
function expected(t) {
  const names = (/** @type {number[]} */ ids) => ids.map(nameOf).join(' ');
  if (t.screen) return { screen: t.screen === 'final' ? 'matchEnd' : 'result' };
  const a = t.ask, open = t.hand.length % 3 === 2, hand = open ? t.hand.slice(0, -1) : t.hand, drawn = open ? t.hand.at(-1) : t.drawn;
  const main = a?.mode === 'main' ? a.buttons : [];
  /** @type {Record<string, string>} */
  const ACT = { chow: 'chow', pong: 'pong', kong: 'kong', ready: 'ready', ron: 'win', tsumo: 'win', abort: 'abort', pass: 'pass' };
  return {
    screen: 'table', hand: names(hand), drawn: drawn == null ? '' : nameOf(drawn), wall: t.wall, dora: names(t.dora), points: t.match.points.join(), honba: t.match.honba, deposits: t.match.deposits, roundWind: t.match.roundWind, seatWind: t.seats[0].wind, ready: t.seats.map((/** @type {any} */ s) => s.ready).join(),
    rivers: t.seats.map((/** @type {any} */ s, /** @type {number} */ i) => (i === 0 && a?.mode === 'variants' ? null : names(s.discards.filter((/** @type {any} */ d) => !d.claimed).map((/** @type {any} */ d) => d.tile)))),
    melds: t.seats.map((/** @type {any} */ s) => s.melds.map((/** @type {any} */ m) => m.tiles.map((/** @type {number} */ x, /** @type {number} */ i) => (m.kong === 'concealed' && (i === 0 || i === 3) ? 'back' : nameOf(x))).sort().join(' ')).join('|')),
    lit: a ? (a.mode === 'main' ? [...new Set(main.map((/** @type {string} */ b) => ACT[b]))].sort().join() : a.mode === 'ready' ? 'pass,ready' : a.kind === 'turn' || a.variants[0].length === 4 ? 'kong,pass' : 'pass') : '',
    choices: a?.mode === 'variants' && a.variants[0].length === 2 ? a.variants.length : 0,
    last: t.last && !(a?.mode === 'variants' && t.last.seat === 0) ? [t.last.seat, nameOf(t.last.tile)].join() : '',
  };
}

async function test() {
  // --part i/n：分成幾份同時跑
  const [part, parts] = opt('--part', '0/1').split('/').map(Number), adapter = await createAdapter(), files = load((i) => i % parts === part);
  /** @type {Record<string, [number, number]>} */
  const tally = {};
  let ms = 0, shown = 0;
  const lost = { river: 0, wrong: 0, blank: 0 };
  for (const { file, im, truth } of files) {
    const from = performance.now(), s = await adapter.read(im, [...FIELDS, ...RIICHI_FIELDS]);
    ms += performance.now() - from;
    const want = /** @type {any} */ (expected(truth)), quiet = !truth.flying && !truth.calls;
    const got = /** @type {any} */ ({
      screen: s.screen, hand: s.hand?.value?.join(' ') ?? null, drawn: s.drawn?.value ?? null, wall: s.wall?.value, dora: s.dora?.value?.join(' '), points: s.points?.value?.join(), honba: s.honba?.value, deposits: s.deposits?.value, roundWind: s.roundWind?.value, seatWind: s.seatWind?.value, ready: s.ready?.map((r) => r.value).join(),
      rivers: s.rivers?.map((r) => r?.value?.join(' ') ?? null), melds: s.melds?.map((r) => r?.value?.map((m) => [...m.tiles].sort().join(' ')).join('|') ?? null),
      lit: [...new Set((s.buttons ?? []).filter((b) => b.lit).map((b) => b.action))].sort().join(), choices: s.choices?.value?.length ?? 0, last: s.lastDiscard?.value ? [s.lastDiscard.value.seat, s.lastDiscard.value.tile].join() : '',
    });
    for (const [k, w] of Object.entries(want)) {
      const list = Array.isArray(w) ? w.map((x, i) => [`${k}${i}`, x, got[k]?.[i]]) : [[k, w, got[k]]];
      for (const [key, a, b] of list) {
        if (!quiet && /river|melds|last|hand|drawn/.test(key)) { if (/river/.test(key) && b != null && a != null) { const A = a.split(' '), B = b.split(' '); B.forEach((/** @type {string} */ x, /** @type {number} */ i) => { if (x !== '' && x !== A[i]) { if (x === '?') lost.blank++; else lost.wrong++; } }); } continue; }
        if (truth.over && /points|melds|ready|last|deposits/.test(key)) continue;
        const t = (tally[key] ??= [0, 0]);
        t[1]++;
        if (a === (b ?? null)) t[0]++; else if (shown++ < Number(opt('--show', '25'))) console.log(`${file} ${key}\n    要 ${a}\n    讀 ${b}`);
      }
    }
  }
  console.log(Object.entries(tally).map(([k, [a, n]]) => `${k} ${a}/${n}${a < n ? ' ✗' : ''}`).join('　'));
  console.log(`喊字、飛牌中的牌河：認錯 ${lost.wrong} 張、說看不清 ${lost.blank} 張；每張截圖 ${(ms / files.length).toFixed(0)} 毫秒（${files.length} 張）`);
}
await (mode === 'collect' ? collect() : mode === 'train' ? train() : mode === 'test' ? test() : console.log('用法：collect | train | test'));
process.exit(0);
