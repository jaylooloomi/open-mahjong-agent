# open-mahjong-god：台灣十六張麻將沙盒

在本機就能打的台灣十六張麻將，一個人對三家電腦。牌桌版面依 1150×720 的參考畫面對齊比例，底層邏輯與畫面完全分離，用 DI 容器組裝，可以隨時在「有畫面」與「無畫面」兩種模式之間切換，牌局不中斷。

- 零相依：只用 Node.js 內建功能與瀏覽器原生 ES 模組，不需要 `npm install`。
- 規則：16 張、花牌、留牌、攔胡、過水、聽牌、換牌限制、連莊等，細節見 [docs/rules.md](docs/rules.md)。
- 畫面、牌面、背景、三家人物（原創的動物角色）與配色都是原創；只有版面位置與比例對齊參考畫面，沒有使用任何第三方遊戲的素材。
- 需求整理成的目標與驗收證據見 [docs/goals.md](docs/goals.md)。

<p align="center"><a href="https://cdn.jsdelivr.net/gh/jaylooloomi/open-mahjong-v2@main/docs/media/open-mahjong-intro-zh-TW.mp4"><img src="docs/media/open-mahjong-demo-zh-TW.gif" width="720" alt="動態示範：別家打出白板，按下碰，接著打開看四家手牌，三家的手牌全部翻開"></a><br><sub>▶ 點圖看有配樂的完整影片</sub></p>

## 畫面

| | |
|---|---|
| ![開局配牌完成後的牌桌全景，東風東局，還沒有人打牌，下方是自己的 16 張手牌](docs/images/table-overview.png)<br>開局配牌完成，東風東局，還沒人打牌 | ![別家打出可以碰的牌，被叫的牌放大在左側靠近打牌的上家，能按的按鈕亮起（這裡只有碰）](docs/images/call-prompt.png)<br>別家打出可碰的牌，能按的「碰」亮起 |
| ![自摸胡牌的結算面板，碰白板後自摸 4 條，白板、自摸、花牌、莊家各 1 台，共 4 台，贏得 2,975](docs/images/win-settlement.png)<br>碰白板後自摸，共 4 台，贏得 2,975 | ![開啟看四家手牌後，上家、對家、下家的手牌全部翻開，下方是自己的手牌](docs/images/peek-four-hands.png)<br>看四家手牌：翻開三家手牌，只給你看 |

## 快速開始

**直接開檔就能玩**：雙擊 `index.html`（或在編輯器、App 裡點開）。它是單檔版，所有程式都包在檔案裡，不需要伺服器。

用本機伺服器（需要 Node.js 22 以上）：

```powershell
npm start
```

瀏覽器打開 <http://127.0.0.1:8790/>。`npm start` 會先重新打包 `index.html` 再啟動伺服器。其他指令：

```powershell
npm test
```

```powershell
npm run sim -- --matches 20 --rounds 1 --audit
```

`npm start -- --port 9000` 可以換埠號；`npm start -- --overlay D:/截圖/參考畫面.png` 會把本機的參考截圖放在 `/__overlay.png`（`--overlay`、`--video` 也可以給資料夾，取裡面第一個相符的檔案），畫面預覽頁（<http://127.0.0.1:8790/preview.html>）可以半透明疊上比對。

`npm run sim` 的選項：

| 選項 | 說明 |
| --- | --- |
| `--matches N` | 跑幾將（預設 10） |
| `--rounds N` | 每將幾圈 1..4（預設 1） |
| `--seed TEXT` | 種子；同種子結果完全相同 |
| `--bots A,B,C,D` | 四家電腦等級 `standard`、`basic`、`random` |
| `--audit` | 每一步檢查牌數守恆、張數與輸贏總和 |
| `--log FILE` | 事件寫成 NDJSON |
| `--view text` | 改注入文字畫面，逐行印出打牌過程與每局結果 |
| `--json` | 統計以 JSON 輸出 |

看畫面打牌（截圖認牌、算打法、需要時代點）：`node scripts/open.js` 會開選單，選遊戲和打多大的桌；`node scripts/open.js 神來也` 會開瀏覽器讓你登入，進到遊戲就自動接手；只想看建議就加 `--watch`。用法見 [docs/screen-assist.md](docs/screen-assist.md)，分層與規則見 [docs/refactor.md](docs/refactor.md)。

評估電腦打法（無畫面，預設不看別家手牌）：`node scripts/bot-eval.js --hands 100 --seed eval` 統計前 100 局每家的輸贏、胡牌率、自摸率、放槍率、流局率、平均台數與巡數、宣告聽牌與吃碰的成效，以及放槍當時自己離聽牌多遠。加 `--peek` 改成開著看四家手牌。加 `--old 另一份bots.js --mix new,old,new,old --rotate` 可以讓兩個版本對打並輪換座位，`--by-seat` 分座位列出。

同一批牌局重跑比較（快照庫）：`node scripts/deal-lab.js record --deals 20000 --seed lab --out output/deals/lab.ndjson` 把每一局的牌牆、骰子、莊家與四家的每個動作記下來（可以逐步重建每個畫面）；`node scripts/deal-lab.js replay --file output/deals/lab.ndjson --deal 0 --dump out.ndjson` 重播一局並輸出每一步的完整狀態；`node scripts/deal-lab.js eval --file output/deals/lab.ndjson --variant 另一份bots.js`（或 `--set nearWeight=0.3,...` 改 BLIND 參數）讓新打法輪流坐四個座位、其他三家用目前的電腦，跟同一副牌的原本結果逐局配對比較，運氣差異互相抵銷，幾千局就看得出零點幾個百分點的差別。

### 電腦打法戰績

每局是主角平均每局輸贏的分數（底 500、每台 200）；一將約 23 局。所有實驗的完整數據與結論見 [docs/bot-research.md](docs/bot-research.md)。

#106（差兩張以上往下看兩步）前後，同一副牌比較：

| 桌 | 新版 每局（分） | 舊版 每局（分） | 差 ± 誤差 | 胡牌 | 放槍 |
|---|---|---|---|---|---|
| 標準 ×1 對 只求聽牌 ×3（4 萬局） | **33.1** | 31.2 | +1.9 ± 3.3 | 24.07% | 12.79% |
| 進攻 ×1 對 只求聽牌 ×3（4 萬局） | 31.6 | 28.6 | +3.1 ± 3.4 | 24.32% | 13.80% |
| 只求聽牌 ×1 對 只求聽牌 ×3（2.4 萬局） | 3.8 | 0.0 | +3.8 ± 4.5 | 24.83% | 19.24% |

看得到牌的上限、網路上的高手數值與目前打法：

| 情況 | 每局（分） | 原本 | 胡牌 | 放槍 |
|---|---|---|---|---|
| 看得到四家（電腦偷看，研究用） | +139.3 | 0 | 27.27% | 1.87% |
| ★ 高手數值（網路查到） | — | — | 25～28% | 10～13% |
| 知道已宣告者聽哪張（研究用） | +95.0 | 0 | 25.13% | 8.05% |
| 只知道下家的聽張（研究用） | +29.0 | 0 | 23.65% | 13.14% |
| 目前看不到牌的標準打法（對 3 隻標準） | 0 | 0 | 約 23.3% | 約 15.5% |
| 目前看不到牌的標準打法（對 3 隻只求聽牌） | +33.1 | — | 24.07% | 12.79% |

「原本」是三家對手用目前標準電腦時，原本那一家的每局分數。四家都是同一套程式，所以是 0。高手數值通常來自同桌有較弱對手的牌局，不能直接跟四家實力一樣的數字比。

### 跟網路上的台灣麻將機器人比較

拿五個公開專案放進這個沙盒，跟我們的電腦打同一批牌（2026-12）。**沒有一種打法贏過我們的「標準」**；標準與進攻並列第一，分不出高下。

每桌 20,000 局，**底 100、每台 50、不抽成**（跟上面底 500、每台 200 的表不能直接比）。A 桌＝主角 ×1 對 只求聽牌 ×3，B 桌＝主角 ×1 對 標準 ×3。± 是 1 倍標準誤；胡牌到平均台是 A 桌的數字。

| 打法 | A 桌每局（分） | A 桌與標準的差 | B 桌與標準的差 | 胡牌 | 自摸 | 放槍 | 平均台 |
|---|---|---|---|---|---|---|---|
| **標準（我們）** | **+4.3 ± 1.1** | — | 基準 | 23.82% | 5.29% | 13.06% | 2.38 |
| **進攻（我們）** | **+4.2 ± 1.1** | −0.1 ± 0.4 | +0.2 ± 0.5 | 24.13% | 5.38% | 14.11% | 2.37 |
| [mAIjong](https://github.com/ShiYu0318/mAIjong) 規則式 | +1.7 ± 2.0 | −2.6 ± 2.2 | −7.7 ± 2.3 | 22.70% | 5.29% | 14.61% | 2.54 |
| mAIjong 第 5 級 | +0.3 ± 2.0 | −4.0 ± 2.2 | −8.5 ± 2.3 | 22.68% | 5.28% | 15.20% | 2.55 |
| [taiwan-mahjong-ai](https://github.com/TedChu021333/taiwan-mahjong-ai) 神經網路＋護欄 | −0.4 ± 1.9 | −4.7 ± 2.1 | −7.0 ± 2.2 | 23.35% | 5.33% | 12.65% | 2.16 |
| [mahjong-ai](https://github.com/ryan910808/mahjong-ai) 規則＋神經網路 | −0.5 ± 1.8 | −4.8 ± 2.1 | 沒跑 | 23.79% | 5.54% | 18.84% | 2.54 |
| mahjong-ai 規則式 | −0.7 ± 1.9 | −5.0 ± 2.1 | 沒跑 | 23.79% | 5.50% | 18.73% | 2.51 |
| [MeowCaTS](https://github.com/fight5566jay/MeowCaTS_1.0) 樹搜尋（十分之一抽樣） | −3.3 ± 2.1 | −7.6 ± 2.3 | −15.3 ± 2.3 | 22.96% | 5.51% | 19.16% | 2.51 |
| MeowCaTS 平坦抽樣（十分之一抽樣） | −4.3 ± 2.0 | −8.6 ± 2.3 | −8.1 ± 2.4 | 23.34% | 5.31% | 19.34% | 2.49 |
| taiwan-mahjong-ai 規則式 | −10.2 ± 1.9 | −14.5 ± 2.1 | 沒跑 | 23.18% | 5.32% | 18.96% | 2.12 |

- **主要差在放槍**：mahjong-ai、MeowCaTS、taiwan-mahjong-ai 規則式的胡牌率跟我們接近，放槍卻約 19%，我們約 13%。
- **換一批牌再驗證**：標準與進攻仍打平；A 桌排名最高的外部打法 mAIjong 規則式，兩桌各落後 10 分。
- **只有小樣本的打法**：另外 8 種各跑 1,200 局／桌，6 種明顯落後而排除，包括 [taiwan-mahjong-web](https://github.com/0HOVOH0/taiwan-mahjong-web) 的兩種；MeowCaTS 照作者抽樣次數的 2 種沒有被排除，但沒跑正式樣本。
- **限制**：這些機器人原本是為各自的規則調的，結果只代表在這個沙盒的規則下。「沒跑」是 A 桌已落後超過 2 倍誤差，就不再跑 B 桌。

完整數據與限制見 [docs/bot-research.md](docs/bot-research.md)，安全檢查與重跑方法見 [docs/bot-bench-handoff.md](docs/bot-bench-handoff.md)。

## 怎麼打

| 動作 | 操作 |
| --- | --- |
| 出牌 | 點一下手牌就打出（工具列取消「單擊出牌」可改成先點一下浮起、再點一次才打）；也可以把牌拖到桌面放開打出，放回手牌就取消 |
| 吃、碰、槓、胡、自摸 | 出現按鈕時點選；吃或槓有多種組合時會再列出選項 |
| 聽牌 | 按「聽」，再選一張亮起的牌打出；之後自動摸打 |
| 放棄 | 按「取消」（吃碰回合等於過） |
| 代打 | 畫面左上「代打」或工具列勾選，電腦立刻接手目前這一步；代打中結算面板與一將總結算只停 1 秒就繼續（正在倒數時開代打會直接跳過） |
| 看四家手牌 | 工具列勾「看四家手牌」，畫面上翻開另外三家的手牌與暗槓，只給你看；電腦與代打照樣只看得到自己的牌（研究用的 `node scripts/bot-eval.js --peek` 才讓電腦也看牌：不打會讓別家胡的牌、剩餘張數只算牌牆裡的）。電腦從牌河推測：有人宣告聽牌而自己還差兩張以上時改打安全牌（危險牌才拆牌換現物）（宣告後摸切或別人打過沒胡的牌）、他自己打過的牌、筋、壁或見過的字牌（各種牌的危險度用看得到四家手牌時的真實放槍率校準）；你（真人）沒宣告時，電腦會看你的副露數與連續摸切（牌河記錄每張是摸切還是手切）推測你是否默聽並提防；有人宣告聽牌而自己差一張以內時，估算「胡牌機率 × 這手值多少 − 放槍機率 × 要付多少」挑牌：牌牆剩得多就衝，宣告的人越多、剩得越少就越早收手，放槍要付得多（對方或自己是莊、對方有役牌刻）時也收；差一張時看兩步，挑之後聽張多的打法 |
| 電腦打法 | 工具列的打法選單改另外三家電腦的個性：標準（最快聽牌，依別家進度與勝率估算攻守）、只求聽牌（完全不防守）、進攻（少收手）、保守（有人宣告就收手），選了下一次出牌就生效。無畫面用 `node src/cli/sim.js --bots standard,fast,fast,fast`；要細調某一隻電腦，`createBot('standard', { style: { foldWeight: 1, ... } })` 可覆寫 `src/ai/bots.js` 的任何 `BLIND` 參數（`BOT_STYLES` 是預設的幾種個性） |
| 新的一將 | 每次打開頁面、按「新的一將」都換一副新牌（新種子）；要重打同一將，在種子欄輸入那個種子再按「新的一將」或 Enter |
| 戰況 | 畫面上方「戰況」顯示本將每局結果 |
| 聊天 | 左上聊天鈕打開短句選單，選一句就在你旁邊冒出對話框；電腦吃、碰、槓、聽時也會喊出來 |

出牌限時 15 秒、吃碰限時 8 秒，逾時會不做判斷地打出剛摸的牌或放棄；工具列取消「計時」即可不限時。

打牌特效預設照參考影片畫：打出的牌在出牌那家旁邊放大停一下再飛回牌河（輪到你決定吃碰時一直停著）、最新捨牌的指標上下跳、吃碰槓聽的金字與打牌中的「補花」字、聽牌圓章、別家的出牌倒數圓盤、提示列從右邊滑進來與滑出（按下的鈕暗著）、聽牌後摸到的牌由一隻手拿著，每一局先照影片開場（玩家資訊面板、四輪配牌；第二局起先擲骰、牌牆長出來），胡牌後先播過場再進結算面板，面板收起後全開看牌一會兒；一將結束有總結算、等待配桌與配桌畫面，下一將換一批新對手並先播出場字卡。影片打牌時別家沒有名牌，所以不畫名牌（風位、名字、分數），只留所在地。工具列取消「影片特效」就換回一般的飛牌與「碰！」對話框。

快捷鍵：<kbd>H</kbd> 切換有／無畫面、<kbd>P</kbd> 暫停、<kbd>.</kbd> 暫停時前進一步。

### 照影片自己打

工具列「自己打」選一局劇本（例如「影片第一局」）按「開打」，用影片那一局同一副牌、同樣的骰子、門風與四家資料開一將，你坐下方自己打：

- 開場照影片播抓位、擲骰、配牌，播完才輪到莊家出牌。
- 別家照影片打，想牌的秒數也照影片（倒數圓盤從摸牌起每秒少 1）；你的出牌與吃碰限時照影片（第一、二局 5 秒，第三局起 3 秒）。
- 你每一步跟影片一樣（同種牌打哪一張都算），就一直照影片走；逾時或按代打時照影片那一步。
- 打得不一樣（換打別張、該碰沒碰、聽牌沒宣告……）就離開影片：跳出提示，工具列顯示在影片幾秒離開與原因，之後三家改由電腦判斷（牌牆不變）。
- 跟影片一樣打完時，結尾照影片播胡牌過場、結算與全開看牌，接著進下一局（之後照一般牌局打）。
- 畫面照影片的樣子：場次、四家的名字與幣分戰、所在地、聽牌圓章；沒有沙盒的名牌與頭像光暈。

主控台可用 `sandbox.playScript('video-hand1')` 開打、`sandbox.guideState()` 看還照著影片嗎。

## 兩種模式

| | 有畫面（rendered） | 無畫面（headless） |
| --- | --- | --- |
| 畫面 | 畫布 1150×720 邏輯座標 | 不繪製（NullView） |
| 節奏 | 依速度倍率停頓 | 全速，定時讓出執行緒 |
| 你的座位 | 自己操作（可代打） | 電腦代打 |

切換方式：工具列「有畫面／無畫面」、快捷鍵 <kbd>H</kbd>、畫面右上角模式鈕，或在主控台執行 `sandbox.setMode('headless')`。切換時同一將、同一局繼續進行；正在等你決定的那一步由電腦接手，切回有畫面後從下一步起又由你操作。

Node 端的 `npm run sim` 用的是同一個 Session，只是容器裡只註冊無畫面模式。

## 架構

![重構後的架構：應用使用主控，主控只透過介面做事，網站、電腦打法、畫面、作業系統各自實作介面](docs/architecture.svg)

主控只認得介面，不認得任何網站。要多支援一個網站，只要在 `sites/` 加一個資料夾實作 `SiteAdapter`，主控和電腦打法都不用改。

| 應用 | 怎麼開 | 用哪個主控 |
| --- | --- | --- |
| 自己打牌 | 打開 `index.html`，或 `npm start` | 牌局 `Session` |
| 模擬對局 | `npm run sim` | 牌局 `Session` |
| 看畫面打牌 | `node scripts/open.js 神來也`：開視窗讓你登入，看到遊戲就自動接手 | 看畫面主控 `Controller` |
| 沙盒驗證 | `node scripts/sandbox-verify.js --match 1` | 看畫面主控 `Controller` |

| 介面 | 負責什麼 | 定義在 | 誰實作 |
| --- | --- | --- | --- |
| `SiteAdapter` | `read()` 把截圖讀成桌面狀態 `TableState`；`locate()` 把意圖 `Intent` 換成要點的位置；讀不到就回 `null`，不猜 | `src/live/table-state.js` | `sites/godcome`、`sites/sandbox` |
| `Io` | 截圖、點擊、滾輪、時鐘、紀錄、提示框 | `src/live/controller.js` | `scripts/live.js` 用 `platform/windows` 組成；測試換成假的 |
| `Brain` | 看畫面時，輪到自己或別人打牌要做什麼 | `src/live/decide.js` | `src/live/brain.js`（`src/assist` 記牌，`src/ai` 算打法） |
| `Agent` | 一個座位的決定 | `src/ai/bots.js` | `src/ai` 的電腦、`src/runtime/human.js` 的真人 |
| `ViewPort` | `present()` 畫出最新狀態 | `src/core/contracts.js` | `src/view` 的畫布、不繪製、文字畫面 |

看畫面主控的規則與各階段進度見 [docs/refactor.md](docs/refactor.md)。

```
src/
  core/      規則引擎（純函式與同步狀態機，不碰 DOM、計時器）
    tiles.js analysis.js scoring.js rules.js engine.js match.js rng.js contracts.js
  ai/        電腦玩家（只讀 Observation，回傳合法 Action）
  runtime/   Session（牌局迴圈）、人類操作控制、排程器、紀錄、不變量稽核
  view/      畫面層：Frame → 場景（純函式）→ 畫布；點擊 → HitTarget
  di/        DI 容器、token、兩種模式的組態
  browser/   瀏覽器組裝點與工具列
  cli/       無畫面模擬指令
  live/      看畫面打牌的主控（純函式，不認得任何網站）
  assist/    看畫面時的記牌與建議，沙盒畫面的辨識
  vision/    影像工具：讀字、比對牌面、找色塊
platform/    開視窗、截圖、點擊、紅框（只有這裡碰作業系統）
sites/       每個網站一個轉接層：畫面 → 牌桌狀態，要做的事 → 點哪裡
scripts/
  serve.js   本機靜態伺服器（零相依）
  build.js   打包單檔版 index.html（零相依）
  live.js    看畫面打牌的進入點，用法見 docs/screen-assist.md
  bot-bench/ 跟外部麻將機器人比較（外部程式只在 Docker 裡跑），用法見 docs/bot-bench-handoff.md
dev.html     開發版頁面：直接載入 src/ 的 ES 模組，改程式後重新整理即可（需經 npm start）
index.html   單檔版：npm run build 由 dev.html 與 src/ 產生，可直接開檔
preview.html 畫面預覽：逐一檢視各種局面（需經 npm start）
```

改了 `src/` 或 `dev.html` 之後執行 `npm run build`（`npm start` 也會自動執行）；`npm test` 會檢查 `index.html` 是否為最新。打包器把每個模組包成一個函式、import／export 改成模組表上的取用，分層與 DI 結構不變。

牌局（`Session`）的資料只往一個方向流：

```
HandEngine / Match ──observe()──▶ Observation ─┐
                                               ├─▶ Frame ──▶ ViewPort.present()
HumanController ───────────────▶ UiState ──────┘
畫面點擊 ──hitTest()──▶ HitTarget ──▶ Session.handleHit() ──▶ Action ──▶ HandEngine.submit()
```

- `core` 與 `ai` 不 import 任何畫面或執行環境的程式碼；`view` 只讀契約資料（`src/core/contracts.js`），不會改牌局狀態。這些規則由 `test/architecture.test.js` 掃描 import 自動檢查。
- `Session` 不 import 任何畫面或排程的具體實作，只拿到建構參數：`agents`、`modeProvider(mode) → {view, scheduler}`、`eventLog`、`clock`。

### DI 組態

```js
import { Container } from './src/di/container.js';
import { registerCore, registerHeadless } from './src/di/profiles.js';
import { TOKENS, viewToken } from './src/di/tokens.js';

const c = new Container();
registerCore(c, { mode: 'headless', humanSeat: null, viewer: -1, matchLimit: 5, rules: { rounds: 1 } });
registerHeadless(c);

// 換掉任何一層：在 resolve session 之前重新註冊該 token
c.register(TOKENS.agents, () => [myAgent, ...threeBots]);
c.register(viewToken('headless'), () => ({ name: 'mine', present(frame, events) { /* ... */ } }));

await c.resolve(TOKENS.session).start();
```

瀏覽器組裝點（`src/browser/main.js`）多呼叫一次 `registerRendered(c, { createView })` 提供畫布；有畫面模式的畫布在第一次切過去時才建立。

| token | 內容 |
| --- | --- |
| `config` | 沙盒設定（模式、種子、人類座位、速度、規則覆寫…） |
| `clock` | 時鐘，測試可換假時鐘 |
| `matchFactory` | `({seed, rules}) => Match` |
| `botFactory` | `(seat) => Agent` |
| `human` / `humanAgent` | 人類操作狀態機、人類座位的 Agent |
| `agents` | 四個座位的 Agent |
| `eventLog` | 事件紀錄 |
| `auditor` | 不變量稽核（`audit: true` 時啟用） |
| `view:rendered` / `view:headless` | 兩種模式的畫面 |
| `scheduler:rendered` / `scheduler:headless` | 兩種模式的節奏 |
| `modeProvider` / `session` | 模式切換、牌局迴圈 |

## 比例與座標

畫面一律用 1150×720 的邏輯座標排版（`src/view/layout.js`），畫布再依視窗等比例縮放；工具列勾「1:1」則固定為 1150×720 CSS 像素。手牌、副露、花牌、牌架、四面牌牆、桌框、動作按鈕、可吃碰時放大的那張牌、倒數、剩餘張數、地區標籤、莊家標記、聊天鈕等位置都依參考畫面量測，逐項數值與量法見 [docs/reference-measurements.md](docs/reference-measurements.md)。

- 牌牆依莊家擲的骰子開門，從牌頭摸、從牌尾補花補槓，留牌整墩變暗。
- 左右兩家的牌架照參考畫面畫成連續的斜帶（米色牌頂、牌背、垂直接縫），接縫位置用透視公式擬合量到的值。
- 可以吃碰時，那張牌從牌河移到桌面上方放大，手牌只亮用得到的牌；倒數最後三秒變紅並閃一圈紅光。

倒數圓盤固定在桌面中央（輪到別家倒數時，圓盤外緣有箭頭指向那家）；左右兩家的牌河每排 6 格，牌河再長也不會被圓盤蓋住。

想自己比對：工具列「疊圖 → 選圖」載入本機的參考截圖，調整透明度疊在牌桌上（圖片只在瀏覽器內使用，不會上傳或存進專案）。

## 給外部程式的 API

頁面載入後有 `window.sandbox`：

| 方法 | 說明 |
| --- | --- |
| `getState()` | `{status, frame}`：目前狀態與畫面資料 |
| `getGroundTruth()` | 畫面上每張牌、按鈕、數字的種類與邏輯座標（給影像辨識比對） |
| `setMode('rendered' \| 'headless')` | 切換模式 |
| `act(action)` | 以程式送出你的動作，例如 `{type:'discard', tile: 37}`、`{type:'pass'}` |
| `newMatch({seed, rounds, scenario})` | 重開一將；`scenario` 可固定第一局的莊家、配牌與摸牌順序（見下方） |
| `playScript(id)` `guideState()` | 照影片自己打（見上方「照影片自己打」）與它的狀態：`{onTrack, done, left}` |
| `pause()` `resume()` `step()` `setSpeed(x)` `setAutoPlay(bool)` | 控制節奏 |
| `captureFrame()` | 目前畫面 PNG（Blob） |
| `getLog()` | NDJSON 事件紀錄 |

### 固定牌序重現局面

```js
// 你當莊，配牌已聽 9 條，第一張摸到東；之後三家依序摸 1s、1s、1s，你再摸 2s
sandbox.newMatch({
  seed: 'ready-demo',
  scenario: { dealer: 0, hands: ['1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4p 5p 6p 9s'], draws: 'E 1s 1s 1s 2s' },
});
```

`hands[s]` 是座位 s 的配牌（最多 16 張，可只寫部分），`draws` 是開局後依序從牌頭摸到的牌，`back` 是依序從牌尾補到的牌；其餘位置依種子洗亂補滿。牌的寫法：`123m` 萬、`456p` 筒、`789s` 條、`E S W N` 東南西北、`C F P` 中發白、`f1`..`f8` 春夏秋冬梅蘭菊竹。程式端可直接用 `src/core/wall.js` 的 `buildWall()`。

### 事件紀錄

一行一筆 JSON：

```
{"t":"event","match":1,"hand":3,"seq":57,"type":"discard","seat":2,"tile":91,"data":{"ready":false}}
{"t":"decision","match":1,"hand":3,"seat":0,"kind":"claim","action":{"type":"pong"},"by":"玩家"}
{"t":"handEnd","match":1,"hand":3,"seed":"demo","result":{"type":"win","winner":0,"tai":5,...}}
{"t":"matchEnd","match":1,"seed":"demo","scores":[4300,-1200,-2600,-500],"hands":17}
```

牌 id：一般牌 `id = 牌種 × 4 + 第幾張`（0..135），花牌 136..143；牌種編號見 `src/core/tiles.js`。同一個種子、同樣的決定會得到完全相同的紀錄。

## 測試

`npm test` 涵蓋：向聽數與聽牌（含隨機交叉驗證）、台數計算、行牌限制（攔胡、過水、換牌、上家明槓、吃碰後開槓、海底剩三張）、搶槓、槓上開花、八仙過海、七搶一、數百局隨機牌局的牌數守恆與輸贏總和、DI 容器、人類操作流程（吃的組合、聽牌、逾時、代打接手）、模式中途切換、暫停與單步、命令列模擬、畫面層的版面與點擊區域，以及：

- 分層：掃描 `src/` 的 import，邏輯層不碰畫面、DI 與瀏覽器物件（`test/architecture.test.js`）
- 畫面與牌局一致：以 DI 換上檢查用畫面跑完整牌局，每一幀比對手牌、副露、牌河、花牌、剩餘張數（`test/integration/render-consistency.test.js`）
- 單檔版打包與 `index.html` 是否為最新（`test/build.test.js`）
- 外部機器人的轉接：翻譯、看不到對手暗手、篩選標準；沒有 Docker 映像時，實際連線的測試會跳過（`test/bot-bench/`）
