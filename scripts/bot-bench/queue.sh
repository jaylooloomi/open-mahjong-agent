#!/bin/bash
# 依序跑一批評估（一次一個，低優先權；eval.mjs 開工前會等 CPU 降到 70% 以下）。已經跑完的檔案會跳過，中斷後可以直接重跑。
#   scripts/bot-bench/queue.sh <牌庫名> <副數> <輸出資料夾> <同時幾個程序> 桌:主角 …
#   例：scripts/bot-bench/queue.sh lab20k 400 output/bot-bench/small 2 fast=standard fast=taiwan-mahjong-ai:rule
set -u
bank=$1 deals=$2 out=$3 jobs=$4; shift 4
mkdir -p "$out"
for item in "$@"; do
  table=${item%%=*} bot=${item#*=}
  file="$out/$bank-$(echo "$table" | tr ',:' '+-')-${bot/:/-}.ndjson"
  if [ -f "$file" ] && grep -q '"t":"stats"' "$file"; then echo "跳過 $file"; continue; fi
  echo "$(date -u +%H:%M:%S) 開始 $file"
  nice -n 19 node scripts/bot-bench/eval.mjs run --file "output/deals/$bank.ndjson" --bot "$bot" --table "$table" --deals "$deals" --jobs "$jobs" --out "$file" > "$file.log" 2>&1 || { echo "失敗 $file"; tail -5 "$file.log"; }
done
echo "$(date -u +%H:%M:%S) 全部結束"
