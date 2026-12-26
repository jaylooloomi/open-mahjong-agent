# Mortal 與 MahjongCopilot：能不能參賽

查證日期：2026-12-26。

## 結論

| 專案 | 能不能比 | 原因 |
|---|---|---|
| **Mortal** | **可以，但比的是「Mortal 的程式＋第三方訓練的權重」** | 作者明講不公開模型；第三方有公開、寫明來源、授權允許的權重。已用 Mortal-S42 接進來，名稱是 `mortal` |
| **MahjongCopilot** | **不能當成另一個參賽者** | 自己沒有策略，只把牌局交給 Mortal 模型或線上服務，再顯示、點擊 |

- 原本假設「找不到合格模型」，查證後**不成立**：2026 年已經有好幾份公開權重。「作者沒有公開模型」則是對的。
- 總報告不要把 `mortal` 的成績寫成「Mortal 作者的模型」或「mjai.ekyu.moe 的強度」，兩者是不同的權重。
- 試跑 100 場只能確認接得對，不能拿來排名。

## 一、Mortal

版本 [`0cff2b5`](https://github.com/Equim-chan/Mortal/tree/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2)，[AGPL-3.0-or-later](https://github.com/Equim-chan/Mortal/blob/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2/LICENSE)。

### 作者有沒有公開模型：沒有

- 作者 2022-08-19 的結論是「目前沒有公開模型參數的計畫」，主要擔心被拿去打段位戰：[作者的文章，固定版本](https://gist.github.com/Equim-chan/cf3f01735d5d98f1e7be02e94b288c56/415e7e5f832f3aa9aa42f7ed8400eb74c79e0ee4)。這是修訂紀錄裡最新的一版。
- README 的「給我權重」那節只連到這篇文章：[README.md#L20-L21](https://github.com/Equim-chan/Mortal/blob/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2/README.md?plain=1#L20-L21)。
- 官方文件說 Docker 映像不含模型，要自己準備：[docker.md#L15-L16](https://github.com/Equim-chan/Mortal/blob/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2/docs/src/user/docker.md?plain=1#L15-L16)、[官方網站同一頁](https://mortal.ekyu.moe/user/docker.html)。目錄裡「Pre-Trained Model」是沒有連結的空項目：[SUMMARY.md#L17](https://github.com/Equim-chan/Mortal/blob/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2/docs/src/SUMMARY.md?plain=1#L17)。
- 程式沒有權重就不能打，一啟動就要讀權重檔：[mortal.py#L30](https://github.com/Equim-chan/Mortal/blob/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2/mortal/mortal.py#L30)。
- [Releases 頁](https://github.com/Equim-chan/Mortal/releases)是空的；所有分支的 git 歷史也沒有出現過 `.pth`、`.onnx`、`.pt`。

### 第三方公開的權重

「來源」都是上傳者自己寫的，**沒有第三方驗證過**，這裡只能確認有沒有寫清楚。

| 權重（固定版本） | 授權標示 | 上傳者寫的來源 | 判斷 |
|---|---|---|---|
| [haor/Mortal-S42](https://huggingface.co/haor/Mortal-S42/tree/524981f21a929e3c3b269f65af79b84163bd02ca) | 權重 Apache-2.0，程式 AGPL-3.0（[NOTICE](https://huggingface.co/haor/Mortal-S42/blob/524981f21a929e3c3b269f65af79b84163bd02ca/NOTICE)） | 天鳳鳳凰桌 110 萬場，再加雀魂王座 13 萬場；公開[超參數、資料切分、選模型的過程](https://huggingface.co/haor/Mortal-S42/blob/524981f21a929e3c3b269f65af79b84163bd02ca/TRAINING.zh-CN.md) | **合格，採用** |
| [VoidShine/mortal-298k](https://huggingface.co/VoidShine/mortal-298k/tree/dbbea7e3d34f99ec43fc4834ab7f2aaaed70b6ee) | AGPL-3.0 | 天鳳高段 2025～2026，附設定檔 | 合格，沒接 |
| [hhim8826/mortal3-b40c192](https://huggingface.co/hhim8826/mortal3-b40c192/tree/7784a9deddf63df03f023474116f715850d3c7a0) | AGPL-3.0 | 天鳳鳳凰桌 191,132 場 | 合格，沒接（較舊的 v3） |
| [Z-Mortal v0.1](https://github.com/daniellelruizl36-cyber/Z-Mortal/blob/f7c85c9293f90ee4b84e14446bbd4ed15cefb8b1/README.md?plain=1#L11-L17) | [AGPL-3.0](https://github.com/daniellelruizl36-cyber/Z-Mortal/blob/f7c85c9293f90ee4b84e14446bbd4ed15cefb8b1/README.md?plain=1#L42) | 天鳳鳳凰桌＋自我對戰 | 不採用：訓練目標是**有祝儀的現金局**，和這裡的規則不同 |
| [shinkuan/Mortal_20240308](https://huggingface.co/shinkuan/Mortal_20240308/tree/e339ef5d1dda74100733b1f8f44381790a72b258) | README 內文寫 MIT，但格式放錯，網站沒有顯示授權 | 只有一句「天鳳 2010～2023，只做離線訓練」 | 不採用：說明太少 |
| [Yuchen1457/mortal-582500](https://huggingface.co/Yuchen1457/mortal-582500/tree/7386c9f5c751a3ea75efea99737cef5a5ef950f1) | AGPL-3.0 | 只說是接續訓練，沒寫資料 | 不採用：來源不清楚 |
| [Akagi v2 內附的 mortal.pth](https://github.com/shinkuan/Akagi/tree/1bc3b3eebb4a7d2f45cb8135bad53ba2d3e32287/mjai_bot/mortal) | 專案當時是 [AGPL-3.0 加 Commons Clause]（不能販售）(https://github.com/shinkuan/Akagi/blob/1bc3b3eebb4a7d2f45cb8135bad53ba2d3e32287/LICENSE.txt) | 沒查到訓練來源；[README 自己說](https://github.com/shinkuan/Akagi/blob/1bc3b3eebb4a7d2f45cb8135bad53ba2d3e32287/README.md?plain=1#L48-L51)是很弱的小模型 | 不採用；現在的 Akagi 也已[不附 Mortal 權重](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/src/bot/README.md?plain=1#L501-L503) |
| [xinshouhuangfang/Mortal](https://github.com/xinshouhuangfang/Mortal/blob/51e00b4d7057ac6240154683a81c61dbc213a8c8/mortal/MODEL.md?plain=1#L142-L144) | AGPL-3.0 | 自我對戰 | 不能用：訓練的是**不能榮和、沒有立直**的地方規則 |

選 S42 的理由：說明最完整、權重授權最寬、有雜湊可以核對，而且它附的 `model.py`、`engine.py` 和 Mortal `0cff2b5` 逐字相同（實際比對過）。**不是因為它最強**，上面這些權重彼此的強弱沒有測。

### 策略怎麼運作

看得到的牌局先編成一張特徵表，神經網路替 46 種動作各打一個分數，不合法的排除，選最高分的（[engine.py#L69-L79](https://github.com/Equim-chan/Mortal/blob/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2/mortal/engine.py#L69-L79)）。切牌、吃碰槓、立直、和牌、九種九牌都由它決定。另有一條人寫的規則：最後一局墊底時，和了也擺脫不了最後一名就先不和（[agent_helper.rs#L262-L278](https://github.com/Equim-chan/Mortal/blob/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2/libriichi/src/state/agent_helper.rs#L262-L278)）。

### 轉接怎麼做

- `setup/mortal.sh` 抓固定版本、編譯、下載權重並核對 SHA-256 `e5f6955b…96d660`；`adapters/mortal/mortal_bot.py` 負責收發。
- **沒有改 Mortal 的原始碼，也沒有調參數**。設定照 [mortal.py#L46-L56](https://github.com/Equim-chan/Mortal/blob/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2/mortal/mortal.py#L46-L56)。
- **補的決定：0 次**（`fill` 0%）。
- 唯一調整的是事件順序：裁判在明槓、加槓後先送打牌再送寶牌，Mortal 自己的對戰程式是[先寶牌再打牌](https://github.com/Equim-chan/Mortal/blob/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2/libriichi/src/arena/board.rs#L589-L594)，轉接換成它的順序。兩個事件在問它之前都已公開，沒有多給資訊。
- 權重用 `weights_only=True` 讀取，檔案裡不能夾帶程式。
- 授權：轉接是自己寫的，但會和 Mortal（AGPL-3.0）載入同一個 Python 程序；它和裁判之間只用標準輸入輸出。Mortal 的程式和權重都不進 repo。

### 和原程式對照

把 24 場（對 `basic` 16 場、對 `random` 8 場）的事件重新餵給 Mortal 原本的 `mortal.py`，逐次比對。`mortal.py` 要求權重檔裡有網路大小和時間，所以對照時替它補上這兩欄，權重不變。

**3,818 次決定全部相同**，也沒有「原程式能動、裁判卻沒問」的情況。各類型舉一個：

| 剛發生的事 | 原程式 | 轉接 | 這類比了幾次 |
|---|---|---|---|
| 自己摸 9 萬 | 摸切 9 萬 | 相同 | 2,882 |
| 別家打 6 筒 | 不動 | 相同 | 688 |
| 別家打 8 筒 | 榮和 | 相同 | 89 |
| 別家打白 | 碰 | 相同 | 65 |
| 上家打 3 筒 | 用 1、2 筒吃 | 相同 | 45 |
| 自己摸 7 索 | 立直 | 相同 | 44 |
| 自己摸東 | 九種九牌流局 | 相同 | 2 |
| 自己摸東 | 暗槓東 | 相同 | 2 |
| 自己摸 3 索 | 加槓 3 索 | 相同 | 1 |

寶牌換順序發生 2 次，大明槓沒有發生過，這兩種驗證得比較少。

### 試跑

`--matches 100 --seed smoke --jobs 4`，各 25 副牌山，4 核心、只用 CPU。±是標準誤。

| Mortal ×1 對 | 每局輸贏 | 胡牌％ | 自摸％ | 放槍％ | 平均打點 | 平均名次 |
|---|---|---|---|---|---|---|
| `basic` ×3 | +836 ±163 | 28.5 ±1.6 | 7.8 ±0.9 | 6.9 ±1.1 | 6,562 ±299 | 2.02 ±0.09 |
| `majiang` ×3 | +282 ±110 | 21.3 ±1.5 | 8.1 ±1.0 | 10.6 ±0.9 | 6,341 ±334 | 2.18 ±0.08 |

同一批牌山、同樣指令換成我們的 `standard`，配對後的差距（Mortal − standard）：

| 對手 | standard 每局輸贏 | 差距 | 放槍％差距 |
|---|---|---|---|
| `basic` ×3 | +646 ±196 | +190 ±239 | +0.2 ±1.2 |
| `majiang` ×3 | +148 ±172 | +134 ±200 | −2.2 ±1.6 |

**兩桌的差距都在誤差內，現在不能說 Mortal 比 `standard` 強。** 要分出高下得打更多場。

| 對手 | 決定次數 | 不合法／超時／當掉／錯誤 | 每次決定 | 最慢一次 | 總時間 |
|---|---|---|---|---|---|
| `basic` | 14,999 | 0／0／0／0 | 29 毫秒 | 3.5 秒（含啟動載入） | 117 秒 |
| `majiang` | 16,074 | 0／0／0／0 | 32 毫秒 | 3.8 秒（含啟動載入） | 554 秒（主要是 majiang 在算） |

### 重現

```bash
bash scripts/riichi-lab/bench/setup/mortal.sh
```

```bash
node scripts/riichi-lab/bench/arena.js --a mortal --b basic --matches 100 --seed smoke --jobs 4 --save output/bench/mortal-basic.jsonl
```

```bash
node --test test/riichi-bench/mortal.test.js
```

網路要能連 `github.com`、`crates.io`、`pypi.org`、`huggingface.co`、`us.aws.cdn.hf.co`（權重實際的下載主機）。

### 限制

- 成績只代表 S42 這份權重。
- S42 沒有說明雀魂牌譜是怎麼取得的；天鳳牌譜也有自己的使用條款。我們只在本機跑、不散布權重。Apache-2.0 是上傳者的標示，沒有另外求證。
- 權重是給半莊用的，訓練目標是名次，不是每局輸贏；只看每局輸贏可能低估它。
- 只在 Linux、CPU 跑過。Windows 的 Python 路徑不同（`venv/Scripts/python.exe`），登記檔要改才能用；macOS 沒試。

## 二、MahjongCopilot

版本 [`31be3de`](https://github.com/latorc/MahjongCopilot/tree/31be3de972bbe4b1261360ff61b18f1bb84babbe)，[GPL-3.0](https://github.com/latorc/MahjongCopilot/blob/31be3de972bbe4b1261360ff61b18f1bb84babbe/LICENSE)。

### 自己有沒有策略：沒有

能選的「機器人」只有三種，[都是接別人的](https://github.com/latorc/MahjongCopilot/blob/31be3de972bbe4b1261360ff61b18f1bb84babbe/bot/factory.py#L10-L28)：

| 選項 | 誰做決定 | 依據 |
|---|---|---|
| Local | 使用者自己放的 Mortal 權重；沒有就直接報錯，不會退回規則打法 | [bot_local.py#L41-L42](https://github.com/latorc/MahjongCopilot/blob/31be3de972bbe4b1261360ff61b18f1bb84babbe/bot/local/bot_local.py#L41-L42)、[engine.py](https://github.com/latorc/MahjongCopilot/blob/31be3de972bbe4b1261360ff61b18f1bb84babbe/bot/local/engine.py#L105-L121) |
| AkagiOT | 線上服務：把特徵送出去，直接用回傳的動作 | [akagiot/engine.py#L57-L73](https://github.com/latorc/MahjongCopilot/blob/31be3de972bbe4b1261360ff61b18f1bb84babbe/bot/akagiot/engine.py#L57-L73) |
| MJAPI | 線上服務：把事件送出去，直接用回傳的動作 | [bot_mjapi.py#L110](https://github.com/latorc/MahjongCopilot/blob/31be3de972bbe4b1261360ff61b18f1bb84babbe/bot/mjapi/bot_mjapi.py#L110) |

README 也寫它是「基於 Mortal 模型」的助手：[readme.md#L3](https://github.com/latorc/MahjongCopilot/blob/31be3de972bbe4b1261360ff61b18f1bb84babbe/readme.md?plain=1#L3)。

### 有沒有附模型：沒有

- README 叫使用者去看 Akagi 的說明：[readme.md#L63-L66](https://github.com/latorc/MahjongCopilot/blob/31be3de972bbe4b1261360ff61b18f1bb84babbe/readme.md?plain=1#L63-L66)。
- 模型資料夾被排除在 git 外：[.gitignore#L21](https://github.com/latorc/MahjongCopilot/blob/31be3de972bbe4b1261360ff61b18f1bb84babbe/.gitignore#L21)。`main`、`dev` 和所有標籤的歷史都沒有權重檔。
- [Issue 67](https://github.com/latorc/MahjongCopilot/issues/67) 有人貼百度網盤和 Akagi v2 的檔案，都不是作者提供的，來源不明，沒有下載。

### 為什麼不放同一份權重去比

技術上可以，但那是把 `mortal` 再比一次：同樣的網路、同樣取最高分。唯一會影響打法的差別是它關掉「最後一局墊底先不和」那條規則（[engine.py#L121](https://github.com/latorc/MahjongCopilot/blob/31be3de972bbe4b1261360ff61b18f1bb84babbe/bot/local/engine.py#L121)，Mortal 預設[開著](https://github.com/Equim-chan/Mortal/blob/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2/mortal/mortal.py#L54)）。兩個線上服務要連網、要帳號，而且不知道背後是什麼模型，不符合比賽規則。

## 三、查過哪些地方

- Mortal：原始碼、所有分支的歷史、Releases、官方文件網站、作者的文章（含修訂紀錄與留言）。
- MahjongCopilot：原始碼、`main` 與 `dev` 的歷史、所有標籤、Releases 說明、Issue 67。
- Hugging Face：用「mortal」搜尋模型，逐一看上表那些頁面和檔案清單；S42、298k、mortal3 的討論區都是空的。
- GitHub 上附權重或列出權重的專案：Akagi（含舊版）、Z-Mortal、xinshouhuangfang/Mortal，以及 [whydiscard 的模型清單](https://github.com/liberscape/whydiscard/blob/d980d5084d3aea7f67fa7747bbf803fa85d3b6e9/README.en.md?plain=1#L219-L231)、mahjong-trainer、mahjong-review-engine。
- 一般網頁搜尋：Mortal 權重、授權、MahjongCopilot 的模型下載。
- **沒查到的**：Akagi 和 MahjongCopilot 的 Discord、QQ 群（要登入）、mjcopilot.com、MahjongCopilot Releases 的附件內容。

下載的模型只有 S42 一份；其他只看說明，沒有下載或執行。

## 四、整體測試

`npm test`：1,706 項，1,689 通過、16 跳過、1 失敗。失敗的是 `test/sites/accounts.test.js` 的「換帳號時只關那個帳號的視窗」，在整合分支 `0575806` 上單獨跑也一樣失敗，和這次的修改無關。
