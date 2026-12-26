// 對照：同一場牌、同樣的事件，轉接的答案和原版 Akagi（NativeBot::react，雲端關閉）的答案逐一比。
//   bash scripts/riichi-lab/bench/setup/akagi.sh reference       （先編好原版）
//   node scripts/riichi-lab/bench/adapters/akagi/check.js 20 對照      （場數 種子；加第三個參數就印出幾個例子）
import { createBot } from '../../../../../src/ai/riichi/bots.js';
import { EXT, entrant } from '../../entrants.js';
import { ExternalBot, Pipe } from '../../external.js';
import { playMatch } from '../../play.js';

const [, , matches = '20', seed = '對照', examples] = process.argv;
const count = { 決定: 0, 相同: 0, 裁判不允許所以改選: {}, 裁判說能和但原版沒和: {}, 各種動作: {} }, shown = new Map();
const add = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
const brief = (a) => `${a.type}${a.pai ? ` ${a.pai}` : ''}${a.tsumogiri ? '（摸切）' : ''}${a.consumed && a.type !== 'kakan' ? ` ${a.consumed.slice().sort()}` : ''}`;
// 槓、碰的赤五寫法由裁判固定，只比牌種
const same = (a, b) => a.type === b.type && (a.type === 'dahai' ? a.pai === b.pai && a.tsumogiri === b.tsumogiri : a.type === 'chi' ? brief(a) === brief(b) : a.type === 'ankan' ? a.consumed[0][0] + a.consumed[0][1] === b.consumed[0][0] + b.consumed[0][1] : a.type === 'kakan' ? a.pai.slice(0, 2) === b.pai.slice(0, 2) : true);

const info = entrant('akagi'), program = (name) => info.command.replace('{ext}', EXT).replaceAll('akagi-bench', name).replace('{exe}', process.platform === 'win32' ? '.exe' : '');
class Both extends ExternalBot {
  send(events) { super.send(events); for (const e of events) this.original.write(`${JSON.stringify(e)}\n`); this.recent = [...(this.recent ?? []), ...events]; const at = this.recent.findLastIndex((e) => e.type === 'start_kyoku'); if (at > 0) this.recent = this.recent.slice(at); }
  ask(hand, req, possible) {
    const reply = super.ask(hand, req, possible);
    this.original.write(`${JSON.stringify({ type: 'request_action', seq: this.seq })}\n`);
    const got = this.original.read(60000);
    if (!reply || !got?.line) throw new Error(`沒有回答：${JSON.stringify({ reply, got })}`);
    const { action, meta } = JSON.parse(got.line);
    count.決定++; add(count.各種動作, reply.type);
    if (reply.fill) { add(count.裁判不允許所以改選, `${action.type} → ${reply.type}`); if (possible.some((p) => p.type !== 'dahai' && same(p, action))) throw new Error(`裁判允許卻被改掉：${got.line}`); }
    else if (!same(reply, action)) throw new Error(`答案不同：轉接 ${JSON.stringify(reply)}；原版 ${got.line}；事件 ${JSON.stringify(this.recent)}`);
    else count.相同++;
    if (this.declared && !(action.type === 'dahai' && action.pai === this.declared)) throw new Error(`立直宣言牌不同：${this.declared}；${got.line}`);
    this.declared = action.type === 'reach' && !reply.fill ? action.pai : null;
    if (possible.some((p) => p.type === 'hora') && action.type !== 'hora') { const last = this.recent.findLast((e) => e.type !== 'dora'), before = this.recent.at(-2)?.type; add(count.裁判說能和但原版沒和, `${last.type}${['ankan', 'kakan', 'daiminkan', 'dora'].includes(before) ? '（剛槓完）' : ''}：${action.type}`); }
    const key = reply.fill ?? reply.type;
    if (examples && !shown.has(key) && possible.length > 1) shown.set(key, { 牌局: `${this.wall} 座位${req.seat}`, 手牌: hand.players[req.seat].hand.length, 最後: this.recent.at(-1), 裁判給的: possible.map(brief).join('、'), 原版: action, 原版前幾名: meta, 轉接: reply });
    return reply;
  }
}

const both = new Both({ name: 'akagi', command: program('akagi-bench'), env: info.env });
both.original = new Pipe({ command: program('akagi-reference'), env: info.env });
const foes = ['basic', 'standard', 'basic'].map((k) => createBot(k));
for (let i = 0; i < Number(matches); i++) { both.wall = `${seed}/${i}`; playMatch({ agents: [0, 1, 2, 3].map((x) => (x === i % 4 ? both : foes[(x - (i % 4) + 3) % 4])), seed: both.wall }); }
console.log(JSON.stringify(count, null, 1));
for (const [k, v] of shown) console.log(k, JSON.stringify(v));
await Promise.all([both.close(), both.original.close()]);
