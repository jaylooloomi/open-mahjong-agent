# 正式樣本：MeowCaTS（十分之一抽樣）B 桌

主角 ×1 對 `standard` ×3，lab20k 前 5,000 副，每副輪流坐四個位子，每種打法 20,000 局。三種打法都跑完 10/10 段。

## 報表（`eval.mjs report` 原樣）

| 主角 | 每局（分） | 與標準的差 | 胡牌 | 自摸 | 放槍 | 平均台 | 局數 | 每次決定秒數（中位／95%） | 不合法 |
|---|---|---|---|---|---|---|---|---|---|
| standard | 0.0 ± 0.0 | — | 23.31% | 7.75% | 15.57% | 2.47 | 20000 | 0.0007／0.0238 | 0.000% |
| meowcats:flat-tenth | -8.1 ± 2.4 | -8.1 ± 2.4 | 23.05% | 8.10% | 23.14% | 2.61 | 20000 | 0.0697／0.2871 | 0.000% |
| meowcats:mcts-tenth | -15.3 ± 2.3 | -15.3 ± 2.3 | 22.46% | 7.54% | 23.60% | 2.60 | 20000 | 0.0335／0.1193 | 0.000% |

- 兩種打法都比 `standard` 差，超出 2 倍誤差：`flat-tenth` 每局 -8.1 ± 2.4，`mcts-tenth` 每局 -15.3 ± 2.3。
- 兩者胡牌率接近 `standard`，放槍率高 7～8 個百分點。
- `standard` 那列是同桌四家都用 `standard`，每局輸贏必為 0，只當配對基準。
- 這是十分之一抽樣的成績，不代表作者原抽樣次數的 `mcts`、`flat`（這次沒有跑）。

## 環境與核對

- 建置：`scripts/bot-bench/setup.sh meowcats` 成功；MeowCaTS commit `1e6ae5320d5e0d3d3b5d017ff83e05d02b9ba162`；lab20k 前 5,000 副雜湊相符。
- 機器核對（`fast=standard`，300 副 1,200 局）與預期完全相同：每局 +7.3 ± 4.1、胡 24.25%、自摸 6.17%、放槍 12.42%。

```bash
scripts/bot-bench/queue.sh lab20k 300 output/bot-bench/small 2 fast=standard
```

## 正式樣本指令

2026-12-23 15:31～22:44 UTC，`--jobs 2`：

```bash
CHUNK=500 scripts/bot-bench/queue.sh lab20k 5000 output/bot-bench/formal 2 standard=standard standard=meowcats:mcts-tenth standard=meowcats:flat-tenth
```

報表：

```bash
B=(); for f in output/bot-bench/formal/lab20k-standard-standard.part*.ndjson; do B+=(--base $f); done
node scripts/bot-bench/eval.mjs report "${B[@]}" output/bot-bench/formal/lab20k-standard-*.part*.ndjson
```

## 原始檔

`output/` 不進 repo，檔案只在執行的雲端機器上，機器回收後就會消失。每種 10 個分段（`part00000`、`part00500` … `part04500`），每段 2,000 局：

- `output/bot-bench/formal/lab20k-standard-standard.part*.ndjson`
- `output/bot-bench/formal/lab20k-standard-meowcats-mcts-tenth.part*.ndjson`
- `output/bot-bench/formal/lab20k-standard-meowcats-flat-tenth.part*.ndjson`

## 異常

- 不合法 0 次、程式錯誤 0 次，沒有失敗的分段。
- 背景工作單次上限 2 小時，中斷 3 次（17:31、19:31、21:31 UTC），每次都用同一行指令續跑。當時進行中的分段（`mcts-tenth` part03500、`flat-tenth` part01500、`flat-tenth` part03500）從頭重跑並覆寫，沒有混入半途的資料。
