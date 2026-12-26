# Mortal-S42

## 結論

**可以比。** 離線、CPU 就能跑，所有決定都由模型自己算，沒有轉接補的規則。它是**第三方**用 Mortal 的程式訓練的模型，不是 Mortal 原作者的模型，成績不能當成「Mortal 官方」的強度。

## 版本與授權

- 模型：[haor/Mortal-S42](https://huggingface.co/haor/Mortal-S42/tree/524981f21a929e3c3b269f65af79b84163bd02ca)，版本 `524981f21a929e3c3b269f65af79b84163bd02ca`，權重 SHA-256 `e5f6955b6f19007fd65315e53291b36994493046bc118b991b959e9dc596d660`。
- 權重 Apache-2.0；它附的程式（Mortal 的 libriichi、`model.py`、`engine.py`、`inference.py`）是 AGPL-3.0-or-later，**沒有進 repo**，由安裝腳本抓到 repo 外，當獨立程序跑。轉接只用一行一行的 JSON 和它溝通。
- 來源（上傳者自己寫的，無法獨立證實）：天鳳鳳凰卓約 110 萬場訓練，再用天鳳與雀魂高段牌譜續訓。和其他模型的比較見 [hf-models.md](hf-models.md)。
- 核對過：它附的 libriichi、`model.py`、`engine.py`、`Cargo.toml`、`Cargo.lock` 共 64 個檔案，和 Mortal 原版 [`0cff2b5`](https://github.com/Equim-chan/Mortal/tree/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2) 完全相同。

## 策略怎麼運作

沒有手寫的打牌規則。把自己看得到的場面編成 1012×34 的表，交給 192 通道、40 層的殘差網路，對 46 種動作各給一個分數，選合法動作裡最高的。只有「能胡時要不要胡」另有原版的規則保護（預設開啟，照用）。預設沒有隨機。

## 轉接怎麼做

- [adapter.js](../adapters/mortal-s42/adapter.js) 收比賽介面的事件，轉給 `serve.py`。只讓「該自己決定」的最後一個事件回答，前面的標 `can_act:false`。
- 打牌之後才翻的寶牌移到打牌之前；最後的 `reach_accepted` 等回答完再送。Mortal 收到這兩種事件會清掉這次能做的動作，而它自己的對戰程式也是這個順序。
- 補的決定：只有「我們的引擎說可以動作、Mortal 卻認為沒有」時回「不要」並標 `fill`。實際次數見下表。

改了什麼（都在 [setup/mortal-s42.sh](../setup/mortal-s42.sh)，不動模型和決策）：

1. 上傳者漏放 `runtime/exe-wrapper`（Cargo 要有才肯編譯，用不到），從它註明的同一個 Mortal 版本補上。
2. 編譯加 `--lib`：原本的指令連用不到的小工具一起編，在 Linux 連結失敗。
3. 由 `inference.py` 產生 `serve.py`：每個事件固定回一行（原本沒動作就不印），`start_game` 時開新的 Session（原說明要求每場重開）。

## 和原本的介面對照

6 場（輪流坐四個位子），把同樣的事件照原順序餵給**沒改過**的 `inference.py` 的 `Session`，逐步比較：**965 次決定全部相同**（打牌 724、不要 190、胡 20、碰 18、吃 7、立直 6）。這個樣本沒有槓。例子：

| 收到 | 回答 |
|---|---|
| 自己摸 中 | 手切 西 |
| 別家打 3 萬 | 不要 |
| 別家打 8 萬 | 胡 |
| 別家打 白 | 碰 |
| 自己摸 8 筒 | 立直 |
| 上家打 5 筒 | 用 4、6 筒吃 |

## 測試

[mortal-s42.test.js](../../../../test/riichi-bench/mortal-s42.test.js) 4 項全過：事件順序、沒回答時的處理、12 場各種動作零錯誤且同種子重打完全一樣、把看不到的牌全部換掉（而且每次從這一局開頭重放）決定不變。後兩項要裝好模型，沒裝會跳過。

## 試跑（種子 `smoke`，樣本小，不能拿來下結論）

| 對手（×3） | 場數 | 每局輸贏 | 平均名次 | 胡牌％ | 自摸％ | 放槍％ | 平均打點 | 每次毫秒 | 不合法／當掉／超時／錯誤 | fill | 決定次數 | 秒（10 個程序） |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `basic` | 100 | +836 ± 163 | 2.02 ± 0.09 | 28.5 ± 1.6 | 7.8 ± 0.9 | 6.9 ± 1.1 | 6562 | 88（最慢 7618） | 0／0／0／0 | 0 | 14999 | 158 |
| `majiang` | 100 | +282 ± 110 | 2.18 ± 0.08 | 21.3 ± 1.5 | 8.1 ± 1.0 | 10.6 ± 0.9 | 6341 | 80（最慢 7300） | 0／0／0／0 | 0 | 16074 | 600 |

誤差以牌山（四場一組）計算。測速時這台電腦同時在跑別的模擬，單獨跑會更快。

## 重現

```
docker build -t riichi-mortal - < scripts/riichi-lab/bench/setup/mortal-s42.Dockerfile
docker run --rm -v riichi-ext:/ext -v "$PWD/scripts/riichi-lab/bench/setup:/setup:ro" riichi-mortal bash /setup/mortal-s42.sh
docker run --rm --network none -v riichi-ext:/ext -v "$PWD:/repo:ro" -v "$PWD/output/bench:/repo/output/bench" riichi-mortal \
  node scripts/riichi-lab/bench/arena.js --a mortal-s42 --b basic --matches 100 --seed smoke --jobs 10 --save output/bench/mortal-s42-basic-smoke.jsonl
```

安裝時要連 `huggingface.co`、`raw.githubusercontent.com`、`download.pytorch.org`、`pypi.org`、`crates.io`；比賽時容器不接網路。這次用 Python 3.12.16、PyTorch 2.16.0（CPU）、NumPy 2.5.5、Node 24.24.0、每個程序一條執行緒。

## 限制

- 只支援 Linux（Windows 用上面的容器）。
- 換 PyTorch 版本或 CPU，小數點後的差異可能讓極少數分數很接近的決定不同；同一台機器重跑完全一樣。
- 訓練資料是真人牌譜，對手是很弱的 `basic` 時不一定發揮最好。
