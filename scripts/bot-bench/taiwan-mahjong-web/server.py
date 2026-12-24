"""容器內執行：0HOVOH0/taiwan-mahjong-web（青竹十六張）repo 內附的 Python 後端 qingzhu-py.zip。

    python -I server.py        /ext = 解壓後的 qingzhu-py（唯讀）、/bridge = 本目錄的上一層（唯讀）

  bc       V4.2 行為複製模型（網站「教練」的推薦；numpy 權重，雜湊由它自己的 load_numpy_model 核對）
  teacher  規則教師 TeacherAgent（網站上三個電腦對手用的打法）
我們補的部分：實體牌編號（它要每張牌的 id，我們只送牌種，依序配號）。其他都照它的 player_view 格式。
"""
import sys

sys.path.insert(0, "/bridge")
sys.path.insert(0, "/ext")

import qz_web  # noqa: E402  先裝好它自己的 torch／gymnasium 替身
from bot_bridge import serve  # noqa: E402
from engine_v4.actions import Action, ActionKind  # noqa: E402
from game_ui.core import Advisor, action_key  # noqa: E402
from learning_v4.strategy import TeacherAgent  # noqa: E402
from learning_v42.features import canonical_actions  # noqa: E402

status = qz_web.boot()
if not status["model_loaded"]:
    raise SystemExit(f"模型載入失敗：{status['error']}")

WINDS = ("east", "south", "west", "north")
FLOWER = {40: 41, 41: 40}  # 它的順序是梅蘭竹菊
KONG = {"exposed": "exposed_kong", "added": "added_kong", "concealed": "concealed_kong"}


class _Ids:
    """牌種 → 還沒用過的實體牌 id"""

    def __init__(self):
        self.used = [0] * 34

    def take(self, kind):
        if self.used[kind] >= 4:
            raise ValueError(f"牌種 {kind} 超過四張")
        self.used[kind] += 1
        return kind * 4 + self.used[kind] - 1


def build(d):
    viewer, ids = d["viewer"], _Ids()
    players, reaction = [], None
    for seat, p in enumerate(d["players"]):
        melds = []
        for m in p["melds"]:
            kind = "chi" if m["type"] == "chow" else "pong" if m["type"] == "pong" else KONG[m["kong"]]
            tiles = None if m["tiles"] is None else [ids.take(k) for k in m["tiles"]]
            melds.append({"kind": kind, "tile_count": 4 if m["type"] == "kong" else 3, "tile_ids": tiles,
                          "source_player": m["from"]})
        river = [ids.take(k) for k in p["river"]]
        hand = None if p["hand"] is None else [ids.take(k) for k in range(34) for _ in range(p["hand"][k])]
        # 暗手張數是公開資訊；輪到他（或加槓等人搶）時多一張
        count = len(hand) if hand is not None else 16 - 3 * len(melds) + (d["kind"] == "robKong" and seat == d["turnSeat"])
        players.append({"seat": seat, "seat_wind": WINDS[p["wind"]], "hand": hand, "hand_count": count,
                        "melds": melds, "flowers": [136 + FLOWER.get(k, k) - 34 for k in p["flowers"]], "river": river})
    if d["kind"] != "turn":
        source, kind = d["discardPlayer"], d["lastDiscard"]
        if d["kind"] == "claim":
            tile = players[source]["river"][-1]
        else:
            kong = [t for m in players[source]["melds"] if m["kind"] == "added_kong" for t in m["tile_ids"] if t // 4 == kind]
            tile = kong[-1] if kong else ids.take(kind)
        if tile // 4 != kind:
            raise ValueError("被問的牌跟牌河最後一張不同")
        reaction = {"kind": "discard" if d["kind"] == "claim" else "added_kong", "source": source, "tile_id": tile}
    view = {
        "viewer": viewer, "dealer": d["dealer"], "current_player": d["turnSeat"], "round_wind": WINDS[d["roundWind"]],
        "dealer_streak": d["dealerStreak"], "phase": "discard" if reaction is None else "reaction",
        "remaining_tiles": d["remaining"], "live_tiles": d["drawable"], "players": players,
        "declared_ready": [p["declared"] for p in d["players"]], "reaction": reaction,
        "last_discard": None if reaction is None else {"player": reaction["source"], "tile_id": reaction["tile_id"]},
        "public_history": [{"kind": "discard", "player": e["seat"], "tile_count": 1, "types": [e["kind"]]} for e in d["order"]],
    }
    own = players[viewer]
    by_kind = {}
    for t in own["hand"]:
        by_kind.setdefault(t // 4, []).append(t)
    actions = []
    for o in d["options"]:
        kind = o["t"]
        if kind == "discard":
            a = Action(ActionKind.DECLARE_READY if o["ready"] else ActionKind.DISCARD, (by_kind[o["k"]][0],))
        elif kind == "selfkong":
            index = next((i for i, m in enumerate(own["melds"]) if m["kind"] == "pong" and m["tile_ids"][0] // 4 == o["k"]), None)
            a = Action(ActionKind.CONCEALED_KONG, tuple(by_kind[o["k"]])) if index is None \
                else Action(ActionKind.ADDED_KONG, (by_kind[o["k"]][0],), index)
        elif kind == "chow":
            a = Action(ActionKind.CHI, tuple(by_kind[k][0] for k in range(o["base"], o["base"] + 3) if k != d["lastDiscard"]))
        elif kind in ("pung", "kong"):
            n = 2 if kind == "pung" else 3
            a = Action(ActionKind.PONG if n == 2 else ActionKind.EXPOSED_KONG, tuple(by_kind[d["lastDiscard"]][:n]))
        else:
            a = Action(ActionKind.WIN if kind == "win" else ActionKind.PASS)
        actions.append((a, o))
    return view, actions


def decide(bot, _seed, d):
    view, actions = build(d)
    legal = tuple(a for a, _ in actions)
    if bot == "teacher":
        chosen = TeacherAgent().act(view, legal)
    elif bot == "bc":
        rows, _ = Advisor.analyze(qz_web.ADVISOR, view, canonical_actions(legal))
        chosen = next(r["action"] for r in rows if r["recommended"])
    else:
        raise ValueError(f"未知的打法 {bot}")
    key = action_key(chosen)
    return next(o for a, o in actions if action_key(a) == key)


if __name__ == "__main__":
    serve(decide)
