"""把第 1 個專案的 .pt 權重轉成它自己的 numpy 版（.npz）：python -I convert_tma.py <in.pt> <out.npz>

.pt 是 pickle，只用 weights_only=True 載入（它自己的 load 用 False，所以不呼叫）。
轉完用同一批輸入比對 PyTorch 與 numpy 的輸出，差超過 1e-3 就失敗。
"""
import sys

import numpy as np
import torch

sys.path.insert(0, "/ext")
from training.encoding import CHANNELS  # noqa: E402
from training.model import MahjongNet  # noqa: E402
from training.numpy_model import NumpyNet, fold  # noqa: E402

checkpoint = torch.load(sys.argv[1], map_location="cpu", weights_only=True)
print("config", checkpoint["config"], "其他欄位", sorted(k for k in checkpoint if k not in ("config", "state")))
np.savez(sys.argv[2], **fold(checkpoint["state"]))
model = MahjongNet(**checkpoint["config"])
model.load_state_dict(checkpoint["state"])
model.eval()
small = NumpyNet.from_file(sys.argv[2])
rng = np.random.default_rng(0)
worst = 0.0
for _ in range(20):
    x = (rng.random((CHANNELS, 34)) < 0.2).astype(np.float32)
    with torch.no_grad():
        want = model(torch.from_numpy(x[None]))[0][0].numpy()
    worst = max(worst, float(np.abs(want - small.logits(x)).max()))
print("最大誤差", worst)
sys.exit(worst > 1e-3)
