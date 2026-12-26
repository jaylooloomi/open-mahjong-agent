# Akagi 內建打法（akagi）

## 結論

**可以參賽，A 類 7 個步驟都做完了。**

- **有內建 AI，是模型，不是規則**：一個約 66 萬參數的小型神經網路，權重就在 repo 裡、會編進執行檔。
- **來源與授權清楚**：作者自己用 repo 裡的程式，拿天鳳牌譜模仿學習訓練出來；整個 repo 是 Apache-2.0。唯一沒交代的是用了哪一批牌譜（見「限制」）。
- **可以離線單獨跑**：只編 `native_bot` 這個子套件，不需要 Akagi 的視窗、代理、瀏覽器，也不連線。測試在完全沒有網路的環境（`unshare -rn`）也通過。
- **轉接沒有接錯**：40 場、5767 次決定，和原版 Akagi 的 `NativeBot::react` 逐一比，全部相同。
- **試跑兩組各 100 場，出錯 0 次、補的決定 0 次**，符合 0.1% 的門檻。

| 對手（×3） | 每局輸贏 | 胡牌 | 自摸 | 放槍 | 平均打點 | 平均失點 | 立直 | 副露 | 平均名次 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `basic` | **+358 ± 145** | 24.4% ± 1.2 | 6.5% ± 1.0 | 8.1% ± 1.3 | 6404 ± 227 | 7481 ± 410 | 19.6% ± 1.8 | 25.9% ± 2.3 | 2.29 ± 0.10 |
| `majiang` | **+94 ± 107** | 18.8% ± 1.2 | 7.3% ± 0.8 | 10.9% ± 1.0 | 6591 ± 348 | 4703 ± 315 | 20.6% ± 1.6 | 24.5% ± 1.9 | 2.39 ± 0.11 |

± 是一個標準誤，以牌山為單位（25 副）。**贏 `basic` 約 2.5 個標準誤；對 `majiang` 還在誤差內，不能說比較強。** 100 場只夠確認接得起來，強弱要看正式比賽。

## 版本、授權、模型來源

| 項目 | 內容 | 依據 |
|---|---|---|
| 版本 | `6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d`（2026-12-16，v3.10.0） | [Cargo.toml](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/Cargo.toml#L3) |
| 授權 | Apache-2.0，Copyright 2026 Shinkuan | [LICENSE.txt](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/LICENSE.txt)、[NOTICE](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/NOTICE)；子套件自己也寫明 Apache-2.0、沒有用到 copyleft 的程式：[native_bot/Cargo.toml](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/native_bot/Cargo.toml#L6-L8) |
| 是預設打法 | 四人預設就是 `akagi-native` | [src/config/bot.rs](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/src/config/bot.rs#L344)、[README](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/README.md#L223-L231) |
| 權重 | `native_bot/weights/akagi4p.safetensors`，SHA-256 `33c20aab…709a1d`，編進執行檔 | [defaults.rs](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/native_bot/src/defaults.rs#L8-L9) |
| 怎麼訓練的 | 天鳳真人牌譜、模仿學習；4 萬場 → 600 萬筆、10 輪，驗證集命中率 75.9% | [train/README.md](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/native_bot/train/README.md#L1-L66)、[train.py](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/native_bot/train/train.py)、換上現在這份權重的 [commit e8f9e56](https://github.com/shinkuan/Akagi/commit/e8f9e569af0a798195ade39b22c2bd044d7380d0) |
| 規則引擎 | `riichienv-core` 0.4.8（crates.io），Apache-2.0 | [Cargo.toml](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/native_bot/Cargo.toml#L27) |

轉接用到的套件共 125 個，授權都是寬鬆的；沒有只能用 GPL 的（`r-efi` 是 MIT、Apache、LGPL 三選一）。

**沒有用的部分**：
- 雲端推論：[要金鑰、連外部伺服器的更強模型](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/README.md#L233-L240)，[預設關閉](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/src/config/bot.rs#L72)。所以這裡的成績**只代表內建的本機模型**，不代表 Akagi 的雲端模型。
- 外掛機器人（例如 Mortal）：要使用者自己裝，不是 Akagi 的打法。
- 連線、代理、自動點擊：完全沒有編進參賽程式，也沒有執行。

作者自己說這個模型「刻意保持中等水準」，是合理的預設值而不是頂尖引擎（[native_bot/README.md](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/native_bot/README.md#L8-L10)）。

## 策略怎麼運作

1. 把看得到的事件交給 `riichienv-core` 還原牌局，得到「規則引擎認為可以做的動作」。
2. 把場面編成 39 個特徵 × 34 種牌的表：手牌、赤五、剛摸的牌、聽牌、寶牌、四家的捨牌／副露／立直／點數、最後一張捨牌、場風自風、本場、供託等（[obs.rs](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/native_bot/src/obs.rs#L16-L41)）。
3. 小型卷積網路一次算出 82 種動作的分數，**在可以做的動作裡直接挑分數最高的**（[engine.rs](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/native_bot/src/engine.rs#L213-L283)）。切牌、吃碰槓、立直、和牌、流局、跳過都由同一個模型決定，沒有搜尋，也沒有亂數。
4. 赤五和普通五是同一個動作，兩張都有時打普通的（[action_codec.rs](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/native_bot/src/action_codec.rs#L82-L131)）。
5. 立直的宣言牌，是假設已經喊立直後再問一次模型。

## 轉接怎麼做

- `adapters/akagi/src/main.rs`：Rust 常駐程式，直接呼叫 `native_bot` 的 `Engine::feed`、`Engine::decide`。
- **沒有改 Akagi 的任何原始碼，也沒有調參數。** 事件只改一處：`start_game` 的座位編號由數字改成字串，和原版的 [convert.rs](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/src/game_state/convert.rs#L24-L46) 一樣。
- 每個程序固定用一條執行緒（`RAYON_NUM_THREADS=1`），不和別的程序搶處理器。
- 內部當掉會被接住，這一局之後都回報 `error`，不會偷偷換打法。

**補的規則（會標 `fill`）**，兩組試跑、共 31,932 次決定都是 **0 次（0%）**：

| 情況 | 怎麼補 |
|---|---|
| 模型選的動作裁判不允許 | 在裁判給的動作裡，挑同一次模型輸出分數最高的 |
| 輪到自己打牌，模型卻沒有回答 | 摸切 |

第一種主要來自原版規則引擎的兩個盲點：不記得[放過能胡的牌之後的振聽](https://github.com/shinkuan/Akagi/blob/6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d/native_bot/src/chankan.rs#L56-L63)（測試裡有這個例子），以及用 mjai 事件重播時「第一巡」的旗標不會取消，第二巡以後仍以為能九種九牌流局。

原版沒有動作可選時會回 `none`，轉接照樣回 `none`，這是原版的答案，不算補。

## 和原版對照

`adapters/akagi/reference` 把**完整的原版 Akagi** 當函式庫編進來，同一串事件交給它的 `NativeBot::react`（預設設定、雲端關閉；不開視窗、不連線），由 `check.js` 逐次比：

- **40 場、5767 次決定，5767 次相同**：切牌 4513、跳過 945、碰 103、立直 81、和牌 75、吃 46、加槓 3、暗槓 1。大明槓、九種九牌這批沒有選過。
- 81 次立直裡，原版預告的宣言牌也和轉接第二段的答案相同。

其中 8 個局面（種子 `對照`）：

| 牌局 | 最後的事件 | 裁判給的選擇 | 原版的答案（它自己顯示的機率） | 轉接 |
|---|---|---|---|---|
| 0，座位 0 | 自己摸 6p | 打 13 種牌之一 | 打 1s 61%（9s 29%、中 10%） | 打 1s |
| 0，座位 0 | 上家打 7p | 用 56p 吃、跳過 | 跳過 99.99% | 跳過 |
| 0，座位 0 | 自己摸 6p | 切牌、立直 | 立直打 4s 77%（默聽 23%） | 立直，再打 4s |
| 0，座位 0 | 下家打 7m | 和牌、跳過 | 和牌 99.99% | 和牌 |
| 0，座位 0 | 下家打南 | 碰、跳過 | 碰 96% | 碰 |
| 0，座位 0 | 上家打 8m | 用 79m 吃、跳過 | 吃 99% | 吃 |
| 5，座位 1 | 自己摸 4s | 暗槓、切牌 | 暗槓 4s 76% | 暗槓 4s |
| 11，座位 3 | 自己摸中 | 加槓、切牌 | 加槓中 39%（7s 32%） | 加槓中 |

## 試跑數據

4 核心的 Linux 雲端機器，`--seed smoke`，各 100 場（25 副牌山 × 4 個座位）：

| 對手 | 局數 | akagi 決定次數 | 每次決定 | 最慢一次 | 不合法／超時／當掉／錯誤 | `fill` | 花多久 |
|---|---:|---:|---:|---:|---:|---:|---|
| `basic` | 986 | 15,284 | 0.85 ms | 42 ms | 0／0／0／0 | 0 | 13 秒（`--jobs 2`，同時在跑對照） |
| `majiang` | 1,104 | 16,648 | 1.10 ms | 37 ms | 0／0／0／0 | 0 | 約 6 分鐘（`--jobs 4`，中斷後接著跑；時間幾乎都是 majiang-ai 用掉的） |

- 名次分布（1～4 名）：對 `basic` 29／26／32／13；對 `majiang` 24／29／31／16。
- **可以重現**：用安裝腳本在全新的資料夾重裝一次，再跑同樣的 100 場 `basic`，25 副牌山的成績（時間除外）完全相同。
- 成績檔：`data/akagi-basic-smoke.jsonl`、`data/akagi-majiang-smoke.jsonl`。

## 重現

```
npm install --no-package-lock
bash scripts/riichi-lab/bench/setup/akagi.sh
node --test test/riichi-bench/akagi.test.js
node scripts/riichi-lab/bench/arena.js --a akagi --b basic --matches 100 --seed smoke --jobs 2
node scripts/riichi-lab/bench/arena.js --a akagi --b majiang --matches 100 --seed smoke --jobs 4
```

需要 git、Rust，會連 github.com 和 crates.io；4 核心約 2 分鐘編完。

和原版對照還要編完整的 Akagi（第一次約 6 分鐘），Ubuntu 要先裝套件：

```
apt-get install -y --no-install-recommends libwebkit2gtk-4.1-dev librsvg2-dev libsoup-3.0-dev libssl-dev protobuf-compiler
bash scripts/riichi-lab/bench/setup/akagi.sh reference
node scripts/riichi-lab/bench/adapters/akagi/check.js 40 對照 例子
```

## 限制與沒解決的問題

1. **不知道是哪一批天鳳牌譜**：作者只寫「天鳳牌譜」「本機的語料」，沒說段位、年份或下載來源，因此訓練資料本身能不能這樣用，無法從 repo 查證。權重是作者自己訓練、自己以 Apache-2.0 放出來的，所以判斷可以用。
2. **原版會漏掉「只有嶺上開花一役」的自摸**：用 mjai 事件重播時，`riichienv-core` 不會記錄這是嶺上牌，模型就看不到和牌的選項。我用一個加槓後自摸的局面試過，它打 8s 而不是和牌。這是原版本來的行為，轉接沒有替它修；對照的 40 場裡沒有遇到。
3. **有些特徵在重播時固定是空的**（巡數、立直宣言牌）。訓練用的也是同一條路徑，所以訓練和比賽一致，不是漏給。
4. 天鳳規則和雀魂規則的差別它不知道，例如包牌、延長的條件；模型本來就沒有這些特徵。
5. Windows 沒有實際跑過；安裝腳本和登記檔已考慮 `.exe`。
6. 共用介面和引擎沒有發現錯誤。
7. `npm test` 在 Linux 有 1 個失敗，**和這次的修改無關**：1710 個測試，1693 通過、16 跳過、1 失敗。失敗的是 `test/sites/accounts.test.js`「換帳號時只關那個帳號的視窗…」，它比的是 Windows 路徑（`C:\A` 和 `C:\A\`）。在沒有任何修改的 `research/riichi-strategy-bench`（`0575806`）單獨跑同一個檔案，也是同一個失敗。那個檔案不在這次可以改的範圍，所以沒有動。
