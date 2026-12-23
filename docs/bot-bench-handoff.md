# 網路上的台灣麻將機器人驗證：交接（進行中）

分支：`bot-bench-cloud`。狀態：**只完成第 1 個專案的前置工作，沒有跑出任何比較數字。** 不開 PR。
接手者請先讀 `CLAUDE.md` 與 `docs/bot-research.md`（量法、過去數據、「不要重複做」的清單）。

## 五個專案

| # | 專案 | commit SHA | 授權 | 狀態 |
|---|---|---|---|---|
| 1 | TedChu021333/taiwan-mahjong-ai | `843754ed3a0c20ba643308dc871d8a526e2eeb4c`（2026-12-16 的 commit） | MIT | 已 clone 到 `output/external/`（不進 repo）；讀過決策程式；轉接寫到一半，**尚未執行、尚未測** |
| 2 | ShiYu0318/mAIjong | 未取得 | Apache-2.0 | 未開始 |
| 3 | fight5566jay/MeowCaTS_1.0 | 未取得 | LGPL-2.1 | 未開始（需 Docker 內 g++ 編譯） |
| 4 | ryan910808/mahjong-ai | 未取得 | 未標 | 未開始 |
| 5 | 0HOVOH0/taiwan-mahjong-web | 未取得 | 未標 | 未開始；引擎在 `qingzhu-py.zip` |

## 第 1 個專案：已讀的檔與安全檢查

- 讀過：`agent/rule_agent.py`、`agent/shanten.py`（import 鏈）、`game/rules.py`、`game/tiles.py`、`game/win.py`、`game/scoring.py`、`agent/safety.py`（只看讀取的欄位）。
- 安全 grep 結果：決策路徑（上面那些模組）沒有 `subprocess`、`socket`、`urllib`、`os.system`、`eval`、`exec`、`pickle`、`open(`、`os.` 呼叫。
- 需要注意的：`training/model.py`、`training/numpy_model.py`、`tests/test_numpy_model.py` 用 `torch.load(..., weights_only=False)`，**不在決策路徑上，不得載入**；`eval/opponents.py`、`eval/search_check.py` 用 pickle 做快取。規則式打法不需要任何權重（`models/*.pt` 不要碰）。
- 不跑的檔：`control/`、`perception/`、`hint/`、`play/web.py`、`launcher.pyw`、`start.py`、`install.bat`、`start.bat` 等螢幕、點擊、瀏覽器相關程式。
- 授權是 MIT，但依任務規定仍不把它的程式碼、權重、圖片放進 repo；repo 內只放我們自己寫的轉接程式。

## 已寫好（commit 內）

- `scripts/bot-bench/sync-rpc.mjs`、`sync-rpc-worker.mjs`：同步 RPC。牌局迴圈（`playDeal`）是同步的，所以 decide 必須同步回傳；做法是 worker 執行緒跟常駐子程序（Docker 裡的 Python）通訊，主執行緒用 `Atomics.wait` 等待。**沒有測過。**
- `scripts/bot-bench/taiwan-mahjong-ai/translate.mjs`：
  - `buildPayload(obs, req)`：只用座位看得到的資訊。對手暗手 `hand` 一律送 `null`，牌牆順序不讀，只用剩餘張數。
  - `toOurAction(res, req)`：把它的動作對回我們的合法選項；對不上就回 `null`（計入不合法）。
  - `fallbackAction(req, obs)`：能胡就胡；摸牌後打剛摸的牌；吃碰時過。

## 還沒寫

- Python 容器端（`scripts/bot-bench/taiwan-mahjong-ai/server.py`）：要用 `sys.path.insert(0, '/ext')`，`python -I`，只用標準函式庫（它的規則式打法不需要 numpy）。建 `GameState`，對手 `hand` 設為 `None`（若它去讀會丟錯，被計為錯誤，不會悄悄用假資料）；動作對應：`DISCARD`→discard、`DECLARE`→discard+ready、`WIN`→tsumo/ron、`KONG`→kong/selfkong、`PUNG`→pung、`CHOW`→chow、`PASS`→pass。
- Docker 啟動參數：`--network none --read-only --user 65534 --cap-drop ALL --security-opt no-new-privileges --memory 512m --cpus 1 --cpu-shares 128 --pids-limit 64`，外部專案與 bridge 目錄都掛 `:ro`。`python:3.12-slim` 已拉過（本機）。
- 單元測試（`test/bot-bench/`）：翻譯、花牌、風牌、吃碰方向、公平性（換掉隱藏資訊後送出內容相同）、fallback、不合法比例。**還沒有任何測試檔。**
- 評估驅動（`scripts/bot-bench/eval.mjs`）：A 桌 `外部 ×1 對 fast ×3`，對照 `標準 ×1`、`進攻 ×1` 對同樣三家；B 桌 `外部 ×1 對 標準 ×3`。每次決定秒數、不合法比例都要記。
- 小樣本（每種 300～500 副）與正式樣本（每桌 5,000 副以上）；牌庫在雲端用 `node scripts/deal-lab.js record --deals 20000 --seed lab --out output/deals/lab20k.ndjson` 重產，不要從使用者本機複製。
- 第 2～5 個專案。
- 同桌對打確認（前兩名加上我們的標準、進攻）。

## 已知的坑（寫轉接時一定要注意）

1. **花牌順序不同**：它的花牌是 春夏秋冬梅蘭竹菊（34–41），我們是 春夏秋冬梅蘭菊竹。`translate.mjs` 的 `FLOWER_MAP` 已處理（我們的 40↔41 對調）。
2. **風牌編號**：它的 東南西北中發白 是 27–33，我們的 `wind` 是 0–3。翻譯時 `roundWind = 27 + obs.match.roundWind`，`seatWinds = 27 + seat.wind`。
3. **牌種編號一致**：萬（0–8）、筒（9–17）、條（18–26）、字（27–33）兩邊相同；我們的 `tile id = kind*4 + copy`，取 kind 用 `kindOf`。
4. **規則不同，要列出誰補決定**：
   - 它有金牌（`gold_tiles`）與換三張（SWAP 階段）；我們沒有。翻譯時金牌為空，永不進入 SWAP。
   - 它的 `declared_safe`（宣告後別人打出的安全牌）沒有翻譯，設為空；這會讓它的防守變弱，要在報告中說明。
   - 暗槓的牌別人看不到，翻譯時 `tiles` 設為空（只保留槓的存在）。
   - 它的 `forbidden` 只在「吃碰後」生效；我們的 `forbiddenDiscards` 來自引擎，直接沿用。
5. **「吃碰後」的判斷**：`claimed` 用「這一巡是 turn、沒有摸牌、且有從別家拿來的副露」判斷。
6. **不合法比例門檻**：超過 1% 要先修轉接，不能拿來下結論。
7. **它不宣告聽牌的規則**：它有 `DECLARE` 動作，我們用 `ready` 旗標對應；若它的條件與我們不同，要寫進結果。

## 接下來的步驟（建議交給雲端 Opus 5.6 接手）

1. 寫 `server.py`、Docker 啟動器、`eval.mjs`，並補上 `test/bot-bench/` 的測試（含公平性測試）。
2. `npm test` 全過；動到 `src/` 才跑 `npm run build`（目前沒有動 `src/`）。
3. 在雲端用 `deal-lab.js record` 產生 lab20k 牌庫，先跑 300～500 副的小樣本，檢查不合法比例與每次決定秒數。
4. 小樣本沒問題後，依序跑 A 桌、B 桌正式樣本（每桌 5,000 副以上，背景執行）。
5. 把結果寫進 `docs/bot-research.md` 的新段落，依每局輸贏（絕對分數）排序，附上胡牌%、自摸%、放槍%、平均台、差異與誤差、局數、每次決定秒數、不合法%。
6. 第 2～5 個專案依序做；沒有權重就只測規則式打法，寫清楚，不得自己訓練來冒充。
7. 完成後開 PR 到 `jaylooloomi/open-mahjong-v2` 的 `main`，不要合併。
