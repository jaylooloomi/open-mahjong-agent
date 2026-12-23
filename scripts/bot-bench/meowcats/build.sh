#!/bin/bash
# 在沒有網路的 bot-bench-cpp 容器裡編譯 MeowCaTS（/ext 原始碼唯讀、/bridge 本專案的 scripts/bot-bench、/out 輸出）：
#   docker run --rm --network none --user 65534 --tmpfs /build:exec,mode=1777 -v <外部專案>:/ext:ro -v scripts/bot-bench:/bridge:ro -v output/weights/meowcats:/out bot-bench-cpp bash /bridge/meowcats/build.sh
# 對原始碼只做移植用的修改：Windows 的路徑斜線、改選 LINUX、固定亂數種子（原本用 random_device，無法重現），
# 以及修兩個會當掉的記憶體錯誤（用 AddressSanitizer 找到）：MctsPlayer 的 m_iCurrentMctsListIndex 沒有初始值（註解掉的舊版是 0）、
# Tile::setupTileIds 多寫一格陣列。演算法不動。
set -euo pipefail
cp -r /ext/MJLibrary /ext/MctsLibrary /ext/SamplingLibrary /ext/CommunicationLibrary /bridge/meowcats/main.cpp /build/
cd /build
grep -rlE 'include +".*\\' --include=*.cpp --include=*.h . | xargs -r sed -i -E '/#include/s#\\#/#g'
sed -i -E 's/^#define WINDOWS\s*$/#define LINUX/' MJLibrary/MJ_Base/MahjongBaseConfig.h
sed -i 's/default_random_engine(rd())/default_random_engine(20261223)/' MJLibrary/Base/Tools.h
sed -i 's/uint32_t m_iCurrentMctsListIndex;/uint32_t m_iCurrentMctsListIndex = 0;/' MctsLibrary/MctsPlayer.h
sed -i 's/i <= MAX_RANK + 2; i++/i < MAX_RANK + 2; i++/' MJLibrary/MJ_Base/Tile.cpp
ls MJLibrary/Base/{Ini,Tools,DebugLogger,SGF,SgfManager}.cpp MJLibrary/MJ_Base/{HandTile,HandTileDecomposer,MeldTile,MJStateHashKeyCalculator,Move,PlayerTile,RemainTile,Tile}.cpp MJLibrary/MJ_Base/TilePartCombination/*.cpp \
  MJLibrary/MJ_Base/MinLackTable/*.cpp SamplingLibrary/*.cpp SamplingLibrary/SamplingData/*.cpp MctsLibrary/*.cpp main.cpp \
  | xargs -P "${JOBS:-2}" -I{} sh -c "g++ -std=c++17 -O2 -w -fpermissive -ffunction-sections ${DEFINES:--DNDEBUG} -include cstdint -include cstdlib -I. -IMJLibrary/Base -IMJLibrary/MJ_Base -c {} -o \$(echo {} | tr / _).o"
# 沒用到的函式引用了作者沒定義的變數（MSVC 連結時會丟掉），這裡也丟掉
g++ *.o -Wl,--gc-sections -o /out/meowcats -pthread
cp "/ext/Mcts_Player/MinLackTable_old(Sampling)" /out/
# 設定用 repo 的 Mcts_Player/config.ini，只關掉寫檔與除錯輸出；執行緒 0＝單執行緒（容器只有一顆 CPU；
# 作者設 4 條，每條各抽 75000 次，所以 mcts 的總抽樣是作者設定的四分之一）
#   full  抽樣次數照 repo（flat 200000、mcts 75000）      tenth  十分之一，給大樣本用
for size in full tenth; do
  mkdir -p /out/$size
  ln -sfn "../MinLackTable_old(Sampling)" "/out/$size/MinLackTable_old(Sampling)"
  cp /ext/Mcts_Player/ExplorationTermTable.txt /out/$size/
  sed -E 's/^(PrintDebugMsg|LogTreeSgf|LogGameSgf|LogGameCommand) *=.*/\1 = 0/; s/^ThreadNum *=.*/ThreadNum = 0/' /ext/Mcts_Player/config.ini > /out/$size/config.ini
done
sed -i -E 's/^SampleCount *=.*/SampleCount = 20000/; s/^TotalSampleCount *=.*/TotalSampleCount = 7500/' /out/tenth/config.ini
grep -nE '^(SampleCount|TotalSampleCount|ThreadNum|PrintDebugMsg|Log)' /out/*/config.ini
