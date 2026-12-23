# taiwan-mahjong-web 評估結果

## 結論

**`bc` 和 `teacher` 都在小樣本篩選被排除，沒有跑正式樣本。** 兩桌合併，每局比我們的 standard 少約 20 分以上，超過 2 倍誤差：

- `teacher`：-19.9 ± 7.8
- `bc`：-23.8 ± 7.7
- 兩者之間分不出高下：同一副牌同一個座位直接相比，`bc` 減 `teacher` 兩桌合併是 -3.9 ± 6.7。
- 兩桌都是胡牌較少、放槍較多。平均台數的差距不大。
- 兩桌都是 0 次不合法、0 次錯誤，所以落後不是轉接失敗後改用保底動作造成的。

限制：每桌只有 300 副（1,200 局），足以照事先定好的標準排除，但落後的確切分數仍有約 ±8 分的誤差。

## 設定

- 專案：`0HOVOH0/taiwan-mahjong-web`，commit `26b08b162cd9abf30ab7cc16137021dbfa07c148`；`qingzhu-py.zip` 的 sha256 開頭 `2c33f825`，與交接文件相同。
- 牌庫：`lab20k` 前 300 副，每副主角輪流坐四個位子；前 5,000 副的雜湊核對通過。
- 機器核對：A 桌 standard 是每局 +7.3 ± 4.1、胡 24.25%、自摸 6.17%、放槍 12.42%，與指定值相同。
- 執行：2026-12-23，`--jobs 2`，低優先權；外部程式只在 Docker 裡跑，參數沒有改。

## 小樣本：A 桌（主角 ×1 對 fast ×3）

| 主角 | 每局（分） | 與標準的差 | 胡牌 | 自摸 | 放槍 | 平均台 | 局數 | 每次決定秒數（中位／95%） | 不合法 |
|---|---|---|---|---|---|---|---|---|---|
| standard | +7.3 ± 4.1 | — | 24.25% | 6.17% | 12.42% | 2.37 | 1200 | 0.0016／0.0531 | 0.000% |
| taiwan-mahjong-web:teacher | -14.7 ± 7.7 | -22.0 ± 8.7 | 19.17% | 4.92% | 15.17% | 2.47 | 1200 | 0.0385／0.1010 | 0.000% |
| taiwan-mahjong-web:bc | -17.7 ± 7.5 | -25.0 ± 8.4 | 18.58% | 5.00% | 14.92% | 2.59 | 1200 | 0.0557／0.1309 | 0.000% |

## 小樣本：B 桌（主角 ×1 對 standard ×3）

| 主角 | 每局（分） | 與標準的差 | 胡牌 | 自摸 | 放槍 | 平均台 | 局數 | 每次決定秒數（中位／95%） | 不合法 |
|---|---|---|---|---|---|---|---|---|---|
| standard | 0.0 ± 0.0 | — | 23.42% | 8.58% | 14.83% | 2.54 | 1200 | 0.0012／0.0413 | 0.000% |
| taiwan-mahjong-web:teacher | -17.7 ± 9.6 | -17.7 ± 9.6 | 20.50% | 7.75% | 19.33% | 2.63 | 1200 | 0.0424／0.1083 | 0.000% |
| taiwan-mahjong-web:bc | -22.5 ± 9.4 | -22.5 ± 9.4 | 20.25% | 7.25% | 18.92% | 2.73 | 1200 | 0.0617／0.1352 | 0.000% |

standard 在這桌是同一種打法自己對自己，四個位子加起來一定是 0，所以是 0.0 ± 0.0。

## 篩選輸出

標準事先定好：兩桌合併，與 standard 的配對差落後超過 2 倍誤差就排除。

```
留下	standard	與標準的差 0.0 ± 0.0
排除	taiwan-mahjong-web:teacher	與標準的差 -19.9 ± 7.8
排除	taiwan-mahjong-web:bc	與標準的差 -23.8 ± 7.7
standard
```

## 正式樣本

沒有跑：外部打法全部被排除，照計畫不需要。

## 異常

無。六項都一次跑完，沒有中斷或重跑。

## 原始檔

都在 `output/`（不進 repo，雲端機器回收後會消失，可以用交接文件的指令重跑）：

- `output/bot-bench/small/lab20k-fast-standard.ndjson`
- `output/bot-bench/small/lab20k-fast-taiwan-mahjong-web-bc.ndjson`
- `output/bot-bench/small/lab20k-fast-taiwan-mahjong-web-teacher.ndjson`
- `output/bot-bench/small/lab20k-standard-standard.ndjson`
- `output/bot-bench/small/lab20k-standard-taiwan-mahjong-web-bc.ndjson`
- `output/bot-bench/small/lab20k-standard-taiwan-mahjong-web-teacher.ndjson`
