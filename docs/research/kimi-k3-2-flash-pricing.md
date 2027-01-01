# Kimi K3.2 Flash 定價查證

2027-01-01 核對 [Ollama 模型頁](https://ollama.com/library/kimi-k3.2-flash)、[Ollama 價目表](https://ollama.com/pricing) 和 [Kimi 官方定價說明](https://www.kimi.ai/resources/kimi-k3-2-flash-pricing)，三者列出的美元單價一致。以下為每百萬個 Token 的費率，整個 1M 上下文視窗都適用。

| 一般輸入 | 快取讀取 | 輸出 |
| ---: | ---: | ---: |
| 0.30 | 0.006 | 1.20 |

* * *

`pricing.csv` 沿用 Kimi 系列的 `Global` 部署類型，收錄顯示名稱 `Kimi K3.2 Flash` 和 API 識別碼 `kimi-k3.2-flash`。Ollama CLI 的 `kimi-k3.2-flash:cloud` 也會套用同一組價格。缺少這組規則時，名稱比對會退回較短的 `Kimi K3`，使費用高估。

Ollama 模型頁列出上述三種價格。[Kimi API 定價文件](https://platform.kimi.ai/docs/pricing/chat) 另列的快取寫入費率不在這三欄內。查無足夠資料確認 K3.2 Flash 的批次 API 單價，因此批次欄保留 `N/A`。
