"""轉接第 2 個專案 ShiYu0318/mAIjong（只用 engine/ 與 ai/agents 裡不需要權重的打法）。

打法 style 就是它自己 ai.simulate.make_agent 的代號：
  rule、lv5（CEM 調參後的規則式，它遊戲裡的 Lv5）、rulex:…（它天梯用的舊 Lv5）、eff:<n>、
  search:<n>,lv5、bis:world=uniform,…（world=oracle 會看別家真牌，是作弊的對照組，這裡拒絕）
它沒有附任何神經網路權重，所以 neural／vote／belief 都測不了。

牌種：它是 萬、條、筒，我們是 萬、筒、條，要對調；字牌與花牌相同。
規則差異（誰補）：台數、底台、過水、最後 3 張不能吃碰、留牌都跟我們相同，沒有要補的決定；
  已宣告後的加槓它是自動的，這裡由它回合時的合法動作決定（交給它選）。
看不到的牌：規則式只看公開資訊，別家手牌給 None（去讀就出錯）。search／bis 要「重新洗過看不到的牌」，
  所以把看不到的牌依固定順序分給別家與牌牆當佔位（它會先全部收回重洗），數量才對得上。
"""
import random
import sys

sys.path.insert(0, "/ext")

from engine import game as G  # noqa: E402
from engine.actions import Action, ActionType as T  # noqa: E402
from engine.hand import Meld, MeldType as M  # noqa: E402


def swap(k):
    return k if k >= 27 or k < 9 else k + 9 if k < 18 else k - 9


def meld_of(m):
    if m["type"] == "chow":
        kind = M.CHI
    elif m["type"] == "pong":
        kind = M.PON
    else:
        kind = {"exposed": M.MING_KONG, "added": M.ADD_KONG, "concealed": M.AN_KONG}[m["kong"]]
    # 別家暗槓牌種不明：給 None，它的程式遇到別家暗槓一律跳過
    tiles = (None,) * 4 if m["tiles"] is None else tuple(sorted(swap(k) for k in m["tiles"]))
    return Meld(kind, tiles, None if m["claimed"] is None else swap(m["claimed"]), m["from"])


def to_action(o, view):
    t = o["t"]
    if t == "discard":
        return Action(T.TING if o["ready"] else T.DISCARD, swap(o["k"]))
    if t in ("tsumo", "ron"):
        return Action(T.HU)
    if t in ("concealedKong", "addedKong"):
        return Action(T.KONG, swap(o["k"]))
    if t == "kong":
        return Action(T.KONG, swap(view["tile"]))
    if t == "pong":
        return Action(T.PON)
    if t == "pass":
        return Action(T.PASS)
    if t == "chow":  # CHI_LOW：打出的牌是順子最大的那張
        return Action((T.CHI_HIGH, T.CHI_MID, T.CHI_LOW)[view["tile"] - o["base"]])
    raise ValueError(t)


def build_state(view, fill, seed):
    me = view["seat"]
    players = view["players"]
    turn = view["kind"] == "turn"
    melds = [[meld_of(m) for m in p["melds"]] for p in players]
    hands = [None] * 4
    hands[me] = sorted(swap(k) for k in view["hand"])
    wall = [None] * view["wall"]["remaining"]
    if fill:
        seen = [0] * 42
        for k in hands[me]:
            seen[k] += 1
        for p, ms in zip(players, melds):
            for f in p["flowers"]:
                seen[f] += 1
            for d in p["discards"]:
                seen[swap(d["k"])] += not d["claimed"]
            for m in ms:
                for k in m.tiles:
                    if k is not None:
                        seen[k] += 1
        rest = [k for k in range(34) for _ in range(4 - seen[k])]
        random.Random(seed).shuffle(rest)
        for s in range(4):
            if s != me:
                n = players[s]["concealed"]
                hands[s], rest = sorted(rest[:n]), rest[n:]
        wall = rest + [f for f in range(34, 42) if not seen[f]]
        hidden = sum(1 for ms in melds for m in ms if m.tiles[0] is None)
        if hidden == 0 and len(wall) != view["wall"]["remaining"]:
            raise ValueError(f"看不到的牌數量不符：{len(wall)}／{view['wall']['remaining']}")
    events = [{"seq": i, "type": "TING" if d["ready"] else "DISCARD", "player": d["seat"], "tile": swap(d["k"])}
              for i, d in enumerate(view["order"])]
    counts = [len(p["discards"]) for p in players]
    after = view["afterClaim"]
    last = players[me]["melds"][-1] if after else None
    if after == "pong":
        call = (T.PON.value, swap(last["claimed"]))
    elif after == "chow":
        pos = last["claimed"] - min(last["tiles"])
        call = ((T.CHI_HIGH, T.CHI_MID, T.CHI_LOW)[pos].value, swap(last["claimed"]))
    else:
        call = None
    s = G.GameState(
        game_id="bench", round_wind=view["roundWind"], dealer=view["dealer"], dealer_streak=view["streak"],
        turn=me if turn else view["from"],
        phase=G.Phase.DISCARD if turn else G.Phase.ROB_KONG if view["kind"] == "robKong" else G.Phase.RESPONSE,
        hands=hands, melds=melds, flowers=[list(p["flowers"]) for p in players],
        discards=[[swap(d["k"]) for d in p["discards"] if not d["claimed"]] for p in players],
        scores=[0] * 4, declared_ting=[p["declared"] for p in players], pass_lock=[False] * 4, pon_lock=[False] * 4,
        wall=wall, reserve=view["wall"]["reserve"], events=events,
        last_discard=(view["order"][-1]["seat"], swap(view["order"][-1]["k"])) if view["order"] else None,
        last_draw=None if view["drawn"] is None else swap(view["drawn"]), draw_source=G.Source.WALL,
        after_call=call, n_draws=[n + 1 for n in counts], n_discards=counts,
        any_call=any(m["claimed"] is not None for p in players for m in p["melds"]),
        earth_ting=[p["earth"] for p in players],
    )
    if view["kind"] == "robKong":
        s.last_discard = (view["from"], swap(view["tile"]))
        s.rob_kong = s.last_discard
    return s


class Bot:
    def __init__(self, style):
        from ai.simulate import make_agent

        if "oracle" in style or style.startswith("bis") and "world=uniform" not in style:
            raise ValueError("bis 只准用 world=uniform（其他會看別家的牌或需要權重）")
        self.make = lambda seed: make_agent(style, seed)
        self.fill = style.startswith(("search", "bis"))
        self.new_hand(0)

    def new_hand(self, seed):
        self.seed = seed
        self.agent = self.make(seed)

    def act(self, view):
        legal = {to_action(o, view): o for o in view["options"]}
        state = build_state(view, self.fill, self.seed)
        return legal.get(self.agent.act(state, view["seat"], list(legal)), {"t": "none"})


def make(style):
    return Bot(style)
