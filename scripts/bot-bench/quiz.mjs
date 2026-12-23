#!/usr/bin/env node
// @ts-check
/**
 * 純牌效題：檢查轉接有沒有接錯（牌種對錯、手牌漏張都會讓它亂打）。
 *   node scripts/bot-bench/quiz.mjs <主角> [題數]
 * 出題：另外三家只摸打、不吃碰不宣告；主角的位子先由「只求聽牌」打幾巡，隨機停在某一巡，問主角這手打哪張。
 * 比對：打完的向聽是不是最小、同向聽時進張數是最多的幾成。沒有人宣告、沒有威脅，差太多就是接錯或本來就弱。
 */
import { createBot, unseenCounts } from '../../src/ai/bots.js';
import { shanten } from '../../src/core/analysis.js';
import { HandEngine } from '../../src/core/engine.js';
import { Rng } from '../../src/core/rng.js';
import { createRules } from '../../src/core/rules.js';
import { countsOfIds, kindOf } from '../../src/core/tiles.js';
import { ExternalBot } from './external-bot.mjs';
import { startProject } from './projects.mjs';

const RULES = createRules({ rounds: 1 });

/** 每種能打的牌 → 向聽與進張數 @param {any} obs @param {any} req */
export function rate(obs, req) {
  const me = obs.seats[req.seat];
  const counts = countsOfIds([...me.hand, ...(me.drawn === null ? [] : [me.drawn])]);
  const need = 5 - me.melds.length;
  const unseen = unseenCounts(obs, req.seat);
  /** @type {Map<number, {sh:number, outs:number}>} */
  const out = new Map();
  for (const o of req.options) {
    if (o.type !== 'discard' || out.has(kindOf(o.tile))) continue;
    const k = kindOf(o.tile);
    counts[k]--;
    const sh = shanten(counts, need);
    let outs = 0;
    for (let t = 0; t < 34; t++) {
      if (unseen[t] <= 0 || counts[t] >= 4) continue;
      counts[t]++;
      if (shanten(counts, need) < sh) outs += unseen[t];
      counts[t]--;
    }
    counts[k]++;
    out.set(k, { sh, outs });
  }
  return out;
}

/** 第 n 題 @param {number} n */
export function question(n) {
  const rng = new Rng(`quiz/${n}`);
  const stop = 1 + rng.int(9);
  const engine = new HandEngine({ rules: RULES, dealer: n % 4, seed: `quiz/${n}` }).start();
  const fast = createBot('fast', { seed: 'quiz' });
  let turns = 0;
  while (engine.phase !== 'end') {
    for (const req of engine.pending()) {
      const obs = { ...engine.observe(req.seat), match: { roundWind: 0, dealer: n % 4, dealerStreak: 0, seed: 'quiz', handNumber: 0 } };
      const plain = req.options.filter((/** @type {any} */ o) => o.type === 'discard' && !o.ready);
      if (req.seat !== 0) {
        engine.submit(req.seat, req.kind === 'turn' ? plain.find((/** @type {any} */ o) => o.tile === obs.seats[req.seat].drawn) ?? plain[0] : { type: 'pass' });
        continue;
      }
      if (req.kind === 'turn' && ++turns === stop) return { obs, req };
      const act = /** @type {any} */ (fast.decide(obs, req));
      engine.submit(0, act.type === 'ron' || act.type === 'tsumo' ? (req.kind === 'turn' ? plain[0] : { type: 'pass' }) : act.ready ? { type: 'discard', tile: act.tile } : act);
    }
  }
  return null;
}

/** @param {{decide:(obs:any, req:any)=>any, newHand?:(n:number)=>void}} bot @param {number} total */
export function quiz(bot, total) {
  const r = { asked: 0, sameShanten: 0, ratio: 0, best: 0, notDiscard: 0 };
  for (let n = 0; r.asked < total; n++) {
    const q = question(n);
    if (!q) continue;
    bot.newHand?.(n);
    const act = bot.decide(q.obs, q.req);
    if (act.type !== 'discard') { r.notDiscard++; continue; }
    const table = rate(q.obs, q.req);
    const top = Math.min(...[...table.values()].map((x) => x.sh));
    const max = Math.max(...[...table.values()].filter((x) => x.sh === top).map((x) => x.outs));
    const got = /** @type {{sh:number, outs:number}} */ (table.get(kindOf(act.tile)));
    r.asked++;
    if (got.sh === top) {
      r.sameShanten++;
      r.ratio += max ? got.outs / max : 1;
      if (got.outs === max) r.best++;
    }
  }
  return r;
}

if (process.argv[1]?.endsWith('quiz.mjs')) {
  const [hero, total = '200'] = process.argv.slice(2);
  const [project, ...style] = hero.split('/');
  /** @type {any} */
  const bot = style.length ? new ExternalBot({ name: hero, start: () => startProject(project, style.join('/')) }) : createBot(hero, { seed: 'quiz' });
  const r = quiz(bot, Number(total));
  const p = (/** @type {number} */ x, /** @type {number} */ n) => `${((100 * x) / n).toFixed(1)}%`;
  process.stdout.write(`${hero.padEnd(26)} ${r.asked} 題：向聽最小 ${p(r.sameShanten, r.asked)}，同向聽時進張是最多的 ${p(r.ratio, r.sameShanten)}、剛好打最多的 ${p(r.best, r.sameShanten)}${bot.stats ? `；不合法 ${bot.stats.illegal}、出錯 ${bot.stats.errors}` : ''}\n`);
  bot.close?.();
}
