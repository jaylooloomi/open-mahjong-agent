# Mortal-S42：第二套獨立轉接的核對紀錄

參賽用的是 `mortal`（[models.md](models.md)）。這裡記的是主控在另一台電腦、沒有看過那份程式的情況下，另外寫的一套轉接，只拿來核對，不參賽。

## 結論

**兩套轉接打出來的結果完全相同。** 同樣的種子 `smoke`，對 `basic` 和 `majiang` 各 25 副牌山（共 200 場）逐副比較，除了耗時以外每個欄位都一樣：局數、輸贏、和牌、放槍、打點、名次、決定次數。成績檔：[mortal-basic-smoke.jsonl](../data/mortal-basic-smoke.jsonl) 對 [mortal-s42-basic-smoke.jsonl](../data/mortal-s42-basic-smoke.jsonl)、[mortal-majiang-smoke.jsonl](../data/mortal-majiang-smoke.jsonl) 對 [mortal-s42-majiang-smoke.jsonl](../data/mortal-s42-majiang-smoke.jsonl)。

## 兩套哪裡不同

| | `mortal`（參賽） | 這一套 |
|---|---|---|
| 程式來源 | Mortal 原版 `0cff2b5` | Mortal-S42 發布包裡附的 |
| 接法 | 直接呼叫 `libriichi` 的 `Bot` | 包一層它附的 `inference.py` |
| 轉接語言 | Python | Node 加 Python |
| 機器 | Linux 雲端，4 核 | Windows 上的 Linux 容器，56 緒 |
| 和原介面對照 | 3,818 次決定全部相同 | 965 次決定全部相同 |

選前一套參賽：不用改發布包、每次決定比較快（約 30 毫秒對約 80 毫秒，不同機器量的），而且對照的次數比較多。程式保留在分支 `research/riichi-bench-mortal-s42`（`ca55cd3`）。

## 發布包的兩個問題

1. 漏放 `runtime/exe-wrapper`（Cargo 要有才肯編譯，實際用不到）。從它註明的同一個 Mortal 版本補上才編得過。
2. 附的編譯指令會連用不到的小工具一起編，在 Linux 連結失敗；加 `--lib` 就好。

發布包附的 libriichi、`model.py`、`engine.py` 等 64 個檔案和 Mortal 原版 `0cff2b5` 完全相同。
