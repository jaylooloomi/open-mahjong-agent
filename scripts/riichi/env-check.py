"""用 RiichiEnv（https://github.com/smly/RiichiEnv，Apache-2.0）重打 env-trace.js 的每一局，逐步比對。

    pip install riichienv
    node scripts/riichi/env-trace.js [種子] [秒] [局數] | python scripts/riichi/env-check.py

每一步比四家能做的動作、寶牌指示牌；局末比誰胡、翻符或役滿倍數、四家點數；再比下一局的莊家、場風、本場、立直棒、有沒有結束。
RiichiEnv 用內建的雀魂規則。遇到第一個不同就停這一局，依種類統計，每一種印第一個例子。
"""

import collections
import json
import sys

from riichienv import Action, ActionType, GameRule, RiichiEnv

T = {
    int(getattr(ActionType, n)): n
    for n in "DISCARD CHI PON DAIMINKAN RON RIICHI TSUMO PASS ANKAN KAKAN KYUSHU_KYUHAI".split()
}


class Different(Exception):
    pass


def name(a):
    t = T[int(a.action_type)]
    if t == "DISCARD":
        return f"discard {a.tile}"
    if t == "ANKAN":
        return f"concealedKong {a.tile // 4}"
    if t == "KAKAN":
        return f"addedKong {a.tile // 4}"
    if t == "CHI":
        return f"chow {min(x // 4 for x in [a.tile, *a.consume_tiles])}"
    return {"PON": "pong", "DAIMINKAN": "kong", "RON": "ron", "TSUMO": "tsumo", "KYUSHU_KYUHAI": "abort"}[t]


def same(what, ours, theirs):
    if ours != theirs:
        raise Different(what, ours, theirs)


def options(env, obs, seat):
    """他們的立直是先喊、再選牌；這裡先試喊一次，列出喊了之後能打的牌"""
    out = {}
    for a in obs.legal_actions():
        t = T[int(a.action_type)]
        if t == "PASS":
            continue
        if t == "RIICHI":
            after = env.clone().step({seat: a})
            for d in after[seat].legal_actions():
                out[f"riichi {d.tile}"] = [a, d]
            continue
        out.setdefault(name(a), []).append(a)
    return out


def check(hand, stats):
    # 半莊模式胡完馬上換局、清掉胡牌結果，所以另外用單局模式打一份來讀翻符
    env, one = (RiichiEnv(game_mode=f"4p-red-{mode}", rule=GameRule.default_mjsoul(), skip_mjai_logging=True) for mode in ("half", "single"))
    start = {"oya": hand["dealer"], "wall": hand["wall"], "round_wind": hand["wind"], "scores": hand["points"], "honba": hand["honba"], "kyotaku": hand["deposits"]}
    obs = env.reset(**start)
    one.reset(**start)
    for n, step in enumerate(hand["steps"]):
        same("輪到誰", sorted(a["seat"] for a in step["asks"]), sorted(obs))
        same("寶牌指示牌", step["dora"], list(env.dora_indicators))
        acts = {}
        for ask in step["asks"]:
            seat = ask["seat"]
            can = options(env, obs[seat], seat)
            ours, theirs = set(ask["can"]), set(can)
            if ours != theirs:
                raise Different(f"能做的動作（{step['kind']}：{sorted({x.split()[0] for x in ours ^ theirs})}）", sorted(ours - theirs), sorted(theirs - ours))
            stats["steps"] += 1
            if ask["act"] == "pass":
                acts[seat] = Action(ActionType.PASS)
            elif ask["act"].startswith("riichi"):
                call, tile = can[ask["act"]]
                obs = env.step({seat: call})
                one.step({seat: call})
                acts[seat] = tile
            else:
                found = can[ask["act"]]
                exact = [a for a in found if sorted(a.consume_tiles) == step.get("used")]
                acts[seat] = (exact or found)[0]
        obs = env.step(acts)
        one.step(acts)
    r, wins = hand["result"], one.win_results
    same("誰胡", sorted(w["seat"] for w in r["wins"]), sorted(wins))
    for w in r["wins"]:
        t = wins[w["seat"]]
        ids = sorted(y.name_en for y in t.yaku_list())
        label = f"{w['items']} / {ids}"
        same("役滿倍數", (w["yakuman"], label), (t.han // 13 if t.yakuman else 0, label))
        if not w["yakuman"]:
            same("翻符", (w["han"], w["fu"], label), (t.han, t.fu, label))
        for y in w["items"]:
            stats["yaku " + y] += 1
        if r["liable"]:
            stats["包牌 " + r["winType"]] += 1
    stats["end " + (r["reason"] or r["winType"] + ("" if len(r["wins"]) == 1 else f" ×{len(r['wins'])}"))] += 1
    nxt = hand["next"]
    same("點數", nxt["points"], list(env.scores()))
    same("有沒有結束", nxt["over"], env.done())
    if not nxt["over"]:
        same("下一局", [nxt["dealer"], nxt["wind"], nxt["honba"], nxt["deposits"]], [env.oya, env.round_wind, env.honba, env.riichi_sticks])


def main():
    stats, kinds, first = collections.Counter(), collections.Counter(), {}
    for line in sys.stdin:
        hand = json.loads(line)
        stats["hands"] += 1
        try:
            check(hand, stats)
        except Different as e:
            what, ours, theirs = e.args
            kinds[what] += 1
            first.setdefault(what, f"{hand['id']}（{hand['scene']}）\n    我們     {ours}\n    RiichiEnv {theirs}")
    print(json.dumps(dict(sorted(stats.items())), ensure_ascii=False))
    for what, n in kinds.most_common():
        print(f"不同 {n} 局：{what}\n  例 {first[what]}")
    print("全部一樣" if not kinds else f"共 {sum(kinds.values())} 局不同")
    return 1 if kinds else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stdin.reconfigure(encoding="utf-8")
    sys.exit(main())
