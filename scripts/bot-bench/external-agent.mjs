// @ts-check
/**
 * 外部機器人當成 Agent：常駐一個子程序（正式評估時是 Docker 容器裡的 Python），一行 JSON 問、一行 JSON 答。
 * decide 是 async，所以不需要同步橋接；同一個子程序依序回答，可以同時服務好幾局。
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { buildPayload, fallbackAction, toOurAction } from './payload.mjs';

/** @param {string} command @param {string[]} args */
export function startProcess(command, args) {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
  /** @type {{ok:(v:any)=>void, fail:(e:Error)=>void}[]} */
  const waiting = [];
  let tail = '';
  /** @type {Error|null} */
  let dead = null;
  const die = (/** @type {string} */ why) => {
    dead ??= new Error(`外部程序結束（${why}）：${tail.slice(-2000)}`);
    for (const w of waiting.splice(0)) w.fail(dead);
  };
  child.stderr.setEncoding('utf8').on('data', (d) => { tail = (tail + d).slice(-8000); });
  child.stdin.on('error', () => {});
  child.on('error', (e) => die(e.message));
  child.on('close', (code) => die(`代碼 ${code}`));
  createInterface({ input: child.stdout }).on('line', (line) => {
    const w = waiting.shift();
    try { w?.ok(JSON.parse(line)); } catch { w?.fail(new Error(`回應不是 JSON：${line.slice(0, 200)}`)); }
  });
  return {
    /** @param {any} msg @returns {Promise<any>} */
    call: (msg) => new Promise((ok, fail) => {
      if (dead) { fail(dead); return; }
      waiting.push({ ok, fail });
      child.stdin.write(`${JSON.stringify(msg)}\n`);
    }),
    close: () => { child.stdin.end(); },
  };
}

export const newStats = () => ({ decisions: 0, illegal: 0, errors: 0, /** @type {number[]} */ ms: [], /** @type {Record<string, number>} */ samples: {} });

/**
 * @param {{call:(msg:any)=>Promise<any>}} proc @param {ReturnType<typeof newStats>} stats
 * @param {{key:string, bot:string, translate?:(p:any)=>any}} game  key：這一局的代號（種子用）；bot：打法名稱；translate：中性資料 → 該專案的格式
 */
export function externalAgent(proc, stats, game) {
  let step = 0;
  const translate = game.translate ?? ((/** @type {any} */ p) => p);
  return {
    name: game.bot,
    /** @param {any} obs @param {any} req */
    async decide(obs, req) {
      const res = await proc.call({ op: 'decide', bot: game.bot, seed: `${game.key}/${step++}`, state: translate(buildPayload(obs, req)) });
      stats.decisions++;
      stats.ms.push(res.ms ?? 0);
      const action = res.error ? null : toOurAction(res, req);
      if (action) return action;
      if (res.error) stats.errors++; else stats.illegal++;
      const why = String(res.error ?? `對不上選項：${JSON.stringify({ ...res, ms: undefined })}（${req.kind}）`).slice(-600);
      if (why in stats.samples || Object.keys(stats.samples).length < 20) stats.samples[why] = (stats.samples[why] ?? 0) + 1;
      return fallbackAction(req, obs);
    },
  };
}
