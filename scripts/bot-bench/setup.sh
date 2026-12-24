#!/bin/bash
# 在一台乾淨的雲端機器上，準備好某一個外部專案的評估環境（可以重複執行，做過的會跳過）：
#   scripts/bot-bench/setup.sh taiwan-mahjong-ai｜maijong｜meowcats｜ryan-mahjong-ai｜taiwan-mahjong-web
# 做的事：Docker 映像 → clone 固定的 commit → 轉權重或編譯（都在沒有網路的容器裡）→ 重產 lab20k 前 6000 副並核對前 5000 副的雜湊。
set -euo pipefail
cd "$(dirname "$0")/../.."
project=$1
deals_sha=6265958aebf8c69697208f011a70f0e4a3547dc9872bd141f326e77538698478   # lab20k 前 5000 副（不含檔頭）
ctx=output/docker-context; mkdir -p "$ctx" output/external output/weights output/deals
[ -f "$ctx/ca.crt" ] || { if [ -f /root/.ccr/ca-bundle.crt ]; then cp /root/.ccr/ca-bundle.crt "$ctx/ca.crt"; else touch "$ctx/ca.crt"; fi; }

if ! docker info >/dev/null 2>&1; then
  (setsid dockerd > /tmp/dockerd.log 2>&1 &)
  for _ in 1 2 3 4 5 6 7 8 9 10; do sleep 2; docker info >/dev/null 2>&1 && break; done
fi
# 只傳 HTTPS_PROXY：代理不接受明文 HTTP
build() { docker build -q --network host --build-arg HTTPS_PROXY="${HTTPS_PROXY:-}" -f scripts/bot-bench/Dockerfile --target "$1" -t "bot-bench-$1" "$ctx"; }
SAFE="--rm --network none --user 65534 --cap-drop ALL --security-opt no-new-privileges --cpus 2 --cpu-shares 128 --pids-limit 64"

clone() { # 資料夾 網址 commit
  local dir=output/external/$1
  [ -d "$dir/.git" ] || git clone -q "$2" "$dir"
  git -C "$dir" -c advice.detachedHead=false checkout -q "$3"
  [ "$(git -C "$dir" rev-parse HEAD)" = "$3" ]
}
convert() { # 外部資料夾 輸出檔 sha256
  local out=output/weights/$project; mkdir -p "$out"
  if [ ! -f "$out/$2" ]; then
    build torch; chmod 777 "$out"
    docker run $SAFE --memory 3000m --tmpfs /tmp:mode=1777 -v "$PWD/output/external/$1:/ext:ro" -v "$PWD/scripts/bot-bench:/bridge:ro" -v "$PWD/$out:/out" bot-bench-torch python -I /bridge/convert_weights.py "$project"
    docker image rm bot-bench-torch >/dev/null
  fi
  echo "$3  $out/$2" | sha256sum -c - || echo "注意：$2 的雜湊跟交接文件不同（npz 含壓縮檔時間時可能如此），請比對內容"
}

case $project in
  taiwan-mahjong-ai)
    build base; clone TedChu021333__taiwan-mahjong-ai https://github.com/TedChu021333/taiwan-mahjong-ai 843754ed3a0c20ba643308dc871d8a526e2eeb4c
    convert TedChu021333__taiwan-mahjong-ai guard_plain.npz a65832de01a5f1facf239216a90e2aa156e6d74e1772a8ddaa878260a7c6b6a7 ;;
  maijong)
    build base; clone ShiYu0318__mAIjong https://github.com/ShiYu0318/mAIjong e8218343cee82d09fbba18513603ebe973c53f42 ;;
  ryan-mahjong-ai)
    build base; clone ryan910808__mahjong-ai https://github.com/ryan910808/mahjong-ai 731c1ffb024a0b9f27bcb7029a4167e4987c8129
    convert ryan910808__mahjong-ai best_v3.npz a9e14f129a1b23a893d93239c5ffaf7f156dbc5b9e28e1a85bec34dd38315e74 ;;
  taiwan-mahjong-web)
    build base; clone 0HOVOH0__taiwan-mahjong-web https://github.com/0HOVOH0/taiwan-mahjong-web 26b08b162cd9abf30ab7cc16137021dbfa07c148
    python3 -I - <<'P'
import zipfile
z = zipfile.ZipFile('output/external/0HOVOH0__taiwan-mahjong-web/qingzhu-py.zip')
if any(i.filename.startswith('/') or '..' in i.filename.split('/') for i in z.infolist()):
    raise SystemExit('壓縮檔裡有不安全的路徑')
z.extractall('output/external/qingzhu-py-unpacked')
P
    ;;
  meowcats)
    build cpp; clone fight5566jay__MeowCaTS_1.0 https://github.com/fight5566jay/MeowCaTS_1.0 1e6ae5320d5e0d3d3b5d017ff83e05d02b9ba162
    out=output/weights/meowcats; mkdir -p "$out"
    if [ ! -f "$out/meowcats" ]; then
      chmod 777 "$out"
      docker run $SAFE --read-only --memory 1500m --tmpfs /build:exec,mode=1777,size=300m --tmpfs /tmp:mode=1777 -v "$PWD/output/external/fight5566jay__MeowCaTS_1.0:/ext:ro" -v "$PWD/scripts/bot-bench:/bridge:ro" -v "$PWD/$out:/out" bot-bench-cpp bash /bridge/meowcats/build.sh
    fi ;;
  *) echo "沒有這個專案：$project"; exit 1 ;;
esac

deals=output/deals/lab20k.ndjson
[ -f "$deals" ] || nice -n 19 node scripts/deal-lab.js record --deals 6000 --seed lab --out "$deals" --jobs 2
[ "$(sed -n 2,5001p "$deals" | sha256sum | cut -d' ' -f1)" = "$deals_sha" ] || { echo "牌庫前 5000 副跟原本的不同，不能一起比較"; exit 1; }
echo "準備好了：$project"
