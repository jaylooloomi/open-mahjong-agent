"""轉接第 1 個專案 TedChu021333/taiwan-mahjong-ai（只用 agent/、game/、training/ 的決策部分）。

打法 style：
  rule            規則式
  ev              期望值
  mc:<n>          蒙地卡羅（每個候選模擬 n 次；省略用它的預設）
  nn:<權重>        單獨的網路（權重是 /weights 裡的 npz，由 convert_tma.py 用 weights_only=True 轉出）
  nnguard:<權重>   網路＋實戰護欄（它實戰用的版本）

規則差異（誰補）：
  - 金牌、換三張：我們沒有，金牌給空的、永不進入換三張。它的網路是在每局有 2 種以上金牌的牌局訓練的。
  - 別家暗槓：我們看不到牌種，用它自己的「內容讀不到的副露」（UNKNOWN_MELD）表示。它自己的模擬器裡看得到。
  - 過水、最後 3 張不能吃碰等它沒有的限制：把它的 legal_actions 結果跟我們的合法動作取交集，它只會看到真的能做的。
  - 已宣告聽牌之後的暗槓／加槓：它不會做（照它的規則手牌鎖住），一律打掉摸到的牌。
"""
import sys
from random import Random

sys.path.insert(0, "/ext")

import perception.state_parser as _sp  # noqa: E402  只為了 UNKNOWN_MELD 常數（opponent_model 會載入它）
from game import rules as R  # noqa: E402

FLOWER = {34: 34, 35: 35, 36: 36, 37: 37, 38: 38, 39: 39, 40: 41, 41: 40}  # 它的順序是 梅蘭竹菊
KIND = {"chow": "chow", "pong": "pung", "kong": "kong"}
A = R.ActionType


def build_state(view):
    me = view["seat"]
    players = []
    for seat, p in enumerate(view["players"]):
        hand = None  # 看不到；它真的去讀就會出錯（計入錯誤），不會用到假資料
        if seat == me:
            hand = [0] * 34
            for k in view["hand"]:
                hand[k] += 1
        melds = [R.Meld(KIND[m["type"]], tuple(m["tiles"]), m["from"]) if m["tiles"] is not None
                 else R.Meld(_sp.UNKNOWN_MELD, (), None) for m in p["melds"]]
        # 它的牌河在牌被吃碰走時會移除那張
        players.append(R.PlayerState(hand=hand, flowers=[FLOWER[f] for f in p["flowers"]], melds=melds,
                                     discards=[d["k"] for d in p["discards"] if not d["claimed"]]))
    # 宣告之後別人打出、他沒胡的牌
    safe = [set() for _ in range(4)]
    declared = [False] * 4
    pending = view["tile"] if view["kind"] == "claim" else None
    for i, d in enumerate(view["order"]):
        last = pending is not None and i == len(view["order"]) - 1  # 正在問的這張，別家還沒表態
        for s in range(4):
            if s != d["seat"] and declared[s] and not last:
                safe[s].add(d["k"])
        if d["ready"]:
            declared[d["seat"]] = True
    turn = view["kind"] == "turn"
    first = turn and me == view["dealer"] and not view["order"] and not players[me].melds
    return R.GameState(
        wall=[0] * view["wall"]["remaining"], reserve=view["wall"]["reserve"], players=players,
        current_player=me if turn else view["from"], phase=R.Phase.DISCARD if turn else R.Phase.RESPONSE,
        last_discard=None if turn else view["tile"], discard_player=None if turn else view["from"],
        response_player=None if turn else me, response_players=[] if turn else [me],
        round_wind=27 + view["roundWind"], seat_winds=tuple(27 + p["wind"] for p in view["players"]),
        dealer=view["dealer"], dealer_streak=view["streak"],
        last_drawn=None if first else view["drawn"],  # 它的莊家開局 17 張沒有「剛摸的牌」
        claimed=view["afterClaim"] is not None, forbidden_discards=tuple(view["forbidden"]),
        robbing_kong=view["kind"] == "robKong", gold_tiles=[], gold_pool=[],
        declared=[p["declared"] for p in view["players"]], early_declared=[p["earth"] for p in view["players"]],
        declared_safe=safe,
    )


def to_ours(action, view):
    k = action.kind
    if k == A.DISCARD:
        return {"t": "discard", "k": action.tile}
    if k == A.DECLARE:
        return {"t": "discard", "k": action.tile, "ready": True}
    if k == A.WIN:
        return {"t": "tsumo" if view["kind"] == "turn" else "ron"}
    if k == A.KONG:
        if view["kind"] != "turn":
            return {"t": "kong"}
        return {"t": "concealedKong" if view["hand"].count(action.tile) == 4 else "addedKong", "k": action.tile}
    if k == A.PUNG:
        return {"t": "pong"}
    if k == A.CHOW:
        return {"t": "chow", "base": min(action.tiles)}
    if k == A.PASS:
        return {"t": "pass"}
    return {"t": str(k)}


def key(a):
    return (a["t"], a.get("k"), bool(a.get("ready")), a.get("base"))


class Bot:
    def __init__(self, policy):
        self.policy = policy
        self.rng = Random(0)
        self.root = None
        self.allowed = None
        original = R.legal_actions

        def legal(state, player=None):
            actions = original(state, player)
            if state is not self.root:
                return actions
            kept = [a for a in actions if key(to_ours(a, self.view)) in self.allowed]
            return kept

        for module in list(sys.modules.values()):  # from game.rules import legal_actions 的各模組都要換
            if getattr(module, "legal_actions", None) is original:
                module.legal_actions = legal

    def new_hand(self, seed):
        self.rng = Random(seed)

    def act(self, view):
        self.view = view
        self.allowed = {key(o) for o in view["options"]}
        self.root = state = build_state(view)
        action = self.policy(state, view["seat"], self.rng)
        return {"t": "none"} if action is None else to_ours(action, view)


def make(style):
    name, _, arg = style.partition(":")
    if name == "rule":
        from agent.rule_agent import choose_rule_action_for_player as policy
    elif name == "ev":
        from agent.ev_agent import RISK_WEIGHT, choose_ev_action_for_player

        def policy(state, player, rng):  # 跟它的 eval/arena.py 一樣：沒宣告的人不當成已經聽牌
            return choose_ev_action_for_player(state, player, rng, risk_weight=RISK_WEIGHT, undeclared_share=0.0)
    elif name == "mc":
        from agent.mc_agent import ROLLOUTS, choose_mc_action_for_player

        def policy(state, player, rng):
            return choose_mc_action_for_player(state, player, rng, rollouts=int(arg or ROLLOUTS), undeclared_share=0.0)
    elif name in ("nn", "nnguard"):
        from agent.nn_agent import NetworkPolicy
        from training.numpy_model import NumpyNet

        policy = NetworkPolicy(NumpyNet.from_file(f"/weights/{arg}.npz"), guard=name == "nnguard")
    else:
        raise ValueError(style)
    return Bot(policy)
