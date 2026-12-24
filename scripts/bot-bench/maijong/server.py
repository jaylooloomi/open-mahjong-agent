"""容器內執行：ShiYu0318/mAIjong 的規則式打法。

    python -I server.py        /ext = 外部專案（唯讀）、/bridge = 本目錄的上一層（唯讀）

  rule  RuleAgent 原始參數（溫度 0）
  lv5   作者用交叉熵搜尋調過的參數（LEVEL5_PARAMS；repo 沒有附神經網路權重時，它的最高級「高手」就是這個）
牌種、風、花的編號跟我們相同（花是梅蘭菊竹；9–17 它叫條、我們叫筒，三種數牌的規則相同，只是名字）。
對手的暗手是 None、別家暗槓的 tiles 是空的：它的可見牌計算本來就跳過別家暗槓。
"""
import sys

sys.path.insert(0, "/bridge")
sys.path.insert(0, "/ext")

from ai.agents import LEVEL5_PARAMS, RuleAgent  # noqa: E402
from bot_bridge import serve, tiles_of  # noqa: E402
from engine.actions import Action, ActionType  # noqa: E402
from engine.game import GameState, Phase  # noqa: E402
from engine.hand import Meld, MeldType  # noqa: E402

CHI = {0: ActionType.CHI_HIGH, 1: ActionType.CHI_MID, 2: ActionType.CHI_LOW}  # 被吃的牌在順子裡的位置
KONG = {"exposed": MeldType.MING_KONG, "added": MeldType.ADD_KONG, "concealed": MeldType.AN_KONG}


def _meld(m):
    kind = MeldType.CHI if m["type"] == "chow" else MeldType.PON if m["type"] == "pong" else KONG[m["kong"]]
    return Meld(kind, tuple(m["tiles"] or ()), m["called"], m["from"])


def _action(o, last):
    kind = o["t"]
    if kind == "discard":
        return Action(ActionType.TING if o["ready"] else ActionType.DISCARD, o["k"])
    if kind == "selfkong":
        return Action(ActionType.KONG, o["k"])
    if kind == "kong":
        return Action(ActionType.KONG, last)
    if kind == "chow":
        return Action(CHI[last - o["base"]])
    return Action({"win": ActionType.HU, "pung": ActionType.PON, "pass": ActionType.PASS}[kind])


def build_state(d):
    players = d["players"]
    events = [{"seq": i, "type": "TING" if e["ready"] else "DISCARD", "player": e["seat"], "tile": e["kind"]}
              for i, e in enumerate(d["order"])]
    phase = {"turn": Phase.DISCARD, "claim": Phase.RESPONSE, "robKong": Phase.ROB_KONG}[d["kind"]]
    return GameState(
        game_id="bench", round_wind=d["roundWind"], dealer=d["dealer"], dealer_streak=d["dealerStreak"],
        turn=d["turnSeat"], phase=phase,
        hands=[tiles_of(p["hand"]) if p["hand"] is not None else None for p in players],
        melds=[[_meld(m) for m in p["melds"]] for p in players],
        flowers=[list(p["flowers"]) for p in players], discards=[list(p["river"]) for p in players],
        scores=[0] * 4, declared_ting=[p["declared"] for p in players],
        pass_lock=[False] * 4, pon_lock=[False] * 4, wall=[None] * d["remaining"], reserve=d["reserve"],
        last_discard=None if d["lastDiscard"] is None else (d["discardPlayer"], d["lastDiscard"]),
        events=events, last_draw=d["lastDrawn"], n_discards=[p["discardCount"] for p in players],
        earth_ting=[p["earth"] for p in players])


def decide(bot, seed, d):
    if bot not in ("rule", "lv5"):
        raise ValueError(f"未知的打法 {bot}")
    options = [(_action(o, d["lastDiscard"]), o) for o in d["options"]]
    agent = RuleAgent(0.0, seed, params=LEVEL5_PARAMS if bot == "lv5" else None)
    chosen = agent.act(build_state(d), d["viewer"], [a for a, _ in options])
    return next(o for a, o in options if a == chosen)


if __name__ == "__main__":
    serve(decide)
