#!/bin/bash
# 依序跑一批評估（一次一個，低優先權；eval.mjs 開工前會等 CPU 降到 70% 以下）。跑完的檔案會跳過，中斷後可以直接重跑。
#   scripts/bot-bench/queue.sh <牌庫名> <副數> <輸出資料夾> <同時幾個程序> 桌:主角 …
#   例：scripts/bot-bench/queue.sh lab20k 300 output/bot-bench/small 2 fast=standard fast=taiwan-mahjong-ai:rule
#   CHUNK=500  正式樣本分段：每段 500 副，檔名加 .part0000（起始副數）；report 會合併
#   GATE=資料夾 先看小樣本：沒有結果，或不合法超過 1%，就跳過這一項
set -u
bank=$1 deals=$2 out=$3 jobs=$4; shift 4
chunk=${CHUNK:-0}
mkdir -p "$out"
one() { # 輸出檔 桌 主角 跳過幾副 幾副
  if [ -f "$1" ] && grep -q '"t":"stats"' "$1"; then echo "跳過（已完成）$1"; return; fi
  echo "$(date -u +%H:%M:%S) 開始 $1"
  nice -n 19 node scripts/bot-bench/eval.mjs run --file "output/deals/$bank.ndjson" --bot "$3" --table "$2" --skip "$4" --deals "$5" --jobs "$jobs" --out "$1" > "$1.log" 2>&1 || { echo "失敗 $1"; tail -5 "$1.log"; }
}
for item in "$@"; do
  table=${item%%=*} bot=${item#*=}
  name="$bank-$(echo "$table" | tr ',:' '+-')-${bot/:/-}"
  if [ -n "${GATE:-}" ] && ! node scripts/bot-bench/eval.mjs check "$GATE/$name.ndjson" 2>/dev/null; then echo "小樣本沒過關，跳過 $name"; continue; fi
  if [ "$chunk" -gt 0 ]; then
    for ((from = 0; from < deals; from += chunk)); do
      one "$out/$name.part$(printf %05d "$from").ndjson" "$table" "$bot" "$from" $((deals - from < chunk ? deals - from : chunk))
    done
  else one "$out/$name.ndjson" "$table" "$bot" 0 "$deals"; fi
done
echo "$(date -u +%H:%M:%S) 全部結束"
