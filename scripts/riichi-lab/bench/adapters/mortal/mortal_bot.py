"""Mortal 的轉接：標準輸入收裁判的 mjai，標準輸出回答。

    python mortal_bot.py <Mortal 專案的 mortal 資料夾> <權重檔> <權重的 SHA-256> [版本 通道數 層數]

最後三個只有權重檔裡沒寫網路大小時才用得到（Mortal-S42 就沒寫）。

這個檔案是自己寫的（MIT）；執行時會載入 output/riichi-ext/ 裡的 Mortal（AGPL-3.0），它的程式碼不進 repo。
"""
import hashlib
import json
import sys
import traceback


def reorder(events):
    """裁判在明槓、加槓後是先打牌再翻寶牌；Mortal 自己的對戰程式是先翻寶牌再打牌，照它的順序給。

    不調的話 Mortal 收到寶牌時會把「能不能吃碰胡」清掉，就沒辦法回答了。兩個事件都已經公開，不會多給資訊。
    連續槓也一樣：裁判是「加槓、翻前一個槓的寶牌、問要不要搶槓」，寶牌也要移到加槓前面。
    """
    out = []
    for e in events:
        if e['type'] == 'dora' and out and out[-1]['type'] in ('dahai', 'kakan'):
            out.insert(len(out) - 1, e)
        else:
            out.append(e)
    return out


def fallback(possible):
    """Mortal 認為現在沒有事可以做、裁判卻在問：不吃碰，或摸切。"""
    cuts = [a for a in possible if a['type'] == 'dahai']
    if not cuts:
        return {'type': 'none'}
    return next((a for a in cuts if a['tsumogiri']), cuts[-1])


def load_engine(folder, weights, sha256, shape=()):
    with open(weights, 'rb') as f:
        got = hashlib.file_digest(f, 'sha256').hexdigest()
    if got != sha256:
        raise SystemExit(f'權重檔的 SHA-256 不對：{got}')
    sys.path.insert(0, folder)
    import torch
    from engine import MortalEngine
    from model import DQN, Brain

    torch.set_num_threads(1)  # 對戰時會同時開很多個
    # weights_only：檔案裡只允許張量和基本型別，不會執行夾帶的程式
    state = torch.load(weights, weights_only=True, map_location='cpu')
    if 'config' in state:
        cfg = state['config']
        version, channels, blocks = cfg['control'].get('version', 1), cfg['resnet']['conv_channels'], cfg['resnet']['num_blocks']
    else:
        version, channels, blocks = map(int, shape)
    brain = Brain(version=version, num_blocks=blocks, conv_channels=channels).eval()
    dqn = DQN(version=version).eval()
    brain.load_state_dict(state['mortal'])
    dqn.load_state_dict(state['current_dqn'])
    # 設定和 Mortal 自己的 mortal.py 一樣：取最大值、開 agari guard
    return MortalEngine(brain, dqn, is_oracle=False, version=version, device=torch.device('cpu'), enable_amp=False, enable_quick_eval=True, enable_rule_based_agari_guard=True, name='mortal')


def serve(engine, make_bot, lines, write):
    bot, waiting, broken = None, [], None
    for line in lines:
        if not line.strip():
            continue
        e = json.loads(line)
        if e['type'] == 'start_game':
            bot, waiting, broken = make_bot(engine, e['id']), [], None
        if e['type'] != 'request_action':
            waiting.append(e)
            continue
        events, waiting = reorder(waiting), []
        try:
            if any(x['type'] in ('start_game', 'start_kyoku') for x in events):
                broken = None
            if broken:
                raise RuntimeError(broken)
            reply = None
            for i, x in enumerate(events):
                reply = bot.react(json.dumps(x), can_act=i == len(events) - 1)
            if reply is None:
                reply = {**fallback(e['possible_actions']), 'fill': 'Mortal 沒有選項'}
            else:
                reply = json.loads(reply)
                reply.pop('meta', None)
        except Exception:  # 狀態可能已經壞了：這一局之後都回報錯誤，讓裁判計數
            broken = broken or traceback.format_exc()[-1200:]
            reply = {'type': 'error', 'message': broken}
        write(json.dumps({**reply, 'seq': e['seq']}, ensure_ascii=False))


def main():
    sys.stdin.reconfigure(encoding='utf-8')
    sys.stdout.reconfigure(encoding='utf-8')
    engine = load_engine(*sys.argv[1:4], sys.argv[4:7])
    from libriichi.mjai import Bot
    serve(engine, Bot, sys.stdin, lambda s: print(s, flush=True))


if __name__ == '__main__':
    main()
