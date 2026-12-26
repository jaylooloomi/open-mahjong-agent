# 比較外部日麻策略

把別人的策略當成獨立程序，用 mjai 格式問它怎麼打；裁判是我們的引擎。結果寫在 `docs/riichi-strategy-bench.md`。

| 檔案 | 用途 |
|---|---|
| `arena.js` | 對戰：參賽者 ×1 對 對手 ×3，每副牌山四場輪流坐四個位子；`--save` 可以中斷後接著跑 |
| `verify.js` | 證明自己的打法走介面和直接呼叫，每一步都一樣 |
| `mjai.js` | 引擎 ⇄ mjai；**哪些資訊能給策略看，只在 `Feed` 決定** |
| `external.js`、`pipe-worker.js` | 管外部程序、計數不合法／當掉／超時 |
| `table-view.js`、`client.js` | 給 JS 轉接用：還原場面、讀寫一行一行的 JSON |
| `own-bot.js` | 自己的打法走介面，也是寫轉接的範例 |
| `entrants/<名稱>.json` | 參賽者登記 |
| `setup/<名稱>.sh` | 把那個專案抓到 repo 外、固定在某個 commit、裝好 |

```
npm install --no-package-lock          # repo 沒有 package-lock，npm ci 不能用
node scripts/riichi-lab/bench/verify.js basic 20 smoke
node scripts/riichi-lab/bench/arena.js --a own:basic --b basic --matches 100 --seed smoke --jobs 4
node scripts/riichi-lab/bench/arena.js --a <名稱> --b basic --matches 100 --seed smoke --jobs 4 --save output/bench/x.jsonl --faults output/bench/x-faults.jsonl
```

外部專案一律放 `output/riichi-ext/<專案>`（不進 git），或用環境變數 `RIICHI_EXT` 指定別的地方。

## 協定

標準輸入一行一個 JSON。**只有 `request_action` 要回答**，回答一行 JSON；其他行都不要回。除錯訊息寫到 stderr，不要寫 stdout。

```json
{"type":"request_action","seq":12,"possible_actions":[{"type":"dahai","actor":0,"pai":"5mr","tsumogiri":false}]}
```

- 回答 `possible_actions` 裡的其中一個，並帶上同樣的 `seq`。多的欄位不管。`dahai` 要說對 `tsumogiri`（剛摸的那張 = true）。
- 立直分兩段：先回 `{"type":"reach","seq":n}`，接著會收到自己的 `reach` 事件和下一個 `request_action`（裡面只有能當宣言牌的 `dahai`）。`possible_actions` 的 `reach` 有 `candidates`，列出哪些牌可以。
- `fill`：這次的決定**不是原專案算的，是轉接自己補的**，要加 `"fill":"原因"`，會分開計數。
- 內部出錯就回 `{"type":"error","message":"…","seq":n}`，不要自己偷偷換一個打法。

牌名：`1m`～`9m`、`1p`～`9p`、`1s`～`9s`、赤五 `5mr` `5pr` `5sr`、`E S W N`、`P`（白）`F`（發）`C`（中）。看不到的牌是 `?`。

會收到的事件：`start_game`（`id` 是自己的座位）、`start_kyoku`（`tehais` 只有自己的看得到；`scores` 已扣掉以前的立直棒）、`tsumo`、`dahai`、`reach`、`reach_accepted`、`chi`、`pon`、`daiminkan`、`ankan`、`kakan`、`dora`、`hora`、`ryukyoku`、`end_kyoku`。

和常見的 mjai 不同的地方：

- 事件是「輪到自己決定時」才一次補齊，所以中間沒輪到自己的一局可能整局沒收到，下一次會直接從新的 `start_kyoku` 開始；每局狀態都要在 `start_kyoku` 重設。
- 明槓、加槓的 `dora` 在打牌（`dahai`）之後才來；別家打牌之後可能先收到 `dora` 才問要不要吃碰。
- 沒有 `end_game`；同一個程序會連續打很多場，收到 `start_game` 就全部重設，亂數也要重設成固定種子（同樣的牌要能重現）。
- 碰和大明槓有赤五時固定用赤的；吃有赤五時兩種吃法都列。

規則：雀魂段位戰的半莊（25,000 開始、30,000 才結束、赤五三張、有食斷、不准食替、一炮多響、途中流局、流局滿貫、包牌），細節是 `scripts/riichi-lab/crosscheck.js` 的 `OURS`。跟正式的雀魂規則差三個很少見的地方（國士不能搶暗槓、天和算最後摸的那張、延長時一炮多響莊家不優先），因為 majiang-core 沒有，要讓每一桌都一樣。

## 出錯怎麼辦

不合法、超時、當掉、自己回報錯誤都會計數。牌局要能繼續，所以裁判做固定動作：不吃碰、摸切；當掉或超時會重開程序，把這一場的事件重放。這些次數都會公開；**超過決定次數的 0.1% 就不列入排名**。

超時預設每次 10 秒、第一次 60 秒，可以在登記檔用 `timeout`、`firstTimeout` 改（毫秒）。

## 成績檔

第一行是設定，之後一副牌山一行。誤差以牌山為單位；和 `standard` 的差距把同一副牌山配成一對來算（`stats.js`）。
