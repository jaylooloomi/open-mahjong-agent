# 正式樣本：taiwan-mahjong-ai:nnguard，B 桌（對 standard ×3）

**結果：nnguard 每局 -7.0 ± 2.2 分，輸給標準（standard），差距約 3.2 倍標準誤。**

- 5,000 副 × 4 個座位 = 20,000 局，全部跑完。
- ± 是 1 倍標準誤，以「副」為一群計算。
- standard 是 0.0 ± 0.0 屬於正常：四家打法相同，每副輪完四個座位後加總一定是零。
- 抽成是 0%：計分未扣抽成，護欄的 `safety.RAKE` 也改成 0.0。
- 這份只有 B 桌，不能單獨當成整體排名。

## 報表原樣

| 主角 | 每局（分） | 與標準的差 | 胡牌 | 自摸 | 放槍 | 平均台 | 局數 | 每次決定秒數（中位／95%） | 不合法 |
|---|---|---|---|---|---|---|---|---|---|
| standard | 0.0 ± 0.0 | — | 23.31% | 7.75% | 15.57% | 2.47 | 20000 | 0.0014／0.0496 | 0.000% |
| taiwan-mahjong-ai:nnguard | -7.0 ± 2.2 | -7.0 ± 2.2 | 23.46% | 7.38% | 15.03% | 2.26 | 20000 | 0.0472／0.5683 | 0.000% |

## 和標準的差異

| 項目 | nnguard | standard | 差異 |
|---|---|---|---|
| 每局（分） | -7.0 | 0.0 | -7.0 ± 2.2 |
| 胡牌 | 23.46% | 23.31% | +0.15 個百分點 |
| 自摸 | 7.38% | 7.75% | -0.37 個百分點 |
| 放槍 | 15.03% | 15.57% | -0.54 個百分點 |
| 平均台 | 2.26 | 2.47 | -0.21 |

報表只算每局輸贏的誤差；其他各列的差異沒有算誤差，不能直接當成顯著。

## 設定

- 程式版本：`056f851f4a9497705023f5ee07babcd92d936678`
- 外部專案：TedChu021333/taiwan-mahjong-ai `843754ed3a0c20ba643308dc871d8a526e2eeb4c`
- 權重 `guard_plain.npz`：sha256 `a65832de01a5f1facf239216a90e2aa156e6d74e1772a8ddaa878260a7c6b6a7`，相符
- 牌庫 lab20k 前 5,000 副：sha256 `6265958aebf8c69697208f011a70f0e4a3547dc9872bd141f326e77538698478`，相符
- 機器核對（300 副，`fast=standard`）：每局 +7.3 ± 4.1、胡 24.25%、自摸 6.17%、放槍 12.42%，與預期完全相同

## 指令

```bash
scripts/bot-bench/setup.sh taiwan-mahjong-ai
scripts/bot-bench/queue.sh lab20k 300 output/bot-bench/small 2 fast=standard
# 副數依序是 5000（到 2 小時上限中斷）、2000、3000、4000、5000，其他參數相同
CHUNK=500 scripts/bot-bench/queue.sh lab20k 5000 output/bot-bench/formal 2 standard=standard standard=taiwan-mahjong-ai:nnguard
```

報表：

```bash
F=output/bot-bench/formal; args=()
for f in $F/lab20k-standard-standard.part*.ndjson; do args+=(--base "$f"); done
node scripts/bot-bench/eval.mjs report "${args[@]}" $F/lab20k-standard-*.part*.ndjson
```

## 原始檔

在執行這項工作的雲端機器上，不進 repo；機器回收後就會消失，要用上面的指令重跑。`partNNNNN` 是起始副數，從 00000 到 04500，每 500 副一段，各 10 段。

| 檔案 | 10 段依序相接的 sha256 |
|---|---|
| `output/bot-bench/formal/lab20k-standard-standard.partNNNNN.ndjson` | `1056bab29fc7de2825bd9989406f7e5ed2f3dd695837463b6555d0d7e6849ae9` |
| `output/bot-bench/formal/lab20k-standard-taiwan-mahjong-ai-nnguard.partNNNNN.ndjson` | `1ee209d48432f163a693055c48a46292aaabde3b514d44b699bcc7990074bed5` |

檔頭有建立時間，重跑後雜湊會不同，要比對的是報表數字。

## 異常

- 不合法 0、錯誤 0（nnguard 共 263,600 次決定），沒有失敗的分段。
- 第一輪在 17:53 UTC 到 2 小時上限被中斷，第 3 段當時打到 435 局，已從頭重跑，中斷的部分沒有算進結果。
- 之後經主對話同意，改成每輪只排 2 段，避免再次中斷。只影響排程，不影響牌局。
- 最慢的一次決定是 19.2 秒；95% 在 0.57 秒內。
- 正式樣本從 2026-12-23 15:53 跑到 23:15 UTC。
