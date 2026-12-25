// 各專案的翻譯函式、容器參數，以及「有下載外部專案時」的實際連線測試（沒有就跳過）。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PROJECTS, dockerArgs, parseSpec, startExternal } from '../../scripts/bot-bench/bots.mjs';
import { externalAgent, newStats } from '../../scripts/bot-bench/external-agent.mjs';
import { translate as meowcats } from '../../scripts/bot-bench/meowcats/translate.mjs';
import { playDealAsync } from '../../scripts/bot-bench/play.mjs';
import { translate as taiwan } from '../../scripts/bot-bench/taiwan-mahjong-ai/translate.mjs';
import { createBot } from '../../src/ai/taiwan/bots.js';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { MemoryEventLog } from '../../src/runtime/event-log.js';
import { ImmediateScheduler } from '../../src/runtime/scheduler.js';
import { Session } from '../../src/runtime/session.js';

const OUT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../output');
const hand = (/** @type {number[]} */ ...kinds) => { const c = new Array(34).fill(0); for (const k of kinds) c[k]++; return c; };
const player = (over = {}) => ({ wind: 0, hand: null, melds: [], river: [], discardCount: 0, flowers: [], declared: false, earth: false, safe: [], ...over });

/** 中性資料：我是座位 1；上家（座位 0）打出 5 萬（kind 4） */
const CLAIM = {
  viewer: 1, kind: 'claim', turnSeat: 0, dealer: 3, dealerStreak: 2, roundWind: 1, remaining: 70, reserve: 17, drawable: 53,
  lastDrawn: null, claimed: false, forbidden: [], lastDiscard: 4, discardPlayer: 0,
  options: [{ t: 'chow', base: 2 }, { t: 'chow', base: 3 }, { t: 'chow', base: 4 }, { t: 'pung' }, { t: 'kong' }, { t: 'pass' }], order: [],
  players: [
    player({ wind: 1, river: [27, 4], flowers: [34, 40] }),
    player({ wind: 2, hand: hand(2, 3, 4, 4, 4, 5, 6, 9, 9, 9), flowers: [41], melds: [
      { type: 'chow', kong: null, tiles: [18, 19, 20], called: 18, from: 0 },
      { type: 'kong', kong: 'concealed', tiles: [33, 33, 33, 33], called: null, from: null }] }),
    player({ wind: 3, melds: [{ type: 'kong', kong: 'concealed', tiles: null, called: null, from: null }, { type: 'pong', kong: null, tiles: [31, 31, 31], called: 31, from: 1 }] }),
    player({ wind: 0, declared: true, river: [8], safe: [27, 4] }),
  ],
};

test('taiwan-mahjong-ai 的編號：風牌 27 起、花牌竹菊對調、碰叫 pung、別家暗槓沒有牌', () => {
  const s = taiwan(CLAIM);
  assert.equal(s.phase, 'response');
  assert.equal(s.roundWind, 28);
  assert.deepEqual(s.seatWinds, [28, 29, 30, 27]);
  assert.deepEqual(s.players[0].flowers, [34, 41]);
  assert.deepEqual(s.players[1].flowers, [40]);
  assert.equal(s.players[2].melds[0].tiles.length, 0);
  assert.equal(s.players[2].melds[1].kind, 'pung');
  assert.equal(s.players[0].hand, null);
  assert.deepEqual(s.players[3].safe, [27, 4]);
  assert.equal(s.wallCount - s.reserve, 53);
});

test('meowcats 的一行資料：剩餘張數、副露型、吃的左中右', () => {
  const [head, mine, unseen, melds, options] = meowcats(CLAIM).split(';').map((x) => x.split(' ').map(Number));
  assert.deepEqual(head, [1, 53, 4]);
  assert.deepEqual(mine, CLAIM.players[1].hand);
  assert.equal(unseen[4], 0); // 自己三張＋牌河那一張
  assert.equal(unseen[33], 0); // 自己的暗槓
  assert.equal(unseen[31], 1); // 別家的碰
  assert.equal(unseen[18], 3);
  assert.equal(unseen[27], 3);
  assert.deepEqual(melds, [2, 18, 5, 33]);
  assert.deepEqual(options, [7, 4, 0, 6, 4, 0, 5, 4, 0, 3, 4, 0, 4, 4, 0, 8, -1, 0]);
  const turn = meowcats({ ...CLAIM, kind: 'turn', lastDiscard: null, options: [{ t: 'discard', k: 4, ready: false }, { t: 'discard', k: 4, ready: true }, { t: 'win' }] });
  assert.deepEqual(turn.split(';')[4], '0 4 1 1 -1 0');
  assert.ok(turn.startsWith('0 53 -1;'));
});

test('容器參數：沒有網路、唯讀、非 root、降權、資源上限，外部程式與橋接都是唯讀掛載', () => {
  for (const [name, project] of Object.entries(PROJECTS)) {
    const line = dockerArgs(name, project, 'x', project.variants[0]).join(' ');
    for (const need of ['--network none', '--read-only', '--user 65534', '--cap-drop ALL', '--security-opt no-new-privileges', '--memory 512m', '--cpus 1', '--cpu-shares 128', '--pids-limit 64']) assert.ok(line.includes(need), `${name} 少了 ${need}`);
    for (const m of line.matchAll(/-v (\S+)/g)) assert.ok(m[1].endsWith(':ro'), m[1]);
    assert.match(project.commit, /^[0-9a-f]{40}$/);
  }
  assert.throws(() => parseSpec('taiwan-mahjong-ai:沒有這種'), RangeError);
  assert.throws(() => parseSpec('沒有這個:rule'), RangeError);
});

const RULES = createRules({ rounds: 1 });
/** 一將的開局條件（四家都用我們的電腦打） */
function openings(seed, count) {
  const match = new Match({ rules: RULES, seed });
  const deals = [];
  while (!match.over && deals.length < count) {
    const e = match.startHand();
    const deal = { t: 'deal', lib: 'adapter', id: deals.length, dealer: e.dealer, roundWind: e.roundWind, dealerStreak: e.dealerStreak, dice: e.dice.slice(), wall: e.wall.tiles.slice() };
    deals.push(deal);
    const bots = [0, 1, 2, 3].map((s) => createBot('fast', { seed: `bot-${s}` }));
    while (e.phase !== 'end') {
      const reqs = e.pending();
      const acts = reqs.map((r) => bots[r.seat].decide({ ...e.observe(r.seat), match: { roundWind: deal.roundWind, seed: 'a', handNumber: deal.id, dealer: deal.dealer, dealerStreak: deal.dealerStreak } }, r));
      reqs.forEach((r, i) => e.submit(r.seat, acts[i]));
    }
    match.finishHand();
  }
  return deals;
}
const DEALS = openings('adapter-test', 6);

test('Session 能用 scenario 重播同一副牌，第一局結果跟 playDealAsync 一樣', async () => {
  const deal = DEALS[3];
  const bots = () => ['standard', 'fast', 'fast', 'fast'].map((k, s) => createBot(k, { seed: `bot-${s}` }));
  const expected = await playDealAsync(deal, bots());
  const present = { present() {} };
  let match = null;
  const session = new Session({
    createMatch: ({ rules, ...options }) => (match = new Match({ ...options, rules: createRules(rules) })),
    agents: bots().map((b) => ({ name: b.name, decide: async (obs, req) => b.decide(obs, req) })),
    modeProvider: () => ({ view: present, scheduler: new ImmediateScheduler() }),
    eventLog: new MemoryEventLog(), clock: { now: () => performance.now(), setTimeout, clearTimeout },
    config: { mode: 'headless', seed: 'x', humanSeat: null, viewer: -1, matchLimit: 1, settlementSeconds: 0, matchEndSeconds: 0, autoPlay: false, speed: 1, rules: { rounds: 1 } },
  });
  session.pendingScenario = {
    startingDealer: deal.dealer, wallOrders: [deal.wall], diceOrders: [deal.dice],
    resume: { roundWind: deal.roundWind, dealerStreak: deal.dealerStreak },
  };
  await session.start();
  const first = match.history[0];
  assert.deepEqual([first.type, first.winner, first.loser, first.tai, first.deltas], [expected.type, expected.winner, expected.loser, expected.tai, expected.deltas]);
  // 打完指定的牌局之後，Session 會繼續打沒有指定牌牆的局：逐局配對用不到，所以評估不走 Session
  assert.ok(match.history.length > 1);
});

const docker = spawnSync('docker', ['image', 'ls', '-q', 'bot-bench-base'], { encoding: 'utf8' });
for (const [name, project] of Object.entries(PROJECTS)) {
  const image = project.image ?? 'bot-bench-base';
  const missing = !existsSync(resolve(OUT, 'external', project.dir)) ? '沒有下載外部專案'
    : (project.mounts ?? []).some(([from]) => !existsSync(resolve(OUT, from))) ? '沒有轉好的權重或執行檔'
      : docker.status !== 0 || !spawnSync('docker', ['image', 'ls', '-q', image], { encoding: 'utf8' }).stdout ? `沒有 Docker 映像 ${image}` : false;
  for (const bot of name === 'meowcats' ? project.variants.filter((v) => v.endsWith('-tenth')) : project.variants) {
    test(`實際連線：${name}:${bot} 打完整局，沒有錯誤也沒有不合法`, { skip: missing }, async () => {
      const ext = startExternal(`${name}:${bot}`);
      const stats = newStats();
      try {
        const agents = [externalAgent(ext.proc, stats, { key: 't', bot, translate: ext.translate }), ...[1, 2, 3].map((s) => createBot('fast', { seed: `bot-${s}` }))];
        const r = await playDealAsync(DEALS[0], agents);
        assert.equal(r.deltas.reduce((/** @type {number} */ a, /** @type {number} */ b) => a + b, 0), 0);
      } finally { ext.proc.close(); }
      assert.ok(stats.decisions > 0);
      assert.deepEqual({ illegal: stats.illegal, errors: stats.errors, samples: stats.samples }, { illegal: 0, errors: 0, samples: {} });
    });
  }
}
