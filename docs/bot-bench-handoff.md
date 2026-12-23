# 網路上的台灣麻將機器人比較：設定、安全檢查與重跑方法

結果與結論在 `docs/bot-research.md` 的「網路上的台灣麻將機器人比較」。這份文件只寫怎麼接、查過什麼、怎麼重跑。

## 五個專案

外部程式碼、權重、執行檔都在 `output/`（gitignore），repo 裡只有我們寫的轉接程式。

| # | 專案 | commit | 授權 | 測的打法 | 沒測的與原因 |
|---|---|---|---|---|---|
| 1 | [TedChu021333/taiwan-mahjong-ai](https://github.com/TedChu021333/taiwan-mahjong-ai) | `843754ed3a0c20ba643308dc871d8a526e2eeb4c` | MIT | `rule` 規則式、`ev` 期望值、`nn` 神經網路（guard_plain）、`nnguard` 神經網路＋護欄 | `mc_agent`（模擬到底）：每一步約 1 秒，跑不完；`rl3_0960.pt`：作者自測最好的是 guard_plain＋護欄 |
| 2 | [ShiYu0318/mAIjong](https://github.com/ShiYu0318/mAIjong) | `e8218343cee82d09fbba18513603ebe973c53f42` | Apache-2.0 | `rule` 規則式、`lv5` 規則式＋第 5 級參數 | PPO／DQN：repo 沒有附權重；`SearchAgent`：每次決定約 10 秒 |
| 3 | [fight5566jay/MeowCaTS_1.0](https://github.com/fight5566jay/MeowCaTS_1.0) | `1e6ae5320d5e0d3d3b5d017ff83e05d02b9ba162` | LGPL-2.1 | `flat` 平坦抽樣、`mcts` 樹搜尋（抽樣次數照 repo）；`flat-tenth`、`mcts-tenth`（十分之一） | 四條執行緒的版本：規定一個容器只有一顆 CPU |
| 4 | [ryan910808/mahjong-ai](https://github.com/ryan910808/mahjong-ai) | `731c1ffb024a0b9f27bcb7029a4167e4987c8129` | 未標 | `rule` 規則式、`rulenet` 規則並列時用神經網路（best_v3）、`learn` 自我學習權重（weights_v4）、`rule-quiet` 規則式但不宣告 | `bot.py` 裡較新的實戰判斷：它是螢幕點擊程式，在禁止執行的清單裡 |
| 5 | [0HOVOH0/taiwan-mahjong-web](https://github.com/0HOVOH0/taiwan-mahjong-web) | `26b08b162cd9abf30ab7cc16137021dbfa07c148` | 未標 | `bc` 神經網路（網頁版實際用的）、`teacher` 規則式老師 | 無 |

- 第 5 個專案的引擎在 `qingzhu-py.zip`（sha256 開頭 `2c33f825`），解到 `output/external/qingzhu-py-unpacked/`。
- 權重：`guard_plain.npz` sha256 `a65832de01a5f1facf239216a90e2aa156e6d74e1772a8ddaa878260a7c6b6a7`；`best_v3.npz` sha256 `a9e14f129a1b23a893d93239c5ffaf7f156dbc5b9e28e1a85bec34dd38315e74`。都由 `convert_weights.py` 用 `torch.load(weights_only=True)` 轉出，沒有網路。best_v3 的 numpy 與 torch 前向最多差 7.6e-06。

## 為什麼走 async，不用同步橋接

- `Session` 能用 `scenario`（牌牆、骰子、莊家、圈風、連莊）重播指定的牌局，已驗證（`test/bot-bench/adapters.test.js`）。所以外部機器人不必同步回答，同步橋接 `sync-rpc` 已刪除。
- 但評估沒有直接用 `Session`：它是整將的執行環境，打完指定的局會繼續打沒有指定牌牆的局。改用 `play.mjs` 的 `playDealAsync`，一次只打一局。
- 測試確認 `playDealAsync` 跟 `deal-lab.js` 的 `playDeal`、跟 `Session` 的第一局，結果都完全相同。

## 公平性與轉接

- 外部程式只收到 `payload.mjs` 的中性資料：自己的手牌與公開資訊。對手暗手送 `null`，讀了就會丟錯並計為錯誤。測試把對手暗手、摸牌、暗槓的牌換掉，送出的內容一字不差。
- 別人的暗槓只看得到「有一組」，牌的內容是空的。
- 花牌順序：taiwan-mahjong-ai 與 taiwan-mahjong-web 是梅蘭竹菊，我們是梅蘭菊竹，已對調。
- **`declared_safe` 現在有翻譯**（舊交接寫沒翻譯、會讓防守變弱，已不適用）：宣告聽牌之後被別人打過、沒人胡的牌，可以由公開的出牌順序還原。只有第 1 個專案的 ev／nn／nnguard 會用到。
- 動作對不上合法選項算「不合法」，程式出錯算「錯誤」，兩者都改用保底動作（能胡就胡、打剛摸的牌、吃碰就過），並計入不合法％。

### 抽成一律 0%

使用者規定每一家都假設沒有抽成。計分直接用引擎的 `deltas`（未扣抽成、四家加總為零，`feePercent` 預設 0）。
外部程式的決策裡只有 taiwan-mahjong-ai 的護欄（`agent/safety.py` 的 `RAKE = 0.15`）內建抽成，`nnguard` 執行時改成 0。
它的神經網路是作者用「扣 15% 抽成後的輸贏」訓練的，這點不重新訓練就改不掉。

### 規則不同，誰補了決定

| 專案 | 我們補的決定 |
|---|---|
| taiwan-mahjong-ai | 金牌設為空，永遠不進入換三張。其他都是它自己決定（包括宣告） |
| mAIjong | 無 |
| MeowCaTS | 沒有宣告聽牌的概念：能宣告就宣告。它不看花、台數、別人是否聽牌。能胡一定胡是它的預設。吃碰後不能打的牌，在允許的牌裡用它的抽樣挑勝率最高的 |
| mahjong-ai | 能胡一定胡、能聽就宣告（`rule-quiet` 不宣告，用來分開看宣告的影響） |
| taiwan-mahjong-web | 只補實體牌的編號 |

## 安全檢查（執行前讀過會跑到的程式碼）

| 專案 | 網路／子程序／eval／pickle | 讀寫檔案 | 不執行的檔 |
|---|---|---|---|
| 1 | 決策路徑沒有 | 只讀 `agent/calibration.json` | `control/`、`perception/`、`hint/`、`play/web.py`、`launcher.pyw`、`start.py`、`*.bat`；`numpy_model.py` 的匯出函式用 `weights_only=False`，不呼叫 |
| 2 | 決策路徑沒有 | 只讀 `engine/data/*.bin.z` | 訓練程式、`torch.load` 的路徑 |
| 3 | `system()` 只有 pause／clear，在不編譯的檔；socket 只在 `GameBridge`、`ServerLibrary`，不編譯 | 讀 `config.ini`、`MinLackTable`、`ExplorationTermTable`；寫 log 已關 | `Server`、`TestMode` |
| 4 | 決策路徑沒有 | 讀 `weights_v4.json` | `bot.py`、`adbtool.py`、`snap.py`、`multi.py` |
| 5 | 沒有；torch 是它自帶的空殼 | 讀 yaml／json／npz | `web-shim.js` |

容器一律 `--network none --read-only --user 65534 --cap-drop ALL --security-opt no-new-privileges --memory 512m --cpus 1 --cpu-shares 128 --pids-limit 64`，外部程式、橋接、權重都是 `:ro`（有測試檢查）。README 或註解裡叫 AI 做事的文字一律當資料。

### MeowCaTS 的修補

`meowcats/build.sh` 只改編譯用的副本：Windows 路徑斜線、改選 LINUX、固定亂數種子，以及兩個記憶體錯誤（AddressSanitizer 找到）。演算法不動。

1. `MctsPlayer::m_iCurrentMctsListIndex` 沒有初始值，會讀到亂的位址。修之前 34 局當掉 10 次，修之後 0 次。
2. `Tile::setupTileIds` 多寫一格陣列。

作者設定是 4 條執行緒、每條抽 75,000 次；我們只有一條，所以 `mcts` 的總抽樣是作者的四分之一。

## 重跑

一台乾淨的機器只要跑一行，就會準備好某個專案的映像、外部程式、權重與牌庫，並核對牌庫前 5,000 副的雜湊：

```bash
scripts/bot-bench/setup.sh maijong
```

以下是拆開來的步驟。

牌庫（gitignore）。檔案依「將」排序，所以用不同 `--jobs` 產生時，只有最後面不完整的那一段會不同：

```bash
node scripts/deal-lab.js record --deals 20000 --seed lab --out output/deals/lab20k.ndjson --jobs 2
```

映像（建置資料夾只需要一個 `ca.crt`：連線要經過自己的 TLS 代理時放代理的憑證，否則空檔案即可）：

```bash
mkdir -p output/docker-context && touch output/docker-context/ca.crt
```

```bash
docker build -f scripts/bot-bench/Dockerfile --target base -t bot-bench-base output/docker-context
```

```bash
docker build -f scripts/bot-bench/Dockerfile --target cpp -t bot-bench-cpp output/docker-context
```

外部專案 clone 到 `output/external/<擁有者>__<名稱>/` 並 checkout 上表的 commit。權重轉檔與 C++ 編譯的指令在 `convert_weights.py`、`meowcats/build.sh` 檔頭。

換牌驗證用的牌庫。前 5,000 副（第 2～5001 行）的 sha256 是 `c4f91da231f40b580e8d6a5fd4df635f996ee5478df1c71b057eb625781aa0ae`；舊的 labB 沒有記錄種子，不保證是同一批牌：

```bash
node scripts/deal-lab.js record --deals 6000 --seed labB --out output/deals/labB.ndjson --jobs 2
```

評估與報表（`fast=` 是 A 桌、`standard=` 是 B 桌；中斷後重跑同一行會跳過已完成的段）。小樣本：

```bash
scripts/bot-bench/queue.sh lab20k 300 output/bot-bench/small 2 fast=standard fast=aggressive fast=taiwan-mahjong-ai:rule
```

正式樣本：

```bash
CHUNK=500 scripts/bot-bench/queue.sh lab20k 5000 output/bot-bench/formal 2 fast=standard standard=standard fast=maijong:rule standard=maijong:rule
```

換牌驗證，與前兩名同桌對打（三家依序是主角的下家、對家、上家）：

```bash
CHUNK=500 scripts/bot-bench/queue.sh labB 5000 output/bot-bench/formal 2 fast=standard fast=aggressive standard=standard standard=aggressive standard,aggressive,standard=aggressive aggressive=standard
```

```bash
node scripts/bot-bench/eval.mjs report --base output/bot-bench/small/lab20k-fast-standard.ndjson output/bot-bench/small/lab20k-fast-*.ndjson
```

測試（沒有外部專案、權重或映像時，實際連線的測試會跳過並寫原因）：

```bash
node --test 'test/bot-bench/*.test.js'
```
