# 正式樣本 A 桌：meowcats:mcts-tenth、meowcats:flat-tenth

## 結論

- 兩種打法都輸給標準，差距都超過 3 倍誤差：`mcts-tenth` 每局 -7.6 ± 2.3 分，`flat-tenth` 每局 -8.6 ± 2.3 分。
- 胡牌率接近標準，放槍率高約 6 個百分點（19.16%、19.34% 對 13.06%）。
- 範圍：主角 ×1 對 `fast` ×3，lab20k 前 5,000 副，每種 20,000 局。抽樣次數是十分之一，不代表作者原設定（`mcts`、`flat`）的強度。

## 報表（原樣）

| 主角 | 每局（分） | 與標準的差 | 胡牌 | 自摸 | 放槍 | 平均台 | 局數 | 每次決定秒數（中位／95%） | 不合法 |
|---|---|---|---|---|---|---|---|---|---|
| standard | +4.3 ± 1.1 | — | 23.82% | 5.29% | 13.06% | 2.38 | 20000 | 0.0008／0.0263 | 0.000% |
| meowcats:mcts-tenth | -3.3 ± 2.1 | -7.6 ± 2.3 | 22.96% | 5.51% | 19.16% | 2.51 | 20000 | 0.0304／0.1082 | 0.000% |
| meowcats:flat-tenth | -4.3 ± 2.0 | -8.6 ± 2.3 | 23.34% | 5.31% | 19.34% | 2.49 | 20000 | 0.0633／0.2480 | 0.000% |

「與標準的差」是同一副牌、同一個座位的配對差；誤差是以副為單位的標準誤。

## 執行紀錄

| 主角 | 分段 | 局數 | 決定次數 | 不合法 | 錯誤 | 最慢一次決定 | 各段執行時間合計 |
|---|---|---|---|---|---|---|---|
| standard | 10/10 | 20000 | 245900 | 0 | 0 | 0.12 秒 | 2913 秒 |
| meowcats:mcts-tenth | 10/10 | 20000 | 241502 | 0 | 0 | 0.71 秒 | 7511 秒 |
| meowcats:flat-tenth | 10/10 | 20000 | 240624 | 0 | 0 | 0.58 秒 | 13014 秒 |

- 程式版本：`056f851`；MeowCaTS commit `1e6ae5320d5e0d3d3b5d017ff83e05d02b9ba162`。
- 時間：2026-12-23 15:34～22:36 UTC，4 核雲端機器，`--jobs 2`。
- 牌庫：lab20k 前 5,000 副雜湊與 `setup.sh` 記錄的相符。
- 機器核對：300 副 standard 得到每局 +7.3 ± 4.1、胡 24.25%、自摸 6.17%、放槍 12.42%，與預期相同。

## 指令

```bash
scripts/bot-bench/setup.sh meowcats
scripts/bot-bench/queue.sh lab20k 300 output/bot-bench/small 2 fast=standard
CHUNK=500 scripts/bot-bench/queue.sh lab20k 5000 output/bot-bench/formal 2 fast=standard fast=meowcats:mcts-tenth fast=meowcats:flat-tenth
```

```bash
D=output/bot-bench/formal
node scripts/bot-bench/eval.mjs report $(printf -- '--base %s ' $D/lab20k-fast-standard.part*.ndjson) $D/lab20k-fast-*.part*.ndjson
```

## 原始檔

都在執行機器的 `output/bot-bench/formal/`（gitignore，不進 repo；雲端機器回收後就會消失）。`NNNNN` 是起始副數，00000 到 04500，每段 500 副：

- `lab20k-fast-standard.partNNNNN.ndjson`
- `lab20k-fast-meowcats-mcts-tenth.partNNNNN.ndjson`
- `lab20k-fast-meowcats-flat-tenth.partNNNNN.ndjson`

## 異常

- 背景工作單次上限 2 小時，在 17:34、19:34、21:34 UTC 被停下三次，都用同一行指令續跑。
- 當時沒跑完的分段從頭重跑，沒有用到半段資料：`mcts-tenth` part02500、`flat-tenth` part01000、`flat-tenth` part03500。
- 每次續跑前都確認沒有殘留的程序或容器。沒有其他異常。
