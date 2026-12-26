#!/usr/bin/env bash
# 抓 AlphaJong（GPL-3.0）到 repo 外，固定在一個 commit。不用安裝也不用編譯；它的程式碼不進本專案的 git。
#   bash scripts/riichi-lab/bench/setup/alphajong.sh
set -euo pipefail
sha=a868e1654decb9374081c72117b008beccfa0eaa
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)
dir=${RIICHI_EXT:-$root/output/riichi-ext}/alphajong
if [ ! -d "$dir/.git" ]; then
  mkdir -p "$dir"
  git -C "$dir" init -q
  git -C "$dir" remote add origin https://github.com/Jimboom7/AlphaJong.git
fi
if ! git -C "$dir" cat-file -e "$sha^{commit}" 2>/dev/null; then git -C "$dir" fetch -q --depth 1 origin "$sha"; fi
git -C "$dir" -c advice.detachedHead=false -c core.autocrlf=false checkout -q --force "$sha"
# 確認原始碼和那個 commit 完全一樣（一個字都沒改）
git -C "$dir" diff --quiet HEAD -- src test
echo "AlphaJong $(git -C "$dir" rev-parse HEAD) → $dir"
