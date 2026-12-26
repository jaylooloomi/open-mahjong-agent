# Hugging Face 上的第三方 Mortal 模型

## 結論

**目前連不上 huggingface.co，七個模型都還沒查。** 擋下來的是這個雲端環境的網路規則，不是 Hugging Face 網站；所以下面的「沒查」不代表模型不合格。

## 連線測試

| 時間（UTC） | 網址 | 結果 |
| --- | --- | --- |
| 2026-12-26 06:30 | `https://huggingface.co/` | 代理回 HTTP 403，連線沒有建立 |
| 2026-12-26 06:30 | `https://huggingface.co/api/models/haor/Mortal-S42` | 同上 |
| 2026-12-26 06:59 | `https://huggingface.co/api/models/haor/Mortal-S42` | 同上 |

實際訊息：

```
HTTP/1.1 403 Forbidden (agent proxy: no rule or network setting allows this host)
curl: (56) CONNECT tunnel failed, response 403
```

## 原因

- 這個對話用的雲端環境是 `Default`（個人環境）。06:30 到 06:59 之間讀到的設定：網路是「有限制」，自訂的允許網域是空的。也就是 huggingface.co 沒有存進**這個環境**。
- 使用者說過已經開放；是存到別的地方、還是沒有存成功，從這裡看不出來。

## 需要開放的網域

- `huggingface.co`：說明頁、檔案清單、提交紀錄、大小和雜湊都打算從這裡的網頁和 API 讀。這次不下載權重，所以先只需要這一個。
- 以後真的要下載權重時，檔案可能由另外的網域提供；是哪些還沒查證，到時再依實際被擋的網域開放。

## 模型狀態

| 模型 | 判斷 |
| --- | --- |
| `haor/Mortal-S42` | 沒查（連不上） |
| `xzhe121/Mortal-S42-onnx` | 沒查（連不上） |
| `hhim8826/mortal3-b40c192` | 沒查（連不上） |
| `VoidShine/mortal-298k` | 沒查（連不上） |
| `muse4suzuki/mortal-rl-run` | 沒查（連不上） |
| `jjeyxb/mia-mortal-style` | 沒查（連不上） |
| `Zombie9786/jinrui0-model` | 沒查（連不上） |

沒有使用鏡像站或其他繞路方式。
