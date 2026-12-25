# CLAUDE.md

給所有在這個專案工作的 Claude（本機、雲端、Agent Team）共同遵守的規則。

## 溝通
- 一律用**繁體中文**回覆。
- 檔案用 **LF** 換行、**UTF-8** 編碼。

## 定位
- 核心價值是**麻將自動駕駛**：只看畫面替使用者打牌；打法有數據、容易加遊戲。沙盒是練習和驗證的工具。
- 純供學術研究，切勿用於真實賭博；README 的聲明不能拿掉。
- `README.md`（中文）和 `README.en.md`（英文）內容要一起改。

## 開發與驗證
- 改完程式跑 `npm test`；動到 `src/` 之後再跑 `npm run build`。
- 電腦打法只改**不看牌（blind）模式**的程式；看牌（peek）路徑不要動。
- 只在自己的 worktree 裡工作，不要寫入其他 worktree，也不要讀其他本機專案。

## Git 與 PR
- 暫存用：`git add -A -- src test docs index.html dev.html riichi.html riichi.dev.html scripts sites platform README.md README.en.md .gitignore CLAUDE.md`
- **不要 commit `doc/` 資料夾**（`docs/` 要 commit）。
- 不要 force-push；不要印出 token。
- main 有新進度時，把 main merge 進來，兩邊內容都保留。
- commit 訊息結尾：`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- PR 內文結尾：`🤖 Generated with [Claude Code](https://claude.com/claude-code)`
- PR 開在 `jaylooloomi/taiwan-mahjong-agent`，base 是 `main`。

## 開啟遊戲
- 使用者說「開始玩」「開啟遊戲」，沒說是哪個遊戲或打多大：在背景跑 `node scripts/open.js`，會開選單讓使用者選遊戲（神來也、明星三缺一、沙盒、日麻沙盒，和幾款還沒支援的日本麻將）和模式（越大越大、只打最小）。
- 使用者說「開啟神來也」「開啟明星三缺一」「開啟沙盒」：在背景跑 `node scripts/open.js <名稱>`。它會開遊戲專用的瀏覽器視窗（整個蓋住也能打，但不能縮到最小）讓使用者自己登入，看到遊戲畫面就自動接手打；跑起來後繼續看紀錄（`output/live/<網站>/live.log`）。
- 使用者說「開啟日麻沙盒」：在背景跑 `node scripts/open.js 日麻沙盒`。這是練習用的，使用者自己玩，不會自動接手；程式開著當伺服器，關掉它網頁就連不上。
- 選單可以存多組帳號，每個遊戲各有一份；只存名稱和瀏覽器的登入狀態。沒錢進桌會自動換同一個遊戲的下一個帳號。
- 帳號、密碼只由使用者自己輸入，不要代填、不要問、不要記。
- 明星三缺一還沒有轉接層，現在只會開視窗。
- 停下來：`node scripts/live.js --site godcome --stop`。

## 電腦打法實驗
- **動手前先看 `docs/bot-research.md`**，避免重做已經失敗過的實驗。
- **每個實驗不論成敗都要記錄**到 `docs/bot-research.md`：設定、數據、結論。
- 評估工具：`node scripts/deal-lab.js eval --file output/deals/<牌庫> --set k=v --jobs N --limit N`
  - 先用 `lab20k` 調參數，再用 `labB` 驗證。
- **通過標準**：每局輸贏（EV）提升超出誤差，而且放槍率沒有明顯上升。
- **通過就直接套用**：新參數設為預設、加測試、跑 `npm test` 和 `npm run build`、開 PR 並合併，不用再問。
- 新參數預設關閉；沒通過的實驗參數維持關閉或移除。

## 回報格式
- 依**每局輸贏（分數，絕對值）**排序，不要換算成台。
- 同時列出絕對的 胡牌％、自摸％、放槍％、平均台數，以及和原本的差異與誤差。
- 預設兩桌對照：「標準 ×1 對 只求聽牌 ×3」和「進攻 ×1 對 只求聽牌 ×3」。

## 執行資源
- 電腦資源有限：模擬用 `--jobs 40` 以內，長時間實驗放背景跑。
- **不要一次結束所有 node.exe**；只結束自己啟動的程序（依命令列比對）。
