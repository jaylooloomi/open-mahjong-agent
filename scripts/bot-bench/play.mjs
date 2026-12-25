// @ts-check
/** 牌庫裡的一局用四個 Agent 打完（decide 可以是 async）。跟 deal-lab.js 的 playDeal 同一套開局條件與觀測。 */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { HandEngine } from '../../src/core/taiwan/engine.js';
import { createRules } from '../../src/core/taiwan/rules.js';

const RULES = createRules({ rounds: 1 });

/** @param {any} deal @param {{decide:(obs:any, req:any)=>any}[]} agents */
export async function playDealAsync(deal, agents) {
  const engine = new HandEngine({
    rules: RULES, dealer: deal.dealer, roundWind: deal.roundWind, dealerStreak: deal.dealerStreak,
    wallOrder: deal.wall, dice: deal.dice, seed: `lab/${deal.id}`,
  }).start();
  const match = { roundWind: deal.roundWind, seed: deal.lib ?? 'lab', handNumber: deal.id, dealer: deal.dealer, dealerStreak: deal.dealerStreak };
  for (let step = 0; engine.phase !== 'end'; step++) {
    if (step > 3000) throw new Error(`第 ${deal.id} 局步數過多`);
    const requests = engine.pending();
    const actions = [];
    for (const req of requests) {
      const answer = agents[req.seat].decide({ ...engine.observe(req.seat), match }, req);
      actions.push(answer instanceof Promise ? await answer : answer);
    }
    requests.forEach((req, i) => engine.submit(req.seat, actions[i]));
  }
  return /** @type {any} */ (engine.result);
}

/** @param {string} path @param {(index:number)=>boolean} keep @param {number} limit */
export async function loadDeals(path, keep, limit) {
  const deals = [];
  let index = 0;
  const input = createReadStream(path, { encoding: 'utf8' });
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (!line.startsWith('{"t":"deal"')) continue;
    if (index >= limit) break;
    if (keep(index)) deals.push(JSON.parse(line));
    index++;
  }
  input.destroy();
  return deals;
}
