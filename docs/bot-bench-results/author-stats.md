# 五個外部專案：作者自己留下的成績數據

查證日期：2026-12-23（UTC）。只讀原始碼與文件，沒有執行任何外部程式，也沒有載入模型檔。

## 結論

1. **沒有一個專案把五項指標（胡牌、自摸、放槍、每局期望值、平均台數）全部留齊。**
2. **三個專案有正式的對局實測**：taiwan-mahjong-ai、mAIjong、ryan910808/mahjong-ai，都有胡牌率、放槍率和每局輸贏。
3. **青竹（taiwan-mahjong-web）沒有公布打法成績**，網頁還寫明胡牌／放槍率「尚未提供」。只在壓縮檔的校準模型裡找到 512 局測試的胡牌、放槍次數。
4. **MeowCaTS 的 repo 沒有任何對局數據**，外部只查到比賽名次；論文全文被網路政策擋住，裡面有沒有勝率沒查到。
5. **自摸率與平均台數最缺**：自摸率只有 taiwan-mahjong-ai 的實戰有；機器人自己的胡牌平均台數只有 mAIjong 一張訓練截圖有（`ppo-v8`，2.69 台）。

> **這些數字不能互相比較，也不能和我們沙盒的數據比較。** 對手強弱、規則、底台、抽成、流局算不算局數、誤差的定義都不同。例如 ryan 的同一個打法，對弱對手胡 45.5%，換成較強的對手只剩 25.5%。

## 總表

每個專案挑一到兩列代表，完整數據在後面。「沒有」表示原文沒寫。

| 專案 | 打法 | 胡牌率 | 自摸率 | 放槍率 | 每局期望值 | 平均台 | 局數 | 對手 | 性質 |
|---|---|---:|---:|---:|---|---|---:|---|---|
| 1. taiwan-mahjong-ai | `guard_plain`＋護欄（作者現用） | 25.4% | 沒有 | 14.8% | −0.151 台（已扣 15% 抽成）；比規則式多 +0.329 ± 0.127 台 | 沒有 | 19,200 | 3 家自己的規則式 AI | 模擬器實測 |
| 1. taiwan-mahjong-ai | 實戰（期間內混用多個版本） | 26.0% ± 1.8% | 8.1% | 15.7% ± 1.5% | 沒有每局值；合計 +126,279 金幣，扣抽成後 −117,390 | 沒有 | 2,253（不含流局） | 明星三缺一訓練場的 3 家電腦 | 實戰實測 |
| 2. mAIjong | `cem_v1`（現行 Lv5） | 26.9% | 沒有 | 15.6%（舊版 README） | 相對淨得分 +29.7 點（+25.6～+33.9），不是原始平均得分 | 沒有 | 約 32,000–36,352 手 | 22 個自家 AI 混合互打 | 模擬器實測 |
| 2. mAIjong | `ppo-v8`（訓練中評估） | 25.5% | 沒有 | 17.5% | 沒有 | **2.69** | 圖上沒寫（程式預設 200 手） | 3 家 `rule` | 訓練指標 |
| 3. MeowCaTS_1.0 | MCTS | 沒有 | 沒有 | 沒有 | 沒有 | 沒有 | 沒有 | 沒有 | 只查到比賽名次 |
| 4. ryan910808/mahjong-ai | 規則＋模型（實戰版） | 46.2% | 沒有 | 8.8% | +290 分 | 沒有 | 400 | 3 個陪練（弱） | 模擬器實測 |
| 4. ryan910808/mahjong-ai | 規則＋模型（實戰版） | 24.5% | 沒有 | 18.2% | +36 分 | 沒有 | 400 | 3 個規則玩家（較強） | 模擬器實測 |
| 5. taiwan-mahjong-web | V4.2 BC | 原文只有次數 111／512（**我換算**約 21.7%） | 沒有 | 原文只有次數 89／512（**我換算**約 17.4%） | 沒有 | 沒有 | 512 | 3 家規則 AI | 校準模型的測試資料，不是正式成績 |

### 為什麼不能直接比

| 專案 | 底與台 | 每局期望值的單位 | ± 的意思 |
|---|---|---|---|
| 1 | 底 100、每台 50（底＝2 台） | 台，**含底**，贏的先扣 15% | 95% 信賴區間 |
| 2 | 底 100、每台 50 | 點，相對於對手池平均 | 天梯：95% 信賴區間；配對比較：README 沒寫，評估程式印的是 1 倍標準誤 |
| 3 | repo 內伺服器只計 +3／−1／+1，不算台 | 沒有 | 沒有 |
| 4 | 底 300、每台 100 | 分 | **1 倍標準誤**，不是 95% 區間 |
| 5 | 底 100、每台 20 | 沒有 | 沒有 |

出處：[1 的底台](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/eval/arena.py#L6-L8)、[1 的誤差](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/eval/arena.py#L194)、[2 的底台](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/engine/score.py#L65-L66)、[2 的配對誤差](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/ai/training/duplicate.py#L63-L67)、[3 的計分](https://github.com/fight5566jay/MeowCaTS_1.0/blob/1e6ae5320d5e0d3d3b5d017ff83e05d02b9ba162/ServerLibrary/GameServer_V2.cpp#L195-L196)、[4 的底台](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/simulator/engine.py#L20)、[4 的誤差](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/simulator/report.py#L145-L148)、5 在 [`qingzhu-py.zip`](https://github.com/0HOVOH0/taiwan-mahjong-web/blob/26b08b162cd9abf30ab7cc16137021dbfa07c148/qingzhu-py.zip) 內 `rules_v4.yaml` 第 266–269 行。

---

## 1. TedChu021333/taiwan-mahjong-ai

固定 commit `843754e`。五個專案裡數據最完整。

### 1.1 模擬器總表（實測）

同一副牌打兩次，只把一個座位從規則式換成受測 AI，另外三家都是規則式 AI。每局輸贏已扣贏家 15% 抽成，所以四家都是規則式時平均也是負的。
來源：[docs/RESULTS.md 第 8–24 行](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/docs/RESULTS.md?plain=1#L8-L24)

| 打法 | 局數 | 每局輸贏（台） | 比規則式多（台，95% 區間） | 胡牌率 | 放槍率 |
|---|---:|---:|---:|---:|---:|
| 隨機 | 2,000 | −3.906 | −3.714 ± 0.398 | 0.2% | 27.9% |
| 規則式（基準） | 20,000 | −0.487 | 0 | 24.2% | 19.0% |
| 期望值 AI | 20,000 | −0.344 | +0.143 ± 0.088 | 24.8% | 17.4% |
| 蒙地卡羅 AI | 4,000 | −0.230 | +0.091 ± 0.268 | 25.3% | 17.2% |
| 模仿學習網路 | 20,000 | −0.565 | −0.077 ± 0.117 | 24.4% | 18.7% |
| PPO `rl3_0960` | 20,000 | −0.358 | +0.130 ± 0.135 | 24.5% | 17.8% |
| `rl3_0960`＋護欄 | 20,000 | −0.214 | +0.274 ± 0.126 | 25.0% | 15.0% |
| `guard_plain` | 20,000 | −0.262 | +0.225 ± 0.128 | 25.3% | 16.1% |
| **`guard_plain`＋護欄** | 19,200 | −0.151 | +0.329 ± 0.127 | 25.4% | 14.8% |

自摸率、平均台數：沒有。

### 1.2 兩個版本直接對打（實測）

對打的意思是把基準換成 `rl3_0960`＋護欄。來源：[docs/RESULTS.md 第 57–63 行](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/docs/RESULTS.md?plain=1#L57-L63)

| 比較 | 局數 | 多幾台／局（95% 區間） |
|---|---:|---:|
| `guard_plain`＋護欄 對 `rl3_0960`＋護欄 | 21,500 | +0.119 ± 0.098 |
| `guard_aux`＋護欄 對 `rl3_0960`＋護欄 | 20,000 | +0.056 ± 0.105 |
| `guard_plain` 對 `guard_aux`（逐局相減） | 20,000 | +0.063 ± 0.079 |

### 1.3 實戰（實測）

明星三缺一經典版訓練場，2026/10/28～11/16，對手是遊戲內建電腦，由結算截圖統計。來源：[docs/RESULTS.md 第 99–119 行](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/docs/RESULTS.md?plain=1#L99-L119)

| 局數 | 胡牌率 | 其中自摸 | 放槍率 | 被自摸 | 沒輸贏 | 金額合計 |
|---:|---:|---:|---:|---:|---:|---|
| 2,253 | 26.0% ± 1.8% | 8.1% | 15.7% ± 1.5% | 22.0% | 36.3% | +126,279 金幣；扣 15% 後 −117,390 |

讀這組數字要注意：

- **局數不含流局**，所以胡牌率和放槍率會比「流局也算一局」的口徑高。
- 期間內一直在改護欄與辨識，**不是同一個版本**打完的。
- 對手有道具與加成，胡牌時拿到的錢約是 AI 的 1.35 倍。
- 「其中自摸 8.1%」依[統計程式](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/eval/stats.py#L289-L300)的口徑是占全部局數，不是占胡牌局數。原表的胡牌、放槍、被自摸、沒輸贏四項相加正好 100%，也支持這個讀法。

### 1.4 校正表裡的胡牌台數（模擬器統計）

作者用模擬器 4,000 局產生估計用的校正表。這是**所有胡牌者**的平均，不是某個打法的成績，而且不含莊家台、不含底。來源：[agent/calibration.json 第 1250 行起](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/agent/calibration.json#L1250)、[定義在 eval/calibrate.py](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/eval/calibrate.py#L65-L72)

| 胡法 | 平均台數 | 次數 |
|---|---:|---:|
| 宣告聽牌、放槍胡 | 5.15 | 3,045 |
| 宣告聽牌、自摸 | 6.325 | 880 |
| 沒宣告、放槍胡 | 4.0 | 1 |

另有程式註解寫「胡牌平均約 底 2 + 6 台」，屬**口頭描述**：[agent/ev_agent.py](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/agent/ev_agent.py#L32-L33)。

### 1.5 開發期間的舊數據

都是當時版本的結果，計分與基準後來改過，不能和 1.1 混用。

| 內容 | 數值 | 局數 | 性質 | 來源 |
|---|---|---:|---|---|
| RL 網路對規則式（舊版 README） | +0.33 ± 0.29 台；放槍 18.9% → 17.4% | 4,000 對 | 實測 | [舊 README 第 46 行](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/f3cd914f4ed7a2c695aaf4eb41617530a0d80b8f/README.md?plain=1#L46) |
| 實戰 10/28～11/2（舊版 README） | 胡 26%（三家電腦平均約 24%）、放槍約 16% | 2,155 | 實測 | [舊 README 第 47 行](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/f3cd914f4ed7a2c695aaf4eb41617530a0d80b8f/README.md?plain=1#L47) |
| 蒙地卡羅初版對規則式 | +0.131 ± 0.861 台；放槍 19.1% → 15.0% | 800 對 | 實測 | [commit 0478d8e](https://github.com/TedChu021333/taiwan-mahjong-ai/commit/0478d8ea4c1a7dd389958f899204bd0bc6036549) |
| 吃碰改用模擬判斷 | −0.183 ± 0.321 台；胡 25.7% → 24.8%；放槍 19.3% → 19.8% | 1,724 對 | 實測 | [commit 2310574](https://github.com/TedChu021333/taiwan-mahjong-ai/commit/2310574eee1f124dafb28e4cd9cba5ba93b0156f) |
| 吃碰一定要讓向聽變好，對放寬版 | +0.230 ± 0.191 台 | 3,976 對 | 實測 | [commit e3b433a](https://github.com/TedChu021333/taiwan-mahjong-ai/commit/e3b433a418a158c093c4546091d3d1dbc81646a6) |
| 期望值 AI，放槍權重 0.5／1／2 | −0.029 ± 0.430／−0.138 ± 0.428／−0.289 ± 0.435 台 | 各 1,500 對 | 實測 | [agent/ev_agent.py](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/agent/ev_agent.py#L29-L31) |
| 前期湊牌優先，前 6 手／前 12 手 | −0.108 ± 0.234／−0.068 ± 0.234 台 | 各 6,000 對 | 實測 | [commit 7f1469e](https://github.com/TedChu021333/taiwan-mahjong-ai/commit/7f1469e6aa48bd834e5988ef7403c87024533047) |
| 模仿學習網路對規則式 | +0.50 ± 0.51 台 | 1,000 對 | 實測 | [commit a624e7d](https://github.com/TedChu021333/taiwan-mahjong-ai/commit/a624e7d208bf2e360270d25a4f2da2555c81117c) |
| 第一次 PPO 對模仿學習版 | −0.22 ± 0.35 台 | 2,000 對 | 實測 | [commit f6b2e93](https://github.com/TedChu021333/taiwan-mahjong-ai/commit/f6b2e93502d1e887dbce2e8ecb3afae34b5435fe) |
| 出牌當下模擬挑牌 | 每局約 +0.11 ± 0.50 台 | 1,000 個局面 | 由局面推算 | [commit d5a78de](https://github.com/TedChu021333/taiwan-mahjong-ai/commit/d5a78defd7154717103925735eebb8aad3eebd53) |
| 10/17 單日實戰 | 放槍 31% | 45 | 實測，樣本很小 | [commit f15a7c6](https://github.com/TedChu021333/taiwan-mahjong-ai/commit/f15a7c6d22ed787b02fe3555209de7e00656c9ac) |

### 1.6 訓練指標（不是打牌成績）

- 模仿學習與老師一致 88.7%：[README 第 104 行](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/README.md?plain=1#L104)。
- `guard_plain` 與老師選擇相同 81.7%，原網路 70.1%：[docs/RESULTS.md 第 53 行](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/docs/RESULTS.md?plain=1#L53)。
- PPO 加熵獎勵後胡牌率 23% → 17%（訓練失敗的紀錄）：[README 第 134 行](https://github.com/TedChu021333/taiwan-mahjong-ai/blob/843754ed3a0c20ba643308dc871d8a526e2eeb4c/README.md?plain=1#L134)。

---

## 2. ShiYu0318/mAIjong

固定 commit `e821834`。現行 README 的天梯表只有胡牌率；**放槍率在舊版 README（`282c327`，2026-10-30）**，是同一份快照（49,710 輪、198,840 手），後來改寫 README 時被拿掉。

### 2.1 實力天梯（實測）

22 個自家 AI 混合互打，每輪四個 AI 同桌，同一副牌換座位打四次。每個 AI 約 32,000–36,352 手。
「每手淨得分」是相對整個對手池、校正過對手強弱的數字，[作者也註明](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/README.md?plain=1#L473)不能當成原始平均得分。
來源：[舊版 README 第 114–139 行](https://github.com/ShiYu0318/mAIjong/blob/282c327238f6258d53c3a8252d8cc8c479339369/README.md?plain=1#L114-L139)；現行版的節錄在 [README 第 455–465 行](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/README.md?plain=1#L455-L465)

| 名次 | 模型 | 說明 | Elo（95% CI） | 每手淨得分（95% CI） | 胡牌率 | 放槍率 |
|---:|---|---|---:|---:|---:|---:|
| 1 | `rule` | 規則型（溫度 0） | 1595（1589–1602） | +35.3（+31.7–+38.9） | 27.3% | 14.8% |
| 2 | `ppo_v7` | PPO（從 ppo_v4 再訓 600 次） | 1594（1587–1602） | +33.0（+29.2–+36.9） | 27.4% | 15.7% |
| 3 | `rollq` | Lv5 + rollout Q 打牌修正 | 1592（1584–1601） | +29.0（+24.8–+33.3） | 26.4% | 14.9% |
| 4 | `cem_v1` | 規則型，CEM 搜尋（現行 Lv5） | 1591（1585–1599） | +29.7（+25.6–+33.9） | 26.9% | 15.6% |
| 5 | `tuned` | 規則型，座標上升調參 | 1591（1584–1598） | +29.0（+25.1–+32.5） | 27.1% | 14.5% |
| 6 | `lv5` | 規則型，配對評估調參（舊 Lv5） | 1590（1583–1598） | +27.4（+24.5–+31.0） | 27.1% | 14.4% |
| 7 | `ppo_v8` | PPO（從 ppo_v7 再訓 2400 次） | 1589（1583–1597） | +30.0（+26.2–+34.1） | 27.2% | 15.9% |
| 8 | `vote5` | 五個頂尖模型投票 | 1589（1582–1597） | +28.4（+24.3–+32.8） | 25.8% | 15.0% |
| 9 | `ppo_v4` | PPO（BC 初始化） | 1585（1578–1592） | +24.7（+21.3–+28.5） | 26.3% | 15.6% |
| 10 | `bc_v3` | BC（10 萬手規則型對局） | 1584（1576–1591） | +25.4（+21.7–+29.3） | 26.1% | 15.7% |
| 11 | `ppo_lv5` | PPO（以舊 Lv5 為師） | 1583（1577–1590） | +24.5（+21.1–+28.2） | 26.9% | 15.4% |
| 12 | `ppo_v5` | PPO（BC 初始化） | 1579（1572–1587） | +20.2（+16.7–+24.1） | 26.1% | 15.7% |
| 13 | `bc_lv5` | BC（以舊 Lv5 為師） | 1577（1570–1585） | +19.1（+14.3–+22.1） | 26.5% | 15.4% |
| 14 | `lv4` | 規則型（溫度 0.3） | 1564（1557–1571） | +7.1（+3.4–+11.1） | 23.4% | 14.4% |
| 15 | `ppo_v1` | PPO 第一版 | 1556（1549–1562） | +1.7（−1.8–+5.8） | 23.2% | 16.6% |
| 16 | `bc_v2` | BC（3 千手） | 1552（1545–1559） | +0.8（−2.9–+4.0） | 23.0% | 16.6% |
| 17 | `sb3_bc` | SB3（BC 暖身） | 1545（1538–1552） | −3.5（−7.5–+0.1） | 22.1% | 17.0% |
| 18 | `sb3_best` | SB3 MaskablePPO | 1540（1532–1547） | −7.8（−12.8–−4.3） | 21.8% | 17.4% |
| 19 | `lv3` | 規則型（溫度 1.5） | 1500（1500–1500） | −44.8（−48.1–−41.1） | 15.6% | 13.4% |
| 20 | `bc_v1` | BC 第一版 | 1485（1478–1492） | −48.8（−51.8–−45.5） | 16.3% | 18.7% |
| 21 | `lv2` | 規則型（溫度 3） | 1433（1427–1440） | −90.6（−93.4–−87.5） | 8.2% | 12.8% |
| 22 | `random` | 隨機 | 1231（1224–1239） | −169.7（−171.6–−167.5） | 0.1% | 27.3% |

括號是 95% 信賴區間。作者說前十名統計上是同一級。自摸率、平均台數：沒有。

### 2.2 配對比較（實測）

單位是點／手。README 沒說 ± 是什麼，[評估程式](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/ai/training/duplicate.py#L63-L67)印的是 1 倍標準誤；這個工具預設對手是三家 `rule`，但 README 沒寫這幾次實際用哪種對手。

| 比較 | 差距 | 副數 | 來源 |
|---|---:|---:|---|
| `cem_v1` 對舊 Lv5（三批） | +2.9、+7.7、+8.4；合併約 +6.3 ± 1.8 | 共 36,000 | [README 第 467 行](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/README.md?plain=1#L467) |
| `cem_v1` 對 `rule` | 約 +3.5 ± 1.5 | 沒有另外寫 | [ai/agents/\_\_init\_\_.py](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/ai/agents/__init__.py#L10-L14) |
| `rule` 對舊 `lv5` | −1.0 ± 2.9 | 12,000 | [舊版 README 第 141 行](https://github.com/ShiYu0318/mAIjong/blob/282c327238f6258d53c3a8252d8cc8c479339369/README.md?plain=1#L141) |
| 舊 `lv5` 對 `bc_v3` | −2.7 ± 4.6 | 6,000 | [舊版 README 第 141 行](https://github.com/ShiYu0318/mAIjong/blob/282c327238f6258d53c3a8252d8cc8c479339369/README.md?plain=1#L141) |

作者在程式註解裡提醒：這些調參結果早於「暗槓資訊外洩」的修正，**需要重新驗證**（[同上](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/ai/agents/__init__.py#L10-L14)）。舊版曾寫 `lv5` 對 `bc_v3` +9.2，作者後來自己否定，說是重複用同一批牌比出來的。

### 2.3 訓練截圖（訓練指標）

[assets/screenshots/lab.png](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/assets/screenshots/lab.png) 是 `ppo-v8` 訓練到第 2,400 步的畫面：

| 對規則型的胡牌率 | 放槍率 | 胡牌平均台數 | 評估 rating |
|---:|---:|---:|---:|
| 25.5%（曲線範圍 23.5–28.0%） | 17.5%（15.3–18.8%） | **2.69**（2.48–2.81） | 1479 |

圖上沒寫局數；[程式預設](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/ai/training/ppo_trainer.py#L51-L52)每次只評估 200 手，作者也說 200 手的雜訊約 ±3%（[promote.py](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/ai/training/promote.py#L8-L12)）。側欄另列各訓練的胡牌率，例如 `ppo-v7` 29.0%、`ppo-v5` 25.5%、`ppo-v4` 25.0%。

「Lv5 對真人胡牌率超過 30%」是[程式裡的目標值](https://github.com/ShiYu0318/mAIjong/blob/e8218343cee82d09fbba18513603ebe973c53f42/backend/routers/competition.py#L110)，**不是實測**。

---

## 3. fight5566jay/MeowCaTS_1.0

固定 commit `1e6ae53`。**五項指標全部沒有。** [README](https://github.com/fight5566jay/MeowCaTS_1.0/blob/1e6ae5320d5e0d3d3b5d017ff83e05d02b9ba162/README.md) 只有一句介紹，全部歷史只有 2 個 commit，也沒有評估結果檔。`randomHands_10000.txt` 是測試用的牌，不是成績。

| 外部資料 | 內容 | 性質 |
|---|---|---|
| [ICGA Journal 45(2–3), 85–89](https://journals.sagepub.com/doi/abs/10.3233/ICG-230238) | 標題即「MeowCaTS won the Mahjong tournament」 | 比賽名次；分數沒查到 |
| [Applying Importance Sampling to MCTS for Mahjong](https://ieeexplore.ieee.org/document/10856513/)（IEEE Transactions on Games，2025） | 摘要稱棋力顯著提升，並說 MeowCaTS 得 2023 Computer Olympiad 第一 | 作者描述；勝率數字沒查到 |
| [2025 Computer Olympiad 報告](https://www.lamsade.dauphine.fr/~cazenave/papers/ReportAthenanOlympiad2025.pdf) | 麻將金牌是 MeowCaTS | 比賽名次；分數沒查到 |
| [作者個人頁](https://www.cake.me/sctang_1_0?locale=zh-TW) | 自述 Computer Olympiad 麻將得過 4 次金牌 | 口頭描述；沒說都是 MeowCaTS |

以上外部資料**只看到搜尋摘要**，沒有讀到原文。2024 年的名次沒查到。[2022 年麻將金牌](https://cgilab.nctu.edu.tw/~icwu/aigames/VeryLongCat.html)是另一支程式 VeryLongCat，不是 MeowCaTS。參賽版本和這個 repo 的 1.0 是否相同，也無法確認。

---

## 4. ryan910808/mahjong-ai

固定 commit `731c1ff`。底 300、每台 100，單位是分。

### 4.1 成績報告（實測）

每組 400 場。來源：[simulator/report.md](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/simulator/report.md)

**對手是 3 個陪練（簡單牌效玩家）**，[第 7–17 行](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/simulator/report.md?plain=1#L7-L17)

| 打法 | 平均得分 | 與「只有規則」的差 | 胡牌率 | 放槍率 |
|---|---:|---:|---:|---:|
| 陪練（基準） | +14 | −244 ± 45＊ | 17.5% | 15.8% |
| 只有模型 | −50 | −309 ± 43＊ | 13.0% | 12.0% |
| 只有規則 | +258 | — | 45.5% | 9.2% |
| **規則＋模型（實戰版）** | +290 | +31 ± 28 | 46.2% | 8.8% |
| 自我學習版 | +249 | −9 ± 47 | 42.0% | 11.0% |

**對手是 3 個規則玩家（較強）**，[第 19–29 行](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/simulator/report.md?plain=1#L19-L29)

| 打法 | 平均得分 | 與「只有規則」的差 | 胡牌率 | 放槍率 |
|---|---:|---:|---:|---:|
| 陪練（基準） | −192 | −250 ± 44＊ | 6.8% | 23.2% |
| 只有模型 | −232 | −290 ± 41＊ | 3.5% | 26.0% |
| 只有規則 | +59 | — | 25.5% | 19.0% |
| **規則＋模型（實戰版）** | +36 | −24 ± 28 | 24.5% | 18.2% |
| 自我學習版 | −13 | −72 ± 43 | 23.0% | 17.5% |

自摸率、平均台數：沒有。＊ 是原文標記，表示差距超過 2 倍標準誤。

讀這組數字要注意：

- 400 場是**每副牌輪流坐 4 個位置**（[report.py 第 131–134 行](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/simulator/report.py#L131-L134)），所以我換算只有 100 副不同的牌。原報告的標準誤把 400 場當成互相獨立來算。
- 報告只給「差距」的誤差，胡牌率、放槍率、平均得分本身都沒有誤差。
- [README 第 16–17 行](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/README.md?plain=1#L16-L17)主打的 45.5%／9.2% 是「只有規則」對弱對手的成績，不是實戰版對強對手的成績。

### 4.2 程式註解裡的小實驗

都寫「模擬 600 場」，**沒寫對手、單位和 ± 的定義**。

| 改動 | 結果 | 來源 |
|---|---|---|
| 留絕張字牌當安全牌 | +6.3 ± 6.1 | [bot.py 第 452 行](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/bot.py#L452) |
| 只剩 1 張的牌算半張 | +2.5 ± 1.9 | [bot.py 第 578 行](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/bot.py#L578) |
| 有效牌差 1 張以內也列入比較 | +17.3 ± 19.7；放槍率 0.190 → 0.180 | [bot.py 第 653 行](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/bot.py#L653) |
| 平手時先挑較安全的牌 | +6.3 ± 9.0；胡牌率 0.243 → 0.252 | [bot.py 第 737 行](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/bot.py#L737) |
| 向聽沒變也碰 | 胡牌率 0.243 → 0.250 | [bot.py 第 1056 行](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/bot.py#L1056) |

### 4.3 訓練指標與實戰

- 放槍預測模型：429 把實戰、11,940 筆樣本，5 折交叉驗證 AUC 0.77，手寫公式 0.51。這是**預測準確度**，不是放槍率：[README 第 18 行](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/README.md?plain=1#L18)、[danger_model.json](https://github.com/ryan910808/mahjong-ai/blob/731c1ffb024a0b9f27bcb7029a4167e4987c8129/danger_model.json)。
- 有 429 把實戰資料，但**沒有公布實戰的胡牌率或放槍率**。

---

## 5. 0HOVOH0/taiwan-mahjong-web（青竹十六張）

固定 commit `26b08b1`。**作者沒有公布打法成績。** [index.html 第 85 行](https://github.com/0HOVOH0/taiwan-mahjong-web/blob/26b08b162cd9abf30ab7cc16137021dbfa07c148/index.html#L85)寫明「經校準的實戰胡牌／放槍率尚未提供」，[README](https://github.com/0HOVOH0/taiwan-mahjong-web/blob/26b08b162cd9abf30ab7cc16137021dbfa07c148/README.md) 也說這裡只放建置好的網頁，原專案是私有的。`build-info.json` 只有檔案雜湊。

### 5.1 唯一找到的對局數據：校準模型的測試資料

位置：[`qingzhu-py.zip`](https://github.com/0HOVOH0/taiwan-mahjong-web/blob/26b08b162cd9abf30ab7cc16137021dbfa07c148/qingzhu-py.zip) 內 `artifacts/outcome-calibration/model.json` 第 105、109、204 行；用途說明在同一壓縮檔的 `game_ui/outcomes.py` 第 107 行。

| 項目 | 原文 | 我換算的比例 |
|---|---:|---:|
| 測試局數 | 512 | — |
| 胡牌 | 111 | 約 21.7% |
| 放槍 | 89 | 約 17.4% |

條件是「從取樣的局面起持續採用 BC 建議，對三位規則 AI」。

**這不是正式胡牌率**：它是為了檢驗預測模型，從牌局中途的出牌局面取樣，怎麼取樣沒有公開，可能偏向打得比較久的局。

### 5.2 預測模型的品質（訓練指標）

| 預測 | Brier 分數 | 只猜平均的 Brier | 校準誤差（ECE） | 作者是否採用 |
|---|---:|---:|---:|---|
| 胡牌 | 0.1463 | 0.1700 | 0.0699 | 採用 |
| 放槍 | 0.1442 | 0.1439 | 0.0258 | 不採用（沒贏過只猜平均） |

壓縮檔裡有評估程式 `evaluation/batch.py`，但沒有附執行結果。附的範例牌譜只有一局，不能當統計。

---

## 查證範圍與沒查到的

| 項目 | 狀況 |
|---|---|
| 固定 commit 的檔案、全部 commit 訊息、舊版 README | 五個專案都查了 |
| 青竹的 `qingzhu-py.zip` | 解壓後讀了文字檔；模型權重沒有載入 |
| PR | mAIjong 有 12 個 PR 的 commit 抓得到，已查，沒有額外成績；PR 頁面的討論沒查到 |
| GitHub issues、releases、wiki | **沒查到**：五個專案的網頁與 API 都被本環境的存取限制擋下（403），不代表沒有內容 |
| MeowCaTS 的論文全文、作者個人頁原文 | **沒查到**：網路政策擋住，只有搜尋摘要 |
| taiwan-mahjong-ai、青竹的其他網路文章 | 搜尋過，沒找到相關成績 |
| mAIjong 的 `runs/`、`checkpoints/` | 作者沒有放進 repo，天梯無法從原始檔重算 |
