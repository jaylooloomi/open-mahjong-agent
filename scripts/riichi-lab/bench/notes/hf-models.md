# Hugging Face 上的 Mortal 模型

查證日期 2026-12-26。Mortal 原作者沒有公開訓練好的模型，下面都是第三方放的。只讀說明頁、檔案清單和授權檔；**來源都是上傳者自己寫的，沒有辦法獨立證實**。

這份是主控在本機查的：雲端對話一開始連不到 `huggingface.co`（`getaddrinfo ENOTFOUND`），使用者開放後，查證的對話停著等人批准，所以改在本機讀公開頁面。

| 模型（版本） | 授權 | 說明頁寫的來源 | 判斷 |
|---|---|---|---|
| [haor/Mortal-S42](https://huggingface.co/haor/Mortal-S42/tree/524981f21a929e3c3b269f65af79b84163bd02ca)（`524981f`） | 權重 Apache-2.0；附的程式 AGPL-3.0-or-later | 天鳳鳳凰卓 1,105,845 場 → 天鳳 362,460 場 → 雀魂高段 134,497 場加天鳳 134,497 場；有訓練設定、評測、檔案雜湊 | **參賽**（使用者 2026-12-26 同意） |
| [hhim8826/mortal3-b40c192](https://huggingface.co/hhim8826/mortal3-b40c192/tree/7784a9deddf63df03f023474116f715850d3c7a0)（`7784a9d`） | AGPL-3.0 | 天鳳鳳凰卓 191,132 場，107,200 步，2023-03-25 訓練完；沒明說是誰訓練的 | 備選 |
| [VoidShine/mortal-298k](https://huggingface.co/VoidShine/mortal-298k/tree/dbbea7e3d34f99ec43fc4834ab7f2aaaed70b6ee)（`dbbea7e`） | AGPL-3.0 | 天鳳高段半莊 2025–2026，298,000 步，附訓練設定；沒寫場數 | 備選 |
| [jjeyxb/mia-mortal-style](https://huggingface.co/jjeyxb/mia-mortal-style/tree/ab7351d6a55b1c7d399189b6d662c99ea058cc1f)（`ab7351d`） | AGPL-3.0 | 從 298k 微調四種風格；作者說平均名次分不出差別 | 不需要 |
| [muse4suzuki/mortal-rl-run](https://huggingface.co/muse4suzuki/mortal-rl-run/tree/e2708f3409ad79139039171df80ad5ea4a94321a)（`e2708f3`） | AGPL-3.0 | 從 `Yuchen1457/mortal-582500`（298k 的後續）再訓練；目前只有試跑檔 | 不需要 |
| [xzhe121/Mortal-S42-onnx](https://huggingface.co/xzhe121/Mortal-S42-onnx/tree/2f7ad48bc29dadd9805b1897f3c5b97b76c0d41a)（`2f7ad48`） | Apache-2.0；網路結構 AGPL-3.0 | Mortal-S42 轉成 ONNX，權重沒改 | 和 Mortal-S42 重複 |
| [Zombie9786/jinrui0-model](https://huggingface.co/Zombie9786/jinrui0-model/tree/3e4f6101e37c95d2619d06d1bb2e22e8d43dccd5)（`3e4f610`） | Miai Model License 1.0（允許使用、散布） | 轉放 nanomena 的 Miai Riichi 模型；沒寫訓練資料 | 資料不足 |

只選一個，是因為後面幾個不是同一個模型的轉檔，就是同一條線的微調；要多比一個的話，建議 `hhim8826/mortal3-b40c192`（Mortal v3、訓練資料不同）。
