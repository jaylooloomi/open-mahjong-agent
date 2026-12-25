// @ts-check
/**
 * 組態：把各層實作註冊進 DI 容器。
 *
 *   registerCore(c, config)        邏輯、電腦玩家、人類控制、紀錄、Session（與模式無關的部分）
 *   registerHeadless(c)            無畫面：NullView + 全速排程
 *   registerRendered(c, {createView})  有畫面：由呼叫端提供畫面工廠（瀏覽器給 CanvasView）+ 真實停頓
 *
 * Session 只拿到 modeProvider(mode)，切換模式時才向容器要該模式的 view / scheduler。
 * 想換掉任何一層（例如自己的 Agent、文字畫面、假時鐘），在 resolve session 之前重新 register 該 token 即可。
 */
import { DEFAULT_NAMES } from '../core/names.js';
import { MemoryEventLog } from '../runtime/event-log.js';
import { HumanController, HumanSeatAgent } from '../runtime/human.js';
import { ImmediateScheduler, RealtimeScheduler, systemClock } from '../runtime/scheduler.js';
import { Session } from '../runtime/session.js';
import { NullView } from '../view/null-view.js';
import { Container } from './container.js';
import { DEFAULT_GAME, packOf } from './packs.js';
import { TOKENS, schedulerToken, viewToken } from './tokens.js';

/**
 * @typedef {Object} SandboxConfig
 * @property {string} game                哪一種麻將（packs.js 登記的規則包）
 * @property {'rendered'|'headless'} mode
 * @property {string} seed
 * @property {number|null} humanSeat
 * @property {number} viewer
 * @property {number|null} matchLimit
 * @property {number} settlementSeconds
 * @property {number} matchEndSeconds
 * @property {boolean} autoPlay
 * @property {number} speed
 * @property {Record<string, unknown>} rules
 * @property {string[]} bots              四個座位的電腦：random / basic / standard，或打法 fast（只求聽牌）/ aggressive / cautious（人類座位那一格是代打用）
 * @property {number} turnSeconds
 * @property {number} claimSeconds
 * @property {boolean} oneClickDiscard
 * @property {boolean} audit              每一步檢查不變量
 * @property {string[]} names
 */

/** @type {Readonly<SandboxConfig>} */
export const DEFAULT_CONFIG = Object.freeze({
  game: DEFAULT_GAME,
  mode: 'rendered',
  seed: 'sandbox',
  humanSeat: 0,
  viewer: 0,
  matchLimit: null,
  settlementSeconds: 3, // 影片的結算面板約停 2.5 秒（第一局 102.72–105.27）
  matchEndSeconds: 20,
  autoPlay: false,
  speed: 1,
  rules: {},
  bots: ['standard', 'standard', 'standard', 'standard'],
  turnSeconds: 15,
  claimSeconds: 8,
  oneClickDiscard: false,
  audit: false,
  names: [...DEFAULT_NAMES],
});

/**
 * 合併並檢查設定。
 * @param {Partial<SandboxConfig>} [overrides]
 * @returns {SandboxConfig}
 */
export function createConfig(overrides = {}) {
  /** @type {SandboxConfig} */
  const config = { ...DEFAULT_CONFIG, ...overrides, rules: { ...(overrides.rules ?? {}) }, bots: [...(overrides.bots ?? Array(4).fill(packOf(overrides.game ?? DEFAULT_GAME).botKinds[0]))], names: [...(overrides.names ?? DEFAULT_CONFIG.names)] };
  const pack = packOf(config.game);
  if (config.mode !== 'rendered' && config.mode !== 'headless') throw new RangeError(`mode 必須是 rendered 或 headless：${config.mode}`);
  if (config.humanSeat !== null && !(Number.isInteger(config.humanSeat) && config.humanSeat >= 0 && config.humanSeat < 4)) throw new RangeError('humanSeat 必須是 0..3 或 null');
  if (!(Number.isInteger(config.viewer) && config.viewer >= -1 && config.viewer < 4)) throw new RangeError('viewer 必須是 -1..3');
  if (config.bots.length !== 4 || config.bots.some((b) => !pack.botKinds.includes(b))) throw new RangeError(`bots 必須是四個 ${pack.botKinds.join('/')}`);
  if (config.matchLimit !== null && !(Number.isInteger(config.matchLimit) && config.matchLimit > 0)) throw new RangeError('matchLimit 必須是正整數或 null');
  if (!(config.speed > 0)) throw new RangeError('speed 必須大於 0');
  pack.createRules(config.rules); // 提早檢查規則覆寫
  return config;
}

/**
 * 與模式無關的部分。
 * @param {Container} c @param {Partial<SandboxConfig>} [config]
 */
export function registerCore(c, config = {}) {
  c.registerValue(TOKENS.config, createConfig(config));
  c.register(TOKENS.clock, () => systemClock);

  c.register(TOKENS.matchFactory, (c) => {
    /** @type {SandboxConfig} */
    const cfg = c.resolve(TOKENS.config), pack = packOf(cfg.game);
    return (/** @type {import('../runtime/session.js').MatchOptions} */ { seed, rules, startingDealer = null, wallOrders = [], diceOrders = [], seatWinds = null, drawStep = false, names = null, resume = undefined }) =>
      pack.createMatch({ rules: pack.createRules({ ...cfg.rules, ...(rules ?? {}) }), seed, names: names ?? cfg.names, startingDealer, wallOrders, diceOrders, seatWinds, drawStep, resume });
  });

  c.register(TOKENS.botFactory, (c) => {
    /** @type {SandboxConfig} */
    const cfg = c.resolve(TOKENS.config), pack = packOf(cfg.game);
    return (/** @type {number} */ seat) => pack.createBot(cfg.bots[seat], { name: `電腦（${cfg.names[seat] ?? seat}）`, seed: `${cfg.seed}/bot-${seat}`, humanSeats: cfg.humanSeat === null ? [] : [cfg.humanSeat] });
  });

  c.register(TOKENS.human, (c) => {
    /** @type {SandboxConfig} */
    const cfg = c.resolve(TOKENS.config);
    if (cfg.humanSeat === null) return null;
    return new HumanController({
      seat: cfg.humanSeat, clock: c.resolve(TOKENS.clock), turnSeconds: cfg.turnSeconds, claimSeconds: cfg.claimSeconds,
      oneClickDiscard: cfg.oneClickDiscard,
    });
  });

  c.register(TOKENS.humanAgent, (c) => {
    /** @type {SandboxConfig} */
    const cfg = c.resolve(TOKENS.config);
    /** @type {HumanController|null} */
    const human = c.resolve(TOKENS.human);
    if (!human || cfg.humanSeat === null) return null;
    /** @type {(seat: number) => import('../ai/taiwan/bots.js').Agent} */
    const botFactory = c.resolve(TOKENS.botFactory);
    return new HumanSeatAgent({
      controller: human,
      fallback: botFactory(cfg.humanSeat),
      // 決定當下才問 Session（容器裡的 singleton），避免建構時循環相依
      isManual: () => c.resolve(TOKENS.session).isManual(),
    });
  });

  c.register(TOKENS.agents, (c) => {
    /** @type {SandboxConfig} */
    const cfg = c.resolve(TOKENS.config);
    /** @type {(seat: number) => import('../ai/taiwan/bots.js').Agent} */
    const botFactory = c.resolve(TOKENS.botFactory);
    return [0, 1, 2, 3].map((seat) => (seat === cfg.humanSeat ? c.resolve(TOKENS.humanAgent) : botFactory(seat)));
  });

  c.register(TOKENS.eventLog, () => new MemoryEventLog());
  c.register(TOKENS.auditor, (c) => (c.resolve(TOKENS.config).audit ? packOf(c.resolve(TOKENS.config).game).createAuditor() : null));

  c.register(TOKENS.modeProvider, (c) => (/** @type {'rendered'|'headless'} */ mode) => {
    if (!c.has(viewToken(mode)) || !c.has(schedulerToken(mode))) {
      throw new Error(mode === 'rendered' ? '這個環境沒有註冊有畫面模式（瀏覽器才有畫布）' : '沒有註冊無畫面模式');
    }
    return { view: c.resolve(viewToken(mode)), scheduler: c.resolve(schedulerToken(mode)) };
  });

  c.register(TOKENS.session, (c) => {
    /** @type {SandboxConfig} */
    const cfg = c.resolve(TOKENS.config);
    return new Session({
      createMatch: c.resolve(TOKENS.matchFactory),
      agents: c.resolve(TOKENS.agents),
      modeProvider: c.resolve(TOKENS.modeProvider),
      eventLog: c.resolve(TOKENS.eventLog),
      clock: c.resolve(TOKENS.clock),
      human: c.resolve(TOKENS.human),
      humanAgent: c.resolve(TOKENS.humanAgent),
      auditor: c.resolve(TOKENS.auditor),
      config: {
        mode: cfg.mode, seed: cfg.seed, humanSeat: cfg.humanSeat, viewer: cfg.viewer, matchLimit: cfg.matchLimit,
        settlementSeconds: cfg.settlementSeconds, matchEndSeconds: cfg.matchEndSeconds, autoPlay: cfg.autoPlay,
        speed: cfg.speed, rules: cfg.rules, stakes: packOf(cfg.game).stakes, diceIntro: packOf(cfg.game).diceIntro,
      },
    });
  });
  return c;
}

/** 無畫面模式：不繪製、全速。 @param {Container} c */
export function registerHeadless(c) {
  c.register(viewToken('headless'), () => new NullView());
  c.register(schedulerToken('headless'), (c) => new ImmediateScheduler({ clock: c.resolve(TOKENS.clock) }));
  return c;
}

/**
 * 有畫面模式。畫面實作由呼叫端提供（需要 DOM 的程式碼不進共用組態）。
 * @param {Container} c
 * @param {{createView: (c: Container) => import('../core/contracts.js').ViewPort}} options
 */
export function registerRendered(c, { createView }) {
  c.register(viewToken('rendered'), createView);
  c.register(schedulerToken('rendered'), (c) => new RealtimeScheduler({ clock: c.resolve(TOKENS.clock), speed: c.resolve(TOKENS.config).speed }));
  return c;
}

/**
 * Node／測試用：只有無畫面模式的容器。
 * @param {Partial<SandboxConfig>} [config]
 */
export function createHeadlessContainer(config = {}) {
  const c = new Container();
  registerCore(c, { mode: 'headless', humanSeat: null, viewer: -1, ...config });
  registerHeadless(c);
  return c;
}
