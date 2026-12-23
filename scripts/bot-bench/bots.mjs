// @ts-check
/** 外部專案的登錄表：資料夾、固定的 commit、翻譯函式與容器啟動參數。 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startProcess } from './external-agent.mjs';
import { translate as meowcats } from './meowcats/translate.mjs';
import { translate as taiwanMahjongAi } from './taiwan-mahjong-ai/translate.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const OUT = resolve(HERE, '../../output/external');

/**
 * @typedef {{dir:string, commit:string, variants:string[], translate?:(p:any)=>any, image?:string, command?:string[], mounts?:[string,string][], workdir?:(bot:string)=>string}} Project
 * @type {Record<string, Project>}
 */
export const PROJECTS = {
  'taiwan-mahjong-ai': {
    dir: 'TedChu021333__taiwan-mahjong-ai', commit: '843754ed3a0c20ba643308dc871d8a526e2eeb4c',
    variants: ['rule', 'ev', 'nn', 'nnguard'], translate: taiwanMahjongAi, mounts: [['weights/taiwan-mahjong-ai', '/weights']],
  },
  maijong: { dir: 'ShiYu0318__mAIjong', commit: 'e8218343cee82d09fbba18513603ebe973c53f42', variants: ['rule', 'lv5'] },
  // C++：先用 meowcats/build.sh 編譯到 output/weights/meowcats/，執行時不需要原始碼
  meowcats: {
    dir: 'fight5566jay__MeowCaTS_1.0', commit: '1e6ae5320d5e0d3d3b5d017ff83e05d02b9ba162', variants: ['flat', 'mcts', 'flat-tenth', 'mcts-tenth'],
    translate: meowcats, image: 'bot-bench-cpp', command: ['/weights/meowcats'], mounts: [['weights/meowcats', '/weights']], workdir: (bot) => `/weights/${bot.endsWith('-tenth') ? 'tenth' : 'full'}`,
  },
  'ryan-mahjong-ai': {
    dir: 'ryan910808__mahjong-ai', commit: '731c1ffb024a0b9f27bcb7029a4167e4987c8129',
    variants: ['rule', 'rulenet', 'learn', 'rule-quiet'], mounts: [['weights/ryan-mahjong-ai', '/weights']],
  },
  // repo 內附的 qingzhu-py.zip 解壓後的資料夾
  'taiwan-mahjong-web': { dir: 'qingzhu-py-unpacked', commit: '26b08b162cd9abf30ab7cc16137021dbfa07c148', variants: ['bc', 'teacher'] },
};

/** @param {string} spec 「專案:打法」 */
export function parseSpec(spec) {
  const [name, bot] = spec.split(':');
  const project = PROJECTS[name];
  if (!project || !project.variants.includes(bot)) throw new RangeError(`未知的外部打法 ${spec}`);
  return { name, bot, project };
}

let started = 0; // 同一個程序可能開好幾個容器，名稱不能重複

/** Docker 參數：沒有網路、唯讀、非 root、低優先權 @param {string} name @param {Project} project @param {string} label @param {string} bot */
export function dockerArgs(name, project, label, bot) {
  const mounts = [[resolve(OUT, project.dir), '/ext'], [HERE, '/bridge'], ...(project.mounts ?? []).map(([from, to]) => [resolve(OUT, '..', from), to])];
  return [
    'run', '--rm', '-i', '--name', label, '--network', 'none', '--read-only', '--user', '65534', '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges', '--memory', '512m', '--cpus', '1', '--cpu-shares', '128', '--pids-limit', '64',
    ...(project.workdir ? ['--workdir', project.workdir(bot)] : []),
    ...mounts.filter(([from]) => existsSync(from)).flatMap(([from, to]) => ['-v', `${from}:${to}:ro`]),
    project.image ?? 'bot-bench-base', ...(project.command ?? ['python', '-I', `/bridge/${name}/server.py`]),
  ];
}

/** @param {string} spec */
export function startExternal(spec) {
  const { name, bot, project } = parseSpec(spec);
  if (!existsSync(resolve(OUT, project.dir))) throw new Error(`沒有外部專案 output/external/${project.dir}（commit ${project.commit}）`);
  return { bot, translate: project.translate, proc: startProcess('docker', dockerArgs(name, project, `bot-bench-${name}-${process.pid}-${++started}`, bot)) };
}
