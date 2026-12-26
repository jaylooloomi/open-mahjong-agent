// 對照：讓轉接打幾場，把同樣的牌局改寫成天鳳格式，餵給沒改過的原版（本機的 http 介面），比較它畫面上印的推薦和轉接用的推薦。
//
//   node scripts/riichi-lab/bench/adapters/mahjong-helper/crosscheck.js --seed 對照 --matches 1 --runs 4 [--show 6]
//
// 原版同分時的順序每次執行可能不同，所以同一場餵 runs 次；轉接的答案是其中一種就算一樣，不一致的次數另外列。
// 只連自己這台電腦（127.0.0.1），不連任何遊戲。
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createBot } from '../../../../../src/ai/riichi/bots.js';
import { kindOf } from '../../../../../src/core/tiles.js';
import { EXT, createAgent, entrant } from '../../entrants.js';
import { kindOfPai, paiOfKind } from '../../mjai.js';
import { playMatch } from '../../play.js';
import { TableView } from '../../table-view.js';

const arg = { seed: '對照', matches: '1', runs: '4', show: '6', port: '12200' };
for (let i = 2; i < process.argv.length; i += 2) arg[process.argv[i].slice(2)] = process.argv[i + 1];

const NUM = '万饼索', HONOR = { 东: 'E', 南: 'S', 西: 'W', 北: 'N', 白: 'P', 发: 'F', 中: 'C' };
const paiOfZh = (s) => HONOR[s] ?? `${s[0]}${'mps'[NUM.indexOf(s[1])]}`;
const T = '(\\d[万饼索]|[东南西北白发中])';

/** 我們的牌 id → 天鳳的編號（只有中和白對調） */
const tenhou = (id) => { const k = id >> 2; return (k === 31 ? 33 : k === 33 ? 31 : k) * 4 + (id & 3); };

function meldBits(m, called, from) {
  const t = m.tiles.map(tenhou).sort((a, b) => a - b), base = t[0] >> 2, at = t.indexOf(called);
  if (m.type === 'chow') return (((((base / 9) | 0) * 7 + (base % 9)) * 3 + at) << 10) | ((t[2] & 3) << 7) | ((t[1] & 3) << 5) | ((t[0] & 3) << 3) | 4 | from;
  if (m.type === 'pong') return ((base * 3 + at) << 9) | ([0, 1, 2, 3].find((x) => !t.some((y) => (y & 3) === x)) << 5) | 8 | from;
  if (m.kong === 'added') return ((base * 3) << 9) | ((called & 3) << 5) | 16 | from;
  return ((base * 4 + (called & 3)) << 8) | from;
}

/** 轉接打一場，記下它收到的每一行和回答 */
async function record(seed) {
  const bot = createAgent(entrant('mahjong-helper')), log = [], write = bot.pipe.write.bind(bot.pipe), ask = bot.ask.bind(bot);
  bot.pipe.write = (text) => { for (const l of text.trim().split('\n')) { const e = JSON.parse(l); if (e.type !== 'request_action') log.push(e); } write(text); };
  bot.ask = (hand, req, possible) => { const reply = ask(hand, req, possible); log.push({ type: 'asked', possible, reply }); return reply; };
  // 亂打的會一直吃碰槓，各種事件都走得到
  playMatch({ agents: [bot, createBot('random', { seed }), createBot('basic'), createBot('standard')], seed });
  await bot.close();
  return { log, faults: bot.faults };
}

/** 整份紀錄 → 天鳳訊息，每個要比的決定後面放一個記號 */
function convert(log) {
  const view = new TableView(), out = [], asked = [], rel = (s) => (s - view.id + 4) % 4;
  let reached = false;
  const send = (m) => out.push(m);
  log.forEach((e, i) => {
    if (e.type === 'asked') {
      const { possible, reply } = e;
      if (reached || !reply?.info || possible.some((a) => a.type === 'hora')) return;
      const claim = possible.some((a) => a.type === 'none');
      if (claim && !reply.info.call) return;
      asked.push({ claim, info: reply.info, reply, possible, hand: [...view.players[view.id].hand, view.players[view.id].drawn].filter((x) => x !== null) });
      send({ mark: asked.length - 1 });
      return;
    }
    view.on(e);
    switch (e.type) {
      case 'start_kyoku': {
        reached = false;
        send({ tag: 'INIT', seed: [view.bakaze * 4 + view.kyoku, e.honba, 0, 0, 0, tenhou(view.dora[0])].join(), ten: e.scores.map((x) => x / 100).join(), oya: String(rel(e.oya)), hai: view.players[view.id].hand.map(tenhou).join() });
        break;
      }
      case 'tsumo': if (e.actor === view.id) send({ tag: `T${tenhou(view.players[view.id].drawn)}` }); break;
      case 'reach': if (e.actor === view.id) reached = true; send({ tag: 'REACH', who: String(rel(e.actor)), step: '1' }); break;
      case 'dahai': {
        // 明槓的新寶牌：雀魂是跟著打牌的訊息一起來的，所以放在打牌前面
        const next = log.slice(i + 1).find((x) => x.type !== 'reach_accepted'), who = rel(e.actor);
        const early = next?.type === 'dora';
        if (early) next.early = true;
        const after = log.slice(i + 1).find((x) => !['dora', 'reach_accepted'].includes(x.type));
        if (early) send({ tag: 'DORA', hai: String(tenhou(Object.assign(new TableView(), { used: new Set(view.used) }).take(next.dora_marker))) });
        send({ tag: `${who && e.tsumogiri ? 'defg'[who] : 'DEFG'[who]}${tenhou(view.last.tile)}`, ...(who && after?.type === 'asked' ? { t: '1' } : {}) });
        break;
      }
      case 'dora': if (!e.early) send({ tag: 'DORA', hai: String(tenhou(view.dora.at(-1))) }); break;
      case 'chi': case 'pon': case 'daiminkan': { const m = view.players[e.actor].melds.at(-1); send({ tag: 'N', who: String(rel(e.actor)), m: String(meldBits(m, tenhou(m.claimedTile), (e.target - e.actor + 4) % 4)) }); break; }
      case 'ankan': send({ tag: 'N', who: String(rel(e.actor)), m: String(meldBits(view.players[e.actor].melds.at(-1), 0, 0)) }); break;
      case 'kakan': { const m = view.players[e.actor].melds.find((x) => x.kong === 'added' && kindOf(x.tiles[0]) === kindOfPai(e.pai)); send({ tag: 'N', who: String(rel(e.actor)), m: String(meldBits(m, tenhou(m.tiles.at(-1)), 1)) }); break; }
      default: break;
    }
  });
  return { out, asked };
}

/** 餵給原版，回傳每個記號之前印出來的字 */
async function feed(out, port) {
  const child = spawn(join(EXT, 'mahjong-helper', `mahjong-helper-orig${process.platform === 'win32' ? '.exe' : ''}`), ['-s', '-p', String(port)], { cwd: join(EXT, 'mahjong-helper'), env: { PATH: process.env.PATH, HOME: process.env.HOME, TERM: 'dumb' }, stdio: ['pipe', 'pipe', 'ignore'] });
  let text = '';
  child.stdout.setEncoding('utf8').on('data', (d) => { text += d; });
  child.stdin.end('0\n'); // 選天鳳
  const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
  const post = (m) => fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: JSON.stringify(m) });
  for (let i = 0; ; i++) { try { await fetch(`http://127.0.0.1:${port}/`); break; } catch (e) { if (i > 50) throw e; await sleep(100); } }
  const pages = [];
  for (const m of out) {
    if (m.mark === undefined) {
      await post(m);
      if (/^T\d/.test(m.tag)) await sleep(90); // 原版收到摸牌會等 75 毫秒看有沒有亂序，這段時間不能再送
      continue;
    }
    const word = `記號${m.mark}號 登录成功`;
    await post({ tag: 'HELO', uname: `記號${m.mark}號` });
    for (let i = 0; !text.includes(word); i++) { if (i > 3000) throw new Error('原版沒有回應'); await sleep(10); }
    pages.push(text.slice(0, text.indexOf(word)));
    text = text.slice(text.indexOf(word) + word.length);
  }
  child.kill('SIGKILL');
  return pages;
}

/** 只留最後一次刷新的畫面（每次都從三家的牌河印起） */
const lastPage = (text) => text.slice(Math.max(0, text.lastIndexOf('上家:')));

/** 從畫面讀出推薦 */
function read(text, claim) {
  const page = lastPage(text);
  const last = page.slice(Math.max(0, page.lastIndexOf('====='))), rows = last.split('\n').filter((l) => /=>/.test(l));
  const sections = last.split(/\n(?=.*[听了]：)/).map((s) => s.split('\n').filter((l) => /=>/.test(l))).filter((s) => s.length);
  if (claim) {
    const m = rows.map((l) => new RegExp(`${T.replace('\\d[万饼索]', '\\d\\d[万饼索]|东东|南南|西西|北北|白白|发发|中中')}([吃碰]),(?:切|ド)\\s*${T}`).exec(l)).find(Boolean);
    if (!m) return { call: null };
    const s = m[1], a = s.length === 3 ? paiOfZh(s[0] + s[2]) : paiOfZh(s[0]), b = s.length === 3 ? paiOfZh(s[1] + s[2]) : paiOfZh(s[1]);
    return { call: `${a}${b}>${paiOfZh(m[3])}`, danger: /安牌:/.test(page) };
  }
  const cut = (l) => paiOfZh(new RegExp(`(?:切|ド)\\s*${T}`).exec(l)[1]);
  const all = /综合安牌:(.*)/.exec(page) ?? /安牌:(.*)/.exec(page);
  return { attack: cut((/向听倒退？/.test(last) && sections[1] ? sections[1] : sections[0])[0]), danger: /安牌:/.test(page), defence: all ? paiOfZh(new RegExp(T).exec(all[1])[1]) : null };
}

const total = { 決定: 0, 進攻: 0, 防守: 0, 顯示安牌: 0, 吃碰: 0, 原版自己前後不同: 0 }, bad = [], shown = [];
for (let n = 0; n < Number(arg.matches); n++) {
  const { log, faults } = await record(`${arg.seed}/${n}`), { out, asked } = convert(log);
  if (faults.illegal + faults.crash + faults.timeout + faults.error) throw new Error(JSON.stringify(faults));
  const runs = await Promise.all(Array.from({ length: Number(arg.runs) }, (_, i) => feed(out, Number(arg.port) + i)));
  asked.forEach((q, i) => {
    const said = runs.map((r) => read(r[i], q.claim)), has = (key) => said.some((s) => s[key] === q.info[key]);
    total.決定++;
    if (new Set(said.map((s) => JSON.stringify(s))).size > 1) total.原版自己前後不同++;
    const wrong = [];
    if (q.claim) { total.吃碰++; if (!has('call')) wrong.push('吃碰'); }
    else {
      total.進攻++; if (!has('attack')) wrong.push('進攻');
      if (q.info.danger) { total.防守++; if (q.info.defence && !has('defence')) wrong.push('防守'); }
    }
    if (said.some((s) => s.danger !== q.info.danger)) wrong.push('安牌');
    if (q.info.danger) total.顯示安牌++;
    const names = q.hand.sort((a, b) => a - b).map((id) => paiOfKind(kindOf(id), [16, 52, 88].includes(id))).join(' ');
    const item = { 場: n, 第幾個: i, 手牌: names, 轉接: q.info, 原版: said[0], 回答: { ...q.reply, info: undefined, seq: undefined } };
    if (wrong.length) bad.push({ wrong, ...item, 原版每次: said, 畫面: lastPage(runs[0][i]) });
    else shown.push({ ...item, 畫面: lastPage(runs[0][i]) });
  });
}
console.log(JSON.stringify({ ...total, 不一樣: bad.length }));
for (const b of bad.slice(0, 5)) console.log(JSON.stringify({ ...b, 畫面: undefined }), `\n${b.畫面}`);
const step = Math.max(1, Math.floor(shown.length / Number(arg.show)));
for (let i = 0; i < Number(arg.show); i++) { const s = shown[i * step]; if (s) console.log(JSON.stringify({ ...s, 畫面: undefined }), `\n${s.畫面.replace(/\n{2,}/g, '\n')}`); }
