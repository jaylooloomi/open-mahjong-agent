"""轉接第 5 個專案 0HOVOH0/taiwan-mahjong-web（qingzhu-py.zip 解開後的 Python 引擎）。

打法 style：
  bc        它網頁給玩家建議的 V4.2 行為複製模型（numpy 版權重，它自己的 qz_web.load_numpy_model 載入並驗 sha256）
  teacher   規則教師 TeacherAgent（它網頁上三家電腦對手用的）
  balanced  舊版：牌效加公開風險，不吃碰
  heuristic 舊版：純牌效，不吃碰

牌種相同（萬筒條字）；花牌它是 梅蘭竹菊，40、41 要對調。實體牌編號也是 牌種×4+第幾張。
規則差異（誰補）：台數表與行牌限制幾乎跟我們一樣（沒有天胡、地聽、過水胡）。
  - 報聽：照它訓練與網頁的固定規則，能宣告的那張一律宣告（common_ready_policy），是它自己的規則，不是我們補的。
  - 胡牌：它的環境有胡就胡（自動），這裡照做。
"""
import sys

sys.path.insert(0, "/ext")

import qz_web  # noqa: E402  會先裝 torch／gymnasium 的替身，再載入它的分析程式（不會開局）
from engine_v4.actions import Action, ActionKind as K  # noqa: E402
from engine_v4.state import Wind  # noqa: E402

FLOWER = {40: 41, 41: 40}
WINDS = list(Wind)
KONG = {"exposed": "exposed_kong", "added": "added_kong", "concealed": "concealed_kong"}


class Ids:
    """每種牌依序發實體編號，同一張牌不重複"""

    def __init__(self):
        self.used = [0] * 34

    def take(self, k):
        if k >= 34:
            return 102 + FLOWER.get(k, k)
        n = self.used[k]
        if n >= 4:
            raise ValueError(f"牌種 {k} 超過四張")
        self.used[k] = n + 1
        return k * 4 + n


def build_view(view):
    me = view["seat"]
    ids = Ids()
    # 先發自己的手牌，同種牌用最小的編號
    hand = [ids.take(k) for k in view["hand"]]
    rivers, players = [], []
    for p in view["players"]:
        rivers.append([ids.take(d["k"]) for d in p["discards"] if not d["claimed"]])
    for s, p in enumerate(view["players"]):
        melds = []
        for m in p["melds"]:
            kind = {"chow": "chi", "pong": "pong"}.get(m["type"]) or KONG[m["kong"]]
            tiles = None if m["tiles"] is None else [ids.take(k) for k in m["tiles"]]
            melds.append({"kind": kind, "tile_count": 4 if m["type"] == "kong" else 3, "tile_ids": tiles, "source_player": m["from"]})
        players.append({
            "seat": s, "seat_wind": WINDS[p["wind"]].value, "hand": hand if s == me else None, "hand_count": p["concealed"],
            "melds": melds, "flowers": [ids.take(f) for f in p["flowers"]], "river": rivers[s],
        })
    turn = view["kind"] == "turn"
    reaction = None
    if view["kind"] == "claim":
        reaction = {"kind": "discard", "source": view["from"], "tile_id": rivers[view["from"]][-1]}
    last = view["order"][-1] if view["order"] else None
    return {
        "viewer": me, "dealer": view["dealer"], "dealer_streak": view["streak"], "round_wind": WINDS[view["roundWind"]].value,
        "current_player": me if turn else view["from"], "phase": "discard" if turn else "reaction",
        "remaining_tiles": view["wall"]["remaining"], "live_tiles": view["wall"]["drawable"], "players": players,
        "declared_ready": [p["declared"] for p in view["players"]], "reaction": reaction,
        "last_discard": {"tile_id": rivers[last["seat"]][-1], "player": last["seat"]} if last and last["by"] is None else None,
        # 它的公開歷史：每一次打牌（被吃碰走的也在）
        "public_history": [{"kind": "discard", "player": d["seat"], "tile_count": 1, "types": [d["k"]]} for d in view["order"]],
    }


def to_action(o, view, hand):
    t = o["t"]

    def pick(*kinds):
        left = list(hand)
        out = []
        for k in kinds:
            tile = next(i for i in left if i // 4 == k)
            left.remove(tile)
            out.append(tile)
        return tuple(sorted(out))

    if t == "discard":
        return Action(K.DECLARE_READY if o["ready"] else K.DISCARD, pick(o["k"]))
    if t == "pass":
        return Action(K.PASS)
    if t == "pong":
        return Action(K.PONG, pick(view["tile"], view["tile"]))
    if t == "kong":
        return Action(K.EXPOSED_KONG, pick(*[view["tile"]] * 3))
    if t == "chow":
        return Action(K.CHI, pick(*[k for k in range(o["base"], o["base"] + 3) if k != view["tile"]]))
    if t == "concealedKong":
        return Action(K.CONCEALED_KONG, pick(*[o["k"]] * 4))
    if t == "addedKong":
        melds = view["players"][view["seat"]]["melds"]
        index = next(i for i, m in enumerate(melds) if m["type"] == "pong" and m["tiles"][0] == o["k"])
        return Action(K.ADDED_KONG, pick(o["k"]), index)
    raise ValueError(t)


class Bot:
    def __init__(self, style):
        self.style = style
        if style == "bc":
            status = qz_web.boot()
            if not status["model_loaded"]:
                raise RuntimeError(status["error"])
            self.advisor = qz_web.ADVISOR
        elif style == "teacher":
            from learning_v4.strategy import TeacherAgent

            self.agent = TeacherAgent()
        elif style in ("balanced", "heuristic"):
            # 舊版打法只認 engine 的 Action；換成同一套類別
            from agents.heuristic_agent import HeuristicAgent
            from strategies.balanced import BalancedAgent

            self.agent = (BalancedAgent if style == "balanced" else HeuristicAgent)()
        else:
            raise ValueError(style)

    def new_hand(self, seed):
        pass

    def act(self, view):
        win = next((o for o in view["options"] if o["t"] in ("tsumo", "ron")), None)
        if win:
            return win
        public = build_view(view)
        legal = {to_action(o, view, public["players"][view["seat"]]["hand"]): o for o in view["options"]}
        if self.style == "bc":
            rows, _ = self.advisor.analyze(public, tuple(legal))
            return legal[next(r["action"] for r in rows if r["recommended"])]
        if self.style == "teacher":
            return legal[self.agent.act(public, tuple(legal))]
        import engine.actions as old

        mapped = {old.Action(old.ActionKind(a.kind.value), a.tile_ids, a.meld_index): o for a, o in legal.items()
                  if a.kind.value in {k.value for k in old.ActionKind}}
        return mapped[self.agent.act(public, tuple(mapped))]


def make(style):
    return Bot(style)
