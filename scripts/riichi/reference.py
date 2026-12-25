"""用獨立開發的日麻算分程式（PyPI 的 mahjong，MIT 授權）產生「已知答案」，給 test/riichi/scoring-reference.test.js 對照。

    python -m venv output/pyref && output/pyref/Scripts/python -m pip install mahjong==2.3.0
    output/pyref/Scripts/python scripts/riichi/reference.py 2000 seed > test/riichi/reference.ndjson

每行一手牌：c 暗手（含胡的那張）、w 胡的那張、m 副露 [種類, 牌]、f 條件、r 答案 [翻, 符, 莊家或放槍付, 其他人付, 役]。牌 id 用我們的編號。
"""
import json
import random
import sys

from mahjong.hand_calculating.hand import HandCalculator
from mahjong.hand_calculating.hand_config import HandConfig, OptionalRules
from mahjong.meld import Meld

n, rng = int(sys.argv[1]), random.Random(sys.argv[2] if len(sys.argv) > 2 else "riichi")
YAO = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33]
GREEN = [19, 20, 21, 23, 25, 32]
# 我們的 中發白 = 31 32 33，對方是 白發中
lib = lambda t: t + (8 if t // 4 == 31 else -8 if t // 4 == 33 else 0)


def part(style):
    """一組面子的牌種"""
    if style == "kans": k = rng.randrange(34); return [k] * 3
    if style == "honor" and rng.random() < 0.8: k = rng.randrange(27, 34); return [k] * 3
    if style == "yao": k = rng.choice(YAO); return [k] * 3 if rng.random() < 0.5 or k > 26 else [k - k % 9 + (0 if k % 9 == 0 else 6) + i for i in range(3)]
    if style == "green": return rng.choice([[19, 20, 21], [k := rng.choice(GREEN)] * 3])
    base = 9 * (0 if style == "suit" else rng.randrange(3))
    trip = rng.random() < (0.85 if style == "trip" else 0.3)
    if trip: k = base + rng.randrange(9) if rng.random() < 0.8 else rng.randrange(27, 34); return [k] * 3
    s = rng.randrange(7) if style != "same" else rng.choice([2, 2, 3]); return [base + s, base + s + 1, base + s + 2]


def make():
    style = rng.choice(["any", "any", "any", "any", "honor", "yao", "green", "suit", "trip", "same", "pairs", "pairs", "orphans", "nine", "runs3", "straight", "sets3", "winds", "dragons", "ends", "kans", "kans"])
    melds = []
    if style == "pairs":
        kinds = [k for k in rng.sample(rng.choice([range(34), range(9), range(27, 34), YAO]), 7) for _ in range(2)]
    elif style == "orphans": kinds = YAO + [rng.choice(YAO)]
    elif style == "nine": kinds = [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, rng.randrange(9)]
    else:
        parts = [part(style) for _ in range(4)]
        a, b = rng.randrange(7), 9 * rng.randrange(3)
        if style == "runs3": parts[:3] = [[s + a, s + a + 1, s + a + 2] for s in (0, 9, 18)]
        if style == "straight": parts[:3] = [[b + s, b + s + 1, b + s + 2] for s in (0, 3, 6)]
        if style == "sets3": parts[:3] = [[s + a] * 3 for s in (0, 9, 18)]
        if style == "winds": parts[:3] = [[k] * 3 for k in rng.sample(range(27, 31), 3)]; parts[3] = [rng.randrange(27, 31)] * 3 if rng.random() < 0.5 else parts[3]
        if style == "dragons": parts[:2] = [[k] * 3 for k in rng.sample(range(31, 34), 2)]; parts[2] = [rng.randrange(31, 34)] * 3 if rng.random() < 0.5 else parts[2]
        if style == "ends": parts = [part("yao") for _ in range(4)]; parts = [p if p[0] < 27 else [0, 1, 2] for p in parts]
        rng.shuffle(parts)
        pair = rng.choice(GREEN if style == "green" else YAO if style in ("yao", "ends") else range(27, 34) if style in ("winds", "dragons") else range(9) if style == "suit" else range(34))
        kinds, opened = [pair, pair], rng.choice([0, 0, 0, 1, 2, 3, 4])
        for i, p in enumerate(parts):
            if p[0] == p[1] and rng.random() < (0.85 if style == "kans" else 0.2): melds.append((rng.choice(["ankan", "minkan", "kakan"]) if i < opened else "ankan", p + p[:1]))
            elif i < opened: melds.append(("pon" if p[0] == p[1] else "chi", p))
            else: kinds += p
    pool = {}
    for k in kinds + [k for _, p in melds for k in p]:
        if k not in pool: pool[k] = rng.sample(range(4 * k, 4 * k + 4), 4)
    try: ids = [pool[k].pop() for k in kinds]; melds = [(t, [pool[k].pop() for k in p]) for t, p in melds]
    except IndexError: return None
    win, is_open = rng.choice(ids), any(t != "ankan" for t, _ in melds)
    tsumo, seat = rng.random() < 0.5, rng.randrange(4)
    f = {"t": int(tsumo), "s": seat, "o": rng.randrange(2)}
    kan = any(t in ("ankan", "minkan", "kakan") for t, _ in melds)
    if not is_open and rng.random() < 0.5:
        f["l"] = rng.choice([1, 1, 1, 2])
        if rng.random() < 0.3: f["i"] = 1
    x = rng.random()
    if x < 0.05: f["h"] = 1
    elif x < 0.1 and not tsumo and rng.random() < 0.5: f["q"] = 1
    elif x < 0.2 and tsumo and kan and not f.get("i"): f["k"] = 1
    left = [t for t in range(136) if t not in ids and not any(t in p for _, p in melds)]
    rng.shuffle(left)
    dora, ura = left[: rng.choice([1, 1, 1, 2, 3])], []
    ura = left[5 : 5 + len(dora)]
    f["d"], f["u"] = dora, ura
    if rng.random() < 0.15: f["n"] = 1  # 不算兩倍役滿、不算食斷
    lm = []
    for t, p in melds:
        kind = {"pon": Meld.PON, "chi": Meld.CHI}.get(t, Meld.SHOUMINKAN if t == "kakan" else Meld.KAN)
        lm.append(Meld(meld_type=kind, tiles=[lib(a) for a in p], opened=t != "ankan"))
    plain = bool(f.get("n"))
    config = HandConfig(
        is_tsumo=tsumo, is_riichi=f.get("l") == 1, is_daburu_riichi=f.get("l") == 2, is_ippatsu=bool(f.get("i")), is_rinshan=bool(f.get("k")),
        is_chankan=bool(f.get("q")), is_haitei=bool(f.get("h")) and tsumo, is_houtei=bool(f.get("h")) and not tsumo,
        player_wind=27 + seat, round_wind=27 + f["o"], options=OptionalRules(has_open_tanyao=not plain, has_aka_dora=True, has_double_yakuman=not plain),
    )
    r = HandCalculator.estimate_hand_value([lib(t) for t in ids + [a for _, p in melds for a in p]], lib(win), lm, [lib(t) for t in dora], config, ura_dora_indicators=[lib(t) for t in ura])
    if r.error and r.error != "no_yaku": raise SystemExit(f"{r.error} {kinds} {melds} {f}")
    answer = None if r.error else [r.han, r.fu, r.cost["main"], r.cost["additional"], sorted(str(y) for y in r.yaku)]
    return {"c": ids, "w": win, "m": melds, "f": f, "r": answer}


out = 0
while out < n:
    row = make()
    if row: print(json.dumps(row, separators=(",", ":"), ensure_ascii=False)); out += 1
