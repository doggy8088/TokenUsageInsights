# GPT-5.6 Sol 與 Daybreak Blue 的費用估算

2026-12-31 依 [OpenAI API 定價表](https://developers.openai.com/api/docs/pricing)和 [GPT-5.6 Sol 模型文件](https://developers.openai.com/api/docs/models/gpt-5.6-sol)重新核對 [#88](https://github.com/doggy8088/TokenUsageInsights/issues/88) 的費率差異。

* * *

## 哪些名稱沿用 Sol 費率

- OpenAI 將 `gpt-5.6` 指向 `gpt-5.6-sol`。Terra 和 Luna 各有自己的規則。
- [OpenAI 的 Daybreak 文件](https://developers.openai.com/api/docs/guides/daybreak)說明如何搭配 `gpt-5.6-sol` 使用 Daybreak Blue。對於日誌只記錄 `gpt-daybreak-blue` 或 `gpt-daybreak-blue-latest` 的情況，本專案沿用[先前的對應方式](https://github.com/doggy8088/TokenUsageInsights/commit/bb56169)，以 Sol 費率估算。查無這兩個舊名稱的獨立官方價目表。
- 若日誌已提供具體模型 ID，直接按該模型計價。Cursor 欄位依專案慣例列出標準費率供估算。

* * *

## 如何選擇費率

單位為每百萬 Token 的美元價格。[價格表](../../pricing.csv)中的順序為輸入、快取讀取、輸出。

| 單筆請求的輸入總數 | 輸入 | 快取讀取 | 輸出 | Sol Batch 輸入／快取讀取／輸出 |
|---|---:|---:|---:|---|
| 不超過 272,000 | 5.00 | 0.50 | 30.00 | 2.50／0.25／15.00 |
| 超過 272,000 | 10.00 | 1.00 | 45.00 | 5.00／0.50／22.50 |

[估算程式](../../src/pricing.rs)將未快取輸入和快取讀取相加，依總數決定整筆請求的費率。輸出 Token 不計入門檻。Batch 欄位供費用標準表查閱，兩個舊 Daybreak Blue 名稱保留 `N/A`。

例如一筆請求有 200,000 個未快取輸入和 4,000 個輸出 Token。快取讀取為 72,000 時，估算為 1.156 美元。快取讀取增加到 72,001 時，整筆改用長上下文費率，估算為 2.252001 美元。
