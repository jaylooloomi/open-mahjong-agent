#!/usr/bin/env bash
# 抓 mahjong-helper（MIT）固定的版本、編譯。可以重複執行；Linux、Windows 的 Git Bash 都用這個。需要 git、go（1.13 以上）。
#   bash scripts/riichi-lab/bench/setup/mahjong-helper.sh
set -euo pipefail
SHA=514bb97c5a6d157fa2ed1ac804a53cb9b559d7d0
BENCH="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXT="${RIICHI_EXT:-$BENCH/../../../output/riichi-ext}"
DIR="$EXT/mahjong-helper"
export GOTOOLCHAIN=local
EXE="$(go env GOEXE)"

mkdir -p "$EXT"
[ -d "$DIR/.git" ] || git clone -c core.autocrlf=false https://github.com/EndlessCheng/mahjong-helper "$DIR"
cd "$DIR"
git cat-file -e "$SHA^{commit}" 2>/dev/null || git fetch origin
rm -f bench_mjai.go
git -c advice.detachedHead=false checkout -f -q "$SHA"

# 沒有改過的原版，對照答案用
go build -o "mahjong-helper-orig$EXE" .
# 兩處改動（見 upstream.patch）＋轉接程式
git apply --ignore-whitespace "$BENCH/adapters/mahjong-helper/upstream.patch"
cp "$BENCH/adapters/mahjong-helper/bench_mjai.go" .
go build -o "mahjong-helper-mjai$EXE" .
echo "好了：$DIR/mahjong-helper-mjai$EXE"
