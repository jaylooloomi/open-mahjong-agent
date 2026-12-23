"""轉接第 4 個專案 ryan910808/mahjong-ai（只用決策部分；螢幕、adb、點擊的模組一律用空的替身，不載入）。

打法 style：
  rule       simulator/rule_agent.py 的 RuleAgent，並列時隨機挑
  rule_net   同上，並列時交給 best_v3.pt 挑（它報告裡的「實戰版」）
  net        只有 best_v3.pt 網路
  learner    特徵加權 FeatureAgent + weights_v4.json
  bot        bot.py 真正實戰的 decide_discard／decide_prompt（含學出來的防守模型 danger_model.json），並列時交給 best.pt
  後面加 -mute 表示從不宣告聽牌（只給 rule 之類對照用）

規則差異（誰補）：
  - 它完全不知道「報聽」：不會自己宣告，也看不到別家宣告（輸入沒有這一欄），所以防守吃虧。
    要不要宣告由轉接補：它選的那張打出去能宣告就宣告（跟其他幾個專案、我們的電腦大致相同）。
  - 胡牌：它的引擎有胡就胡，照做。
  - 它剩 20 張（可摸 4 張）以內不叫牌，我們是可摸 3 張以內；用我們的規則，多出來的那一張照問它。
  - 牆的張數用「可摸 + 16」（它固定留 16 張）；別家暗槓牌種不明，不計入（它的模擬器裡看得到）。
"""
import random
import sys
import types

import numpy as np

CHI = ((-2, -1), (-1, 1), (1, 2))


def mlp(path):
    with np.load(path) as f:
        w = {k: f[k] for k in f.files}

    def run(obs, head):
        h = np.asarray(obs, np.float32)
        for i in (0, 2, 4):
            h = np.maximum(w[f"trunk.{i}.weight"] @ h + w[f"trunk.{i}.bias"], 0)
        return w[f"{head}_head.weight"] @ h + w[f"{head}_head.bias"]

    return run


class NetAgent:
    """policy.PolicyAgent(sample=False) 的 numpy 版：合法動作裡分數最高的"""

    def __init__(self, path):
        self.net = mlp(path)

    def discard(self, obs, mask):
        return int(np.where(mask, self.net(obs, "discard"), -1e9).argmax())

    def call(self, obs, mask):
        return int(np.where(mask, self.net(obs, "call"), -1e9).argmax())


def counts34(kinds):
    c = [0] * 34
    for k in kinds:
        c[k] += 1
    return c


def build_obs(view, offered=None, self_kong=False):
    """跟 simulator/engine.py 的 Game.obs(live_obs=True) 相同"""
    me = view["seat"]
    v = np.zeros(347, np.float32)
    v[:34] = np.array(counts34(view["hand"])) / 4
    for r in range(4):
        p = view["players"][(me + r) % 4]
        v[34 + 34 * r: 68 + 34 * r] = np.array(counts34(d["k"] for d in p["discards"] if not d["claimed"])) / 4
        v[170 + 34 * r: 204 + 34 * r] = np.array(counts34(k for m in p["melds"] for k in m["tiles"] or ())) / 4
    v[306] = (view["wall"]["drawable"] + 16) / 144
    if offered is not None:
        v[308 + offered] = 1.0
    v[342] = 1.0 if self_kong else 0.0
    return v


class Base:
    mute = False

    def new_hand(self, seed):
        self.rng.seed(seed)

    def ready(self, k, opts):
        """要不要宣告是這裡補的：能宣告就宣告"""
        return {"t": "discard", "k": k, "ready": not self.mute and any(o["t"] == "discard" and o["k"] == k and o["ready"] for o in opts)}

    def act(self, view):
        opts = view["options"]
        for o in opts:
            if o["t"] in ("tsumo", "ron"):
                return o
        return self.turn(view, opts) if view["kind"] == "turn" else self.claim(view, opts, {o["t"] for o in opts})


class Sim(Base):
    """simulator/ 裡的玩家：agent.discard(obs, mask)、agent.call(obs, mask)"""

    def __init__(self, agent, rng):
        self.agent, self.rng = agent, rng

    def act(self, view):
        if hasattr(self.agent, "bind"):
            self.agent.bind(types.SimpleNamespace(round_wind=view["roundWind"], dealer=view["dealer"]), view["seat"])
        return super().act(view)

    def turn(self, view, opts):
        kongs = sorted((o["k"], o["t"]) for o in opts if o["t"] in ("concealedKong", "addedKong"))
        if kongs:  # 它的引擎只問第一個能槓的，不槓就打牌
            k, t = kongs[0]
            if self.agent.call(build_obs(view, k, True), np.array([1, 0, 0, 0, 0, 1], bool)) == 5:
                return {"t": t, "k": k}
        mask = np.zeros(34, bool)
        for o in opts:
            if o["t"] == "discard":
                mask[o["k"]] = True
        return self.ready(int(self.agent.discard(build_obs(view), mask)), opts)

    def claim(self, view, opts, kinds):
        obs = build_obs(view, view["tile"])
        if "pong" in kinds:  # 它的引擎先問碰／槓，不要再問吃
            a = self.agent.call(obs, np.array([1, 1, 0, 0, 0, "kong" in kinds], bool))
            if a in (1, 5):
                return {"t": "pong" if a == 1 else "kong"}
        bases = {o["base"] for o in opts if o["t"] == "chow"}
        if bases:
            base = [view["tile"] + min(0, *p) for p in CHI]
            a = self.agent.call(obs, np.array([1, 0, *(b in bases for b in base), 0], bool))
            if a >= 2:
                return {"t": "chow", "base": base[a - 2]}
        return {"t": "pass"}


class Live(Base):
    """bot.py 實戰版：用它的 decide_discard／decide_prompt，只把「讀畫面」換成我們給的公開資訊"""

    def __init__(self):
        self.rng = random.Random(0)
        for name in ("PIL", "PIL.Image", "auto_learn", "counter", "melds_opp", "ponds", "settle", "vision", "adbtool"):
            sys.modules[name] = types.ModuleType(name)
        sys.modules["PIL"].Image = sys.modules["PIL.Image"]
        suits = [f"{i}{s}" for s in "萬筒條" for i in range(1, 10)]
        sys.modules["recognizer"] = types.ModuleType("recognizer")
        sys.modules["recognizer"].NAMES = self.names = suits + list("東南西北中發白")
        sys.path.insert(0, "/ext")
        import bot

        self.B = bot
        bot.MODEL_PATH = "/ext/danger_model.json"
        if bot.ml_model() is None:
            raise RuntimeError("danger_model.json 載入失敗")
        self.net = NetAgent("/weights/ryan_best.npz")

    def table(self, view, hand=None, extra=()):
        N = self.names
        me = view["seat"]
        name = lambda m: ["?"] * 4 if m["tiles"] is None else [N[k] for k in m["tiles"]]  # noqa: E731
        seats = [view["players"][(me + r) % 4] for r in range(4)]
        # 它的牌河記錄「只增不減」：被吃碰走的牌也在（remaining_tiles 會自己扣掉重複的）
        ponds = [counts34(d["k"] for d in p["discards"]) for p in seats]
        opp = {r: [n for m in seats[r]["melds"] for n in name(m)] for r in (1, 2, 3)}
        kinds = view["hand"] if hand is None else [k for k in range(34) for _ in range(hand[k])]
        return {
            "concealed": [(N[k], i, 0) for i, k in enumerate(kinds)], "uncertain": 0, "unknown": [],
            "melds": [name(m) for m in seats[0]["melds"]] + [[N[k] for k in g] for g in extra],
            "greyed": [(N[k], i) for i, k in enumerate(kinds) if k in view["forbidden"]] if hand is None else [],
        }, ponds, opp, view["wall"]["drawable"] + 16

    def turn(self, view, opts):
        hand, ponds, opp, wall = self.table(view)
        kongs = {o["k"]: o["t"] for o in opts if o["t"] in ("concealedKong", "addedKong")}
        if kongs:
            counts, m, melds = self.B.hand_info(hand)
            k, _ = self.B.own_turn_kong(counts, m, melds)
            if k in kongs:
                return {"t": kongs[k], "k": k}
        name, _, _ = self.B.decide_discard(self.net, hand, ponds, opp, wall)
        return self.ready(self.names.index(name), opts)

    def claim(self, view, opts, kinds):
        hand, ponds, opp, wall = self.table(view)
        buttons = {b for b, t in (("pon", "pong"), ("kong", "kong"), ("chi", "chow")) if t in kinds}
        t, seat = view["tile"], (view["from"] - view["seat"]) % 4
        choice, _ = self.B.decide_prompt(hand, buttons, t, seat, wall)
        if choice != "chi":
            return {"t": {"pon": "pong"}.get(choice, choice)}
        los = sorted(o["base"] for o in opts if o["t"] == "chow")
        if len(los) == 1:
            return {"t": "chow", "base": los[0]}
        counts, m, melds = self.B.hand_info(hand)
        rem = self.B.remaining_tiles(counts, melds, ponds, opp)
        first = types.SimpleNamespace(discard=lambda _o, mask: int(np.where(mask)[0][0]))

        def plan(after, lo):  # 照 bot.py run() 裡的 _plan：吃完實際會打哪張、多危險
            h, *_ = self.table(view, after, [(lo, lo + 1, lo + 2)])
            n, _, _ = self.B.decide_discard(first, h, ponds, opp, wall)
            k = self.names.index(n)
            return k, self.B.danger(k, rem, ponds, None, {1: 1.0, 2: 1.0, 3: 1.0})

        lo, _ = self.B.C.choose(counts, m, t, rem, los, plan_fn=plan)
        return {"t": "chow", "base": lo}


def make(style):
    name, _, flag = style.partition("-")
    if name == "bot":
        bot = Live()
    else:
        rng = random.Random(0)
        sys.path.insert(0, "/ext/simulator")
        if name in ("net", "rule_net"):
            net = NetAgent("/weights/ryan_v3.npz")
        if name == "net":
            agent = net
        elif name == "learner":
            from learner import FeatureAgent, load_weights

            agent = FeatureAgent(*load_weights("/ext/simulator/weights_v4.json"), rng=rng, greedy=True)
        elif name in ("rule", "rule_net"):
            from rule_agent import RuleAgent

            agent = RuleAgent(rng=rng, net_tiebreak=net.discard if name == "rule_net" else None)
        else:
            raise ValueError(style)
        bot = Sim(agent, rng)
    bot.mute = flag == "mute"
    return bot
