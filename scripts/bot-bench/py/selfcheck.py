"""方向檢查：在外部專案自己的模擬器、自己的規則裡比，看成績跟它宣稱的方向是否一致（不經過我們的引擎）。
python -I selfcheck.py <專案> <主角> <對手> <幾副> [從第幾副]    同一副牌：主角坐一個位子對三個對手，減掉四家都是對手

單位照各專案自己的：tma 是台（扣 15% 抽成），maijong 底 100 台 50，ryan 底 300 台 100。
"""
import os
import sys
from random import Random

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def tma():
    import tma as A  # noqa: F401  設好路徑
    import eval.arena as arena
    from agent.nn_agent import NetworkPolicy
    from training.numpy_model import NumpyNet

    nets = {}
    make = arena.make_policy

    def policy(spec):  # 網路改用 numpy 版（它自己的載入會用 weights_only=False）
        name, _, arg = spec.partition(":")
        if name not in ("nn", "nnguard"):
            return make(spec)
        if spec not in nets:
            nets[spec] = NetworkPolicy(NumpyNet.from_file(f"/weights/{arg}.npz"), guard=name == "nnguard")
        return nets[spec]

    arena.make_policy = policy

    def pair(seed, hero, base):
        r = arena.play_pair(seed, hero, base)
        return r.variant_net, r.baseline_net

    return pair


def maijong():
    import maijong as A  # noqa: F401
    from ai.simulate import make_agent
    from engine.game import Phase, acting_players, apply_action, get_legal_actions, new_game

    def play(specs, seed):
        agents = [make_agent(x, seed * 4 + i) for i, x in enumerate(specs)]
        s = new_game(seed=seed, dealer=seed // 4 % 4)
        while s.phase is not Phase.ENDED:
            p = acting_players(s)[0]
            s, _ = apply_action(s, p, agents[p].act(s, p, get_legal_actions(s, p)))
        return s.result["payments"]

    def pair(seed, hero, base):
        seat = seed % 4
        return play([hero if i == seat else base for i in range(4)], seed)[seat], play([base] * 4, seed)[seat]

    return pair


def ryan():
    import ryan as A

    def agent(spec, seed):
        if spec == "heur":
            sys.path.insert(0, "/ext/simulator")
            from heuristic import HeuristicAgent

            return HeuristicAgent(call_prob=0.5, rng=Random(seed))
        a = A.make(spec)
        a.new_hand(seed)
        return a.agent

    def play(specs, seed):
        agents = [agent(x, seed * 7 + i) for i, x in enumerate(specs)]
        import engine

        return engine.Game(agents, seed=seed).play()["payoff"]

    def pair(seed, hero, base):
        seat = seed % 4
        return play([hero if i == seat else base for i in range(4)], seed)[seat], play([base] * 4, seed)[seat]

    return pair


def hovoh():
    import hovoh as A
    from engine_v4.actions import ActionKind as K
    from engine_v4.game import MahjongGame
    from engine_v4.state import Phase
    from learning_v4.strategy import TeacherAgent
    from learning_v42.env import safe_public_history

    A.qz_web.boot()
    adv = A.qz_web.ADVISOR
    teacher = TeacherAgent()

    def act(spec, view, legal, rng):
        if spec == "random":
            return rng.choice(legal)
        if spec == "teacher":
            return teacher.act(view, legal)
        rows, _ = adv.analyze(view, legal)
        return next(r["action"] for r in rows if r["recommended"])

    def play(specs, seed):
        game = MahjongGame(seed=seed, dealer=seed // 4 % 4, rules=adv.rules)
        rng = Random(seed)
        while game.state.phase != Phase.FINISHED:
            p = game.waiting_players[0]
            legal = tuple(game.legal_actions(p))
            a = next((a for k in (K.WIN, K.DRAW) for a in legal if a.kind == k), legal[0] if len(legal) == 1 else None)
            if a is None:
                view = game.player_view(p)
                view["public_history"] = safe_public_history(game, p)
                a = act(specs[p], view, legal, rng)
            game.apply(p, a)
        return game.state.result.payments

    def pair(seed, hero, base):
        seat = seed % 4
        return play([hero if i == seat else base for i in range(4)], seed)[seat], play([base] * 4, seed)[seat]

    return pair


if __name__ == "__main__":
    project, hero, base, n = sys.argv[1:5]
    start = int(sys.argv[5]) if len(sys.argv) > 5 else 0
    pair = {"tma": tma, "maijong": maijong, "ryan": ryan, "hovoh": hovoh}[project]()
    rows = [pair(seed, hero, base) for seed in range(start, start + int(n))]
    diff = [a - b for a, b in rows]
    m = sum(diff) / len(diff)
    se = (sum((d - m) ** 2 for d in diff) / (len(diff) - 1) / len(diff)) ** 0.5
    print(f"{project}：{hero} 對 {base} ×3，{len(diff)} 副，主角每局 {sum(a for a, _ in rows) / len(rows):+.3f}，比對手自己坐多 {m:+.3f} ± {se:.3f}（標準誤）")
