# mahjong-helper 接進比賽

> 草稿：對 majiang 的試跑還沒跑完，`@…@` 的地方跑完才填。

## 結論

- **能比。** 它會算出推薦切哪張（進攻）和最安全的一張（防守），可以離線當獨立程序跑，出錯次數是 0。
- **但是成績不只是它的。** 它是給人看的助手，只列數字：什麼時候該守、要不要立直、要不要吃碰，它都沒有說（原始碼裡寫著 `TODO: 根据是否听牌/一向听、打点、巡目、和率等进行攻守判断`）。這些由轉接用固定規則補，佔 @FILL@ 的決定。比賽結果要讀成「mahjong-helper 的推薦＋這裡寫的固定規則」。

@TABLE@

（種子 `smoke`，各 25 副牌山、每副坐四個位子；± 是標準誤差，以牌山為單位。）

## 版本與授權

- https://github.com/EndlessCheng/mahjong-helper ，commit `514bb97c5a6d157fa2ed1ac804a53cb9b559d7d0`（2022-06-23，目前最後一版）。
- MIT（[LICENSE](https://github.com/EndlessCheng/mahjong-helper/blob/514bb97c5a6d157fa2ed1ac804a53cb9b559d7d0/LICENSE)）。
- 沒有安裝腳本，只有 `go build`；相依套件由 Go 從 proxy.golang.org 下載，`go.sum` 核對。
- 連網：原版的命令列會查有沒有新版（我們編的是 `dev` 版，不查）、伺服器模式在本機開連接埠。轉接模式兩個都不走，不連任何網路。

## 它怎麼決定

- **進攻推薦**（[`simpleBestDiscardTile`](https://github.com/EndlessCheng/mahjong-helper/blob/514bb97c5a6d157fa2ed1ac804a53cb9b559d7d0/analysis.go#L11-L29)）：畫面上那張表的第一列。
  - 聽牌：局收支（和牌率 × 點數 − 1500 左右的損失），差不到 100 才比和牌率。
  - 一向聽：進張數 × 局收支。
  - 兩向聽以上：先丟沒用的么九，再比速度、進張、改良。
  - 一向聽、門清、打過不到 9 張、進張少於 9 張，而且退一步比較快：改推薦退向聽（畫面的「向听倒退？」）。
- **防守推薦**（[`getBestDefenceTile`](https://github.com/EndlessCheng/mahjong-helper/blob/514bb97c5a6d157fa2ed1ac804a53cb9b559d7d0/cli.go#L108-L128)）：手上綜合危險度最低的一張。危險度＝三家各自的銃率（現物、筋、壁、早外、寶牌、巡數、大約點數）乘聽牌率再合起來。
- **吃碰**（[`CalculateMeld`](https://github.com/EndlessCheng/mahjong-helper/blob/514bb97c5a6d157fa2ed1ac804a53cb9b559d7d0/util/shanten_improve.go#L897-L944)）：列出每種叫法加上叫完切哪張，照同樣的順序排；不說該不該叫。

## 轉接怎麼做

`adapters/mahjong-helper/bench_mjai.go` 和它的 main 套件一起編譯，實作它自己的 `DataParser`，把 mjai 事件交給**它原本的場面追蹤**（`roundData.analysis`，走天鳳那條路）。剩餘張數、手切摸切、副露後手切、一發、立直後通過的牌、早外，都是它自己算的。它不看點數、場上的立直棒和牌山剩幾張（剩幾張自己推），所以沒有漏給什麼。

**照它的推薦**（不標 `fill`）：沒有人危險時切進攻推薦；吃碰後切它一起列的那張；它認得的和牌一律和（自摸是「已和牌」，榮和是牌在它列的進張裡）。

**它沒有說、轉接補的**（標 `fill`）。規則在試跑之前定好，沒有拿成績回頭調：

| 決定 | 規則 |
|---|---|
| 攻守 | 有人聽牌率超過 50%（它自己顯示安牌的門檻，立直是 100%）：自己沒聽牌就切防守推薦，聽牌就切進攻推薦。兩個推薦是同一張時不算補 |
| 立直 | 進攻推薦能聽牌、它算的立直點數大於 0、規則允許，就立直（它排序用的局收支本來就假設門清會立直）。它提示「默听打点充足」時也立直，另外計數 |
| 吃碰 | 向聽前進，而且叫完第一列的局收支大於 0；或本來就聽牌、叫完局收支更高；或它提示「考虑型听？」而且叫完聽牌。有人危險時，叫完沒聽牌就不叫 |
| 槓 | 一律不槓（它完全沒有槓的分析） |
| 九種九牌 | 一律流局（它不算國士） |
| 國士 | 照樣和（它認不出來） |

同一種牌切哪一張：先切不是赤的，再切剛摸的。吃有兩種時把赤五放進副露。

**改了它的原始碼兩處**（`adapters/mahjong-helper/upstream.patch`，由 `setup` 套用）：

1. `main.go`：`main` 改名 `upstreamMain`，讓轉接的 `main` 接手。
2. `util/shanten_improve.go`：排序前先照牌的順序排一次。它走訪 Go 的 map，順序每次隨機，而同分時的先後又看原來的順序，所以**原版同一手牌每次執行的推薦可能不一樣**（它自己的 `TestBestDiscard` 跑 9 次失敗 3 次就是這個原因）。只影響同分的時候，比賽要能重現所以固定下來。

另外執行時打開它的除錯模式：牌數對不起來時直接回報錯誤，不會印一行字就繼續算。

**它的單元測試**：`TestBest2`、`TestQ300` 固定失敗。兩個都是「何切題的答案和作者想要的不同」（推薦的品質），不是程式算錯；我們要比的就是這個版本的推薦，所以不修、不影響。

## 和原版畫面對照

`adapters/mahjong-helper/crosscheck.js`：讓轉接打一場（對手有亂打的，吃碰槓都會出現），把同一場改寫成天鳳訊息，送給**沒改過的原版**（只連 127.0.0.1），逐次比畫面上的推薦。

四場共 **570 次決定**（切牌 439、其中 183 次有安牌可比；吃碰 131）：進攻、防守、安牌有沒有顯示、吃碰的第一列**全部一致**，只有一次原版跑兩遍的答案都是 9 索而轉接是 1 萬；那兩張在畫面上每個數字都一樣（同分），再跑三遍原版就出現一樣的答案。

| 手牌 | 狀況 | 原版畫面 | 轉接 |
|---|---|---|---|
| 5赤6m 33466p 12445赤56s | 有人危險、兩向聽 | 進攻 1s、最安全 3p | 切 3p（補：沒聽牌選防守） |
| 1234455赤6p 133778s | 沒人危險、一向聽 | 進攻 1s | 切 1s |
| 345789p 12567889s | 沒人危險、聽牌 | 進攻 9s | 立直切 9s（補：立直） |
| 445赤566m 55p7p 2689s | 別家打赤 5p | 55p 碰切 9s、局收支 2963 | 碰（補） |
| 66m 5赤79p 123379s 白白 | 上家打 6p | 57p 吃切 9p、局收支 471 | 用赤五吃（補） |
| 444m 11p68p 244779s | 別家打 4s | 44s 碰切 2s、局收支 −1500 | 不碰（補） |
| 1678m 12347889p 9s 北 | 同分 | 9s 或 1m（每次不同） | 切 1m |

## 試跑

@RUN@

- 沒有不合法、當掉、超時或錯誤，低於 0.1% 的門檻。
- 補的規則（兩桌合計，佔全部決定；一次決定可能同時有兩種）：

@FILLS@

## 重現

```
npm install --no-package-lock
bash scripts/riichi-lab/bench/setup/mahjong-helper.sh       # 需要 git、go
node --test test/riichi-bench/mahjong-helper.test.js
node scripts/riichi-lab/bench/adapters/mahjong-helper/crosscheck.js --seed cc1 --runs 3
node scripts/riichi-lab/bench/arena.js --a mahjong-helper --b basic --matches 100 --seed smoke --jobs 4 --save scripts/riichi-lab/bench/data/mahjong-helper-basic-smoke.jsonl
node scripts/riichi-lab/bench/arena.js --a mahjong-helper --b majiang --matches 100 --seed smoke --jobs 4 --save scripts/riichi-lab/bench/data/mahjong-helper-majiang-smoke.jsonl
```

已經有成績檔時會跳過打過的牌山；要重打就換一個檔名。

## 限制

- **攻守、吃碰、立直是補的**，而這三件事對成績影響很大。換一套規則，成績會不同；這裡沒有試別套，也不知道哪套最好。它自己真正決定的只有「切哪張」。
- 補的吃碰規則看局收支，那是「走到聽牌之後」的估計，沒有乘上走得到的機率。三向聽以上它不往下算，所以叫完還有三向聽的一律不叫。
- 它不看點數和名次，終局時不會為了名次改打法。
- 100 場的誤差很大，只能確認接得起來，不能拿來排名。
- 在這台機器（Linux、4 核、Go @GO@）測過；Windows 的 Git Bash 沒有實際跑過。
- `npm test`：@NPM@
