// @ts-check
/**
 * 五個外部專案的執行方式：一律在 Docker 裡，沒有網路、非 root、唯讀、限制 CPU／記憶體／程序數。
 * 外部專案下載在 output/external/（不進 repo），掛成 /ext；我們的轉接程式掛成 /bridge。
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startSyncRpc } from './sync-rpc.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const EXTERNAL = `${ROOT}output/external/`;

/** @type {Record<string, {dir:string, repo:string, commit:string, image:string, mounts?:[string,string][], cmd:(style:string)=>string[]}>} */
export const PROJECTS = {
  tma: {
    dir: 'tma', repo: 'TedChu021333/taiwan-mahjong-ai', commit: '843754ed3a0c20ba643308dc871d8a526e2eeb4c', image: 'bb-py',
    mounts: [['output/bench/weights', '/weights']], cmd: (style) => ['tma', style],
  },
  maijong: {
    dir: 'maijong', repo: 'ShiYu0318/mAIjong', commit: 'e8218343cee82d09fbba18513603ebe973c53f42', image: 'bb-py',
    cmd: (style) => ['maijong', style],
  },
  meow: {
    // build：scripts/bot-bench/meow/build.sh 的輸出
    dir: 'meow', repo: 'fight5566jay/MeowCaTS_1.0', commit: '1e6ae5320d5e0d3d3b5d017ff83e05d02b9ba162', image: 'bb-py',
    mounts: [['output/bench/meow', '/build']], cmd: (style) => ['meow', style],
  },
  ryan: {
    dir: 'ryan', repo: 'ryan910808/mahjong-ai', commit: '731c1ffb024a0b9f27bcb7029a4167e4987c8129', image: 'bb-py',
    mounts: [['output/bench/weights', '/weights']], cmd: (style) => ['ryan', style],
  },
  hovoh: {
    // qingzhu-py.zip 解開後的資料夾
    dir: 'hovoh-py', repo: '0HOVOH0/taiwan-mahjong-web', commit: '26b08b162cd9abf30ab7cc16137021dbfa07c148', image: 'bb-py',
    cmd: (style) => ['hovoh', style],
  },
};

export const LOCKDOWN = Object.freeze([
  '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '--user', '65534:65534',
  '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--memory', '2g', '--cpus', '1', '--pids-limit', '64',
]);

/** @param {string} project */
export const available = (project) => existsSync(EXTERNAL + PROJECTS[project].dir);

/** docker run 的完整參數 @param {string} project @param {string} style @returns {string[]} */
export function dockerArgs(project, style) {
  const p = PROJECTS[project];
  if (!p) throw new RangeError(`不認得的專案 ${project}`);
  const mount = (/** @type {string} */ from, /** @type {string} */ to) => ['-v', `${ROOT}${from}:${to}:ro`];
  return [
    'run', '--rm', '-i', ...LOCKDOWN,
    '-e', 'OPENBLAS_NUM_THREADS=1', '-e', 'OMP_NUM_THREADS=1', '-e', 'PYTHONDONTWRITEBYTECODE=1', '-e', 'PYTHONHASHSEED=0',
    ...mount(`output/external/${p.dir}`, '/ext'), ...mount('scripts/bot-bench/py', '/bridge'),
    ...(p.mounts ?? []).flatMap(([from, to]) => mount(from, to)),
    '-w', '/tmp', p.image, 'python', '-I', '/bridge/bridge.py', ...p.cmd(style),
  ];
}

/** @param {string} project @param {string} style @param {{timeoutMs?:number}} [options] */
export const startProject = (project, style, options = {}) =>
  startSyncRpc({ command: 'docker', args: dockerArgs(project, style), ...options });
