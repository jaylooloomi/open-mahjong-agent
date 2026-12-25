# 日本麻將：可以用的開源專案

整體規劃見 [jp-plane.md](jp-plane.md)。後續再開發，這裡先記下找到的東西。資料取自各專案的 GitHub 頁面與說明（2026-12-25），**都還沒有實際裝起來跑過**；星星數、更新日期會變。

## 狀態：先研究，再決定怎麼做

還沒決定用哪一個，也還沒開始開發。先把下面這幾個專案研究過，再確定做法。

## 優先研究的專案

依星星數排序（2026-12-25）：

| 專案 | 星星 | 授權 | 用途 | 要弄清楚什麼 |
|---|---:|---|---|---|
| [mahjong-helper](https://github.com/EndlessCheng/mahjong-helper) | 2354 | MIT | 雀魂、天鳳助手 | 牌效率和危險度怎麼算，能不能搬來當防守的基礎 |
| [Mortal](https://github.com/Equim-chan/Mortal) | 1655 | AGPL-3.0 | 很強的 AI，沒有公開模型 | 自己訓練要多少牌譜、時間、顯示卡；有沒有合法可用的模型 |
| [mjai-reviewer](https://github.com/Equim-chan/mjai-reviewer) | 1277 | Apache-2.0 | 用 AI 檢討牌譜 | 能不能拿來替我們的打法評分 |
| [Akagi](https://github.com/shinkuan/Akagi) | 1198 | Apache-2.0 | 雀魂、天鳳即時建議與自動打 | mjai 機器人怎麼接；內建 AI 多強、能不能單獨拿出來用 |
| [MahjongCopilot](https://github.com/latorc/MahjongCopilot) | 1114 | GPL-3.0 | 雀魂逐步指導與自動打 | 自動打和進下一場的流程（只看做法，不複製程式） |
| [電脳麻将 Majiang](https://github.com/kobalab/Majiang) | 748 | MIT | 完整的網頁日麻 | 畫面要顯示哪些東西；規則開關有哪些 |
| [mahjong](https://github.com/MahjongRepository/mahjong) | 503 | MIT | Python 算分 | 已經用來核對算分，見「已經寫了一部分」 |
| [majsoul_wrapper](https://github.com/747929791/majsoul_wrapper) | 469 | MIT | 雀魂自動化工具包 | 看圖找按鈕的做法，2023 年後沒更新，現在還能不能用 |
| [AlphaJong](https://github.com/Jimboom7/AlphaJong) | 448 | GPL-3.0 | 雀魂瀏覽器腳本 | 不用模型的打法怎麼評估攻守（只看想法，不複製程式） |
| [RiichiEnv](https://github.com/smly/RiichiEnv) | 123 | Apache-2.0 | 大量模擬對局 | Windows 裝不裝得起來、一秒能跑幾局；能不能核對我們的規則 |
| [majiang-core](https://github.com/kobalab/majiang-core) | 82 | MIT | 規則、算分、牌局流程 | 跟我們的介面差多少；規則開關夠不夠 |
| [majiang-ai](https://github.com/kobalab/majiang-ai) | 29 | MIT | 規則寫出來的打法 | 多強；一手要算多久；能不能只給它看得到的牌 |

目前的初步想法（研究後可能改變）：先看 majiang-core 和 majiang-ai，因為同樣是 JavaScript、MIT，今年都有更新，也是「電脳麻将」實際在用的核心和 AI；看重強度再研究 Mortal。看畫面、點擊、帳號、選單用本專案現有的，不採用抓封包的做法（理由見「風險」）。

## 天鳳、雀魂專用的工具

| 專案 | 星星 | 授權 | 最近更新 | 做什麼 | 怎麼拿到牌局 |
|---|---:|---|---|---|---|
| [mahjong-helper](https://github.com/EndlessCheng/mahjong-helper) | 2354 | MIT | 2022-06 | 雀魂、天鳳助手：牌效率、危險度、手切摸切。Go | 改寫網頁程式，把操作送到本機 |
| [Akagi](https://github.com/shinkuan/Akagi) | 1198 | Apache-2.0 | 2026-12 | 即時建議與自動打。支援雀魂、天鳳、一番街、ホロじゃん。Rust | 內建瀏覽器讀連線內容，或代理伺服器 |
| [MahjongCopilot](https://github.com/latorc/MahjongCopilot) | 1114 | GPL-3.0 | 2025-03 | 雀魂逐步指導、自動打、自動進下一場。Python | 沒細查 |
| [majsoul_wrapper](https://github.com/747929791/majsoul_wrapper) | 469 | MIT | 2023-06 | 雀魂自動化工具包：**輸出是看圖找按鈕、用滑鼠點**，這部分跟本專案最像 | 代理伺服器抓封包 |
| [AlphaJong](https://github.com/Jimboom7/AlphaJong) | 448 | GPL-3.0 | 2024-11 | 雀魂瀏覽器腳本，不用機器學習，模擬幾巡選最好的一手。JavaScript | 在遊戲網頁裡執行 |
| [tenhou-python-bot](https://github.com/MahjongRepository/tenhou-python-bot) | 209 | MIT | 2023-07，已封存 | 天鳳機器人，作者說只供參考 | 直接連天鳳伺服器 |
| [Akagi-NG](https://github.com/Xe-Persistent/Akagi-NG) | 90 | AGPL-3.0 | 2026-12 | Akagi 的另一個改寫版，雀魂 | 內建瀏覽器或代理伺服器 |
| [majsoulrpa](https://github.com/Apricot-S/majsoulrpa) | 28 | 自訂，用之前要讀 | 2026-12 | 雀魂操作框架，**只給友人場和全員同意的比賽用** | 讀連線內容 |

## 打法（AI）

| 專案 | 星星 | 授權 | 最近更新 | 備註 |
|---|---:|---|---|---|
| [Mortal](https://github.com/Equim-chan/Mortal) | 1655 | AGPL-3.0 | 2025-09 | 深度強化學習，最多專案拿來接。**作者沒有公開訓練好的模型**，要自己訓練 |
| [kanachan](https://github.com/Cryolite/kanachan) | 347 | 沒標示，先當作不能用 | 2026-11 | 用雀魂牌譜訓練的框架；不附資料也不附模型 |
| [akochan](https://github.com/critter-mj/akochan) | 301 | 自訂，用之前要讀 | 2022-07 | Mortal 之前常用的 AI，C++ |
| [Epsilon](https://github.com/KoutaChan/Epsilon) | 65 | GPL-3.0 | 2026-12 | Java，有四人、三人版 |
| [Mortal-Policy](https://github.com/Nitasurin/Mortal-Policy) | 60 | AGPL-3.0 | 2025-09 | Mortal 的另一種訓練方式 |
| [majiang-ai](https://github.com/kobalab/majiang-ai) | 29 | MIT | 2026-09 | 規則寫出來的打法，不用模型檔，最容易接 |
| [Akagi-MjaiBot-Mortal](https://github.com/shinkuan/Akagi-MjaiBot-Mortal) | 13 | AGPL-3.0 | 2026-05 | 把 Mortal 包成 mjai 機器人，目錄說明列有模型檔；模型從哪來、能不能用要再查 |

## 規則、模擬、素材

| 專案 | 星星 | 授權 | 用途 |
|---|---:|---|---|
| [電脳麻将 Majiang](https://github.com/kobalab/Majiang) | 748 | MIT | 完整的網頁日麻，沙盒畫面可以參考。[試玩](https://kobalab.net/majiang/) |
| [riichi-mahjong-tiles](https://github.com/FluffyStuff/riichi-mahjong-tiles) | 628 | 公有領域 | 日麻牌面向量圖（含赤寶牌要再確認） |
| [mahjong](https://github.com/MahjongRepository/mahjong) | 503 | MIT | Python 算分、向聽 |
| [mjai-reviewer](https://github.com/Equim-chan/mjai-reviewer) | 1277 | Apache-2.0 | 用 AI 檢討牌譜，可以拿來看打法哪裡不好 |
| [RiichiEnv](https://github.com/smly/RiichiEnv) | 123 | Apache-2.0 | Rust 模擬環境，Python 介面 |
| [mjai 規格整理](https://github.com/Cryolite/mjai) | 16 | 沒標示 | mjai 訊息格式的說明 |

[mjai.app](https://github.com/smly/mjai.app) 的舊網站已公告在 2026-04-30 關閉，不要照舊教學接。

## mjai：接別人的 AI 用的共同格式

很多日麻 AI 都講同一種格式：一行一個 JSON，從標準輸入收牌局事件，從標準輸出回答要做什麼。

```json
{"type":"tsumo","actor":0,"pai":"6p"}
{"type":"none"}
```

好處是**換 AI 不用改我們的程式**，而且對方是獨立程序：它當掉不會拖垮我們，授權也分得比較清楚。Akagi 就是用這種方式把 AGPL 的 Mortal 隔在另一個程序裡。

## 日麻和台麻怎麼切開

規則、打法、看畫面打牌、影片重播都分在各自的資料夾；共用的程式（牌桌畫面、牌局流程、聲音、主控、沙盒頁面）不引用任何一種麻將。日麻的東西一律新增，不改台灣麻將的檔案：

| 日麻新增 | 對應的台灣檔案 | 內容 |
|---|---|---|
| `src/core/riichi/` | `src/core/taiwan/` | 規則、算分、牌局 |
| `src/ai/riichi/` | `src/ai/taiwan/` | 打法 |
| `src/live/riichi/`、`src/assist/riichi/` | `src/live/taiwan/`、`src/assist/taiwan/` | 看畫面打牌時的記牌、合法動作、決定 |
| `sites/<日麻網站>/` | `sites/godcome/` | 認牌、按鈕位置；轉接層寫 `game: 'riichi'` |

只有兩個登記表認識每一種麻將，各加一筆就好：`src/di/packs.js`（沙盒、模擬）、`src/live/games.js`（看畫面打牌）。沒寫是哪一種，就是台灣麻將。

`test/architecture.test.js` 會擋：

- 台灣包和日麻包互相引用
- 登記表以外的共用程式引用任何一包

另外 `test/golden/` 有台灣麻將固定牌局的標準答案，任何改動只要讓台灣麻將打出不同的結果就會失敗。

**做日麻時共用畫面還要擴充的地方**（現在只有台灣麻將的東西，沒有引用台灣的規則）：

- 牌桌畫面：立直棒、寶牌、赤寶牌；結算面板現在寫的是台數；牌牆的墩數已經跟著牌數，但位置是照 18 墩量的
- 真人操作：立直、九種九牌的按鈕；結果只記一位贏家，日麻可以一炮多響
- 主控的保護規則（`src/live/policies/`）：是照台灣線上平台的經驗寫的，要逐條看適不適用

## 風險

- **封號**：Akagi 的說明寫明帳號被停用由使用者自己負責，AlphaJong 寫明沒有額外準備時封號風險很高。這裡只做研究，先在自己的沙盒跑；要上線上平台之前，先讀該平台的使用條款。
- **不採用躲避偵測的做法**：有些專案教人換掉遊戲程式來避免被封，不跟。
- **只看畫面**：上面的工具多半抓連線封包或改遊戲網頁，跟本專案「只看螢幕」的原則不同，只借用規則、打法和找按鈕的想法。
- **授權**：MIT、Apache-2.0 保留聲明就能用；GPL、AGPL 的程式不要複製進來，要用就當獨立程序；沒標示授權的不能用。

## 已經寫了一部分

分支 `feat/riichi-rules`（未合併、已暫停）有自己寫的日麻規則：

- 算分：跟 Python 的 `mahjong` 比對 100,000 手隨機牌，役、符、點數全部一致
- 牌局引擎（立直、振聽、寶牌、流局）：寫完但**沒有測試，也還沒確認能完整打完**

## 研究完要決定的事

研究時每個專案都記下：裝不裝得起來、實際跑出來的結果、授權能不能用、適不適合。然後決定：

1. **規則**：用 `feat/riichi-rules`、majiang-core，還是別的？同一批牌局兩邊都跑，比結果再選
2. **打法**：先用現成的規則型打法、用 mjai 接外部 AI，還是自己寫？
3. **評估**：用什麼比較打法強弱（模擬對局、AI 檢討牌譜）
4. **範圍**：只做沙盒，還是也要做線上平台的看畫面建議

決定之後才開始開發，而且照上面「怎麼切開」的位置新增檔案。

## 研究結果（2026-12-25，實際安裝與執行）

研究用的外部專案放在 `output/riichi-ext/`（不進 git）。

### majiang-core（kobalab，MIT，v1.4.1）

- **裝得起來**：`npm install` 204 個套件，約 4 秒；`npm test` 1026 passing，約 6 秒。第一次執行曾在 `test/game.js:1461` 出現一次失敗，之後重跑沒有重現，尚未找到原因，要留意是否不穩。
- **規則開關**：`Majiang.rule(參數)` 回傳完整規則物件，日麻的開關都有：場數（一局戦到一荘戦）、赤牌、喰い替え、連荘方式、最大同時和了（頭ハネ／ダブロン／トリロン）、一発、裏ドラ、カン裏、役満複合、數え役満、切り上げ満貫、流し満貫、ノーテン罰等。
- **盲打**：遊戲訊息會把其他人的手牌清成空字串再送給每位玩家（`lib/game.js:264`），資料層面是盲打。
- **沒有內建打法**：`Player` 是訊息驅動的基底類別，沒有 `select_dapai` 之類的預設行為，要自己寫或接 majiang-ai。
- **授權**：MIT，沒有問題。

### majiang-ai（kobalab，MIT，v1.3.0）

- **裝得起來**：`npm install` 166 個套件；`npm test` 215 passing，約 2 秒。
- **依賴**：宣告依賴 `@kobalab/majiang-core ^1.3.4`，它的 clone 裡附的是 1.3.4；本專案鎖定 1.4.1 一起用，測試通過。
- **打法只用公開資訊**：手牌只看自己的；玩家手上的 `shan` 只有剩餘張數和寶牌指示牌（`majiang-core/lib/board.js`），沒有牌山內容；其餘由 `suanpai.js` 從公開事件（打牌、副露、寶牌指示）累積，符合「只看得到的牌」。沒有讀取其他人的手牌。
- **速度**：四家 AI 跑 20 場半莊（`node dev/testplay.js -t 20`）約 13 分鐘，共 219 局、9,995 次切牌。一場約 39 秒、一局約 3.5 秒，平均每次切牌約 0.08 秒。
- **授權**：MIT。

### 這次的實作（`feat/riichi-impl`）

- `scripts/riichi-lab/rule.js`：`riichiRule(覆寫)`，只接受列出的日麻開關，拼錯的鍵直接報錯。
- `scripts/riichi-lab/match.js`：`playRiichiMatch({ players, rule })`，用 majiang-core 的 `Game` 跑完一場，回傳排名、點數、手數。
- `test/riichi/match.test.js`：4 個測試，包括四家 AI 打完一局戦（場数 0）、點數總和為 0（容差 0.05，因為 majiang-core 回傳的是 `toFixed(1)` 字串）。
- `package.json`：新增 `@kobalab/majiang-core@1.4.1`、`@kobalab/majiang-ai@1.3.0`（精確版本）。
- **沒有放進 `src/`**：`test/architecture.test.js` 規定 `src/` 零外部相依，放進 `src/core/riichi` 會被擋下。這個決定要你定（見下面）。
- 驗證：`npm test` 1584 pass、0 fail；`npm run build` 成功。

### 還沒做的

- 沒有接遊戲畫面、沒有接任何網站、沒有 `sites/` 的日麻設定。
- 沒有比較 `feat/riichi-rules` 的規則引擎和 majiang-core 的結果。
- 沒有評估打法強弱（只跑了 20 場確認能完整跑完，沒有統計勝率或分數）。

## 要你決定的事（實作前先定）

1. **majiang-core 放哪裡**：(a) 留在 `scripts/riichi-lab/` 當研究工具，遊戲程式不碰；(b) 放進 `src/`，要先放寬「零外部相依」的架構測試；(c) 把 MIT 的程式碼複製進 `src/`（要保留版權聲明）。目前採 (a)，這是可逆的選擇。
2. **規則來源**：用 majiang-core 的規則，還是 `feat/riichi-rules` 自己寫的規則？兩邊可以跑同一批牌局比結果。
3. **打法來源**：majiang-ai（規則型，MIT，已能跑）、Mortal（AGPL，要用就當獨立程序，還要自己訓練），還是自己寫？
4. **範圍**：這一輪只要「能完整跑完、有測試」，還是要接到遊戲畫面與網站？解耦已經合併（`refactor/decouple`，#205），接畫面要照上面的表新增 `src/live/riichi/`、`src/assist/riichi/`、`sites/<網站>/`，各在 `src/di/packs.js`、`src/live/games.js` 登記一筆；牌桌的立直棒、寶牌、一炮多響等還要擴充。
