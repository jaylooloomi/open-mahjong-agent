"""容器內的共用橋接：一行 JSON 問、一行 JSON 答。只用標準函式庫。

外部程式的任何例外都原樣回報（計為錯誤），不替它補動作。
"""
import gc
import json
import resource
import sys
import time
import traceback

MEMORY_LIMIT_KB = 380_000


def tiles_of(counts):
    """34 種張數 → 牌種清單"""
    return [k for k, n in enumerate(counts) for _ in range(n)]


def _clear_caches():
    """外部程式的 lru_cache 會一直長大；接近容器記憶體上限時清掉（只影響速度，不影響決定）。"""
    for obj in gc.get_objects():
        try:
            if hasattr(obj, "cache_clear") and hasattr(obj, "cache_info"):
                obj.cache_clear()
        except Exception:  # noqa: BLE001 - 有些物件讀屬性就會丟錯
            pass
    gc.collect()


def _rss_kb():
    with open("/proc/self/statm", encoding="ascii") as f:
        return int(f.read().split()[1]) * resource.getpagesize() // 1024


def serve(decide):
    """decide(bot, seed, state) -> {"t": ...}"""
    out = sys.stdout
    sys.stdout = sys.stderr  # 外部程式若 print，不要混進回應
    count = 0
    for line in sys.stdin:
        msg = json.loads(line)
        started = time.perf_counter()
        try:
            res = dict(decide(msg["bot"], msg["seed"], msg["state"]))
        except Exception:  # noqa: BLE001
            res = {"error": traceback.format_exc()[-1500:]}
        res["ms"] = round((time.perf_counter() - started) * 1000, 3)
        out.write(json.dumps(res) + "\n")
        out.flush()
        count += 1
        if count % 200 == 0 and _rss_kb() > MEMORY_LIMIT_KB:
            _clear_caches()
