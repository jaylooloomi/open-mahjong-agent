"""第 4 個專案的 .pt（四層全連接網路）→ npz：python -I convert_ryan.py <in.pt> <out.npz>；只用 weights_only=True。"""
import sys

import numpy as np
import torch

state = torch.load(sys.argv[1], map_location="cpu", weights_only=True)
print({k: tuple(v.shape) for k, v in state.items()})
np.savez(sys.argv[2], **{k: v.numpy() for k, v in state.items()})
