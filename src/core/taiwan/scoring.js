// @ts-check
/**
 * 計台。依 rules.tai 的台數表，對所有可能的拆法計分後取最高。
 * 莊家與連莊台不在這裡計算，由引擎在每一筆付款時依「莊家是否參與」加上。
 */
import { decompositions } from '../analysis.js';
import { NAMES, isDragonKind, isHonorKind, isWindKind, rankOf, suitOf } from '../tiles.js';

/** 三元牌刻的台名（中、發、白），與常見結算畫面用語一致 */
const DRAGON_ITEM_NAMES = Object.freeze(['紅中', '青發', '白板']);

/**
 * @typedef {Object} MeldKinds
 * @property {'chow'|'pong'|'kong'} type
 * @property {'exposed'|'concealed'|'added'|null} kong
 * @property {number[]} kinds  牌種（吃為 base..base+2）
 */

/**
 * @typedef {Object} WinContext
 * @property {import('./rules.js').Rules} rules
 * @property {Uint8Array|number[]} concealed   暗手張數表，含胡的那張
 * @property {number} winKind                  胡的那張牌種
 * @property {MeldKinds[]} melds
 * @property {number[]} flowerKinds
 * @property {number} seatWind
 * @property {number} roundWind
 * @property {'tsumo'|'ron'|'robKong'} winType
 * @property {boolean} kongBloom               摸槓尾或補花牌自摸
 * @property {boolean} lastTile                自摸海底最後一張
 * @property {boolean} lastDiscard             胡海底後的最後一張捨牌
 * @property {'heavenly'|'earthly'|'human'|null} opening
 * @property {{declared:boolean, earth:boolean}} ready
 * @property {number[]} waitsBefore            胡牌前聽的牌種
 */

/**
 * @param {WinContext} ctx
 * @returns {{items: import('../contracts.js').TaiItem[], tai: number}}
 */
export function scoreWin(ctx) {
  const need = 5 - ctx.melds.length;
  const decs = decompositions(ctx.concealed, need);
  if (!decs.length) throw new Error('這手牌不是胡牌型，無法計台');
  /** @type {{items: import('../contracts.js').TaiItem[], tai: number}|null} */
  let best = null;
  for (const dec of decs) {
    const items = scoreDecomposition(ctx, dec);
    const tai = items.reduce((sum, item) => sum + item.tai, 0);
    if (!best || tai > best.tai) best = { items, tai };
  }
  return /** @type {{items: import('../contracts.js').TaiItem[], tai: number}} */ (best);
}

/**
 * @param {WinContext} ctx
 * @param {import('../analysis.js').Decomposition} dec
 */
function scoreDecomposition(ctx, dec) {
  const T = ctx.rules.tai;
  /** @type {import('../contracts.js').TaiItem[]} */
  const items = [];
  const add = (/** @type {string} */ name, /** @type {number} */ tai) => {
    if (tai) items.push({ name, tai });
  };
  const selfDraw = ctx.winType === 'tsumo';
  const exposed = ctx.melds.filter((m) => !(m.type === 'kong' && m.kong === 'concealed'));
  const concealedHand = exposed.length === 0;
  const blockTiming = ctx.opening === 'heavenly' || ctx.opening === 'earthly';
  const w = ctx.winKind;

  /** @type {Array<{type:'triplet'|'sequence', kind:number, concealed:boolean}>} */
  const sets = [
    ...ctx.melds.map((m) => ({
      type: /** @type {'triplet'|'sequence'} */ (m.type === 'chow' ? 'sequence' : 'triplet'),
      kind: m.kinds[0],
      concealed: m.type === 'kong' && m.kong === 'concealed',
    })),
    ...dec.sets.map((s) => ({ type: s.type, kind: s.kind, concealed: true })),
  ];

  // 用到哪些花色、有沒有字牌
  const suits = new Set();
  let hasHonor = false;
  const note = (/** @type {number} */ k) => {
    if (isHonorKind(k)) hasHonor = true;
    else suits.add(suitOf(k));
  };
  for (const m of ctx.melds) for (const k of m.kinds) note(k);
  for (let k = 0; k < 34; k++) if (ctx.concealed[k]) note(k);

  // 開局大牌
  if (ctx.opening === 'heavenly') add('天胡', T.heavenly);
  else if (ctx.opening === 'earthly') add('地胡', T.earthly);
  else if (ctx.opening === 'human') add('人胡', T.human);

  // 門清、自摸、聽牌、地聽
  const earth = ctx.ready.declared && ctx.ready.earth && ctx.opening !== 'human';
  if (!blockTiming) {
    if (earth) {
      add('地聽', T.earthReady);
      if (selfDraw) add('自摸', T.earthReadySelfDraw);
    } else {
      if (concealedHand && selfDraw) add('門清自摸', T.concealedSelfDraw);
      else {
        if (concealedHand) add('門清', T.concealed);
        if (selfDraw) add('自摸', T.selfDraw);
      }
      if (ctx.ready.declared) add('聽牌', T.ready);
    }
  }

  // 風、三元
  const triplets = sets.filter((s) => s.type === 'triplet').map((s) => s.kind);
  const windTriplets = triplets.filter(isWindKind);
  const dragonTriplets = triplets.filter(isDragonKind);
  if (windTriplets.length === 4) add('大四喜', T.bigWinds);
  else {
    if (windTriplets.length === 3 && isWindKind(dec.pair)) add('小四喜', T.smallWinds);
    // 圈風刻與門風刻合成一項，例如「東風牌 2」（東風圈的東家碰東）
    for (const k of new Set(windTriplets)) {
      const tai = (k === 27 + ctx.roundWind ? T.roundWind : 0) + (k === 27 + ctx.seatWind ? T.seatWind : 0);
      add(`${NAMES[k]}風牌`, tai);
    }
  }
  if (dragonTriplets.length === 3) add('大三元', T.bigDragons);
  else if (dragonTriplets.length === 2 && isDragonKind(dec.pair)) add('小三元', T.smallDragons);
  else for (const k of dragonTriplets) add(DRAGON_ITEM_NAMES[k - 31], T.dragon);

  // 花牌：自己門風的花每張 1 台合成「花牌 N」；集滿一組四季或四君子為花槓（不另計那組的花牌）
  const flowers = new Set(ctx.flowerKinds);
  let flowerSets = 0;
  let seatFlowers = 0;
  for (const start of [34, 38]) {
    if ([0, 1, 2, 3].every((i) => flowers.has(start + i))) flowerSets++;
    else if (flowers.has(start + ctx.seatWind)) seatFlowers++;
  }
  add('花槓', flowerSets * T.flowerSet);
  add('花牌', seatFlowers * T.flower);

  // 一色
  if (suits.size === 0) add('字一色', T.allHonors);
  else if (suits.size === 1) add(hasHonor ? '湊一色' : '清一色', hasHonor ? T.mixedSuit : T.pureSuit);

  // 碰碰胡（字一色不另計）
  if (suits.size > 0 && sets.every((s) => s.type === 'triplet')) add('碰碰胡', T.allTriplets);

  // 暗刻：胡別人打出的牌補成的刻子不算暗刻（若這張也能算在順子或將眼則不扣）
  let concealedTriplets = sets.filter((s) => s.type === 'triplet' && s.concealed).length;
  if (!selfDraw) {
    const inTriplet = dec.sets.some((s) => s.type === 'triplet' && s.kind === w);
    const elsewhere = dec.pair === w || dec.sets.some((s) => s.type === 'sequence' && w >= s.kind && w <= s.kind + 2);
    if (inTriplet && !elsewhere) concealedTriplets--;
  }
  if (concealedTriplets >= 5) add('五暗刻', T.fiveConcealed);
  else if (concealedTriplets === 4) add('四暗刻', T.fourConcealed);
  else if (concealedTriplets === 3) add('三暗刻', T.threeConcealed);

  // 獨聽：中洞、邊張、單吊（只聽一種牌）
  /** @type {[string, number]|null} */
  let waitItem = null;
  if (ctx.waitsBefore.length === 1 && !blockTiming) {
    if (dec.pair === w) waitItem = ['單吊', T.singleWait];
    else {
      for (const s of dec.sets) {
        if (s.type !== 'sequence' || w < s.kind || w > s.kind + 2) continue;
        if (w === s.kind + 1) waitItem = ['中洞', T.middleWait];
        else if ((w === s.kind + 2 && rankOf(s.kind) === 1) || (w === s.kind && rankOf(s.kind) === 7)) waitItem = ['邊張', T.edgeWait];
        if (waitItem) break;
      }
    }
  }

  // 全求人、半求人（不另計單吊）
  if (ctx.melds.length === 5 && exposed.length > 0) {
    add(selfDraw ? '半求人' : '全求人', selfDraw ? T.halfClaimed : T.allClaimed);
    waitItem = null;
  }
  if (waitItem) add(waitItem[0], waitItem[1]);

  // 平胡：無字無花、五組都是順子、胡兩面聽、非自摸、非獨聽
  if (!selfDraw && !blockTiming && ctx.flowerKinds.length === 0 && !hasHonor &&
      sets.every((s) => s.type === 'sequence') && ctx.waitsBefore.length >= 2) {
    const twoSided = dec.sets.some((s) => s.type === 'sequence' &&
      ((w === s.kind && rankOf(s.kind) <= 6) || (w === s.kind + 2 && rankOf(s.kind) >= 2)));
    if (twoSided) add('平胡', T.allSequences);
  }

  // 時機
  if (ctx.winType === 'robKong') add('搶槓', T.robKong);
  if (selfDraw && ctx.kongBloom && !blockTiming) add('槓上開花', T.kongBloom);
  if (selfDraw && ctx.lastTile) add('海底撈月', T.lastTileDraw);
  if (!selfDraw && ctx.lastDiscard && ctx.rules.riverBottom) add('河底撈魚', T.lastTileDiscard);

  return items;
}

/**
 * 花牌胡：八仙過海或七搶一。
 * @param {import('./rules.js').Rules} rules
 * @param {'eightFlowers'|'robFlower'} kind
 * @param {boolean} opening 是否在開局補花階段成立
 */
export function scoreFlowerWin(rules, kind, opening) {
  const T = rules.tai;
  /** @type {import('../contracts.js').TaiItem[]} */
  const items = [kind === 'eightFlowers' ? { name: '八仙過海', tai: T.eightFlowers } : { name: '七搶一', tai: T.robFlower }];
  if (opening && T.openingFlowers) items.push({ name: '配牌花胡', tai: T.openingFlowers });
  return { items, tai: items.reduce((sum, item) => sum + item.tai, 0) };
}

/**
 * 每一筆付款：底 + (牌型台 + 莊家有參與時的莊家台) × 每台。
 * @param {{winner:number, loser:number|null, tai:number, dealer:number, dealerTai:number, base:number, perTai:number}} p
 * @returns {import('../contracts.js').Payment[]}
 */
export function computePayments({ winner, loser, tai, dealer, dealerTai, base, perTai }) {
  const payers = loser === null ? [0, 1, 2, 3].filter((s) => s !== winner) : [loser];
  return payers.map((from) => {
    const involved = winner === dealer || from === dealer;
    const total = tai + (involved ? dealerTai : 0);
    return { from, to: winner, tai: total, amount: base + total * perTai };
  });
}

/** 莊家台 = 莊家 1 台 + 連N拉N 的 2N 台 @param {import('./rules.js').Rules} rules @param {number} streak */
export function dealerTaiFor(rules, streak) {
  return rules.tai.dealer + rules.tai.streakPer * streak;
}
