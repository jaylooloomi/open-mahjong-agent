# 分派給各 agent 的工作

先讀 `CLAUDE.md`、這個資料夾的 `README.md`、`docs/jp-agent.md`。全程用繁體中文。

## 每個人都要遵守

**Git**：基底是 `research/riichi-strategy-bench`（由 `main` 的 `89d1f006905c1def180025e7308257cf390f14b5` 開出）。先 `git fetch origin && git checkout -B <自己的分支> origin/research/riichi-strategy-bench`。只 push 自己的分支；不 force-push、不碰 `main`、不碰別人的分支、**不開 PR**。commit 訊息結尾 `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`。不提交 `doc/`、`output/`、token、個人 email（用 GitHub 的 noreply 信箱）。

**可以改的檔案**，只有這些（`<名稱>` 是自己的專案）：
- `scripts/riichi-lab/bench/entrants/<名稱>.json`
- `scripts/riichi-lab/bench/adapters/<名稱>/**`
- `scripts/riichi-lab/bench/setup/<名稱>.sh`
- `test/riichi-bench/<名稱>.test.js`
- `scripts/riichi-lab/bench/notes/<名稱>.md`（報告）
- `scripts/riichi-lab/bench/data/<名稱>-*.jsonl`（試跑成績）

共用介面、`src/`、`docs/` 都不要改。共用介面或引擎有錯，就在報告裡寫重現步驟。

**公平**
- 只能用介面給的資訊；不可以讀引擎、牌山或別家手牌。
- 用專案原本的預設參數，不調參數、不改它的演算法。必須改原始碼才能跑（例如拿掉介面相依）時，改動做成 `setup` 腳本裡的步驟，並在報告逐項列出。
- 專案沒有處理的決定，用最簡單的固定規則補，回答要帶 `fill`，報告寫清楚規則和佔決定次數的比例。
- 不合法、當掉、超時、錯誤合計要在 0.1% 以下；修不好就在報告標明「結果不可靠」和原因。
- 沒有實際跑過的數字不可以寫。做不到就直說做不到和原因。

**授權與安全**
- GPL、AGPL 的程式碼不可以複製進 repo（包括改寫、貼一段）；只能由 `setup` 抓到 `output/riichi-ext/` 當獨立程序跑。沒有標示授權的不用。轉接自己寫的部分是 MIT，只透過程序介面溝通；如果轉接一定要和 GPL 程式載入同一個執行環境，在報告說明。
- 執行外部專案之前先讀它的安裝腳本；不給任何 token 或帳密。
- 不連線、不登入、不操作雀魂、天鳳或任何線上遊戲，不研究躲避偵測。
- `--jobs` 不超過 `nproc`。
- 網路擋住時，寫明擋了什麼、需要開放哪個網域。

## A 類：接進來比（mahjong-helper、alphajong、akagi）

1. 讀原始碼，確認它有沒有自己的策略、能不能離線執行，並記下版本 SHA 與授權。沒有自己策略的，改照 C 類處理：寫報告說明依據，不硬湊。
2. `setup/<名稱>.sh`：抓到固定的 commit、安裝、編譯。要能重複執行；Linux 一定要能跑，Windows（Git Bash）盡量也能。
3. 轉接程式與登記檔。狀態、宣告牌型、點數、巡數、手切摸切都要傳對；專案本來會用到的資訊不要漏給（漏給會讓它變弱，對它不公平）。
4. 測試：赤五、白發中編號、吃碰槓、立直、和牌、流局；看不到的牌換掉時決定不變；同一個種子重跑結果一樣。外部專案沒裝時測試要跳過，不能失敗。
5. 找至少 5 個局面，把轉接的答案和專案原本介面的答案對照，確認沒有接錯，寫進報告。
6. 試跑：`--b basic` 和 `--b majiang` 各 100 場，`--seed smoke`，存到 `data/<名稱>-basic-smoke.jsonl`、`data/<名稱>-majiang-smoke.jsonl`；報告寫每次決定耗時、出錯次數、`fill` 比例、跑多久。太慢就寫實際跑了幾場。
7. `npm test` 通過，commit、push。

### mahjong-helper
https://github.com/EndlessCheng/mahjong-helper（MIT，Go）。要用**它原版的建議**來打，不是我們 `standard` 移植的那部分。看它給玩家的輸出是怎麼排序的（牌效率、綜合評分、有人立直時的危險度），照「一個完全聽它建議的人」來打：它推薦切哪張就切哪張。吃碰、立直、槓、防守如果它有建議就照做，沒有的才補規則並標 `fill`。要寫一個 Go 主程式常駐，放 `adapters/mahjong-helper/`，用它的套件。`util` 測試有兩個原本就失敗（`TestBest2`、`TestQ300`），報告說明影響。

### alphajong
https://github.com/Jimboom7/AlphaJong（GPL-3.0，雀魂瀏覽器腳本）。用假的遊戲介面餵牌局，在獨立的 node 程序裡跑，讓它自己的主流程做決定（包括吃碰、立直、棄和）。它的程式碼不進 repo；假介面自己寫。注意它可能有時間相依或非同步，要能同步等到答案，而且結果可重現。

### akagi
https://github.com/shinkuan/Akagi（Apache-2.0）。先確認：有沒有內建 AI、內建 AI 是什麼（規則還是模型）、模型從哪來和授權、能不能離線單獨跑。能就接進來比；內建模型的來源與授權不清楚就不用。

## B 類：要有模型（`models` 分支）

Mortal（https://github.com/Equim-chan/Mortal，AGPL-3.0）、MahjongCopilot（https://github.com/latorc/MahjongCopilot，GPL-3.0）。查證：作者有沒有公開模型；有沒有來源清楚、授權允許使用的公開模型；MahjongCopilot 自己有沒有策略，還是只接模型。不自己訓練，不用來路不明的模型。找得到合格的模型才照 A 類接進來。每個結論都附原始碼（固定到 commit 的網址加行號）或文件連結。報告：`notes/models.md`。

## C 類：應該是工具（`tools` 分支）

逐一確認用途，附固定到 commit 的原始碼或文件連結：
- https://github.com/Equim-chan/mjai-reviewer
- https://github.com/kobalab/Majiang（它的電腦是不是就是 majiang-ai，版本差多少）
- https://github.com/MahjongRepository/mahjong
- https://github.com/747929791/majsoul_wrapper
- https://github.com/smly/RiichiEnv（有沒有附打法或模型；能不能拿來核對這個比賽）
- https://github.com/kobalab/majiang-core

如果發現哪個其實有自己的策略，照 A 類的標準說明能不能比，先不要接。另外用 RiichiEnv 現有的核對（`scripts/riichi/env-trace.js`、`env-check.py`）跑一次，寫下結果。報告：`notes/tools.md`。

## 報告格式

`notes/<名稱>.md`：結論（能不能比、為什麼）→ 專案版本 SHA、授權 → 策略怎麼運作（用自己的話，不貼 GPL 程式碼）→ 轉接怎麼做、補了哪些決定、改了什麼 → 對照局面 → 試跑數據 → 重現指令 → 限制與沒解決的問題。
