# C 類：六個工具專案

查證日期 2026-12-26。連結都固定到當時預設分支的最新 commit。

## 結論

**六個都不必另外接進來比。**

1. 五個沒有能比的策略：mjai-reviewer、mahjong、majsoul_wrapper、majiang-core 完全沒有；RiichiEnv 只附一個從合法動作裡隨機挑的示範。
2. Majiang 有電腦對手，但**那就是 majiang-ai**。它鎖定 1.2.0，我們用 1.3.0，兩版的打法程式一個位元組都不差，所以比賽裡的 `majiang` 已經代表它，再接一次只是重複。
3. RiichiEnv 可以當第二個裁判。現有的核對實際跑了 21,704 局、867,040 次決定，**零差異**。
4. 但那次核對用的是引擎的**預設規則**，不是比賽用的 `OURS`。用 `OURS` 另外核對 15,000 局，只有一種差異：天和加國士無雙的倍數（153 局），兩邊對規則的定義不同，不是引擎算錯。

| 專案 | 用途 | 版本 | 授權 | 自己的策略 | 怎麼處理 |
|---|---|---|---|---|---|
| mjai-reviewer | 牌譜檢討報告 | 1.5.10 之後 11 個 commit，`2dc5ec5` | Apache-2.0 | 沒有，要外接 Mortal 或 akochan | 不接 |
| Majiang | 網頁日麻遊戲 | 2.5.4，`bc4fc6a` | MIT | 用 majiang-ai | 不重複接，看 `majiang` 的成績 |
| mahjong | Python 算分、向聽 | 2.3.0 之後 14 個 commit，`d5c3ffc` | MIT | 沒有 | 不接；只適合核對算分 |
| majsoul_wrapper | 雀魂抓封包、點滑鼠 | 沒有版本號，`d1667d5` | MIT | 沒有，留空給別人填 | 不接、不執行 |
| RiichiEnv | 模擬環境 | 0.4.12 之後 3 個 commit，`d14ff66` | Apache-2.0（牌面圖另計） | 只有隨機示範，沒有模型 | 當核對工具 |
| majiang-core | 規則、算分、牌局流程 | 1.4.1，`7e96429` | MIT | 沒有，只有玩家的空殼 | 當對照引擎，已在用 |

## 逐一說明

### mjai-reviewer

- **版本**：`2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9`（2025-02-22）。**授權**：[Apache-2.0](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/Cargo.toml#L1-L8)、[LICENSE](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/LICENSE)。
- **用途**：讀一份打完的牌譜，問外部 AI 每一步會怎麼打，做成報告。作者的說明是[「借助相容 mjai 的 AI 引擎」檢討牌譜](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/README.md?plain=1#L12)。
- **沒有自己的策略**：
  - 引擎[只有 Mortal 和 Akochan 兩個選項](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/src/opts.rs#L198-L202)，要檢討就必須選一個（[`engine` 參數](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/src/opts.rs#L55-L63)）。
  - 兩個都是另外啟動的程式：[啟動 Mortal](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/src/review/mortal.rs#L133-L141)、[啟動 akochan](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/src/review/akochan.rs#L117-L124)。
  - 連模型都不附：[要自己準備訓練好的 Mortal 模型](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/README.md?plain=1#L83-L85)。
- **容易誤會的兩個檔案**：[`tactics.json`](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/tactics.json) 是交給 akochan 的設定（[傳入的位置](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/src/review/akochan.rs#L102-L106)）；[`softmax.rs`](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/src/softmax.rs#L6-L25) 只把分數換成機率顯示，參數說明寫明[不影響動作排序和評分](https://github.com/Equim-chan/mjai-reviewer/blob/2dc5ec5c8b28517cfb45f57eb21536d9a8f67aa9/src/opts.rs#L172-L175)。
- **對我們的用處**：它的評分是「和那個引擎有多像」，不是牌力。沒有引擎和模型就不能評。

### Majiang（電脳麻将）

- **版本**：`bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5`（v2.5.4，2026-10-01）。**授權**：[MIT](https://github.com/kobalab/Majiang/blob/bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5/LICENSE)。
- **用途**：[在瀏覽器玩的日麻](https://github.com/kobalab/Majiang/blob/bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5/README.md?plain=1#L3)，包含對局、牌譜、算分練習等頁面。
- **它的電腦就是 majiang-ai**：
  - [`Majiang.AI = require('@kobalab/majiang-ai')`](https://github.com/kobalab/Majiang/blob/bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5/src/js/majiang.js#L9-L12)。
  - 對局時[三家電腦都是 `new Majiang.AI()`](https://github.com/kobalab/Majiang/blob/bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5/src/js/index.js#L49-L53)；自動對局[四家都是](https://github.com/kobalab/Majiang/blob/bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5/src/js/autoplay.js#L32-L35)。
  - 作者的說明也這樣寫：[majiang-ai 是麻將 AI 和開發工具](https://github.com/kobalab/Majiang/blob/bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5/README.md?plain=1#L34-L39)、[2.0.0 以後的電脳麻将內建這個 AI](https://github.com/kobalab/majiang-ai/blob/e75a9720a12b84c03e6c61c3960c1844b8982eb4/README.md?plain=1#L6)。
- **唯一改過的地方不是對局**：算分練習頁[把立直改成三成機率](https://github.com/kobalab/Majiang/blob/bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5/src/js/drill.js#L19-L23)，用來出題，不能算另一種打法。

#### 和 majiang-ai 的版本差異

| | Majiang 2.5.4 鎖定的 | 本專案用的 | 打法有沒有差 |
|---|---|---|---|
| majiang-ai | [1.2.0](https://github.com/kobalab/Majiang/blob/bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5/package-lock.json#L231-L239) | 1.3.0 | 沒有 |
| majiang-core | [1.3.5](https://github.com/kobalab/Majiang/blob/bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5/package-lock.json#L240-L245) | 1.4.1 | 沒有 |

- **majiang-ai**：差一個次版本。`lib/` 只有 `index.js` 的版本註解不同；[1.2.0 的 `player.js`](https://github.com/kobalab/majiang-ai/blob/e21ac9bdcb615857a7e3c8ae97e4357fc1452c7e/lib/player.js) 和 [1.3.0 的 `player.js`](https://github.com/kobalab/majiang-ai/blob/e75a9720a12b84c03e6c61c3960c1844b8982eb4/lib/player.js) 的 SHA-256 都是 `eee0f7bf…`，`suanpai.js` 都是 `2701b959…`。1.3.0 新增的是[公開複式對局工具和更新套件](https://github.com/kobalab/majiang-ai/blob/e75a9720a12b84c03e6c61c3960c1844b8982eb4/ChangeLog.md?plain=1#L1-L8)。[官方差異](https://github.com/kobalab/majiang-ai/compare/e21ac9bdcb615857a7e3c8ae97e4357fc1452c7e...e75a9720a12b84c03e6c61c3960c1844b8982eb4)
- **majiang-core**：1.3.5 → 1.4.1 只改 `game.js`（等待時間）、`player.js`（多一個讀取 `view` 的方法）和版本註解；向聽、算分、手牌、場面的檔案都一樣。[官方差異](https://github.com/kobalab/majiang-core/compare/b42cec661e765e708fcbf0e0792519327121e323...7e964296dd8eb5ff5a32f8182acdc6a0c2a81cbb)
- **npm 套件和 GitHub 標籤一致**：四個版本的 `lib/` 逐檔比過都相同；1.2.0 和 1.3.5 的套件雜湊也和 Majiang 的 `package-lock.json` 相同。
- **實際跑過**：兩組套件用同樣的亂數種子各打 2 場東風戰（四家都是 AI），起家、每一步紀錄、點數、名次的雜湊完全一樣。

```
combo-1.2.0 seed 1 局 5 打牌 257 defen 19000,18000,32200,30800 c5f4d61dc67909eb
combo-1.3.0 seed 1 局 5 打牌 257 defen 19000,18000,32200,30800 c5f4d61dc67909eb
combo-1.2.0 seed 2 局 6 打牌 280 defen 25600,27600,31300,15500 fe1a1f99057756b8
combo-1.3.0 seed 2 局 6 打牌 280 defen 25600,27600,31300,15500 fe1a1f99057756b8
```

- `package.json` 寫的是[`^1.2.0`](https://github.com/kobalab/Majiang/blob/bc4fc6a14b340daa811a8c2079aaed4ae4cc5ce5/package.json#L33-L38)，不照 lock 安裝會拿到 1.3.0，打法仍然一樣。作者網站上現在跑哪一版沒有查（網路不開放）。
- majiang-ai 另外附了 [25 個舊版打法](https://github.com/kobalab/majiang-ai/blob/e75a9720a12b84c03e6c61c3960c1844b8982eb4/legacy/README.md)，最新的 `0602` 就是現行版。想看它的進步幅度可以拿來比，不在這次範圍。

### mahjong

- **版本**：`d5c3ffcb0e0ad8222e2a51f96dfda4d4a863e16b`（2026-12-22）。**授權**：[MIT](https://github.com/MahjongRepository/mahjong/blob/d5c3ffcb0e0ad8222e2a51f96dfda4d4a863e16b/LICENSE.txt)。
- **用途**：[算翻、符、役、點數，檢查胡牌，算向聽](https://github.com/MahjongRepository/mahjong/blob/d5c3ffcb0e0ad8222e2a51f96dfda4d4a863e16b/README.md?plain=1#L10-L12)。
- **沒有自己的策略**：對外入口只有[算分、胡牌判斷、向聽三類，加上牌和副露的轉換](https://github.com/MahjongRepository/mahjong/blob/d5c3ffcb0e0ad8222e2a51f96dfda4d4a863e16b/mahjong/__init__.py#L6-L24)。[向聽](https://github.com/MahjongRepository/mahjong/blob/d5c3ffcb0e0ad8222e2a51f96dfda4d4a863e16b/mahjong/shanten.py#L28-L34)輸入牌、輸出一個數字，[算分](https://github.com/MahjongRepository/mahjong/blob/d5c3ffcb0e0ad8222e2a51f96dfda4d4a863e16b/mahjong/hand_calculating/hand.py#L128-L133)輸入已經胡的牌；沒有任何函式回答該打哪張、要不要吃碰立直。以打牌、策略、危險度、進張等字搜尋程式和文件，也沒有決策程式。
- **不硬湊**：用它的向聽自己寫一個選牌，比到的是我們寫的規則，不是這個專案。
- **對我們的用處**：核對算分，已經在 `scripts/riichi/reference.py` 用 2.3.0 做過。

### majsoul_wrapper

- **版本**：`d1667d527c3f8c44b37654deec8de46dad9d7f1f`（預設分支最後一個 commit 是 2022-06-21，沒有版本標籤）。**授權**：[MIT](https://github.com/747929791/majsoul_wrapper/blob/d1667d527c3f8c44b37654deec8de46dad9d7f1f/LICENSE)。
- **用途**：[抓雀魂的連線封包當輸入，看圖點滑鼠當輸出，給第三方 AI 呼叫](https://github.com/747929791/majsoul_wrapper/blob/d1667d527c3f8c44b37654deec8de46dad9d7f1f/README.md?plain=1#L4)。
- **沒有自己的策略**：
  - AI 要[自己繼承 `MajsoulHandler` 並改寫動作函式](https://github.com/747929791/majsoul_wrapper/blob/d1667d527c3f8c44b37654deec8de46dad9d7f1f/README.md?plain=1#L119)。
  - 收到「輪到自己摸牌」時，[預設只檢查資料，不做決定](https://github.com/747929791/majsoul_wrapper/blob/d1667d527c3f8c44b37654deec8de46dad9d7f1f/sdk.py#L275-L294)；[打牌、立直、胡、吃碰槓的預設動作只是印字](https://github.com/747929791/majsoul_wrapper/blob/d1667d527c3f8c44b37654deec8de46dad9d7f1f/sdk.py#L394-L438)。
  - 滑鼠那一層的[打牌函式](https://github.com/747929791/majsoul_wrapper/blob/d1667d527c3f8c44b37654deec8de46dad9d7f1f/action/action.py#L179-L192)要別人先告訴它打哪張。
- **附的模型不是打法**：`tile.model` 是[看圖認牌的小型網路](https://github.com/747929791/majsoul_wrapper/blob/d1667d527c3f8c44b37654deec8de46dad9d7f1f/action/classifier.py#L68-L97)。
- **策略在別的專案**：它的示範 MajsoulAI [後端接的是 JianYangAI](https://github.com/747929791/MajsoulAI/blob/f6dd57b55749359546bd0d3ff17809e08f702514/README.md?plain=1#L2)。那不是這六個專案，沒有往下查。
- **不執行**：它的用途就是連線操作雀魂，違反本專案的限制，所以只讀原始碼。程式裡還有[竄改思考時間封包的函式](https://github.com/747929791/majsoul_wrapper/blob/d1667d527c3f8c44b37654deec8de46dad9d7f1f/liqi.py#L102-L108)，目前[呼叫處被註解掉，作者自己註明是作弊](https://github.com/747929791/majsoul_wrapper/blob/d1667d527c3f8c44b37654deec8de46dad9d7f1f/addons.py#L71-L72)；不採用。

### RiichiEnv

- **版本**：`d14ff66006dc1e82e0c4aed8aa543b2435ce5947`（2026-12-09）。核對時安裝的是 PyPI 的 0.4.12；標籤 v0.4.12 是 `d899f5aefa7645f0090eac22cbb9f911fe359e80`，到最新 commit [只差發布流程的設定檔](https://github.com/smly/RiichiEnv/compare/d899f5aefa7645f0090eac22cbb9f911fe359e80...d14ff66006dc1e82e0c4aed8aa543b2435ce5947)。
- **授權**：[Apache-2.0](https://github.com/smly/RiichiEnv/blob/d14ff66006dc1e82e0c4aed8aa543b2435ce5947/LICENSE)；[牌面圖是 CC BY-SA 4.0](https://github.com/smly/RiichiEnv/blob/d14ff66006dc1e82e0c4aed8aa543b2435ce5947/THIRD_PARTY_NOTICES.md?plain=1#L8-L30)，我們沒有用到圖。
- **用途**：[給強化學習研究用的日麻模擬環境](https://github.com/smly/RiichiEnv/blob/d14ff66006dc1e82e0c4aed8aa543b2435ce5947/README.md?plain=1#L17-L23)，Rust 核心、Python 介面。
- **附的打法只有隨機**：[`agents` 只匯出 `RandomAgent`](https://github.com/smly/RiichiEnv/blob/d14ff66006dc1e82e0c4aed8aa543b2435ce5947/src/riichienv/agents/__init__.py#L1-L3)，內容是[從合法動作裡隨機挑一個](https://github.com/smly/RiichiEnv/blob/d14ff66006dc1e82e0c4aed8aa543b2435ce5947/src/riichienv/agents/random_agent.py#L10-L15)，不算策略。
- **沒有附模型**：
  - 說明裡的 `mortal_v4.pth` 是[示範怎麼接自己的 Mortal](https://github.com/smly/RiichiEnv/blob/d14ff66006dc1e82e0c4aed8aa543b2435ce5947/README.md?plain=1#L109-L131)，檔案不在專案裡。
  - `.bin` 檔是[算向聽用的查表](https://github.com/smly/RiichiEnv/blob/d14ff66006dc1e82e0c4aed8aa543b2435ce5947/riichienv-core/src/shanten.rs)，不是模型。
  - 以前有訓練程式 `riichienv-ml`，[2026-12-01 移除](https://github.com/smly/RiichiEnv/commit/8e6c1d454527a0e8da4caf2f06066301154378bc)。整個 git 歷史也沒有提交過權重檔（查了 pth、pt、onnx、safetensors、ckpt）；當時的 [`.gitignore`](https://github.com/smly/RiichiEnv/blob/17168d6e11817552fb14da4638931531127fe8e9/riichienv-ml/.gitignore#L1) 就排除了 `*.pth`。沒有權重就沒有能比的 AI。
- **能不能核對這個比賽**：可以核對規則和算分，見下一節。它也收 mjai 事件，但**不能直接吃比賽的成績檔**：成績檔一副牌山一行，沒有逐步紀錄。

### majiang-core

- **版本**：`7e964296dd8eb5ff5a32f8182acdc6a0c2a81cbb`（v1.4.1，2026-04-12）。**授權**：[MIT](https://github.com/kobalab/majiang-core/blob/7e964296dd8eb5ff5a32f8182acdc6a0c2a81cbb/LICENSE)。
- **用途**：[手牌、向聽、算分、牌局流程、場面，以及思考程式的雛形](https://github.com/kobalab/majiang-core/blob/7e964296dd8eb5ff5a32f8182acdc6a0c2a81cbb/README.md?plain=1#L3-L7)。
- **沒有自己的策略**：
  - [對外匯出的東西](https://github.com/kobalab/majiang-core/blob/7e964296dd8eb5ff5a32f8182acdc6a0c2a81cbb/lib/index.js#L11-L21)沒有 AI。
  - [`Player`](https://github.com/kobalab/majiang-core/blob/7e964296dd8eb5ff5a32f8182acdc6a0c2a81cbb/lib/player.js#L50-L79) 收到事件只更新場面，接著呼叫 `action_zimo` 之類的方法，但**這些方法在 majiang-core 裡沒有定義**；其餘只有[列出合法動作的輔助函式](https://github.com/kobalab/majiang-core/blob/7e964296dd8eb5ff5a32f8182acdc6a0c2a81cbb/lib/player.js#L148-L181)。直接拿來打會出錯。
  - 補上這些方法的是 [majiang-ai](https://github.com/kobalab/majiang-ai/blob/e75a9720a12b84c03e6c61c3960c1844b8982eb4/lib/player.js#L59-L92)。
- **對我們的用處**：已經是比賽的對照引擎（`scripts/riichi-lab/crosscheck.js`）。

## RiichiEnv 核對結果

環境：Linux x86_64、Node 22.24.0、Python 3.13.18、riichienv 0.4.12（PyPI 的 cp313 wheel，SHA-256 `6374e5351b5ddd027e615cbd44c4d62616053db80fa56c0a5c313658d83d9f16`）。

### 一、現有的核對（預設規則）：零差異

```bash
node scripts/riichi/env-trace.js bench-tools 60 | python scripts/riichi/env-check.py
```

真實輸出：

```
{"end robKong": 147, "end ron": 9107, "end ron ×2": 260, "end ron ×3": 242, "end tsumo": 5241, "end 九種九牌": 802, "end 四家立直": 13, "end 四槓散了": 122, "end 四風連打": 1453, "end 流局滿貫": 440, "end 荒牌流局": 3877, "hands": 21704, "steps": 867040, "yaku 一氣通貫": 806, "yaku 一發": 1506, "yaku 一盃口": 258, "yaku 七對子": 309, "yaku 三暗刻": 536, "yaku 三槓子": 16, "yaku 三色同刻": 1, "yaku 三色同順": 73, "yaku 九蓮寶燈": 94, "yaku 二盃口": 2, "yaku 兩立直": 2864, "yaku 四暗刻": 130, "yaku 四暗刻單騎": 1144, "yaku 四槓子": 7, "yaku 國士無雙": 834, "yaku 國士無雙十三面": 713, "yaku 地和": 871, "yaku 場風 南": 32, "yaku 場風 東": 538, "yaku 大三元": 662, "yaku 大四喜": 226, "yaku 天和": 1080, "yaku 字一色": 1540, "yaku 寶牌": 2967, "yaku 對對和": 177, "yaku 小三元": 354, "yaku 小四喜": 1155, "yaku 嶺上開花": 53, "yaku 平和": 619, "yaku 役牌 中": 631, "yaku 役牌 發": 568, "yaku 役牌 白": 540, "yaku 搶槓": 15, "yaku 斷么九": 1083, "yaku 河底撈魚": 87, "yaku 海底摸月": 34, "yaku 混一色": 584, "yaku 混全帶么九": 122, "yaku 混老頭": 31, "yaku 清一色": 302, "yaku 立直": 4022, "yaku 純全帶么九": 3, "yaku 純正九蓮寶燈": 658, "yaku 自風 北": 95, "yaku 自風 南": 106, "yaku 自風 東": 154, "yaku 自風 西": 115, "yaku 裏寶牌": 2405, "yaku 赤寶牌": 3061, "yaku 門前清自摸和": 1894, "包牌 ron": 188, "包牌 tsumo": 203}
全部一樣
```

- 兩個程式的結束代碼都是 0，連同中間存檔共花 1 分 41 秒。
- 每一步比輪到誰、合法動作、寶牌指示牌；每局比誰胡、翻符或役滿倍數、四家點數、下一局的莊家與本場。
- 60 是秒數，所以局數會隨電腦快慢改變。要重現同樣的局數，用 `bench-tools 9999 21704`。

### 二、比賽規則 `OURS`：只有一種差異

比賽用的 `OURS` 關掉了三個 majiang-core 沒有的規則。RiichiEnv 的[規則開關](https://github.com/smly/RiichiEnv/blob/d14ff66006dc1e82e0c4aed8aa543b2435ce5947/riichienv-core/src/rule.rs#L12-L46)能對應其中兩個（國士搶暗槓、天和拿最高分），所以另外用附錄的暫時腳本核對，沒有改動 repo 的程式。

| 種子 | 局數 | 決定次數 | 不同的局 |
|---|---:|---:|---:|
| ours-1 | 5,000 | 206,684 | 52 |
| ours-2 | 5,000 | 199,895 | 54 |
| ours-3 | 5,000 | 200,012 | 47 |
| 合計 | 15,000 | 606,591 | 153 |

決定次數只算到出現差異為止。153 局全部是同一種：

```
不同 52 局：役滿倍數
  例 ours-1/49#3（heaven）
    我們     (2, "['天和', '國士無雙'] / ['Kokushi Musou 13-men', 'Tenhou']")
    RiichiEnv (3, "['天和', '國士無雙'] / ['Kokushi Musou 13-men', 'Tenhou']")
```

- **原因是定義不同**：`OURS` 依最後摸的那張判斷是不是十三面；RiichiEnv 的文件寫明[天和加國士一律當十三面，不管開關](https://github.com/smly/RiichiEnv/blob/d14ff66006dc1e82e0c4aed8aa543b2435ce5947/docs/RULES.md?plain=1#L72)。例子裡前 13 張已經有一對 9 筒，最後一張是東，依最後一張算就不是十三面。三個種子裡「天和加非十三面國士」的局數正好是 52、54、47，和差異局數相同。
- **對比賽的影響**：每一桌用同一套規則，不影響公平。而且這是刻意排出來的局面，一般牌山幾乎不會出現。
- **對照組**：開關不調、直接拿 `OURS` 去比 RiichiEnv 的雀魂規則，5,000 局有 165 局不同（天和相關的役滿倍數 133、國士搶暗槓 32），證明核對真的抓得到規則差異。
- **沒有驗證到的**：第三個規則「延長時一炮多響莊家不優先」在 RiichiEnv 沒有開關。這 15,000 局沒有出現這種差異，但不能當成已經核對過。

## 重現指令

外部專案放 `output/riichi-ext/`，不進 git。

```bash
npm install --no-package-lock
```

```bash
python3 -m venv output/riichienv && output/riichienv/bin/pip install riichienv==0.4.12
```

```bash
node scripts/riichi/env-trace.js bench-tools 9999 21704 | output/riichienv/bin/python scripts/riichi/env-check.py
```

比對兩版 majiang-ai（`diff` 應該只列出 `index.js` 的版本註解）：

```bash
mkdir -p output/ai-diff && cd output/ai-diff && for v in 1.2.0 1.3.0; do npm pack @kobalab/majiang-ai@$v && mkdir -p $v && tar xzf kobalab-majiang-ai-$v.tgz -C $v; done; diff -r 1.2.0/package/lib 1.3.0/package/lib
```

### 附錄：`OURS` 核對的暫時腳本

兩個檔案都放在 `output/`，在 repo 根目錄執行。

`output/trace-ours.mjs`：

```js
import { trace } from '../scripts/riichi/env-trace.js';
const rules = { robConcealedKong: false, heavenlyBest: false, multipleRonKeepsDealer: false, returnPoints: 30000 };
trace({ seed: process.argv[2], seconds: 100, hands: +process.argv[3], rules, emit: (h) => process.stdout.write(`${JSON.stringify(h)}\n`) });
```

`output/check-ours.py`（不加 `--adjust` 就是對照組）：

```python
import importlib.util, sys
from riichienv import GameRule

s = importlib.util.spec_from_file_location("env_check", "scripts/riichi/env-check.py")
m = importlib.util.module_from_spec(s)
s.loader.exec_module(m)

class Rule:
    @staticmethod
    def default_mjsoul():
        r = GameRule.default_mjsoul()
        r.allows_ron_on_ankan_for_kokushi_musou = False
        r.heavenly_hand_picks_best_win_tile = False
        return r

if "--adjust" in sys.argv:
    m.GameRule = Rule
sys.stdout.reconfigure(encoding="utf-8")
sys.stdin.reconfigure(encoding="utf-8")
sys.exit(m.main())
```

```bash
node output/trace-ours.mjs ours-1 5000 | output/riichienv/bin/python output/check-ours.py --adjust
```

## 限制與沒解決的問題

- 除了 RiichiEnv、majiang-ai、majiang-core，其他專案只讀原始碼，沒有執行。
- RiichiEnv 的雀魂規則是社群整理的，兩邊一樣不等於和雀魂官方完全一樣。
- 核對的是規則引擎，沒有逐步重打比賽裡的真實牌局；要做得先讓比賽輸出逐步紀錄。
- `docs/jp-agent.md` 寫 majsoul_wrapper「2023 年後沒更新」，但預設分支最後的 commit 是 2022-06-21。那個檔案不在可以改的範圍，請主控決定要不要更正。
