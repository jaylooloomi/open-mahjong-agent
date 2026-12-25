<div align="center">

<img src="docs/media/moonlit-panda.png" width="860" alt="概念圖：紫藍月夜下，白色小熊貓躍向三張懸浮的麻將桌。">

# 🀄 open-mahjong-agent

**麻將自動駕駛：只看畫面，就能替你打麻將。**

選遊戲、選帳號、按開始。它自己進桌、看牌、出牌，沒錢了自己換下一個帳號。

<img alt="用途: 僅供學術研究" src="https://img.shields.io/badge/%E7%94%A8%E9%80%94-%E5%83%85%E4%BE%9B%E5%AD%B8%E8%A1%93%E7%A0%94%E7%A9%B6-c0392b">
<img alt="版本: 0.1.0" src="https://img.shields.io/badge/%E7%89%88%E6%9C%AC-0.1.0-1f6feb">
<img alt="測試: 1500+ 通過" src="https://img.shields.io/badge/%E6%B8%AC%E8%A9%A6-1500%2B%20%E9%80%9A%E9%81%8E-2ea043">
<img alt="相依套件: 0" src="https://img.shields.io/badge/%E7%9B%B8%E4%BE%9D%E5%A5%97%E4%BB%B6-0-2ea043">
<img alt="Node.js: 22+" src="https://img.shields.io/badge/Node.js-22%2B-5fa04e?logo=nodedotjs&logoColor=white">
<img alt="JavaScript: ES Modules" src="https://img.shields.io/badge/JavaScript-ES%20Modules-b8960c?logo=javascript&logoColor=white">
<img alt="平台: Windows" src="https://img.shields.io/badge/%E5%B9%B3%E5%8F%B0-Windows-0078d4">
<img alt="台灣麻將: 16 張" src="https://img.shields.io/badge/%E5%8F%B0%E7%81%A3%E9%BA%BB%E5%B0%87-16%20%E5%BC%B5-b8433a">
<img alt="日本麻將: 規劃中" src="https://img.shields.io/badge/%E6%97%A5%E6%9C%AC%E9%BA%BB%E5%B0%87-%E8%A6%8F%E5%8A%83%E4%B8%AD-6e7781">
<img alt="選單: 中文 · English · 日本語" src="https://img.shields.io/badge/%E9%81%B8%E5%96%AE-%E4%B8%AD%E6%96%87%20%C2%B7%20English%20%C2%B7%20%E6%97%A5%E6%9C%AC%E8%AA%9E-8250df">

**中文** ｜ [English](README.en.md)

<img src="docs/media/table-demo.gif" width="860" alt="神來也麻將的代打 AI 辨識手牌、選擇並打出北風。明星三缺一尚未支援自動打牌。本機練習沙盒中，代打與三家電腦輪流出牌。">

<sub>3D 流程示意｜神來也麻將只操作自己的座位。練習沙盒開啟代打後，四家都由電腦出牌。</sub>

<details>
<summary>看練習沙盒實錄（碰、聽、胡）</summary>

<img src="docs/media/agent-plays.gif" width="860" alt="程式看著牌桌自己打牌：紅框標出它要按的牌，依序打中、打白、碰東風、宣告聽牌，最後胡牌">

<sub>實際錄影：它只看得到畫面。紅框是它決定要按的地方，從開局打到碰、聽、胡。（練習沙盒）</sub>

</details>

</div>

> [!IMPORTANT]
> **本專案純供學術研究，切勿用於真實賭博。**
> 這裡研究的是電腦視覺、決策演算法與麻將策略。請不要用在真實金錢，或任何有財物輸贏的牌局。
> 許多線上遊戲禁止自動操作，使用前請先確認服務條款與當地法規；帳號停權等後果由使用者自行承擔。

## 為什麼做這個

| 👁️ 只看畫面 | 🧠 打法有數據 | 🔌 容易加遊戲 |
| --- | --- | --- |
| 跟人一樣看螢幕、按按鈕。不改遊戲、不攔封包，也看不到別家的牌。看不清楚就先等，不亂按。 | 每次改打法，都用同一副牌新舊對打上萬局。確定變強才換上，失敗的實驗也公開。 | 主控不認得任何網站。要多支援一款遊戲，只加一個資料夾，打法和主控都不用改。 |

## 選好就開始

<img src="docs/images/menu-zh.webp" width="860" alt="選單：選遊戲、選帳號、選越大越大或只打最小，按開始">

- **帳號跟著遊戲**：每款遊戲可以存好幾個帳號，各登入一次就好。程式不碰、也不存你的帳號密碼。
- **沒錢自動換**：這個帳號沒有進得去的桌，就記下「今天沒錢了」、關掉視窗，換下一個接著打；都沒錢了就回到選單。
- **越大越大，或只打最小**：看寄幣挑桌，打完重新挑。
- **蓋住也能打**：遊戲視窗被別的視窗整個蓋住也照常打，不搶你的滑鼠。
- **不會幫你花錢**：儲值、買禮包的按鈕一律不按。
- **三種語言**：選單有中文、English、日本語。

### 支援哪些遊戲

| 遊戲 | 狀態 |
| --- | --- |
| 神來也麻將（台灣十六張） | ✅ 自動打牌 |
| 練習沙盒（台灣十六張） | ✅ 自動打牌，也可以自己玩 |
| 明星三缺一 | 🔜 下一個支援 |
| 雀魂、天鳳、麻雀一番街、セガNET麻雀 MJ、麻雀格闘倶楽部 | 📋 已放進選單，還不能自動打 |

## 三步開始

需要 Windows、Chrome 和 [Node.js](https://nodejs.org/) 22 以上。沒有其他相依套件，不用 `npm install`。

```powershell
git clone https://github.com/jaylooloomi/open-mahjong-agent.git
cd open-mahjong-agent
node scripts/open.js
```

選遊戲、按開始，第一次自己登入，之後就交給它。

只想看建議、不要它動手：

```powershell
node scripts/open.js 神來也 --watch
```

停下來：

```powershell
node scripts/live.js --site godcome --stop
```

完整用法見 [看畫面打牌](docs/screen-assist.md)。

## 它打得多好

在沙盒裡跟五個公開的台灣麻將機器人打同一批牌，**沒有一個贏過它**。其中四個每桌打了 20,000 局；第五個在 1,200 局的初選就明顯落後。

| 打法 | 每局輸贏（分） | 胡牌 | 放槍 |
| --- | --- | --- | --- |
| **open-mahjong-agent（標準）** | **+4.3 ± 1.1** | 23.82% | 13.06% |
| mAIjong 規則式 | +1.7 ± 2.0 | 22.70% | 14.61% |
| taiwan-mahjong-ai 神經網路＋護欄 | −0.4 ± 1.9 | 23.35% | 12.65% |
| mahjong-ai 規則＋神經網路 | −0.5 ± 1.8 | 23.79% | 18.84% |
| MeowCaTS 樹搜尋（十分之一抽樣） | −3.3 ± 2.1 | 22.96% | 19.16% |

<sub>一家主角對三家「只求聽牌」的電腦，底 100、每台 50，± 是 1 倍標準誤。其他機器人是為各自的規則調的，結果只代表這個沙盒。五個專案的完整成績見 [戰績](docs/strength.md)。</sub>

大家的胡牌率差不多，和多數對手的差距主要在**放槍**：它會估算什麼時候該衝、什麼時候該收手。每一次實驗，包括失敗的，都記在 [研究紀錄](docs/bot-research.md)。

## 自己也能玩

雙擊 `index.html` 就能打台灣十六張，不用安裝、不用連網。

| | |
|---|---|
| ![開局配牌完成後的牌桌](docs/images/table-overview.png) | ![自摸胡牌的結算面板](docs/images/win-settlement.png) |

它也是研究工具：同一個種子永遠是同一副牌，可以關掉畫面全速模擬、逐步重播、讓兩種打法對打。見 [沙盒說明](docs/sandbox.md)。

## 怎麼運作

```
截圖 ──▶ 認牌（sites/） ──▶ 主控（src/live） ──▶ 打法（src/ai） ──▶ 點擊 ──▶ 確認有沒有按成
```

![架構：主控只透過介面做事，網站、電腦打法、畫面、作業系統各自實作介面](docs/architecture.svg)

要多支援一款台灣麻將，在 `sites/` 加一個資料夾，實作兩件事：把截圖讀成牌桌狀態，把「打這張」換成要點的位置。日本麻將還需要另外的規則和打法，尚未完成。

## 文件

| 想知道 | 看這裡 |
| --- | --- |
| 選單、帳號、所有選項 | [docs/screen-assist.md](docs/screen-assist.md) |
| 沙盒怎麼玩、API、模擬指令 | [docs/sandbox.md](docs/sandbox.md) |
| 打法成績與比較 | [docs/strength.md](docs/strength.md) |
| 每一次打法實驗 | [docs/bot-research.md](docs/bot-research.md) |
| 架構與加新網站 | [docs/refactor.md](docs/refactor.md) |
| 台灣十六張規則 | [docs/rules.md](docs/rules.md) |

開發：`npm test` 跑全部測試，改了 `src/` 之後 `npm run build`。

## 聲明

- 本專案純供學術研究與學習，**切勿用於真實賭博**，也不鼓勵任何形式的賭博。
- 本專案與文中提到的遊戲和公司沒有任何關係，名稱與商標屬於各自的權利人。
- 沙盒的畫面、牌面、人物都是原創。
