// @ts-check
/** G8：換局時清掉上一局的記憶（新局沿用上一局剩的手牌去判斷吃碰，9 條、6 條都沒吃）。 */
import { DEFAULT_RULES } from '../../core/taiwan/rules.js';
import { TILE_COUNT } from '../../core/tiles.js';

export const id = 'G8', title = '換局清掉上一局的記憶', stage = 'memory';

/** 牌河少了這麼多張才算：剛開局牌河只有一兩張，被碰走一張就少一半 */
const FEW = 4;
/** 一局最多能摸幾張（發給四家、留牌之後剩的），摸一張打一張：剩餘張數加上牌河只會越來越少。多留 4 張給被吃碰走、還沒更新的牌河 */
const MOST = TILE_COUNT - 4 * 16 - DEFAULT_RULES.reserveTiles + 4;

/**
 * 這次讀到的剩餘張數比原本多：比上次讀到的多，或之前都沒讀到、加上記得的牌河超過一局能摸的張數。
 * @param {{wall:number, last:number|null, discards:number}} o last：上次讀到的；discards：記得的牌河總張數
 */
export const wallGrew = ({ wall, last, discards }) => (last != null ? wall > last + 2 : discards > 0 && wall + discards > MOST);

/**
 * 是不是新的一局：剩餘張數連續兩次變多，或四家牌河加起來少了一半以上。
 * 剩餘張數讀得到而且沒變多，就不是換局（牌河只是被浮層蓋住）。
 * @param {{wallUp:number, before:number, now:number|null, sameHand?:boolean}} o wallUp：剩餘張數連續幾次比原本多；before／now：牌河總張數
 */
export const isNewHand = ({ wallUp, before, now, sameHand = false }) => wallUp >= 2 || (!sameHand && now != null && now * 2 < before && before - now >= FEW);
