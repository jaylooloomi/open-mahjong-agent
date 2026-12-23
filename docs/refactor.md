# 重構規則：看畫面打牌支援多個網站

目標：把「看畫面打牌」拆成**跟網站無關的主控**和**每個網站一份的轉接層**。
現在支援沙盒與神來也，之後加明星三缺一時，只新增 `sites/mingxing/`，不改主控、不改電腦打法。

狀態：進行中。每完成一個階段，更新最後面的「進度」表。

用詞：**必須**＝不符合就不能合併；**應該**＝有理由可以不照做，但要寫在 PR 裡。

---

## 1. 現況與問題（2026-12-23 盤點）

| # | 問題 | 實際情況 |
|---|---|---|
| P1 | 主控有兩套 | 沙盒用 `scripts/assist.js`，神來也用 `scripts/real/play.mjs`，修好一邊另一邊不會跟著好 |
| P2 | 神來也主控是一整塊 | `play.mjs` 418 行、很多行超過 200 字；截圖、辨識、決策、保護、大廳、廣告、點擊、紀錄混在一個迴圈 |
| P3 | 座標寫死 | 手牌、按鈕、狀態列、牌河、放大圈、聽標記、莊家方塊散在十幾個檔案，全部只對 1053×812 有效 |
| P4 | 同樣的事重複做 | 底台、寄幣、剩餘張數各有一套切字比對；場次、圈風門風、自摸、再玩一局各有一套字形比對 |
| P5 | 換電腦跑不起來 | 標註、樣板、回歸截圖都在 `output/real/`（不進 repo） |
| P6 | 程式兩份 | `output/real/` 與 `scripts/real/` 靠手動複製同步 |
| P7 | 按下去就當成功 | 按槓、報聽時馬上改記住的手牌與副露；沒按成，後面的判斷全錯 |
| P8 | 誤按、漏按都是實戰才發現 | 主控不能離線測，只有辨識有回歸測試 |
| P9 | 紀錄是純文字 | 分析輸贏要用文字比對去撈 |

可以直接沿用：`src/core`（規則、引擎）、`src/ai`（電腦打法）、`src/assist` 的 `Tracker`／`Advisor`／`legal.js`。

---

## 2. 目標架構

```
src/core  src/ai  src/runtime  src/view      不動
src/assist/                                  Tracker、Advisor、legal（沿用）
src/vision/      新  純像素運算：glyph.js 白字切字與比對、tiles.js 牌面比對、color.js、blob.js
src/live/        新  純邏輯：
                       table-state.js   統一桌面狀態
                       phase.js         畫面狀態機
                       memory.js        一局的記憶（手牌、副露、牌河、聽牌手）
                       policies/        保護規則，一條一個檔
                       decide.js        狀態＋記憶 → 意圖
                       confirm.js       按完之後確認有沒有成功
sites/           新  godcome/（神來也） sandbox/（沙盒） mingxing/（明星三缺一，之後）
platform/windows/新  截圖、點擊、浮層、視窗大小（由 scripts/assist 搬來）
scripts/live.js  新  唯一的執行入口，把上面組起來
test/live  test/vision  test/sites
```

### 相依規則

| 層 | 可以 import |
|---|---|
| `src/vision` | 無 |
| `src/live` | `core`、`ai`、`assist` |
| `sites/*` | `src/vision`、`src/live`（只限型別與 `table-state.js`）、`src/core`、`platform/png.js`（讀樣板） |
| `sites/sandbox` | 另外可以用 `src/assist`（沙盒畫面的辨識本來就在那裡） |
| `platform/*` | node 內建模組、`src/assist/image.js`（圖的格式） |
| `scripts/live.js` | 全部 |

- R1. 新增的 `vision`、`live` 層**必須**登記到 `test/architecture.test.js` 的 `ALLOWED`。`src/` **必須**維持不用 `node:` 內建模組；讀檔、執行緒、寫紀錄放在 `scripts/`、`platform/` 或 `sites/`。
- R2. `src/live` 裡**不得**出現網站名稱、座標、顏色值或樣板。用測試掃描擋下。
- R3. 網站之間**不得**互相 import。兩個網站都要用的東西移到 `src/vision` 或 `src/live`。
- R4. 時間、亂數、截圖、點擊一律由外面傳入，`src/live` 裡**不得**直接呼叫 `Date.now()` 或 `setTimeout`，這樣才能離線重播。

---

## 3. 統一介面

### 3.1 桌面狀態 TableState

座位一律：0 自己、1 下家、2 對家、3 上家。牌一律用 `1m`…`9s`、`E S W N C F P`、花 `f1`…`f8`。

```js
/** 讀不到就是 null，不可以猜一個值，也不可以拿舊值充數 @template T @typedef {{ value: T|null, score: number }} Read */

/**
 * @typedef {Object} TableState
 * @property {number} at                       截圖時間（毫秒）
 * @property {'lobby'|'pick'|'table'|'handEnd'|'matchEnd'|'popup'|'unknown'} screen
 * @property {Read<string[]>} hand             不含剛摸的牌；個別認不出的牌記 '?'
 * @property {Read<string>} drawn
 * @property {Read<Meld[]>[]} melds            四家
 * @property {Read<string[]>[]} rivers         四家
 * @property {Read<string[]>[]} flowers        四家
 * @property {Read<{seat:number, tile:string}>} lastDiscard
 * @property {Read<number>} wall               還能摸幾張
 * @property {Read<number>} roundWind
 * @property {Read<number>} seatWind
 * @property {Read<{seat:number, streak:number}>} dealer
 * @property {Read<boolean>[]} ready           四家是否報聽
 * @property {Read<{base:number, perTai:number}>} stakes
 * @property {Read<number>} coins
 * @property {Button[]} buttons
 */

/** @typedef {{type:'chow'|'pong'|'kong'|'concealedKong'|'addedKong', tiles:string[]}} Meld */

/** @typedef {{action:'chow'|'pong'|'kong'|'ready'|'win'|'pass'|'again'|'close'|'pickTable'|'cancelAuto',
 *             lit:boolean, x:number, y:number, score:number}} Button */
```

- S1. 「沒有」和「讀不到」**必須**分開：沒有副露是 `[]`，讀不到是 `null`。
- S2. 轉接層只回報**這一張截圖**看到的。沿用上次、連續兩次才算、副露只增不減，全部由 `memory.js` 處理。
- S3. 按鈕**必須**帶自己的位置，主控不知道有幾種按鈕排法。

### 3.2 網站轉接層 SiteAdapter

```js
/**
 * @typedef {Object} SiteAdapter
 * @property {string} id
 * @property {{title:string, width:number, height:number}} window
 * @property {Partial<Rules>} rules             交給 createRules()，含 feePercent
 * @property {{autoClick:boolean, timing:Timing}} defaults
 * @property {(im:Image, want:Field[]) => Promise<TableState>} read     只讀 want 指定的欄位
 * @property {(intent:Intent, state:TableState) => Click[]|null} locate 找不到回 null，不可以回猜的位置
 */
```

- A1. 每個網站**必須**有這些檔：`index.js`（介面）、`layout.js`（全部座標與區域）、`rules.js`、`assets/`（樣板）、`regress.json`。
- A2. 座標**只能**寫在 `layout.js`，用具名的區域，例如 `layout.statusBar`、`layout.hand.slots`。
- A3. 位置**應該**用「搜尋區域＋字形或形狀」找，固定座標只當搜尋起點。按鈕**必須**至少有兩種認法（顏色、字形），避免網站改色就失效。
- A4. 慢的欄位（副露、牌河）放背景執行緒，**不得**擋住出牌。
- A5. 規則不確定的項目寫 `null` 並列在 `rules.js` 開頭；還有 `null` 時不得打開自動點擊。

### 3.3 意圖 Intent

主控只輸出意圖，不輸出座標，也不拿顯示文字來判斷動作。

```js
/** @typedef {{type:'discard', tile:string, ready:boolean, fromDrawn:boolean} | {type:'chow', tiles:string[]}
 *  | {type:'pong'|'kong', tile:string} | {type:'concealedKong'|'addedKong', tile:string|null}
 *  | {type:'win'|'pass'|'again'|'close'|'pickTable'|'cancelAuto'} | {type:'wait', reason:string}} Intent */
```

---

## 4. 主控流程

```
截圖 → read() → memory.update() → phase → decide() → policies → locate() → 點擊 → confirm()
```

### 4.1 畫面狀態

| 狀態 | 做什麼 | 要讀的欄位 |
|---|---|---|
| `lobby`／`pick` | 選設定好的底台；找不到就不點 | buttons、stakes、coins |
| `waiting` | 等別人，更新牌河與副露 | 全部（背景） |
| `claim` | 胡／槓／碰／吃／不要 | buttons、lastDiscard、wall |
| `myTurn` | 自摸／暗槓／加槓／打牌／報聽 | hand、drawn、buttons |
| `afterClaim` | 吃碰後打一張 | hand、buttons |
| `ready` | 只有胡、暗槓、加槓、摸打 | drawn、buttons |
| `handEnd`／`matchEnd` | 記錄輸贏、再玩一局 | coins、stakes、buttons |
| `popup` | 關閉；付費按鈕一律不按 | buttons |
| `unknown` | 不點，存截圖 | — |

- F1. 狀態**必須**由 `phase.js` 一個函式決定，其他地方不得自己判斷「現在是不是輪到我」。
- F2. `claim` 要搶時間：**不得**等手牌重讀，直接用記憶裡的手牌。

### 4.2 按完要確認

- C1. 手牌、副露、聽牌手**必須**等確認動作成功才改，不得在點擊當下就改。
- C2. 確認依據寫在 `confirm.js`：

| 動作 | 成功的依據 |
|---|---|
| 打牌 | 自己牌河多一張，或剛摸的牌消失 |
| 吃碰槓 | 自己副露多一組（加槓是碰變成槓） |
| 報聽 | 出現報聽標記，或聽鈕消失且牌已打出 |
| 胡 | 進入 `handEnd` |
| 不要 | 按鈕列消失 |

- C3. 沒確認到就重試，最多 2 次，每次**必須**重新截圖、重新找位置。仍失敗就記一筆並存截圖，不得改記憶。

---

## 5. 保護規則

一條一個檔，都是純函式 `(intent, state, memory, now) => intent`，依表格順序執行。
這些都是實戰吃過虧的，搬移時**一條都不能少**，每條**必須**有測試重現當時的情況。

| # | 規則 | 來源 |
|---|---|---|
| G1 | 自摸：手牌加摸牌真的湊成胡才按 | 把加槓當胡，拆掉 789筒 |
| G2 | 胡別人的牌：手牌讀得完整但沒聽牌，不按 | 10:05，拆掉 789筒 |
| G3 | 按胡後 3 秒內不按「不要」 | 09:03 |
| G4 | 報聽後暗槓：手上三張同牌、槓完聽的牌不變才槓 | 09:46，6筒 |
| G5 | 報聽後槓鈕亮、手上有刻子、還沒看到摸牌：等 1.5 秒再決定 | 09:56，7條 |
| G6 | 報聽後加槓：摸到碰過的牌就槓 | 10:37，5筒 |
| G7 | 報聽狀態只有在聽鈕真的按成後才成立 | 聽牌後誤打 3筒、誤碰 3條 |
| G8 | 換局（剩餘張數變多）時清掉上一局的記憶 | 新局沿用舊手牌，9條、6條沒吃 |
| G9 | 副露連續兩次讀到才算；同一局內只增不減 | 副露誤認 |
| G10 | 吃碰後手牌讀不全：用吃碰前的手牌扣掉用掉的兩張 | 吃完卡住，紅中被代打 |
| G11 | 底台不是設定值：不選桌、不按再玩一局 | 誤進 120底60台、1000/500 |
| G12 | 付費、儲值、升級 VIP 的按鈕一律不按 | 促銷彈窗 |
| G13 | 截圖失敗：等 2 秒重試，不結束程式 | 視窗縮小當掉 |
| G14 | 寄幣低於設定下限：打完這局就停 | 新增 |
| G15 | 畫面顯示「取消代打」：先按掉再繼續 | 被切成代打 |

- G4～G6 的現況是用猜的（例如 G6 只看「手上沒刻子、有橘色亮鈕」）。改寫後**必須**用記憶裡的副露與摸到的牌確認，確認不了才退回目前的做法。
- 保護規則**不得**改電腦打法。打法只在 `src/ai` 的不看牌（blind）路徑調整，並照 `docs/bot-research.md` 的流程驗證。

---

## 6. 影像工具

- V1. 所有讀字（底台、寄幣、剩餘張數、場次、圈風門風、自摸、再玩一局）**必須**共用 `src/vision/glyph.js`，網站只提供區域與樣板。
- V2. 讀不出來回 `null`，**不得**回最像的那個。每個讀取器都要有門檻，並檢查第一名和第二名差多少。
- V3. 影像函式**必須**是純函式：輸入像素與樣板，不讀檔。
- V4. 效能不得退步，以 `play.mjs` 目前的速度為準：手牌約 0.3 秒、自己副露與上下家副露約 0.2 秒、對家副露約 0.15 秒。
- V5. 換掉舊的讀取器之前，**必須**先讓新舊兩版跑同一批截圖，輸出完全一樣才刪舊的；有差異就逐張人工判定。

---

## 7. 樣板與截圖

- D1. 執行需要的樣板**必須**進 repo（`sites/<網站>/assets/`），乾淨 clone 之後不需要 `output/` 就能啟動。
- D2. 截圖進 repo 前**必須**裁掉瀏覽器外框（分頁、網址、書籤），並遮掉帳號名稱、頭像與場次代碼。
- D3. 樣板存成裁好的小圖或向量，每個網站總量**應該**在 5 MB 以內。
- D4. 回歸測試的截圖只留每筆案例要讀的區域，裁切後放進 repo；放不進去的留在 `output/`，並在測試輸出明確寫出跳過幾筆，不得默默略過。神來也 117 筆全部放得進去（84 張，6.3 MB；加上樣板略超過 5 MB，因為牌河與副露需要原尺寸的像素）。
- D5. 資料夾位置由參數或環境變數指定，程式裡**不得**寫死 `output/real/`。

---

## 8. 紀錄

- L1. 主控的紀錄是 NDJSON，一行一筆，寫到 `output/live/<網站>/<日期>.ndjson`。

```json
{"t":"decision","at":0,"hand":12,"phase":"myTurn","state":{},"intent":{"type":"discard","tile":"7s"},"policies":["G2"],"ms":310}
{"t":"confirm","at":0,"hand":12,"intent":"kong","ok":true,"tries":1}
{"t":"handEnd","at":0,"hand":12,"coins":[2538,2238],"stakes":[100,50],"ready":false,"winner":null,"dealtIn":null}
```

- L2. 被保護規則改掉的決定，**必須**記下是哪一條、原本要做什麼。
- L3. 看不出來的欄位寫 `null`（例如誰放槍），不得推測後當成事實寫入。
- L4. 給人看的中文訊息由紀錄轉出來，分析工具只讀 NDJSON。
- L5. 紀錄與截圖不進 repo，也不得包含其他玩家的帳號名稱。

---

## 9. 測試

| 種類 | 內容 | 何時跑 |
|---|---|---|
| 單元 | `phase`、`memory`、`confirm`、每條保護規則 | `npm test` |
| 辨識回歸 | 每個網站的 `regress.json`，神來也目前 117 筆 | `npm test`（有截圖的部分） |
| 重播 | 一串 TableState 餵給主控，比對輸出的意圖 | `npm test` |
| 沙盒端到端 | 主控看沙盒畫面打完整將，跟直接接後端的決定比對 | 改主控的 PR |
| 實戰 | 由使用者決定時機 | 階段 5 之後 |

- T1. 修實戰問題**必須**先加一筆會失敗的重播測試，再改程式。
- T2. 搬移程式的 PR **不得**同時改行為；發現錯誤另開 PR。
- T3. 不得為了通過測試而刪除案例或放寬門檻。答案標錯時可以改，但要在 PR 說明。

---

## 10. 執行階段

每個階段一個以上的 PR，每個 PR 都要能單獨退回。

| 階段 | 內容 | 完成條件 | 依賴 |
|---|---|---|---|
| 0 | 盤點基準：記下目前速度，挑出實戰紀錄當重播素材 | 基準數字寫進本文件 | — |
| 1 | 只留一份程式：樣板裁切進 repo、資料夾改參數、刪掉 `output/real` 的程式 | 乾淨 clone 能啟動；回歸 117/117 | 0 |
| 2 | 座標集中到 `sites/godcome/layout.js` | 其他檔案沒有座標；輸出不變 | 1 |
| 3 | 建 `src/vision`，合併讀字工具 | 新舊輸出一致；速度不退步 | 1 |
| 4 | 定義 TableState，把神來也包成 `read()`／`locate()` | 欄位都有回歸案例 | 2、3 |
| 5 | 建 `src/live`，拆 `play.mjs`，加上按完確認與 NDJSON | G1～G15 都有測試；重播結果一致，差異逐筆說明 | 4 |
| 6 | 沙盒轉接層，`scripts/assist.js` 改用同一套主控 | 沙盒打完整將，跟後端決定的一致率不低於現況 | 5 |
| 7 | 刪掉 `play.mjs` 與舊 `assist.js` 主控 | 沒有程式再引用 | 6 |
| 8 | 明星三缺一 | 見下一節 | 7 |

- 階段 2 和 3 可以平行做，各自一個 worktree。4、5、6 必須照順序。
- 階段 5 先讓新主控「只看不點」，跟舊主控看同一批畫面比對，一致後才切換。
- 實戰程式正在跑時，**不得**直接改它正在用的檔案；在 worktree 改好、合併後，等不是自己回合再重開。

### 每個 PR 的檢查

1. `npm test`、辨識回歸全過；動到 `src/` 再跑 `npm run build`。
2. 沒有新的寫死座標、網站名稱、`output/` 路徑。
3. 沒有個人資料、帳號、截圖外框。
4. 更新本文件的進度表。

---

## 11. 加入新網站（以明星三缺一為例）

開始前先回答，答案寫進 `sites/mingxing/rules.md`：

- 幾張牌、底台、台數表、花牌、連莊、過水、報聽後能不能槓、有沒有抽成。
- 是網頁、App 還是模擬器？視窗能不能固定大小、背景能不能截圖與點擊。

步驟：

1. **只收截圖**：大廳、每種按鈕、吃多選、報聽、暗槓／加槓、胡／自摸、結算、彈窗，各至少 3 張，照 D2 裁切。
2. 寫 `layout.js`、標註樣板、建 `regress.json`。
3. 寫 `rules.js`；規則引擎不支援的台數或規則，另開 PR 加進 `src/core`，預設值不變。
4. 實作 `read()`，每個欄位至少 10 筆案例，手牌逐張正確率 99% 以上。
5. 實作 `locate()`，用截圖驗證，不實際點。
6. **建議模式**跑至少 50 局，人工核對沒有錯誤動作。
7. 使用者同意後，開自動點擊。

驗收：這個網站的 PR **不需要**改 `src/live` 的邏輯。需要改，代表介面設計有缺，先開 PR 修介面，並確認神來也與沙盒的測試仍全過。

---

## 12. 不做的事

- 不改電腦打法、不改看牌（peek）路徑。
- 不重寫牌局引擎，不改沙盒畫面。
- 不換程式語言，不引入執行期套件（維持零相依）。
- 不做躲避網站偵測的功能（假裝真人的延遲、滑鼠軌跡等）。

---

## 13. 進度

| 階段 | 狀態 | PR | 備註 |
|---|---|---|---|
| 0 盤點基準 | 完成 | #149 | 速度見下表；重播素材用錄下來的實戰畫面（存在 `output/`，不進 repo） |
| 1 只留一份程式 | 完成 | #149 | 乾淨 clone（沒有 `output/`）`npm test` 893/893，含神來也 117 筆 |
| 2 座標集中 | 完成 | #150 | 座標、顏色只在 `sites/godcome/layout.js`，用 `test/sites/rules.test.js` 擋 |
| 3 建 `src/vision` | 完成 | #150 | 2010 張截圖、29 種讀取，新舊輸出逐項相同；`scripts/real` 的 23 支舊讀取器刪掉 |
| 4～8 | 未開始 | | |

### 階段 0 的速度基準

舊讀取器單執行緒、同一台電腦（當時 CPU 約九成忙碌，絕對值偏慢）量的中位數，之後新舊要在同樣條件下一起量：

| 讀取 | 毫秒 | 讀取 | 毫秒 |
|---|---|---|---|
| 手牌（實戰分 6 條執行緒） | 2489 | 上家放大圈（吃牌用） | 189 |
| 對家副露 | 146～280 | 再玩一局 | 222 |
| 上家／下家副露 | 140／145 | 100 底 50 台那一列 | 1289 |
| 自己副露 | 51 | 自摸兩個字 | 53 |
| 牌河 | 65 | 廣告關閉鈕 | 42 |
| 場次兩個字 | 38 | 其他（底台、寄幣、剩餘張數、花、按鈕…） | 各 10 以下 |

### 階段 3 的速度

新舊讀取器在同一台電腦、同樣忙碌的情況下量的中位數（毫秒，單執行緒）：

| 讀取 | 舊 | 新 | 讀取 | 舊 | 新 |
|---|---|---|---|---|---|
| 對家副露 | 231 | 178 | 再玩一局 | 222 | 59 |
| 上家副露 | 140 | 129 | 自摸兩個字 | 53 | 15 |
| 下家副露 | 145 | 99 | 關閉鈕 | 42 | 8 |
| 自己副露 | 51 | 45 | 100 底 50 台那一列 | 1289 | 914 |
| 牌河 | 65 | 62 | 圈風 | 7 | 2 |
| 場次兩個字 | 38 | 16 | 手牌（不分執行緒；61 張逐張交替量） | 2275 | 2154 |
