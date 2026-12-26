# Hugging Face 上的第三方日麻模型

查證時間：2026-12-26（UTC）。只讀說明頁、檔案清單、提交紀錄和小型文字檔；**沒有下載或執行任何權重，也沒有實測棋力**。大小和雜湊都是 Hugging Face API 回報的值。

## 結論

**huggingface.co 已經連得上。七個模型裡，合格的只有一套權重：Mortal-S42。** 它有兩種格式，擇一接就好，兩個都接等於同一個選手參賽兩次。

| 模型 | 判斷 | 一句話理由 |
| --- | --- | --- |
| [`haor/Mortal-S42`](https://huggingface.co/haor/Mortal-S42) | **可參賽** | 三個訓練階段的資料、設定、前後關係都寫了，權重標 Apache-2.0 |
| [`xzhe121/Mortal-S42-onnx`](https://huggingface.co/xzhe121/Mortal-S42-onnx) | **可參賽（和上面是同一個模型）** | 轉檔版，寫明來源版本，聲明沒改權重 |
| [`hhim8826/mortal3-b40c192`](https://huggingface.co/hhim8826/mortal3-b40c192) | 資料不足（最接近合格） | 資料和設定都有，但沒寫誰訓練的、從哪個模型開始 |
| [`VoidShine/mortal-298k`](https://huggingface.co/VoidShine/mortal-298k) | 資料不足 | 沒寫誰訓練的、從哪個模型開始、用了幾場；列出的資料集不公開 |
| [`jjeyxb/mia-mortal-style`](https://huggingface.co/jjeyxb/mia-mortal-style) | 資料不足（卡在上游） | 微調過程很清楚，但起點是 `mortal-298k` |
| [`muse4suzuki/mortal-rl-run`](https://huggingface.co/muse4suzuki/mortal-rl-run) | 資料不足（卡在上游） | 起點 `mortal-582500` 沒寫訓練資料；而且放的是試跑的檔案 |
| [`Zombie9786/jinrui0-model`](https://huggingface.co/Zombie9786/jinrui0-model) | 資料不足 | 轉傳 nanomena 的 Miai 模型；授權清楚，但沒寫訓練資料和起點 |

### 判斷尺度

- 四項都要在頁面上寫出來：誰訓練的、用什麼資料、從哪個模型開始、授權允許使用。
- **S42 也有一處沒寫**：基礎階段是不是從隨機參數開始。判它合格，是因為文件以「本项目」自述訓練過程，三個階段的資料、設定和前後關係都列出來了。
- `hhim8826` 和 S42 的差距不大，差在沒有自述是誰訓練的、也沒交代起點。主控如果認為「有完整設定和資料量」就夠，可以改判；這是尺度問題，不是查到疑點。
- 以上都是發布者自己寫的，沒有第三方驗證。
- 有寫資料來源的六個，用的都是天鳳牌譜（S42 另外用了雀魂）。各頁都沒寫有沒有取得平台同意；`hhim8826` 和 `VoidShine` 有提醒要看天鳳的條款。

## 可參賽：Mortal-S42

### `haor/Mortal-S42`（原版）

| 項目 | 內容 |
| --- | --- |
| 作者 | `haor` |
| 版本 | `524981f21a929e3c3b269f65af79b84163bd02ca`（2026-09-05，兩個提交） |
| 授權 | 權重 Apache-2.0；附的執行程式（`runtime/`、`inference.py`、`build_runtime.py`）AGPL-3.0-or-later（[NOTICE](https://huggingface.co/haor/Mortal-S42/blob/524981f21a929e3c3b269f65af79b84163bd02ca/NOTICE)） |
| 訓練 | 離線訓練，沒有線上強化學習；`stable 380k → H20k → S42.8k` |
| 限制 | 不用登入，公開 |

訓練資料（[訓練說明](https://huggingface.co/haor/Mortal-S42/blob/524981f21a929e3c3b269f65af79b84163bd02ca/TRAINING.zh-CN.md)、[設定](https://huggingface.co/haor/Mortal-S42/blob/524981f21a929e3c3b269f65af79b84163bd02ca/training_config.json)）：

| 階段 | 場數 | 資料 |
| --- | ---: | --- |
| 基礎（380,000 步） | 1,105,845 | 2020–2025 天鳳鳳凰卓半莊 |
| H（20,000 步） | 362,460 | 2018、2022–2025 天鳳 |
| S（42,800 步） | 268,994 | 雀魂（四名魂天的王座南）134,497＋天鳳 134,497 |

場數有重疊，不能相加。

作者自己的測試：和 2024-03-08 的兩個社群模型各打 2,000 場，平均順位略好，但[差距沒有超出誤差](https://huggingface.co/haor/Mortal-S42/blob/524981f21a929e3c3b269f65af79b84163bd02ca/COMMUNITY_BENCHMARK.zh-CN.md)。

### `xzhe121/Mortal-S42-onnx`（轉檔版）

| 項目 | 內容 |
| --- | --- |
| 作者 | `xzhe121`（只負責轉檔） |
| 版本 | `2f7ad48bc29dadd9805b1897f3c5b97b76c0d41a`（2026-10-26） |
| 授權 | 權重 Apache-2.0；頁面註明圖裡的網路結構來自 Mortal 的 AGPL 程式碼，另附 `LICENSE.AGPL` |
| 來源 | 由 `haor/Mortal-S42` 的 `524981f…` 匯出，沒有重新訓練或量化。附的 `model-identity.json` 和原版內容相同 |
| 作者的核對 | 605 個決定，選的動作全部相同，分數最大差 9.5e-6 |

### 檔案

| 檔案 | 大小（bytes） | SHA-256 |
| --- | ---: | --- |
| `haor` 的 `weights/s42-inference.pth` | 43,670,035 | `e5f6955b6f19007fd65315e53291b36994493046bc118b991b959e9dc596d660` |
| `xzhe121` 的 `model.onnx` | 43,673,425 | `30381bf21389e2d25d3edf48fed11bf772336ef3daeee67d1bdae7fb9dd30cb4` |

原版的雜湊在 API 和 `model-identity.json` 一致；轉檔版的在 API 和說明頁一致。

### 接的時候需要什麼

| 項目 | PyTorch 版 | ONNX 版 |
| --- | --- | --- |
| Mortal 模型版本 | v4 | v4 |
| 網路大小 | `conv_channels = 192`、`num_blocks = 40` | 同左，已經包在圖裡 |
| 輸入／輸出 | 觀察 `(1012, 34)`、合法動作 46 個 | `obs` float32 `[batch,1012,34]`、`mask` bool `[batch,46]` → `q` float32 `[batch,46]` |
| libriichi | Mortal commit `0cff2b52982be5b1163aa9a62fb01f03ce91e0d2`；`runtime/libriichi` 附了原始碼 | 仍然需要，用來產生 `obs`；同一版，要另外取得 |
| 檔案格式 | `.pth`，只有 `mortal`、`current_dqn` 兩組參數；**裡面沒有設定**，版本和網路大小要自己指定 | opset 18 |
| 執行環境 | CPython 3.12、PyTorch、Rust 工具鏈和 C/C++ 連結器 | `onnxruntime`，加上編譯 libriichi 的環境 |

- **建議先接 PyTorch 原版**：來源最直接，也附了可用的載入程式和 mjai 對話流程。
- 作者的載入程式預設：不加隨機、開啟和牌規則保護（agari guard）、CPU 不用 AMP。
- 立直要把已執行的 `reach` 事件送回去，才會決定切哪張；換半莊或換座位要重建。細節看[推論說明](https://huggingface.co/haor/Mortal-S42/blob/524981f21a929e3c3b269f65af79b84163bd02ca/INFERENCE.zh-CN.md)。
- libriichi 和 Mortal 的模型程式是 AGPL：照 `TASKS.md`，只能由 `setup` 抓到 `output/riichi-ext/` 當獨立程序跑，不能放進 repo。
- 模型是用四人半莊訓練的；東風和其他規則沒有驗證。

**下載會用到另一個網域。** 只送 HEAD 查 `model.onnx`，網站轉到 `us.aws.cdn.hf.co`。目前環境只開放 `huggingface.co`，接的人要先加這個網域。轉到哪裡由網站決定，之後可能不同，以實際被擋的為準。

## 資料不足

### `hhim8826/mortal3-b40c192`

- 版本 `7784a9deddf63df03f023474116f715850d3c7a0`（2026-09-12），AGPL-3.0。
- 有寫：191,132 場天鳳鳳凰卓、跑一輪、107,200 步、2023-03-25 完成，[完整設定](https://huggingface.co/hhim8826/mortal3-b40c192/blob/7784a9deddf63df03f023474116f715850d3c7a0/model_meta.json)公開。
- 說這批資料包含在公開的 [`hhim8826/tenhou-houou-mjai`](https://huggingface.co/datasets/hhim8826/tenhou-houou-mjai) 裡，但沒寫是哪 191,132 場。
- **沒寫**：誰訓練的、從隨機參數還是別的模型開始。
- 如果之後補齊或改判：Mortal **v3**、192×40、觀察 `(934, 34)`。S42 附的 libriichi（`0cff2b5`）[支援 v1 到 v4](https://huggingface.co/haor/Mortal-S42/blob/524981f21a929e3c3b269f65af79b84163bd02ca/runtime/libriichi/src/consts.rs)，v3 的大小也相符；但頁面沒寫作者用哪一版，編碼內容是否相同沒驗證。`.pth` 內含設定；ONNX 是 opset 17。

| 檔案 | 大小（bytes） | SHA-256 |
| --- | ---: | --- |
| `mortal.pth` | 45,464,696 | `ec679c428766af25fe2c0520938fffc7047f6c8016e3930f3b6c61fdabe48559` |
| `mortal.onnx` | 45,437,193 | `ce6c44cb25f9381cb31065a035556df2ea5e86107b44151a8eff8c266e40971e` |
| `grp.onnx`（預測名次，不打牌） | 237,596 | `b2f05b469a2951fdd2fd873a3b63a43341c7cb869fe34898c8c08c42b40e89c8` |
| `tenpai.onnx`（讀聽牌，不打牌） | 4,013,332 | `50893ddca230bd90c678086bc8e3b9fe229492b5c9f15fe8145149464b8c1cea` |

### `VoidShine/mortal-298k`

- 版本 `dbbea7e3d34f99ec43fc4834ab7f2aaaed70b6ee`（2026-03-21），AGPL-3.0，附 LICENSE。
- 有寫：2025–2026 天鳳高段四人半莊、298,000 步、v4、192×40，[設定檔](https://huggingface.co/VoidShine/mortal-298k/blob/dbbea7e3d34f99ec43fc4834ab7f2aaaed70b6ee/config.toml)公開。
- **沒寫**：誰訓練的、從哪個模型開始、用了幾場。
- 標籤列的資料集 `VoidShine/mortal-dataset`，不登入時 API 回 HTTP 401，看不到內容（分不出是不公開還是不存在），依規定跳過。

| 檔案 | 大小（bytes） | SHA-256 |
| --- | ---: | --- |
| `mortal_298k.pth` | 130,774,416 | `bfb3a6c072aa0bfd4171a9cdc77cb6c02ae42cde920843f9e5784394f23447d8` |

### `jjeyxb/mia-mortal-style`

- 版本 `ab7351d6a55b1c7d399189b6d662c99ea058cc1f`（2026-09-30），AGPL-3.0。自述是大學畢業專題 [MIA](https://github.com/jjeyxb/mahjong) 的成果。
- 有寫：從 `mortal-298k` 續訓到 327,800 步，語料是天鳳鳳凰卓 25,543 場，照副露率、立直率各挑兩端 66 人。v4、192×40。
- **這一層是清楚的，缺的全在上游**：`mortal-298k` 如果補齊，四份風格模型也跟著合格。
- 作者自述四份的平均順位和基準沒有顯著差異，差別在打法。
- `mortal_298k.pth` 是轉傳，雜湊和 VoidShine 的完全相同。

| 檔案 | 大小（bytes） | SHA-256 |
| --- | ---: | --- |
| `style_call_high.pth` | 130,799,620 | `2aaad62d0be379ae891609b67b3ef2495aae08e53a7557b3368490c734fbece9` |
| `style_call_low.pth` | 130,797,731 | `dfd7586ff00b87b7fa1153d9506ff53038ec49d6d417c3e7f00bc9254a969769` |
| `style_reach_high.pth` | 130,801,509 | `bb1ade1c5c0ba916804e006b0d277036c1c118f873a9ac6f00275a751c69a610` |
| `style_reach_low.pth` | 130,799,620 | `5253d5afec1cdf3ecb92a17bb69ad35e33db5126febd80dde90183361146e791` |
| `mortal_298k.pth`（轉傳） | 130,774,416 | `bfb3a6c072aa0bfd4171a9cdc77cb6c02ae42cde920843f9e5784394f23447d8` |
| `grp.pth`（不打牌） | 1,420,205 | `26fd95a9e13d356d2e152edc64174c408a999e276837c7d75b7f3c5fa75549ab` |

### `muse4suzuki/mortal-rl-run`

- 版本 `e2708f3409ad79139039171df80ad5ea4a94321a`（2026-12-03），AGPL-3.0-or-later，專案人署名 Suzuki。
- 自述的來歷：`VoidShine/mortal-298k` → [`Yuchen1457/mortal-582500`](https://huggingface.co/Yuchen1457/mortal-582500) → 這個。資料打算用 [`nikketryhard/tenhou-houou-mjai`](https://huggingface.co/datasets/nikketryhard/tenhou-houou-mjai) 的天鳳牌譜。
- **上游缺資料**：`mortal-582500`（版本 `7386c9f5c751a3ea75efea99737cef5a5ef950f1`，AGPL-3.0）沒寫續訓用什麼資料、誰訓練的，只說轉傳的許可已由 repo 擁有者確認。
- **不是成品**：說明頁說 `pilot/` 是試跑、`run/` 才是正式訓練，但 repo 裡只有 `pilot/`；[進度檔](https://huggingface.co/muse4suzuki/mortal-rl-run/blob/e2708f3409ad79139039171df80ad5ea4a94321a/pilot/state.json)寫 `mode: pilot`、6,000 步。
- 說明頁沒寫模型版本和網路大小；上游標 v4、觀察 `(1012, 34)`。
- 另外附了編譯好的 `libriichi-cp313.so`，沒寫從哪個 commit 編的，不要用。

| 檔案 | 大小（bytes） | SHA-256 |
| --- | ---: | --- |
| `pilot/mortal.pth` | 130,778,331 | `0322a0e7a51c0ff647e259d86bd6271d4c11f341d01b51284c4512b1f5edd0c1` |
| `pilot/baseline.pth`（和 `mortal_582500.pth` 雜湊相同） | 130,786,031 | `738e0d6e3c0ce9671629554ad39abd147d2ffbac676e80b194c83f2acc0fea20` |
| `pilot/grp.pth`（不打牌） | 1,419,230 | `66d3409d0f262053fd6650d7993a393153448a8447666050124e8fda5e1574d0` |
| `env/libriichi-cp313.so` | 23,661,280 | `26701eaabf9e599160da060674ece7f85ca24a70e6cc1d911432f3ecf6177ded` |

### `Zombie9786/jinrui0-model`

- 版本 `3e4f6101e37c95d2619d06d1bb2e22e8d43dccd5`（2026-12-19）。
- **轉傳別人的模型**：頁面說是 nanomena 的 Miai Riichi 四人模型，沒有修改，只切成三段。頁面沒有把它說成 Mortal。
- 授權 [Miai Model License 1.0](https://huggingface.co/Zombie9786/jinrui0-model/blob/3e4f6101e37c95d2619d06d1bb2e22e8d43dccd5/MODEL-LICENSE.txt)：允許使用、修改、散布和商用；散布時要附授權、標示「Miai Mahjong by nanomena」和 https://riichi.miai.moe/ 。授權本身不擋參賽。
- **沒寫**：訓練資料、從哪個模型開始、網路結構、輸入格式。只提到用 Mikiri 推論引擎（MIT）執行。
- 原作者的網站不在這次開放的網域裡，沒查；在 Hugging Face 上用 `miai` 搜尋和查 `nanomena` 帳號，都沒找到原作者自己放的版本。要用的話，應該從原作者那裡確認並取得。

| 檔案 | 大小（bytes） | SHA-256 |
| --- | ---: | --- |
| 合併後 `riichi-4p-2612.safetensors`（`model.json` 自述） | 51,487,700 | `00c647edef44bccef45b5df36ee5f2181fc6070bd26253968461dcb3892bae04` |
| `….part0` | 25,165,824 | `5fbf294ad03cfc1a0f982ee5ad18859ff09b6196ab0304fafb5ecf5070e2c1d7` |
| `….part1` | 25,165,824 | `69e74df16fad6c1386cd17aff7279401df766abc00f8e756c990b547b790faa4` |
| `….part2` | 1,156,052 | `e616688ba1c63b6de60cd5d2be63991dd5bb9bb8e1ec5206c3124c70126bcbfd` |

三段大小加起來等於 `model.json` 寫的總大小；合併後的雜湊沒有驗證（要下載才能算）。

## 搜尋時看到的其他模型

用 `mortal`、`mahjong`、`riichi`、`mjai`、`majsoul`、`tenhou`、`suphx`、`麻雀`、`麻将`、`akagi`、`miai` 搜尋，每個字最多看 100 筆，不保證齊全。以下只看說明頁，沒有像上面那樣細查。

| 模型 | 初步判斷 | 重點 |
| --- | --- | --- |
| [`zangjiucheng/riichippo`](https://huggingface.co/zangjiucheng/riichippo) | 資料不足，**值得再查** | 不是 Mortal，用 RiichiEnv 訓練。`READMD.md` 寫 Apache-2.0、2024 和 2025 天鳳牌譜、完整訓練步驟；沒寫誰訓練的、場數、網路結構 |
| [`Draft12138/RiichiLM-Base`](https://huggingface.co/Draft12138/RiichiLM-Base) | 資料不足，**值得再查** | 不是 Mortal。明寫從隨機參數開始、4,585,517 場，只缺牌譜來自哪裡。CC-BY-NC-4.0，不能商用 |
| [`shinkuan/Mortal_20240308`](https://huggingface.co/shinkuan/Mortal_20240308) | 資料不足 | v4，只寫離線訓練、2010–2023 天鳳、MIT；沒寫誰訓練的、起點。雜湊和 S42 測試用的兩個社群模型相同 |
| [`Yuchen1457/mortal-582500`](https://huggingface.co/Yuchen1457/mortal-582500) | 資料不足 | 見上面 `muse4suzuki` 一節 |
| [`banxiaweiliang/Mortal-S42`](https://huggingface.co/banxiaweiliang/Mortal-S42) | 重複，不用 | 提交訊息寫「Duplicate from haor/Mortal-S42」，權重雜湊相同 |
| [`TTDXQ/Qwen3-4B-Instruct-2507-mahjong-alpha`](https://huggingface.co/TTDXQ/Qwen3-4B-Instruct-2507-mahjong-alpha) | 不可參賽 | 只會建議切牌，不含赤寶牌，不能打完整場 |
| [`KeisukeTTTT/mahjong-ai`](https://huggingface.co/KeisukeTTTT/mahjong-ai) | 不可參賽 | 沒有說明頁，也沒有授權 |
| [`pjura/mahjong_ai`](https://huggingface.co/pjura/mahjong_ai)、[`mitsutani/mahjonglm-100m`](https://huggingface.co/mitsutani/mahjonglm-100m) | 跳過 | 要登入並同意條款才看得到 |

## 給主控的建議

1. 先接 `haor/Mortal-S42`，固定在 `524981f…`，並核對 SHA-256。
2. 想要第二個 Mortal，先決定 `hhim8826` 的尺度，或由使用者去問作者兩件事：是不是自己訓練的、從哪裡開始。
3. 問到 `VoidShine/mortal-298k` 的來歷最划算：補齊後，`mia-mortal-style` 的四份風格模型也一起解鎖。

## 連線紀錄

| 時間（UTC） | 結果 |
| --- | --- |
| 06:30、06:59 | 代理回 `HTTP/1.1 403 Forbidden (agent proxy: no rule or network setting allows this host)`，curl 回 `(56) CONNECT tunnel failed, response 403` |
| 07:00 | `https://huggingface.co/` 回 HTTP 200 |

- 原因：這個對話用的雲端環境 `Default`，允許網域原本是空的。使用者在卡片上核准後加入 `huggingface.co`，之後就連得上。
- 查詢太密時網站會回 HTTP 429，等一下再試就好。
- 沒有登入、沒有用鏡像站。
