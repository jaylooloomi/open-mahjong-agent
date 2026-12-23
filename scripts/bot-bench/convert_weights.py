"""把外部專案的 .pt 權重轉成 npz（只用 weights_only=True；在沒有網路的容器裡跑一次）。

    docker run --rm --network none ... -v <外部專案>:/ext:ro -v <輸出>:/out bot-bench-torch python -I /bridge/convert_weights.py taiwan-mahjong-ai|ryan-mahjong-ai
"""
import sys

import numpy as np
import torch

if sys.argv[1] == "taiwan-mahjong-ai":
    checkpoint = torch.load("/ext/models/guard_plain.pt", map_location="cpu", weights_only=True)
    print({k: v for k, v in checkpoint.items() if k != "state"})
    sys.path.insert(0, "/ext")
    from training.numpy_model import fold

    np.savez("/out/guard_plain.npz", **fold(checkpoint["state"]))
elif sys.argv[1] == "ryan-mahjong-ai":
    state = torch.load("/ext/simulator/best_v3.pt", map_location="cpu", weights_only=True)
    np.savez("/out/best_v3.npz", **{k: v.numpy() for k, v in state.items()})
    print({k: tuple(v.shape) for k, v in state.items()})
    # 核對：server.py 用的 numpy 前向跟 PyTorch 一致
    x = torch.rand(64, state["trunk.0.weight"].shape[1])
    h, n = x, x.numpy()
    for i in (0, 2, 4):
        h = torch.relu(torch.nn.functional.linear(h, state[f"trunk.{i}.weight"], state[f"trunk.{i}.bias"]))
        n = np.maximum(n @ state[f"trunk.{i}.weight"].numpy().T + state[f"trunk.{i}.bias"].numpy(), 0)
    a = torch.nn.functional.linear(h, state["discard_head.weight"], state["discard_head.bias"]).numpy()
    b = n @ state["discard_head.weight"].numpy().T + state["discard_head.bias"].numpy()
    print("最大差", float(np.abs(a - b).max()))
