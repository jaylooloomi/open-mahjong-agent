#!/bin/sh
# 用 g++ 編譯第 3 個專案：build.sh <專案資料夾> <輸出資料夾>。
# 先把原始碼複製到輸出資料夾再改（原本的不動），只改讓 Linux 能編譯的部分，不改演算法：
#   - #define WINDOWS → LINUX（Windows.h、boost 換成標準函式庫）；反斜線的 include 路徑
#   - 不編 GameBridge、Socket、Server、TestMode、_MctsPlayer.cpp（網路與測試程式）
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
SRC=$1
OUT=$2
rm -rf "$OUT/src"
mkdir -p "$OUT/src" "$OUT/obj"
cp -r "$SRC/MJLibrary" "$SRC/MctsLibrary" "$SRC/SamplingLibrary" "$SRC/CommunicationLibrary" "$OUT/src/"
cp "$HERE/main.cpp" "$OUT/src/main.cpp"
cd "$OUT/src"
rm -f CommunicationLibrary/GameBridge.* MJLibrary/Base/ClientSocket.*
find . -name '*_old.cpp' ! -name 'MinLackTable_old.cpp' -delete
sed -i 's/\r$//; s/^#define WINDOWS$/\/\/#define WINDOWS/; s/^\/\/#define LINUX.*$/#define LINUX/' MJLibrary/MJ_Base/MahjongBaseConfig.h
sed -i 's/\r$//; s/#include "Tools.h"/#include "..\/MJLibrary\/Base\/Tools.h"/; s/#include "Ini.h"/#include "..\/MJLibrary\/Base\/Ini.h"/' SamplingLibrary/GodMoveSampling_v3.cpp
sed -i 's/\r$//; s/#include "Tools.h"/#include "..\/..\/Base\/Tools.h"/' MJLibrary/MJ_Base/MinLackTable/MinLackTable_old.cpp
# TilePartCombination 裡有宣告了卻沒定義的靜態變數（沒被用到的舊程式），用 --gc-sections 丟掉
find . -name '*.cpp' | sort | sed 's|^\./||' > ../sources.txt
# 它的 Tile::setupTileIds 多寫了陣列外一格（g_vTileIds[MAX_RANK+2]，沒有人會讀），g++ 編出來會蓋到別的變數而當掉
sed -i 's/i <= MAX_RANK + 2; i++/i <= MAX_RANK + 1; i++/' MJLibrary/MJ_Base/Tile.cpp
grep -q 'i <= MAX_RANK + 1; i++' MJLibrary/MJ_Base/Tile.cpp
# -include：MSVC 會自動帶進來的標準標頭；-fpermissive：它把 int 字面值、暫存物件綁到非 const 參考等 MSVC 才放行的寫法
xargs -P "${JOBS:-2}" -I{} sh -c 'o=../obj/$(echo {} | tr "/" "_").o; g++ -std=c++17 -O2 -ffunction-sections -fdata-sections -fpermissive -w -include cstdint -include cstring -include algorithm -include cassert -include cmath -I. -c "{}" -o "$o"' < ../sources.txt
g++ -static -O2 -Wl,--gc-sections ../obj/*.o -o ../meow -Wl,--whole-archive -lpthread -Wl,--no-whole-archive
ls -la ../meow
