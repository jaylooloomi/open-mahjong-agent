# 日麻電腦打法

程式在 `src/ai/riichi/`，沙盒和無畫面模擬預設都用 `standard`。強度與所有實驗（含失敗的）見 [bot-research.md](bot-research.md) 的「日本麻將」。

## 怎麼決定

每一種打法都換算成點數，選最高的：

> 期望值 = 不放槍的機率 × 這手牌之後平均能贏的點數 − 這張牌放槍的損失

- **手牌值幾點**（`value.js`）：從現在到流局，一巡一巡算。摸到有用的牌就前進，聽牌後看自摸和別人放槍的機會，中途別人先胡就沒了。點數用規則引擎的計分程式算，所以寶牌、役、沒有役不能胡都自然算進去。立直和不立直各算一次。離聽牌兩步以內才這樣算，更遠時看進張張數。
- **放槍的損失**（`danger.js`、`tables.js`）：現物、筋、壁、字牌剩幾張、第幾巡、寶牌，乘上對手聽牌的機率和他大約胡幾點。算法與統計表移植自 [mahjong-helper](https://github.com/EndlessCheng/mahjong-helper)（MIT，版權聲明在 `tables.js`）。
- **吃碰**：吃碰之後的期望值比不吃碰高才做。
- **一般型和七對子、國士分開算**，取高的。

電腦只看得到自己的牌和公開資訊；`test/riichi/bots.test.js` 會確認就算把別家的牌也給它，決定也不變。

## 種類

| 名稱 | 說明 |
| --- | --- |
| `standard` | 標準 |
| `aggressive` | 進攻：比較不怕放槍 |
| `cautious` | 保守：比較怕放槍 |
| `basic` | 只求聽牌：只看進張，聽牌就立直，不防守、不吃碰。評估時的對照組 |
| `simple` | 沙盒最早的簡單打法，留作對照 |
| `random` | 亂打，測試用 |

對標準 ×3：進攻 −2 ± 37、保守 −50 ± 34、簡單 −435 ± 57、只求聽牌 −641 ± 62（每局點數）。前三種實力相當、風格不同，後兩種明顯較弱。沙盒可以選對手用哪一種（`random` 除外）。

`bot.advise(obs, req)` 回傳跟 `decide()` 一樣的動作，加上每個選擇的評分、放槍率、進張，沙盒的打牌建議用的就是它。

參數都在 `bots.js` 的 `STANDARD`，可以用 `createBot('standard', { style: { danger: 1.2 } })` 覆寫。

## 有多強

對三家 majiang-ai，在調參數沒用過的牌山上打 4,800 場：平均名次 2.401 ± 0.019（2.5 是平手），每局 +148 ± 25 點。沒有跟真人或 Mortal 這類大型模型比過，不能說等於哪個段位。

## 評估

```
node scripts/riichi-lab/arena.js --a standard --b basic --matches 1200 --seed tune --jobs 40
node scripts/riichi-lab/arena.js --a standard --b majiang --matches 1200 --seed valid --set danger=0.7
```

A 坐一家、B 坐另外三家；每副牌山打四場，A 輪流坐四個位子。`--set` 改 A 的參數，`--setb` 改 B 的。對手是 `majiang` 時用 [majiang-ai](https://github.com/kobalab/majiang-ai)（MIT，只裝在開發環境），我們的引擎和 majiang-core 同步前進，每一局都核對點數。majiang-ai 很慢，1,200 場約要半小時。

`scripts/riichi-lab/versus.js` 的 `onShadow` 可以讓 majiang-ai 在我們的座位旁聽，列出同一個局面它會怎麼做，用來找打法的缺陷。

## 限制

- 不看名次：有寫好（`usePlacement`），但測起來沒有比較好，預設關閉。
- 沒有考慮牌型相同向聽之間的改良（`swap`），測起來也沒有比較好。
- 線上日麻遊戲的認牌和點擊還沒做；現在能用在沙盒、無畫面模擬，以及只看畫面打日麻沙盒（`src/live/riichi/brain.js`）。
- 看畫面打牌時分不出對手是手切還是摸切，算對手聽牌機率時當作一半一半；評估的數字是分得出來時的成績。
