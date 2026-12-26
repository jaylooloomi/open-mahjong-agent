// AlphaJong 的轉接：讀 mjai → 更新假牌桌 → 讓它自己的主迴圈決定 → 回答。
//   node scripts/riichi-lab/bench/adapters/alphajong/main.js output/riichi-ext/alphajong
// 設 ALPHAJONG_LOG=1 會把它自己的紀錄印到 stderr。
import { createInterface } from 'node:readline';
import { load } from './script.js';
import { Table, answer } from './table.js';

const dir = process.argv[2], log = process.env.ALPHAJONG_LOG ? (t) => process.stderr.write(`${t}\n`) : () => {};
Math.random = () => 0.5; // 它只用亂數決定要等多久；固定住，結果才能重現

/** @type {Table} */ let table;
/** @type {any} */ let script;
/** @type {any} */ let action = null;
/** @type {any} */ let cut = null;       // 立直的第二段
/** @type {any} */ let broken = null;
let riichi = false;

function onEvent(e) {
  if (e.type === 'start_game') { table = new Table(e.id, (a) => { action = a; }); script = null; cut = null; riichi = false; return; }
  if (e.type === 'start_kyoku') { cut = null; riichi = false; }
  if (e.type === 'reach' && e.actor === table.me) riichi = true;
  table.on(e);
}

async function decide(possible) {
  if (cut) { const c = cut; cut = null; return c; }
  // 立直後沒有別的選擇時，遊戲會自己摸切，不會問它
  if (riichi && possible.length === 1) return { ...possible[0], fill: '立直後自動摸切' };
  table.offer(possible);
  script ??= load(dir, table, log);
  action = null;
  try { await script.run(); } finally { table.withdraw(); }
  if (action) { const [first, second] = answer(action, possible); cut = second ?? null; return first; }
  // 它想打的牌是食替（遊戲不准打），點了沒反應，會一直等到時間到；時間到就打最右邊能打的牌
  const pass = possible.find((a) => a.type === 'none');
  if (pass) return { ...pass, fill: '沒有回答' };
  const last = table.at(table.me).hand.filter((h) => h.valid).pop();
  return { ...possible.find((a) => a.type === 'dahai' && a.pai === last.val.pai && a.tsumogiri === (last.val === table.drawn)), fill: '沒有回答' };
}

async function line(text) {
  const e = JSON.parse(text);
  if (e.type !== 'request_action') {
    if (e.type === 'start_game' || e.type === 'start_kyoku') broken = null;
    try { if (!broken) onEvent(e); } catch (x) { broken = x; }
    return;
  }
  let reply;
  try { if (broken) throw broken; reply = await decide(e.possible_actions); } catch (x) { reply = { type: 'error', message: String(/** @type {any} */ (x)?.stack ?? x).slice(0, 1500) }; }
  process.stdout.write(`${JSON.stringify({ ...reply, seq: e.seq })}\n`);
}

let queue = Promise.resolve();
createInterface({ input: process.stdin }).on('line', (text) => { if (text.trim()) queue = queue.then(() => line(text)); }).on('close', () => { queue.then(() => process.exit(0)); });
