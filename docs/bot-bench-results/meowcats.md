# MeowCaTS 評估結果

專案、commit、轉接與安全檢查見 `docs/bot-bench-handoff.md`。這份只放數據。

**進度**：四種打法的小樣本（300 副、兩桌）全部完成。這裡沒有正式樣本：

- `flat-tenth`、`mcts-tenth`：正式樣本改由另外兩個對話跑，結果不在這份文件。
- `mcts`（repo 原設定的抽樣次數）：使用者決定不跑正式樣本，**只有小樣本**。
- `flat`（repo 原設定的抽樣次數）：這裡也**只有小樣本**，沒有跑正式樣本。

## 結論（只憑 300 副小樣本）

- **四種打法都跟標準分不出高下**：兩桌合併的配對差都沒有超過 2 倍誤差，全部通過篩選。樣本小，誤差約 7～8 分，不能說成「一樣強」。
- **看不出抽樣多 10 倍會變強**：兩桌合併，`flat` 減 `flat-tenth` 是 -1.0 ± 7.9，`mcts` 減 `mcts-tenth` 是 -10.3 ± 8.6，都分不出高下。
- `mcts` 在 A 桌單獨看比 `mcts-tenth` 差約 2.5 倍誤差（-27.8 ± 11.3），但 B 桌方向相反（+7.2 ± 12.3），不足以說抽樣越多越弱。
- **放槍率都比標準高**：A 桌 17.08～19.75%（標準 12.42%），B 桌 22.00～22.50%（標準 14.83%）。
- 原設定的 `mcts` 總抽樣是作者的四分之一（一條執行緒，見交接文件），不等於作者的完整設定。

## 環境核對

- 牌庫 lab20k 前 5,000 副的雜湊與基準相符（`setup.sh` 核對）。
- A 桌 standard 每局 +7.3 ± 4.1、胡 24.25%、自摸 6.17%、放槍 12.42%，與基準相符。

## 小樣本報表（300 副，每種每桌 1200 局）

`-tenth` 是十分之一抽樣，沒有字尾的是 repo 原設定。

指令：

```bash
scripts/bot-bench/queue.sh lab20k 300 output/bot-bench/small 2 fast=standard fast=meowcats:flat-tenth fast=meowcats:mcts-tenth standard=standard standard=meowcats:flat-tenth standard=meowcats:mcts-tenth
```

```bash
CHUNK=50 scripts/bot-bench/queue.sh lab20k 300 output/bot-bench/small-full 2 fast=meowcats:mcts standard=meowcats:mcts fast=meowcats:flat standard=meowcats:flat
```

### A 桌（另外三家 fast）

| 主角 | 每局（分） | 與標準的差 | 胡牌 | 自摸 | 放槍 | 平均台 | 局數 | 每次決定秒數（中位／95%） | 不合法 |
|---|---|---|---|---|---|---|---|---|---|
| meowcats:mcts-tenth | +19.2 ± 8.6 | +11.8 ± 9.5 | 24.58% | 6.17% | 17.08% | 2.54 | 1200 | 0.0312／0.1101 | 0.000% |
| meowcats:flat-tenth | +10.5 ± 8.6 | +3.1 ± 9.6 | 24.50% | 6.00% | 18.08% | 2.47 | 1200 | 0.0675／0.2724 | 0.000% |
| meowcats:flat | +9.1 ± 8.2 | +1.8 ± 8.9 | 24.83% | 6.50% | 19.75% | 2.53 | 1200 | 0.3014／2.7081 | 0.000% |
| standard | +7.3 ± 4.1 | — | 24.25% | 6.17% | 12.42% | 2.37 | 1200 | 0.0008／0.0264 | 0.000% |
| meowcats:mcts | -8.6 ± 8.3 | -16.0 ± 9.2 | 23.25% | 5.17% | 19.67% | 2.49 | 1200 | 0.2249／0.9721 | 0.000% |

### B 桌（另外三家 standard）

| 主角 | 每局（分） | 與標準的差 | 胡牌 | 自摸 | 放槍 | 平均台 | 局數 | 每次決定秒數（中位／95%） | 不合法 |
|---|---|---|---|---|---|---|---|---|---|
| standard | 0.0 ± 0.0 | — | 23.42% | 8.58% | 14.83% | 2.54 | 1200 | 0.0008／0.0267 | 0.000% |
| meowcats:flat-tenth | -3.7 ± 9.8 | -3.7 ± 9.8 | 23.42% | 9.08% | 22.33% | 2.62 | 1200 | 0.0666／0.2787 | 0.000% |
| meowcats:flat | -4.3 ± 10.1 | -4.3 ± 10.1 | 22.42% | 9.08% | 22.00% | 2.65 | 1200 | 0.2362／2.7081 | 0.000% |
| meowcats:mcts | -10.3 ± 9.2 | -10.3 ± 9.2 | 23.92% | 8.42% | 22.50% | 2.57 | 1200 | 0.2040／0.9721 | 0.000% |
| meowcats:mcts-tenth | -17.5 ± 9.2 | -17.5 ± 9.2 | 22.42% | 7.67% | 22.33% | 2.57 | 1200 | 0.0301／0.1123 | 0.000% |

## 篩選

標準：兩桌合併，與標準的配對差落後超過 2 倍誤差就排除。

十分之一抽樣，`eval.mjs select output/bot-bench/small/*.ndjson` 的輸出：

```
留下	standard	與標準的差 0.0 ± 0.0
留下	meowcats:flat-tenth	與標準的差 -0.3 ± 7.5
留下	meowcats:mcts-tenth	與標準的差 -2.8 ± 6.9
standard
meowcats:flat-tenth
meowcats:mcts-tenth
```

原設定。`select` 不會合併分段檔，所以先用 `eval.mjs` 的 `mergeResults` 合併六個分段，再交給同一個 `selectBots`；標準與誤差算法完全相同：

```
留下	standard	與標準的差 0.0 ± 0.0
留下	meowcats:mcts	與標準的差 -13.1 ± 7.3
留下	meowcats:flat	與標準的差 -1.3 ± 7.7
```

## 原設定與十分之一抽樣的配對比較

同一副牌、同一個座位相減（原設定減十分之一），誤差以「副」為單位（`clusterMean`）。正數代表原設定較好。

| 打法 | A 桌 | B 桌 | 兩桌合併 |
|---|---|---|---|
| flat | -1.3 ± 10.1 | -0.6 ± 11.7 | -1.0 ± 7.9 |
| mcts | -27.8 ± 11.3 | +7.2 ± 12.3 | -10.3 ± 8.6 |

## 原始檔（在評估機器的 `output/`，不進 repo）

- `output/bot-bench/small/lab20k-fast-meowcats-flat-tenth.ndjson`
- `output/bot-bench/small/lab20k-fast-meowcats-mcts-tenth.ndjson`
- `output/bot-bench/small/lab20k-fast-standard.ndjson`
- `output/bot-bench/small/lab20k-standard-meowcats-flat-tenth.ndjson`
- `output/bot-bench/small/lab20k-standard-meowcats-mcts-tenth.ndjson`
- `output/bot-bench/small/lab20k-standard-standard.ndjson`
- `output/bot-bench/small-full/lab20k-fast-meowcats-mcts.part{00000,00050,00100,00150,00200,00250}.ndjson`
- `output/bot-bench/small-full/lab20k-standard-meowcats-mcts.part{00000,00050,00100,00150,00200,00250}.ndjson`
- `output/bot-bench/small-full/lab20k-fast-meowcats-flat.part{00000,00050,00100,00150,00200,00250}.ndjson`
- `output/bot-bench/small-full/lab20k-standard-meowcats-flat.part{00000,00050,00100,00150,00200,00250}.ndjson`

## 異常

- 不合法與錯誤都是 0，程式沒有當掉。
- 原設定那一批碰到背景工作單次 2 小時上限，被停止一次；`flat` 的 A 桌第 100～149 副整段重跑，其他分段沿用。
- `flat` 的 B 桌原本有提前停止規則（A 桌落後標準超過 2 倍誤差就不跑）。A 桌是 +1.8 ± 8.9，沒有觸發，所以兩桌都跑完。
