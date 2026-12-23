"""外部機器人的 Python 端共用迴圈：stdin 一行一筆 JSON，stdout 回一行 JSON。

每個專案的轉接模組提供 make(style) -> 物件，物件有 new_hand(seed) 與 act(view) -> dict。
view 的欄位見 scripts/bot-bench/view.mjs（只有座位看得到的資訊，牌種用我們的編號）。

執行：python -I bridge.py <轉接模組> <打法>
外部專案掛在 /ext（唯讀）；它自己印的東西一律改到 stderr，不會混進回應。
"""
import importlib
import json
import os
import sys
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))


def main() -> None:
    out = os.fdopen(os.dup(1), "w", encoding="utf-8", newline="\n")
    os.dup2(2, 1)
    sys.stdout = sys.stderr
    sys.path.insert(0, HERE)
    bot = importlib.import_module(sys.argv[1]).make(sys.argv[2])
    for line in sys.stdin:
        msg = json.loads(line)
        try:
            if msg["op"] == "ping":
                res = {"ok": True}
            elif msg["op"] == "new":
                bot.new_hand(msg["seed"])
                res = {"ok": True}
            else:
                res = bot.act(msg["view"])
        except Exception:
            res = {"error": traceback.format_exc()[-1500:]}
        out.write(json.dumps(res, ensure_ascii=False) + "\n")
        out.flush()


if __name__ == "__main__":
    main()
