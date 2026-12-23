"""轉接第 3 個專案 fight5566jay/MeowCaTS_1.0（C++；scripts/bot-bench/meow/ 編譯出來的執行檔，掛在 /build）。

打法 style：mcts:<每次出牌的模擬次數>:<吃碰的模擬次數>，其他設定照它自己的 config.ini
（它預設 75000 × 4 棵樹、吃碰 200000，一次要好幾秒；這裡每次只用 1 棵樹、1 條執行緒）。
它的亂數種子來自 random_device，結果不能逐局重現。

它只算「自己多快胡」：不看別家牌河以外的資訊、沒有防守、沒有台數、不知道報聽。規則差異（誰補）：
  - 報聽：由轉接補，選的那張打出去能宣告就宣告。
  - 胡牌：它的 askWin 永遠回要胡，照做。
  - 吃碰後不能打的牌：它不知道，先從候選拿掉（main.cpp）。
  - 槓：有暗槓／加槓可選時先問它要不要槓，跟它的 GameBridge 一樣；宣告後不會再問它打哪張。
  - 看不到的牌：四張扣掉自己手牌、四家副露（別家暗槓不明，不扣）與牌河；可摸張數用桌上的數字。
"""
import os
import subprocess
import sys

MELD = {"chow": 0, "pong": 1, "kong": 2}


class Bot:
    def __init__(self, samples, flat):
        cfg = open("/ext/Mcts_Player/config.ini", encoding="utf-8").read().splitlines()
        section, out = "", []
        for line in cfg:
            if line.startswith("["):
                section = line.strip("[]\r ")
            key = line.split("=")[0].strip()
            value = {("MCTS", "TotalSampleCount"): samples, ("MCTS", "ThreadNum"): 1, ("BaseConfig", "SampleCount"): flat,
                     ("Debug", "PrintDebugMsg"): 0, ("Sgf", "LogTreeSgf"): 0}.get((section, key))
            out.append(line if value is None else f"{key} = {value}")
        os.makedirs("/tmp/run", exist_ok=True)
        with open("/tmp/run/config.ini", "w", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(out) + "\n")
        for name in ("ExplorationTermTable.txt", "MinLackTable_old(Sampling)"):
            if not os.path.lexists(f"/tmp/run/{name}"):
                os.symlink(f"/ext/Mcts_Player/{name}", f"/tmp/run/{name}")
        self.proc = subprocess.Popen(["/build/meow"], cwd="/tmp/run", stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.read("ready")

    def read(self, want=None):
        line = self.proc.stdout.readline().strip()
        if not line or want and line != want:
            # 執行檔掛了：整個程序跟著結束，讓外面記一次錯誤並重開
            sys.exit(f"meow 沒有回應（{line!r}，結束碼 {self.proc.wait(5)}）")
        return line.split()

    def ask(self, op, view, *extra):
        hand = [0] * 34
        for k in view["hand"]:
            hand[k] += 1
        seen = list(hand)
        for p in view["players"]:
            for d in p["discards"]:
                if not d["claimed"]:
                    seen[d["k"]] += 1
            for m in p["melds"]:
                for k in m["tiles"] or ():
                    seen[k] += 1
        melds = []
        for m in view["players"][view["seat"]]["melds"]:
            melds += [3 if m["kong"] == "concealed" else MELD[m["type"]], min(m["tiles"])]
        words = [op, *hand, len(melds) // 2, *melds, *(4 - s for s in seen), view["wall"]["drawable"], *extra]
        self.proc.stdin.write(" ".join(map(str, words)) + "\n")
        self.proc.stdin.flush()
        return self.read()

    def new_hand(self, seed):
        pass

    def act(self, view):
        opts = view["options"]
        kinds = {o["t"] for o in opts}
        for o in opts:
            if o["t"] in ("tsumo", "ron"):
                return o
        if view["kind"] == "turn":
            if kinds & {"concealedKong", "addedKong"}:
                got = self.ask("kong", view)
                if got[0] != "0":
                    act = {"t": "concealedKong" if got[0] == "1" else "addedKong", "k": int(got[1])}
                    if act in opts:
                        return act
            if view["players"][view["seat"]]["declared"]:
                return {"t": "discard", "k": view["drawn"]}
            k = int(self.ask("throw", view, len(view["forbidden"]), *view["forbidden"])[0])
            return {"t": "discard", "k": k, "ready": {"t": "discard", "k": k, "ready": True} in opts}
        got = self.ask("meld", view, view["tile"], int("chow" in kinds), int("kong" in kinds))[0]
        if got in ("left", "middle", "right"):
            act = {"t": "chow", "base": view["tile"] - ("left", "middle", "right").index(got)}
        else:
            act = {"t": got}
        # 它在「能碰」時一律會考慮碰；過水不能碰時當作過
        return act if act in opts else {"t": "pass"}


def make(style):
    _, samples, flat = style.split(":")
    return Bot(int(samples), int(flat))
