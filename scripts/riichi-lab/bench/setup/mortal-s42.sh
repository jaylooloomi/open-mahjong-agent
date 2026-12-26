#!/usr/bin/env bash
# 把 Mortal-S42（第三方訓練的 Mortal 模型）裝到 repo 外：固定版本、逐檔核對 SHA-256、編譯它附的 libriichi。
#   bash scripts/riichi-lab/bench/setup/mortal-s42.sh
# 需要 Linux、Python 3.12、Rust、C 編譯器、curl。沒有的話用 mortal-s42.Dockerfile（用法在 notes/mortal-s42.md）。
# 權重是 Apache-2.0；附的程式（runtime/、inference.py）是 AGPL-3.0-or-later，所以不進 repo，只當獨立程序跑。
set -euo pipefail
REV=524981f21a929e3c3b269f65af79b84163bd02ca
SUMS=b0eafb5ca0a09c33b3fb40202c6a4842b2768fe5cdb0afff82716e7d345019c3
HERE=$(cd "$(dirname "$0")" && pwd)
DIR="${RIICHI_EXT:-$HERE/../../../../output/riichi-ext}/mortal-s42"
URL=https://huggingface.co/haor/Mortal-S42/resolve/$REV
mkdir -p "$DIR"; cd "$DIR"
curl -fsSL --retry 3 -o SHA256SUMS.txt "$URL/SHA256SUMS.txt"
echo "$SUMS  SHA256SUMS.txt" | sha256sum -c --quiet
if ! sha256sum -c --quiet SHA256SUMS.txt >/dev/null 2>&1; then
  awk '{print $2}' SHA256SUMS.txt | xargs -P 8 -I{} curl -fsSL --retry 3 --create-dirs -o {} "$URL/{}"
  sha256sum -c --quiet SHA256SUMS.txt
fi
[ -x venv/bin/python ] || "${PYTHON:-python3}" -m venv venv
venv/bin/pip install -q --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple 'torch>=2.6,<3' 'numpy>=1.26,<3'
ls runtime/mortal/libriichi*.so >/dev/null 2>&1 || venv/bin/python build_runtime.py
# 對原程式唯一的改動，只動「一行一行讀寫」的外框，不動模型和決策：
#   每個事件固定回一行（不用回答時是 null），才知道它處理完了；start_game 帶座位時開新的 Session（原說明要求每場重開）。
venv/bin/python - <<'PY'
src = open('inference.py', encoding='utf-8').read()
def swap(s, a, b):
    assert s.count(a) == 1, a
    return s.replace(a, b)
src = swap(src, "        reaction = session.react(json.loads(line))\n", "        event = json.loads(line)\n        if event['type'] == 'start_game':\n            session = Session(engine, event['id'])\n        reaction = session.react(event)\n")
src = swap(src, "        if reaction is not None:\n            print(json.dumps(reaction), flush=True)\n", "        print(json.dumps(reaction), flush=True)\n")
open('serve.py', 'w', encoding='utf-8').write(src)
PY
venv/bin/python inference.py --smoke | tail -3
venv/bin/python -c 'import sys,torch,numpy;print("python",sys.version.split()[0],"torch",torch.__version__,"numpy",numpy.__version__)'
