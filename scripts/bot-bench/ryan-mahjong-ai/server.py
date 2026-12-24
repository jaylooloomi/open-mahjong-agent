"""容器內執行：ryan910808/mahjong-ai 模擬器裡的打法（simulator/，不含 bot.py 那些操作手機的程式）。

    python -I server.py        /ext = 外部專案（唯讀）、/bridge = 本目錄的上一層、/weights = 轉成 npz 的權重

  rule        RuleAgent（report.py 的「只有規則」）
  rulenet     RuleAgent，並列時交給 best_v3 模型挑（report.py 的「規則＋模型（實戰版）」）
  learn       FeatureAgent＋weights_v4.json（「自我學習版」）
  rule-quiet  同 rule，但永遠不宣告聽牌
它的模擬器沒有「宣告聽牌」這個動作，胡牌也由引擎自動判定，所以這兩個決定由我們補：
  能胡一定胡；要打的那張如果可以宣告聽牌就宣告（rule-quiet 除外）。
它的觀測假設看得到別家暗槓的牌，我們的規則看不到，所以別家暗槓不列入（不能塞假牌）。
"""
import random
import sys

sys.path.insert(0, "/bridge")
sys.path.insert(0, "/ext/simulator")

import numpy as np  # noqa: E402
from bot_bridge import serve  # noqa: E402
from learner import FeatureAgent, load_weights  # noqa: E402
from rule_agent import CHI_PATTERNS, RuleAgent  # noqa: E402

OBS_DIM = 347
_cache = {}


def _tiebreak(obs, mask):
    """policy.Net 的打牌輸出：三層 512 的 ReLU ＋ discard_head"""
    if "net" not in _cache:
        with np.load("/weights/best_v3.npz") as f:
            _cache["net"] = {k: f[k] for k in f.files}
    w = _cache["net"]
    h = np.asarray(obs, np.float32)
    for i in (0, 2, 4):
        h = np.maximum(w[f"trunk.{i}.weight"] @ h + w[f"trunk.{i}.bias"], 0)
    logits = w["discard_head.weight"] @ h + w["discard_head.bias"]
    return int(np.argmax(np.where(mask, logits, -1e9)))


def _agent(bot, seed):
    rng = random.Random(seed)
    if bot in ("rule", "rule-quiet"):
        return RuleAgent(rng=rng)
    if bot == "rulenet":
        return RuleAgent(rng=rng, net_tiebreak=_tiebreak)
    if bot == "learn":
        if "learn" not in _cache:
            _cache["learn"] = load_weights("/ext/simulator/weights_v4.json")
        wd, wc = _cache["learn"]
        return FeatureAgent(wd, wc, rng=rng, greedy=True)
    raise ValueError(f"未知的打法 {bot}")


def build_obs(d, offered=None, self_kong=False):
    """照 simulator/engine.py 的 Game.obs；live_obs（莊家、花牌不填）跟實戰相同"""
    v = np.zeros(OBS_DIM, np.float32)
    v[:34] = np.asarray(d["players"][d["viewer"]]["hand"]) / 4
    for r in range(4):  # 0 自己、1 下家、2 對家、3 上家
        p = d["players"][(d["viewer"] + r) % 4]
        for k in p["river"]:
            v[34 + 34 * r + k] += 0.25
        for m in p["melds"]:
            for k in m["tiles"] or ():
                v[170 + 34 * r + k] += 0.25
    v[306] = (d["drawable"] + 16) / 144  # 它的規則固定留 16 張
    if offered is not None:
        v[308 + offered] = 1.0
    v[342] = float(self_kong)
    return v


def decide(bot, seed, d):
    options = d["options"]
    win = next((o for o in options if o["t"] == "win"), None)
    if win:
        return win
    agent = _agent(bot, seed)
    if d["kind"] == "turn":
        kong = next((o for o in options if o["t"] == "selfkong"), None)  # 它的引擎也只問第一種
        if kong and agent.call(build_obs(d, kong["k"], True), np.array([1, 0, 0, 0, 0, 1], bool)) == 5:
            return kong
        mask = np.zeros(34, bool)
        mask[[o["k"] for o in options if o["t"] == "discard"]] = True
        k = int(agent.discard(build_obs(d), mask))
        same = [o for o in options if o["t"] == "discard" and o["k"] == k]
        if not same:
            return {"t": "discard", "k": k, "ready": False}
        return max(same, key=lambda o: o["ready"] != (bot == "rule-quiet"))
    last = d["lastDiscard"]
    by_action = {0: {"t": "pass"}}
    for o in options:
        if o["t"] == "pung":
            by_action[1] = o
        elif o["t"] == "kong":
            by_action[5] = o
        elif o["t"] == "chow":
            pair = tuple(k - last for k in range(o["base"], o["base"] + 3) if k != last)
            by_action[2 + CHI_PATTERNS.index(pair)] = o
    if len(by_action) == 1:
        return by_action[0]
    # 它的引擎先問碰槓、都過了才問吃
    for group in ((1, 5), (2, 3, 4)):
        mask = np.zeros(6, bool)
        mask[[0, *(a for a in group if a in by_action)]] = True
        if mask.sum() > 1:
            a = int(agent.call(build_obs(d, last), mask))
            if a:
                return by_action.get(a, {"t": f"非法動作 {a}"})
    return by_action[0]


if __name__ == "__main__":
    serve(decide)
