#!/usr/bin/env bash
# 一次跑很多桌（在 linux.Dockerfile 的容器裡，不接網路）。可以中斷：再跑一次會跳過打過的牌山。
#   bash scripts/riichi-lab/bench/tournament.sh cloud-pilot 1200 output/bench/pilot "mortal:majiang standard:basic"
# 同時跑 4 桌、每桌 10 個工作（合計 40）；用 TABLES、JOBS 調。
set -uo pipefail
export MSYS_NO_PATHCONV=1 SEED=$1 MATCHES=$2 OUT=$3 REPO; TABLES=${TABLES:-4}; export JOBS=${JOBS:-10}
REPO=$(cd "$(dirname "$0")/../../.." && { pwd -W 2>/dev/null || pwd; })
mkdir -p "$REPO/$OUT"
one() {
  a=${1%%:*} b=${1##*:}
  docker run --rm --network none --name "bench-$SEED-$a-$b" -v riichi-ext:/ext -v "$REPO:/repo:ro" -v "$REPO/output/bench:/repo/output/bench" riichi-bench \
    node scripts/riichi-lab/bench/arena.js --a "$a" --b "$b" --matches "$MATCHES" --seed "$SEED" --jobs "$JOBS" --save "$OUT/$a-$b.jsonl" --faults "$OUT/$a-$b-faults.jsonl" > "$REPO/$OUT/$a-$b.txt" 2>&1
  echo "$(date +%H:%M) $a:$b 結束代碼 $?"
}
export -f one
printf '%s\n' $4 | xargs -P "$TABLES" -I{} bash -c 'one {}'
