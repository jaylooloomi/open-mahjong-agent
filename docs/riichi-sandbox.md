# 日麻沙盒：四人立直麻將

在本機就能打的四人日本麻將，一個人對三家電腦。規則預設照雀魂四人段位戰，每一條的依據見 [riichi-rules.md](riichi-rules.md)。它是獨立的一頁，和台灣麻將沙盒（[sandbox.md](sandbox.md)）互不影響。

版面和操作方式照雀魂的習慣，牌面、頭像、音效都是自己做的，沒有使用任何遊戲的素材。純學術研究與練習用，**切勿用於真實賭博**。

| | |
|---|---|
| ![牌局中：上家宣告立直，你可以吃](images/riichi-table.webp) | ![自摸結算：每一種役、翻符、點數](images/riichi-win.webp) |

## 開啟

- 直接雙擊 `riichi.html`（單檔版，不需要伺服器）
- 或執行 `node scripts/open.js 日麻沙盒`，也可以從選單 `node scripts/open.js` 點「日麻沙盒」
- 改程式時用開發版：`npm start` 之後開 <http://127.0.0.1:8790/riichi.dev.html>

## 怎麼打

| 動作 | 操作 |
| --- | --- |
| 出牌 | 點一下手牌就打出 |
| 吃、碰、槓、立直、和、自摸、九種九牌 | 出現按鈕時點選；有好幾種吃法或槓法會列出來讓你選，用不用赤五也分開列 |
| 立直 | 按「立直」，再點亮著的牌；按「取消」可以反悔。宣告之後自動摸切 |
| 放棄 | 按「跳過」 |
| 看聽什麼 | 滑鼠停在要打的牌上，會顯示打掉後聽哪些牌、各剩幾張、是不是振聽 |
| 結算 | 按「確認」，或按 Enter、空白鍵 |

左下角三個開關：**自動和牌**、**不吃碰槓**、**自動摸切**。每一手有 5 秒，用完改扣這一局的 20 秒；都用完就自動摸切（別人打的牌就算跳過）。

右上角的齒輪可以改速度、關掉時間限制、開關聲音、看四家手牌、讓電腦代打，也可以選東風戰或半莊、指定種子重新開始。同一個種子永遠是同一副牌山。

## 無畫面模擬

```
node src/cli/sim.js --game riichi --matches 20 --rounds 2 --audit
```

`--rounds 1` 是東風戰、`2` 是半莊；`--bots standard,aggressive,cautious,simple` 指定四家電腦（還有 `basic`、`random`）；`--audit` 每一步檢查牌數和點數。表上的「累計輸贏」是跟開始點數的差，不含順位點。

電腦打法預設是 `standard`：估每一種打法之後平均能贏幾點，扣掉放槍的損失，選最高的；只看自己的牌和公開資訊。怎麼算、有多強見 [riichi-bot.md](riichi-bot.md)。

## 程式在哪

| 檔案 | 內容 |
| --- | --- |
| `src/core/riichi/` | 規則、牌局、計分（已和 majiang-core、RiichiEnv 逐步對照） |
| `src/ai/riichi/bots.js` | 電腦打法（`simple.js` 是最簡單的一種，留作對照） |
| `src/runtime/riichi/table.js` | 有畫面的牌局流程：節奏、倒數、輪到你、自動選項、結算 |
| `src/view/riichi/` | `camera.js` 投影、`scene.js` 版面（純計算）、`painter.js` 畫到畫布 |
| `src/browser/riichi/main.js` | 網頁入口：滑鼠、聲音、設定 |

主控台有 `window.riichi`：`riichi.start({ seed, rounds })` 重開，`riichi.state()` 看目前的資料，`riichi.table.set({ autoPlay: true })` 改設定。

`riichi.html` 是產生出來的，改了程式要執行 `npm run build`。
