"""轉接的逐欄核對：外部專案在自己的模擬器裡打，每個決定把它原生的局面轉成我們的視角（view），
再用轉接程式還原，跟原生局面逐欄比對。python -I roundtrip.py <專案> <局數>

這裡的「原生 → view」是另外寫的，跟轉接程式的「view → 原生」互相驗證；不一致就印出來並以失敗結束。
"""
import os
import sys
from random import Random
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

FLOWER_TB = {40: 41, 41: 40}  # 兩個專案的花牌是 梅蘭竹菊


class Log:
    """照原生程式每次回的動作記下打牌順序"""

    def __init__(self):
        self.order = []
        self.melds = [0] * 4

    def discard(self, seat, k, ready, drawn):
        self.order.append({"seat": seat, "k": k, "by": None, "ready": ready, "drawn": drawn})

    def claimed_by(self, seat):
        self.order[-1]["by"] = seat

    def rivers(self):
        out = [[] for _ in range(4)]
        for d in self.order:
            out[d["seat"]].append({"k": d["k"], "claimed": d["by"] is not None, "ready": d["ready"], "drawn": d["drawn"]})
        return out


def view_of(log, seat, kind, dealer, streak, round_wind, remaining, reserve, hand, drawn, after, players, tile, frm, forbidden, options):
    rivers = log.rivers()
    for s, p in enumerate(players):
        p["discards"] = rivers[s]
        p["wind"] = (s - dealer) % 4
        p["melds"] = [{**m, "tiles": None if m["kong"] == "concealed" and s != seat else m["tiles"]} for m in p["melds"]]
    return {"seat": seat, "kind": kind, "dealer": dealer, "streak": streak, "roundWind": round_wind,
            "wall": {"remaining": remaining, "drawable": max(0, remaining - reserve), "reserve": reserve},
            "hand": sorted(hand), "drawn": drawn, "afterClaim": after, "players": players, "order": [dict(d) for d in log.order],
            "tile": tile, "from": frm, "forbidden": sorted(forbidden), "options": options}


# 我們的牌種編號（src/core/tiles.js 的 NAMES），用牌名而不是編號核對各專案的對應
OURS = [n + s for s in "萬筒條" for n in "一二三四五六七八九"] + list("東南西北中發白春夏秋冬梅蘭菊竹")


def normal(name):
    """各專案的牌名寫法 → 我們的寫法"""
    digits = dict(zip("123456789", "一二三四五六七八九"))
    name = "".join(digits.get(c, c) for c in name).replace("索", "條").replace("餅", "筒")
    return {"紅中": "中", "青發": "發", "白板": "白"}.get(name, name)


def check_names(check, name_of, kinds):
    """name_of(我們的編號) = 該專案對「轉接後的編號」叫什麼"""
    check.same("牌名", OURS[:kinds], [normal(name_of(k)) for k in range(kinds)])


class Check:
    def __init__(self):
        self.n = 0
        self.bad = 0

    def same(self, what, want, got):
        self.n += 1
        if want != got:
            self.bad += 1
            if self.bad <= 5:
                print("不一致", what, "\n  原生", str(want)[:600], "\n  還原", str(got)[:600])


def expand(counts):
    return [k for k, n in enumerate(counts) for _ in range(n)]


# ---------------------------------------------------------------- 1. taiwan-mahjong-ai
def tma(games, check):
    import tma as A
    from game import rules as R
    from game.simulator import play_game
    from agent.ev_agent import choose_ev_action_for_player
    from agent.rule_agent import choose_rule_action_for_player
    from game.tiles import tile_name

    check_names(check, lambda k: tile_name(A.FLOWER.get(k, k)), 42)
    for g in range(games):
        log = Log()
        state0 = R.initial_state(Random(g), dealer=g % 4, dealer_streak=g % 3, round_wind=27 + g % 4)
        state0.gold_tiles, state0.gold_pool = [], []

        def policy(state, seat, rng):
            for s, p in enumerate(state.players):  # 新的吃碰：上一張被拿走
                claims = sum(m.from_player is not None for m in p.melds)
                if claims > log.melds[s]:
                    log.melds[s] = claims
                    log.claimed_by(s)
            choose = choose_ev_action_for_player if g % 2 else choose_rule_action_for_player
            action = choose(state, seat, Random(7))
            if state.phase in (R.Phase.DISCARD, R.Phase.RESPONSE):
                turn = state.phase == R.Phase.DISCARD
                players = [{"concealed": p.hand_size, "declared": state.declared[s], "earth": state.early_declared[s],
                            "flowers": [FLOWER_TB.get(f, f) for f in p.flowers],
                            "melds": [{"type": {"pung": "pong"}.get(m.kind, m.kind), "tiles": sorted(m.tiles), "from": m.from_player,
                                       "kong": None if m.kind != "kong" else "concealed" if m.from_player is None else "exposed",
                                       "claimed": None} for m in p.melds]} for s, p in enumerate(state.players)]
                probe = SimpleNamespace(view={"kind": "turn" if turn else "claim", "hand": expand(state.players[seat].hand)})
                options = [{"ready": False, **A.to_ours(a, probe.view)} if a.kind in (R.ActionType.DISCARD, R.ActionType.DECLARE)
                           else A.to_ours(a, probe.view) for a in R.legal_actions(state, seat)]
                view = view_of(log, seat, "turn" if turn else "robKong" if state.robbing_kong else "claim", state.dealer, state.dealer_streak,
                               state.round_wind - 27, len(state.wall), state.reserve, expand(state.players[seat].hand),
                               state.last_drawn if turn and not state.claimed else None,
                               ("pong" if state.players[seat].melds[-1].kind == "pung" else "chow") if turn and state.claimed else None,
                               players, state.last_discard, state.discard_player, state.forbidden_discards if state.claimed else (), options)
                back = A.build_state(view)
                for f in ("phase", "last_discard", "discard_player", "round_wind", "seat_winds", "dealer", "dealer_streak", "drawable",
                          "claimed", "robbing_kong", "declared", "early_declared", "declared_safe", "reserve"):
                    check.same(f, getattr(state, f), getattr(back, f))
                if turn:
                    check.same("current_player", state.current_player, back.current_player)
                    if not state.claimed:
                        check.same("last_drawn", state.last_drawn, back.last_drawn)
                    else:
                        check.same("forbidden", set(state.forbidden_discards), set(back.forbidden_discards) | (set(state.forbidden_discards) - set(expand(state.players[seat].hand))))
                for s in range(4):
                    a, b = state.players[s], back.players[s]
                    check.same("discards", a.discards, b.discards)
                    check.same("flowers", a.flowers, b.flowers)
                    hidden = s != seat
                    check.same("melds", [("unknown", ()) if hidden and m.from_player is None else (m.kind, tuple(sorted(m.tiles)), m.from_player) for m in a.melds],
                               [("unknown", ()) if m.kind == "unknown" else (m.kind, m.tiles, m.from_player) for m in b.melds])
                check.same("hand", state.players[seat].hand, back.players[seat].hand)
                if not any(m.from_player is None for s, p in enumerate(state.players) if s != seat for m in p.melds):
                    check.same("decision", action, choose(back, seat, Random(7)))
            if action is not None and action.kind in (R.ActionType.DISCARD, R.ActionType.DECLARE):
                log.discard(seat, action.tile, action.kind == R.ActionType.DECLARE, action.tile == state.last_drawn)
            return action

        play_game(Random(g), player_policy=policy, start=state0)


# ---------------------------------------------------------------- 2. mAIjong
def maijong(games, check):
    import maijong as A
    from engine import game as G
    from engine.actions import ActionType as T
    from ai.simulate import make_agent
    from engine.tiles import name

    check_names(check, lambda k: name(A.swap(k)), 42)
    kong = {"MING_KONG": "exposed", "ADD_KONG": "added", "AN_KONG": "concealed"}
    for g in range(games):
        s = G.new_game(seed=g, dealer=g % 4, round_wind=(g + 1) % 4, dealer_streak=g % 3)
        log = Log()
        agent = make_agent("lv5", g)
        while s.phase is not G.Phase.ENDED:
            for q in range(4):
                n = sum(m.called is not None for m in s.melds[q])
                if n > log.melds[q]:
                    log.melds[q] = n
                    log.claimed_by(q)
            p = G.acting_players(s)[0]
            legal = G.get_legal_actions(s, p)
            turn = s.phase is G.Phase.DISCARD
            counts = [s.hands[p].count(k) for k in range(34)]
            options = []
            for a in legal:
                if a.type in (T.DISCARD, T.TING):
                    options.append({"t": "discard", "k": A.swap(a.tile), "ready": a.type is T.TING})
                elif a.type is T.KONG:
                    options.append({"t": "kong"} if not turn else {"t": "concealedKong" if counts[a.tile] == 4 else "addedKong", "k": A.swap(a.tile)})
                elif a.type is T.HU:
                    options.append({"t": "tsumo" if turn else "ron"})
                elif a.type in (T.PON, T.PASS):
                    options.append({"t": "pong" if a.type is T.PON else "pass"})
                else:
                    options.append({"t": "chow", "base": A.swap(s.last_discard[1]) - {"CHI_LOW": 2, "CHI_MID": 1, "CHI_HIGH": 0}[a.type.value]})
            players = [{"concealed": len(s.hands[q]), "declared": s.declared_ting[q], "earth": s.earth_ting[q], "flowers": list(s.flowers[q]),
                        "melds": [{"type": {"CHI": "chow", "PON": "pong"}.get(m.type.value, "kong"), "kong": kong.get(m.type.value),
                                   "tiles": sorted(A.swap(k) for k in m.tiles), "claimed": None if m.called is None else A.swap(m.called), "from": m.from_player}
                                  for m in s.melds[q]]} for q in range(4)]
            frm, tile = (None, None) if turn else s.rob_kong or s.last_discard
            after = None if not turn or s.after_call is None else "pong" if s.after_call[0] == "PON" else "chow"
            view = view_of(log, p, "turn" if turn else "robKong" if s.phase is G.Phase.ROB_KONG else "claim", s.dealer, s.dealer_streak, s.round_wind,
                           len(s.wall), s.reserve, [A.swap(k) for k in s.hands[p]], None if s.last_draw is None or not turn or after else A.swap(s.last_draw),
                           after, players, None if tile is None else A.swap(tile), frm, (), options)
            back = A.build_state(view, True, g)
            for f in ("round_wind", "dealer", "dealer_streak", "phase", "flowers", "discards", "declared_ting", "earth_ting", "reserve", "n_discards", "any_call"):
                check.same(f, getattr(s, f), getattr(back, f))
            if turn:
                check.same("turn", s.turn, back.turn)
                check.same("after_call", s.after_call, back.after_call)
            else:
                check.same("last_discard", s.rob_kong or s.last_discard, back.last_discard)
            check.same("hand", s.hands[p], back.hands[p])
            check.same("sizes", [len(h) for h in s.hands], [len(h) for h in back.hands])
            hidden = any(m.type.value == "AN_KONG" for q in range(4) if q != p for m in s.melds[q])
            if not hidden:
                check.same("wall", len(s.wall), len(back.wall))
                check.same("melds", [[(m.type, tuple(sorted(m.tiles)), m.called, m.from_player) for m in x] for x in s.melds],
                           [[(m.type, m.tiles, m.called, m.from_player) for m in x] for x in back.melds])
            check.same("legal", set(legal), {A.to_action(o, view) for o in options})
            from ai.danger import safe_against
            check.same("safe", [safe_against(s, q) for q in range(4) if q != p], [safe_against(back, q) for q in range(4) if q != p])
            check.same("scores", agent.scores(s, p, legal), agent.scores(back, p, legal))
            a = agent.act(s, p, legal)
            if a.type in (T.DISCARD, T.TING):
                log.discard(p, A.swap(a.tile), a.type is T.TING, a.tile == s.last_draw)
            s, _ = G.apply_action(s, p, a)


# ---------------------------------------------------------------- 4. ryan910808/mahjong-ai
def ryan(games, check):
    import numpy as np
    import ryan as A

    sys.path.insert(0, "/ext/simulator")
    import engine as E
    from rule_agent import RuleAgent

    check_names(check, E.tile_name, 34)
    check.same("花名", OURS[34:], E.FLOWER_NAMES)
    kinds = {"chi": "chow", "pon": "pong", "mk": "kong", "ck": "kong"}

    class Spy(RuleAgent):
        def compare(self, obs):
            g, seat = self.ctx
            players = [{"concealed": sum(g.hand[q]), "declared": False, "earth": False, "flowers": [34 + f for f in g.flowers[q]],
                        "melds": [{"type": kinds[k], "kong": {"mk": "exposed", "ck": "concealed"}.get(k), "claimed": None, "from": None,
                                   "tiles": [t, t + 1, t + 2] if k == "chi" else [t] * (3 if k == "pon" else 4)} for k, t in g.melds[q]]} for q in range(4)]
            log = Log()
            for q in range(4):
                for k, n in enumerate(g.disc[q]):
                    for _ in range(n):
                        log.discard(q, k, False, False)
            if any(k == "ck" for q in range(4) if q != seat for k, _ in g.melds[q]):
                return  # 它的模擬器看得到別家暗槓，我們看不到，必然不同
            offered = int(obs[308:342].argmax()) if obs[308:342].any() else None
            view = view_of(log, seat, "turn", g.dealer, g.lian, g.round_wind, len(g.wall), 16, expand(g.hand[seat]), None, None, players, None, None, (), [])
            check.same("obs", obs.tolist(), A.build_obs(view, offered, bool(obs[342])).tolist())

        def discard(self, obs, mask):
            self.compare(np.asarray(obs))
            return super().discard(obs, mask)

        def call(self, obs, mask):
            self.compare(np.asarray(obs))
            return super().call(obs, mask)

    for g in range(games):
        E.Game([Spy(rng=Random(g * 7 + s)) for s in range(4)], seed=g).play()


# ---------------------------------------------------------------- 5. taiwan-mahjong-web
def hovoh(games, check):
    import hovoh as A
    from engine_v4.actions import ActionKind as K
    from engine_v4.game import MahjongGame
    from engine_v4.state import Phase, Wind
    from learning_v4.strategy import TeacherAgent
    from learning_v42.env import safe_public_history
    from learning_v42.features import analyze_actions, encode_state
    from game_ui.core import action_key

    A.qz_web.boot()
    from engine_v4.tiles import TILE_NAMES, Tile

    check_names(check, lambda k: TILE_NAMES[Tile(A.Ids().take(k)).type_id], 42)
    rules = A.qz_web.ADVISOR.rules
    names = {"chi": "chow", "pong": "pong"}
    kong = {"exposed_kong": "exposed", "added_kong": "added", "concealed_kong": "concealed"}
    kind = lambda t: t // 4 if t < 136 else FLOWER_TB.get(t - 102, t - 102)  # noqa: E731
    for g in range(games):
        game = MahjongGame(seed=g, dealer=g % 4, dealer_streak=g % 3, round_wind=list(Wind)[g % 4], rules=rules)
        teacher = TeacherAgent()
        log = Log()
        while game.state.phase != Phase.FINISHED:
            for q, p in enumerate(game.state.players):
                n = sum(m.source_player is not None for m in p.melds)
                if n > log.melds[q]:
                    log.melds[q] = n
                    log.claimed_by(q)
            seat = game.waiting_players[0]
            legal = tuple(game.legal_actions(seat))
            native = game.player_view(seat)
            native["public_history"] = safe_public_history(game, seat)
            auto = next((a for k in (K.WIN, K.DRAW) for a in legal if a.kind == k), None)
            if auto or len(legal) == 1:
                action = auto or legal[0]
            else:
                action = teacher.act(native, legal)
                turn = game.state.phase == Phase.DISCARD
                tile = None if turn else kind(game.turn.reaction_tile)
                options = {}
                for a in legal:
                    ks = [kind(t) for t in a.tile_ids]
                    o = {K.DISCARD: lambda: {"t": "discard", "k": ks[0], "ready": False}, K.DECLARE_READY: lambda: {"t": "discard", "k": ks[0], "ready": True},
                         K.PASS: lambda: {"t": "pass"}, K.PONG: lambda: {"t": "pong"}, K.EXPOSED_KONG: lambda: {"t": "kong"},
                         K.CHI: lambda: {"t": "chow", "base": min(*ks, tile)}, K.CONCEALED_KONG: lambda: {"t": "concealedKong", "k": ks[0]},
                         K.ADDED_KONG: lambda: {"t": "addedKong", "k": ks[0]}}[a.kind]()
                    options[str(o)] = o
                players = [{"concealed": len(p.hand), "declared": game.turn.ready[q], "earth": False, "flowers": [kind(f) for f in p.flowers],
                            "melds": [{"type": names.get(m.kind.value, "kong"), "kong": kong.get(m.kind.value), "tiles": sorted(kind(t) for t in m.tile_ids),
                                       "claimed": None if m.claimed_tile_id is None else kind(m.claimed_tile_id), "from": m.source_player} for m in p.melds]}
                           for q, p in enumerate(game.state.players)]
                remaining = game.state.wall.remaining_count
                view = view_of(log, seat, "turn" if turn else "claim", game.state.dealer, game.state.dealer_streak, list(Wind).index(game.state.round_wind),
                               remaining, remaining - game.live_tiles, [kind(t) for t in game.state.players[seat].hand], None, None, players, tile,
                               game.turn.reaction_source, (), list(options.values()))
                back = A.build_view(view)
                mine = tuple(A.to_action(o, view, back["players"][seat]["hand"]) for o in options.values())
                a = {action_key(r.action): (r.features.tolist(), r.score) for r in analyze_actions(native, legal, rules=rules)}
                b = {action_key(r.action): (r.features.tolist(), r.score) for r in analyze_actions(back, mine, rules=rules)}
                check.same("candidates", sorted(map(str, a)), sorted(map(str, b)))
                check.same("features", a, b)
                check.same("state", encode_state(native).tolist(), encode_state(back).tolist())
                check.same("live", (native["live_tiles"], native["remaining_tiles"], native["dealer_streak"]), (back["live_tiles"], back["remaining_tiles"], back["dealer_streak"]))
            if action.kind in (K.DISCARD, K.DECLARE_READY):
                log.discard(seat, kind(action.tile_ids[0]), action.kind == K.DECLARE_READY, action.tile_ids[0] == game.turn.drawn_tile)
            game.apply(seat, action)


if __name__ == "__main__":
    result = Check()
    {"tma": tma, "maijong": maijong, "ryan": ryan, "hovoh": hovoh}[sys.argv[1]](int(sys.argv[2]), result)
    print(f"{sys.argv[1]}：{sys.argv[2]} 局、比對 {result.n} 項，不一致 {result.bad} 項")
    sys.exit(result.bad > 0)
