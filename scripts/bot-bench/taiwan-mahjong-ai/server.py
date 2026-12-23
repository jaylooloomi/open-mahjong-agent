"""容器內執行：TedChu021333/taiwan-mahjong-ai 的打法。

    python -I server.py        /ext = 外部專案（唯讀）、/bridge = 本目錄的上一層（唯讀）

打法代號（設定照作者的 eval/arena.py）：
  rule      規則式
  ev        期望值（對手聽牌一律宣告：undeclared_share=0，與作者的模擬器評測相同）
  nn        guard_plain 網路單獨
  nnguard   guard_plain 網路＋實戰護欄（作者實戰用的版本；護欄的抽成假設由 15% 改成 0，跟我們的計分一致）
對手的暗手是 None：它若去讀就會丟錯、計為錯誤。
"""
import sys
import types
from random import Random

sys.path.insert(0, "/bridge")
sys.path.insert(0, "/ext")

# opponent_model 只向畫面辨識模組要一個常數；不載入辨識程式，直接給那個常數
_stub = types.ModuleType("perception.state_parser")
_stub.UNKNOWN_MELD = "unknown"
_package = types.ModuleType("perception")
_package.state_parser = _stub
sys.modules["perception"] = _package
sys.modules["perception.state_parser"] = _stub

import agent.ev_agent as ev_agent  # noqa: E402
import agent.rule_agent as rule_agent  # noqa: E402
import game.rules as rules  # noqa: E402
from bot_bridge import serve  # noqa: E402
from game.rules import ActionType, GameState, Meld, Phase, PlayerState  # noqa: E402

_allowed = None
_base_legal_actions = rules.legal_actions


def _key(action, phase):
    kind = action.kind
    if kind in (ActionType.DISCARD, ActionType.DECLARE):
        return ("discard", action.tile, kind == ActionType.DECLARE)
    if kind == ActionType.KONG:
        return ("selfkong", action.tile) if phase == Phase.DISCARD else ("kong",)
    if kind == ActionType.CHOW:
        return ("chow", min(action.tiles))
    return ({ActionType.WIN: "win", ActionType.PUNG: "pung", ActionType.PASS: "pass"}[kind],)


def _option_key(o):
    if o["t"] == "discard":
        return ("discard", o["k"], o["ready"])
    if o["t"] == "selfkong":
        return ("selfkong", o["k"])
    if o["t"] == "chow":
        return ("chow", o["base"])
    return (o["t"],)


def _legal_actions(state, player=None):
    """它的合法動作，再去掉我們的規則這一刻不給的（過水不碰、剩三張不能吃碰…），
    等於遊戲畫面上沒亮的按鈕。打法本身不改。"""
    return [a for a in _base_legal_actions(state, player) if _key(a, state.phase) in _allowed]


rule_agent.legal_actions = _legal_actions
ev_agent.legal_actions = _legal_actions

_policies = {}


def _network(guard):
    import agent.nn_agent as nn_agent
    from training.numpy_model import NumpyNet

    nn_agent.legal_actions = _legal_actions
    if guard:
        import agent.safety as safety

        if safety.RAKE != 0.15:  # 上游改名或改值時要重新確認，不能默默失效
            raise ValueError("護欄的抽成常數跟預期不同")
        safety.RAKE = 0.0
    return nn_agent.NetworkPolicy(NumpyNet.from_file("/weights/guard_plain.npz"), guard=guard)


def _policy(bot):
    if bot == "rule":
        return rule_agent.choose_rule_action_for_player
    if bot == "ev":
        return lambda s, p, r: ev_agent.choose_ev_action_for_player(s, p, r, undeclared_share=0.0)
    if bot in ("nn", "nnguard"):
        return _network(bot == "nnguard")
    raise ValueError(f"未知的打法 {bot}")


def build_state(d):
    players = [PlayerState(hand=p["hand"], flowers=list(p["flowers"]),
                           melds=[Meld(m["kind"], tuple(m["tiles"]), m["from"]) for m in p["melds"]],
                           discards=list(p["discards"])) for p in d["players"]]
    return GameState(
        wall=[None] * d["wallCount"], players=players, current_player=d["currentPlayer"],
        phase=Phase(d["phase"]), last_discard=d["lastDiscard"], discard_player=d["discardPlayer"],
        response_players=[d["viewer"]] if d["phase"] == "response" else [],
        round_wind=d["roundWind"], seat_winds=tuple(d["seatWinds"]), dealer=d["dealer"],
        dealer_streak=d["dealerStreak"], reserve=d["reserve"], last_drawn=d["lastDrawn"],
        claimed=d["claimed"], forbidden_discards=tuple(d["forbidden"]), robbing_kong=d["robbingKong"],
        declared=[p["declared"] for p in d["players"]],
        early_declared=[p["early"] for p in d["players"]],
        declared_safe=[set(p["safe"]) for p in d["players"]])


def decide(bot, seed, d):
    global _allowed
    _allowed = {_option_key(o) for o in d["options"]}
    if bot not in _policies:
        _policies[bot] = _policy(bot)
    state = build_state(d)
    action = _policies[bot](state, d["viewer"], Random(seed))
    if action is None:
        raise ValueError("沒有回傳動作")
    key = _key(action, state.phase)
    out = {"t": key[0]}
    if key[0] == "discard":
        out.update(k=key[1], ready=key[2])
    elif key[0] == "selfkong":
        out["k"] = key[1]
    elif key[0] == "chow":
        out["base"] = key[1]
    return out


if __name__ == "__main__":
    serve(decide)
