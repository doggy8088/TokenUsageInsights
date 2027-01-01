# 變更記錄

本文件記錄 TokenUsageInsights 各正式版本的實際變更。內容依 Git 標籤間的提交記錄與檔案差異整理，格式參考 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/)，版本編號遵循 [Semantic Versioning](https://semver.org/lang/zh-TW/)。

## [未發行]

### 修正

- 補上 [Grok 5 Beta](https://docs.grok.com/developers/grok-5-beta#pricing) 的預估費用。一般輸入與快取讀取合計達 256,000 個 Token 時，整筆請求套用長上下文費率。每日定價檢查會核對標準牌價，另列 Beta 優惠提醒（[#99](https://github.com/doggy8088/TokenUsageInsights/issues/99)）。
- 修正 [Kimi K3.2 Flash](https://ollama.com/library/kimi-k3.2-flash) 誤用 Kimi K3 費率導致費用高估的問題。`kimi-k3.2-flash` 和 `kimi-k3.2-flash:cloud` 每百萬個 Token 的輸入、快取讀取與輸出分別按 0.30、0.006、1.20 美元估算。

### 資料影響

- 重新查詢報表即可估算既有 `grok-5-beta` 用量，無須重新匯入。供應商回報的實際費用仍優先採用。若使用內建牌價估算，金額會是 Beta 五折優惠價的兩倍。

## [1.11.3] - 2027-01-01

### 修正

- 補上 [Claude Opus 5.6、Opus 5.6 Fast 與 Sonnet 5.6](https://platform.claude.com/docs/en/about-claude/pricing) 的價格，避免誤用 Claude 5 的費率。快取讀取按各模式輸入單價的 5% 估算。
- 校正 [GPT-5.6 Sol](https://developers.openai.com/api/docs/models/gpt-5.6-sol) 費率。輸入含快取讀取合計超過 272,000 個 Token 時，整筆請求套用長上下文費率。`gpt-5.6` 和專案原有的兩個 Daybreak Blue 別名沿用相同規則。每日定價檢查也能讀取官方文件的 `>272K` 寫法（[#88](https://github.com/doggy8088/TokenUsageInsights/issues/88)）。
- 修正 `config.yaml` 的模型別名比對。同一模型有多個計價分段或部署時，`5.6-sol` 這類能唯一識別模型的簡稱仍可使用。
- 修正 Codex 將歷史紀錄壓縮為 `.jsonl.zst` 後首次同步漏算用量的問題。同名副本只計一次，優先採用有效回合最多的版本。後補的壓縮檔不再被空白原檔遮蔽（[#91](https://github.com/doggy8088/TokenUsageInsights/issues/91)、[#93](https://github.com/doggy8088/TokenUsageInsights/pull/93)）。
- 壓縮紀錄損毀或只剩已入帳回合的前段時，保留原有用量和搜尋索引。時間軸無法完整還原時會顯示提示。檔案沒有變動前不再重複解壓，也不會重複輸出錯誤（[#97](https://github.com/doggy8088/TokenUsageInsights/issues/97)）。
- 修正同一個 Codex 會話分成多份紀錄時，搜尋與時間軸只能看到其中一段、報表回合數偏低的問題。時間軸與搜尋結果的回合編號會跨分段接續，不再跳號或重複。缺少紀錄檔的分段只能估計回合數，之後的編號可能不連續（[#96](https://github.com/doggy8088/TokenUsageInsights/issues/96)）。匯出保留各檔案的原始回合編號。
- 分段會話缺少部分紀錄檔時，時間軸仍顯示其餘分段，並標示缺少的位置。遺失分段原有的搜尋結果會保留，其餘分段的新內容也能繼續搜尋。整個會話的紀錄檔都不在時，會明確提示找不到檔案（[#95](https://github.com/doggy8088/TokenUsageInsights/issues/95)）。

### 資料影響

- 重新查詢報表時，只有使用內建費率估算的紀錄會套用新費率。供應商回報的實際費用仍優先採用，`config.yaml` 的自訂單價也會保留。
- 更新後首次同步會自動補入先前漏算的 Codex 壓縮紀錄，歷史 Token 用量和預估費用可能因此增加。既有用量會保留，無須重新匯入、遷移資料庫或調整環境變數。

### 相容性

- 全域搜尋 API 的 `item_index` 可能是 `null`，代表該筆內容所在的紀錄檔已不存在，無法跳轉。
- 開啟紀錄檔已不存在的 Codex 會話時，API 由 HTTP 400 改為 404，`reason` 為 `file_missing`。讀取檔案時發生作業系統錯誤則回應 500。

## [1.11.2] - 2026-12-31

### 修正

- 補上 [Gemini Helium](https://aistudio.google.com/docs/pricing#gemini-helium) 與 [Ollama Cloud 的 ergo](https://ollama.com/library/ergo) 費率，支援 `gemini-helium-high` 和 `ergo:cloud` 等名稱。[Gemini Neon](https://aistudio.google.com/docs/pricing#gemini-4-neon) 和舊名 `Gemini 4 Neon` 採用相同費率，修正 `Gemini Neon (High)` 等名稱找不到價格規則的問題。
- 費用標準表保留單價的小數精度，例如 Helium 與 ergo 每百萬個快取輸入 Token 分別顯示為 0.075 與 0.033 美元。
- 每日定價檢查支援 Google AI Studio 的 HTML 費率表，以及 [Antigravity](https://antigravity.google/docs/models/) 省略版本號的 Gemini 模型名稱。AI Studio 未列出 Argon 費率時，仍檢查價格表是否收錄 Argon 和對應的 Orchestrator。
- 發布後若 npm 已列出新版本但壓縮檔尚未開放下載，npx 安裝驗證最多嘗試 20 次，成功即結束，不會重複發布套件。

### 資料影響

- 更新後重新查詢報表，先前因缺少價格規則而以零元計算的回合會納入預估費用。既有 Token 用量不變，無須重新匯入、遷移資料庫或調整環境變數。

## [1.11.1] - 2026-12-16

### 新增與改善

- 每日用量趨勢圖在工作階段長條上顯示預估費用。空間不足時，標籤會錯開、旋轉或隱藏，仍可從工具提示查看費用。隱藏總 Token 後，縱軸會依快取用量重新縮放。
- 新增 GPT-6.3 Astra 的標準與 Batch API 費率及 Cursor 估價。輸入超過 272,000 個 token 時，整筆請求套用長上下文費率。定價檢查也能辨識以完整數字表示的門檻。

### 修正

- 修正 GitHub Actions 更新或關閉定價檢查議題時，留言中的執行紀錄連結可能包含後續中文標點和文字的問題。

### 相容性

- 執行 `reset --source-dir` 並指定 `--agent` 時，若路徑未登錄且沒有殘留資料，現在會說明原因並回傳離開碼 `1`。未指定 `--agent` 時，未登錄的路徑仍回傳用法錯誤 `2`。已登錄且清空的目錄仍回傳 `0`，可重複執行。使用自動化腳本時，請確認指定的路徑與資料庫記錄一致。
- 無須遷移資料庫或變更環境變數。

## [1.11.0] - 2026-11-29

本次 minor release 新增 `reset` 快取重置與 `sources` 來源診斷兩個本機 CLI 子命令，讓更換資料來源資料夾路徑這件事從「靠猜」變成可驗證、可收拾；同時帶來 `config.yaml` 自訂模型價格（`pricing.models`）、啟動時列出 `additional_sources` 載入結果，以及更完整的 `--help` 說明。

### 新增與改善

- **啟動時列出已載入的 `additional_sources`**：服務啟動日誌會印出實際讀取的設定檔路徑與每個額外來源（例如 `codex：/Users/will/.codex-dora`），並標示「目前不存在」或「與其他來源重複，已略過」的路徑，讓使用者能直接確認設定是否生效，不必再猜測是否讀到 `config.yaml`。未設定額外來源時不輸出任何多餘訊息。背景增量同步每 5 秒會重新讀取設定檔，因此這段提示只在啟動時輸出一次，不會隨每次同步重複輸出；`config.yaml` 格式錯誤仍由既有的同步錯誤訊息回報。
- **`config.yaml` 支援自訂模型價格（`pricing.models`）**：可為 `pricing.csv` 未收錄的模型（本地模型、公司內部別名，例如 `duotify-dev`）指定 `input`／`cache_input`／`output` 單價，或寫成字串別名聲明「等同某個既有模型」並沿用其完整規則（含長上下文分段與 Claude 快取寫入費率），藉此消除 `計算成本失敗: ... 找不到可用的模型價格規則` 警告並正確估算費用。名稱比對忽略大小寫與符號，因此 `duotify-dev`、`duotify-dev:1017`、`duotify-dev · low` 會命中同一條設定；同時定義 `duotify` 與 `duotify-dev` 時以較長的鍵優先。
- **自訂價格整合進看板**：「費用標準」表格會把自訂單價標示為 `config.yaml 自訂`、別名標示為 `config.yaml 別名` 並置頂顯示，被同名自訂價取代的 `pricing.csv` 分段列不再重複列出；啟動日誌會列出載入筆數、設定檔路徑與每筆內容。設定檔每次計價與查詢時重新讀取，存檔後不必重啟；費用為讀取時計算，歷史資料自動套用新價格。
- **設定錯誤只警告不中斷**：格式錯誤、缺欄位、負數或非數字單價、別名循環與找不到目標模型等情況，會逐筆以 `⚠️` 輸出（執行期同訊息只提示一次）並略過該筆，其餘有效項目照常生效；供應商回報的實際費用仍優先於估算值。
- **`--help` 內建 `config.yaml` 設定說明**：主說明新增「設定檔 (config.yaml)」段落，載明設定檔位置與讀取順序、`auto_update`、`update_check_interval`、`additional_sources` 的可用 agent 鍵，以及 `pricing.models` 的自訂單價與別名寫法，並附可直接套用的 YAML 範例、優先順序與「設定錯誤只警告」的行為說明，使用者不必先開文件就能完成設定。
- **說明訊息首行顯示版本號**：`token-usage-insights --help` 首行改為 `Token 戰情室 v<版本>：看板、使用量匯入 / 匯出與自我更新`，`export`／`import`／`update` 的 `--help` 也以 `Token 戰情室 v<版本>` 開頭，回報問題時可直接確認版本，不必另外執行 `--version`。

- **新增 `sources` 來源診斷指令**：唯讀列出每個 Agent 實際讀到的來源根目錄、筆數與 session 數，以及該目錄是否仍存在（`Exists`）、是否仍在目前的設定中（`Configured`）、是否來自來源目錄登錄（`Registered`）；不在任何已設定根目錄下的列會集中列為「未設定路徑」，加上 `--verbose` 可再展開目錄明細。剛換到的新路徑即使還沒有資料也會以 `Rows 0` 列出，是確認新路徑是否已被讀到最快的方法。
- **新增 `reset` 快取重置指令與三種模式**：`cache`（預設）只清逐字稿同步游標後重建、不刪任何列，用來修復更換主來源路徑後打不開的舊會話明細；`rows` 刪除本機收集的列並保留匯入資料與匯入批次；`all` 連匯入的列與匯入批次一起刪除。支援 `--dry-run` 先試跑、`--source-dir` 精準清除單一舊來源目錄的殘留列、`--no-sync` 略過重建；`rows` / `all` 需 `--yes`，看板服務執行中預設拒絕並可用 `--force` 覆寫。
- **五語系 README 補上換路徑的處理指引**：新增「來源診斷與快取重置」與疑難排查的「更換資料來源資料夾路徑」章節，說明哪些 Agent 換路徑不會重複計算（Claude Code、Codex、Cursor、Copilot Chat），哪些會重複計算（Antigravity、Copilot App、Copilot 逐筆列），以及各自對應的處置指令。

### 資料影響

- `reset` 在任何模式都會保留 `sync_state` 的 `migration:%` 一次性遷移閘門，不會因為清游標而誤觸資料修復遷移（例如未設定時會刪除全部 antigravity 列的 `migration:antigravity_user_request_names`）。
- `cache` 模式保留 hook 游標（`usage-YYYY-MM-DD.jsonl`）。若只清游標卻保留列，重讀舊 hook 檔會把已拆分成逐筆的每日聚合再寫回來而重複計算，因此 hook 游標只在列確實被刪除的 `rows` / `all` 模式一起清除。
- `cache` / `rows` 模式保留匯入資料與匯入批次，只有 `all` 模式會刪除；`--source-dir` 沿用 `usage_source_directories` 已登錄的 `source_dir_key`，不自行重算（Antigravity 用 `absolute_root`、Copilot App 用 `canonicalize`，重算可能得到不同的 key）。

### 相容性

- 新增的 `sources` / `reset` 都是本機 CLI 子命令，未新增 HTTP API 或前端按鈕，也不變更 `usage_entries` schema、collector 身分規則與匯出／匯入格式。
- 既有 `export` / `export-all` / `import` / `update` 行為與離開碼維持不變；`reset` 沿用 0 成功、1 執行失敗、2 用法錯誤的慣例。

## [1.10.0] - 2026-11-25

本次 minor release 讓看板同時收集 Antigravity 桌面 App 的原生會話，並與 Antigravity CLI 合併在同一個 Agent 下，以「CLI」與「App」標籤標示來源。

### 新增與改善

- **Antigravity App 原生會話自動收集**：看板現在會直接讀取桌面版 `~/.gemini/antigravity/brain/<session-id>/.system_generated/logs/transcript_full.jsonl` 與 `conversations/<session-id>.db`，與 Antigravity CLI 共用同一套會話解析、模型對應與費用估算邏輯，不需要安裝收集腳本或設定 Status Line。
- **CLI 與 App 合併呈現並標示來源**：兩種來源的用量歸在同一個 Antigravity Agent 之下，會話列表以「CLI」與「App」標籤區分；同一 `session_id` 若同時存在於兩邊，會各自保留為獨立會話，不會被合併或重複計算。前置作業教學與「全部 Agent」來源清單也會同時顯示 CLI 與 App 的資料路徑。
- 新增 `ANTIGRAVITY_APP_DIR` 環境變數（預設 `~/.gemini/antigravity`）與 `additional_sources.antigravity_app` 設定鍵，可指定其他電腦或雲端同步的 App 資料目錄。

### 變更

- Agent 顯示名稱由「Antigravity CLI」改為「Antigravity」（比照 GitHub Copilot 使用產品名），五語系介面、分頁提示、匯出／匯入選單與五份 README 同步更新；CLI 與 App 的差異改由來源標籤呈現。

### 資料影響

- 一次性遷移 `migration:antigravity_app_split_v1`：若過去曾把 App 目錄加入 `additional_sources.antigravity`，該目錄以 `antigravity-session` 寫入的會話列與來源登記會在升級後刪除，並由 App 收集器以 `antigravity-app` 重新匯入，避免同一份用量被計兩次。
- App 收集器使用 `antigravity_app:` 開頭的 `sync_state` 游標，與既有 CLI 的 `antigravity:` 游標互不干擾；既有 CLI 資料與游標不需重建。

### 相容性

- 匯出／匯入、`/api/antigravity/*` 與 `--agent antigravity` 維持不變，兩種來源都會一併涵蓋。
- 若曾把 App 資料複製到非預設路徑（不是 `~/.gemini/antigravity`）並加進 `additional_sources.antigravity`，遷移無法自動辨識該複本，請手動移除該設定，改列於 `additional_sources.antigravity_app`，以免重複計算。
- `~/.gemini/antigravity-ide`（Antigravity IDE）目前仍不在收集範圍內。

## [1.9.0] - 2026-11-25

本次 minor release 新增跨全歷史對話內容關鍵字搜尋功能（SQLite FTS5 trigram 增量索引），並將看板右上角工具列極簡整理為「全域搜尋」與「⋯ 更多選單」。

### 新增與改善

- **跨全歷史關鍵字搜尋（SQLite 增量全文索引）**：新增全域關鍵字搜尋視窗（點擊右上角搜尋按鈕或按 `⌘K`／`Ctrl+K` 開啟），預設僅搜尋使用者提示詞，並提供獨立選項勾選「AI 回應（含思考過程）」、「工具請求 (Request)」與「工具回應 (Response)」。支援預設跟隨目前 Agent 或切換「全部 Agent」、時間區間篩選（全部時間／最近 7 天／最近 30 天／自訂區間）、分頁載入更多、UTF-8 安全三段式高亮片段與鍵盤導覽。
- **搜尋結果一鍵跳轉時間軸並高亮定位**：點選任一搜尋結果可直接開啟對應會話的對話抽屜（Timeline Drawer）；若命中項目位於工具呼叫或推理區塊，會自動展開詳細內容並捲動至可視範圍中央加上高亮動畫，同時保留每日會話列表既有的單日 USER 提示詞快速篩選框。
- **SQLite FTS5 trigram 增量索引與背景同步**：於背景與手動同步時依會話檔案 `size` 與 `mtime`（含 MiniMax Code 多檔目錄聚合簽章）增量維護全文搜尋索引並自動清理孤兒紀錄；針對 3 字元以上中英文查詢走 FTS5 trigram、1–2 字元短詞自動退回精準比對，同時新增 `GET /api/:assistant/search` API。

### 變更

- **右上角工具列極簡收攏**：右上角固定僅保留「全域搜尋」與「`⋯` 更多選單」兩顆按鈕；原有的手動同步資料庫、匯出／匯入／匯入紀錄、主題切換、語言選擇、費用標準、前置作業教學與 GitHub 連結依「資料管理」、「外觀與語言」、「參考與說明」分組收攏至 `⋯` 子選單，並同步補齊五語系介面翻譯。

### 資料影響

- 本機 SQLite 資料庫於啟動初始化時自動新增 `search_indexed_files`、`search_documents`、`search_documents_fts`（FTS5 trigram）資料表與同步觸發器；首次升級後會於背景自動為既有本機會話建立增量搜尋索引，並對單筆過長文字與工具輸出進行上限截斷（提示詞／AI 回應 32,768 字元、工具請求／回應 16,384 字元）。

### 相容性

- **向後相容**：新增資料表與索引皆於既有 SQLite 資料庫就地建立，原有統計查詢、單日 `/api/:assistant/usage/:date/session-search` 端點、CLI 指令、環境變數與安裝流程均維持相容。

## [1.8.2] - 2026-11-22

本次更新補齊 GPT-6.2 Sol、GPT-6.2 Astra 與 Antigravity Orchestrator (Neon) 的費用估算，並讓每日定價檢查能為新收錄的 OpenAI 模型提出定價 PR。

### 新增與改善

- 每日定價檢查偵測到 OpenAI 新模型時，會依官方標準價表、Batch 價表與模型頁的長上下文門檻自動產生 `pricing.csv` 價格列。產生後先執行 Node 與 Rust 定價測試，再重新檢查新增模型是否仍被列為缺漏、是否出現新的價格差異。驗證通過後，使用 `automation/pricing-update` 分支開啟或更新 PR。資料不完整的模型與價格差異仍會列在 issue 中。
- 定價檢查報告內容有變化時，會在既有 issue 留下 comment 以發送通知；檢查結果沒有待處理項目時，自動關閉 `pricing-drift` issue。

### 修正

- 補上 GPT-6.2 Sol 與 GPT-6.2 Astra 的計價規則，修正 `gpt-6.2-sol`、`gpt-6.2-astra` 會話出現「找不到可用的模型價格規則」而無法估算成本的問題。每百萬 Token 的短上下文標準費率依序為輸入、快取輸入、輸出：GPT-6.2 Sol 2.00、0.10、10.00 美元，GPT-6.2 Astra 8.00、0.40、40.00 美元。輸入與快取讀取超過 272,000 Token 時改用長上下文費率：GPT-6.2 Sol 4.00、0.20、15.00 美元，GPT-6.2 Astra 16.00、0.80、60.00 美元。[OpenAI API 定價](https://developers.openai.com/api/docs/pricing)
- 新增 Antigravity `Orchestrator (Neon)` 的計價規則，依預設 planner Gemini 4 Neon 的標準費率計算：每百萬 Token 輸入 3.00、快取輸入 0.15、輸出 15.00 美元。Antigravity 模型 ID `gemini-pro-orchestrator-neon` 也會對應到此規則，不再以原始 ID 顯示。[Antigravity 模型文件](https://antigravity.google/docs/models#orchestrator)
- 每日定價檢查改為支援 Antigravity 新版 Orchestrator 文件格式（Role／Supported models 表格），修正官方頁面改版後持續回報「解析不到 Antigravity Orchestrator 對應表」的問題。

## [1.8.1] - 2026-11-20

本次更新補上 Gemini 4 Neon 的費用估算，並修正兩張 Codex 每日報表文件截圖的檔案格式。

### 新增與改善

- 新增 Gemini 4 Neon 及 Low、Medium、High、Extra 思考層級的計價規則。每百萬 Token 的標準費率為輸入 3.00、快取輸入 0.15、輸出 15.00 美元。批次 API 費率依序為 1.50、0.075、7.50 美元。[Google Gemini API 定價](https://ai.google.dev/gemini-api/docs/pricing#gemini-4-neon)

### 修正

- 將兩張副檔名為 `.png` 的 Codex 每日報表文件截圖從 JPEG 轉為有效的 PNG。

## [1.8.0] - 2026-11-20

本次 minor release 將會話詳情改成可搜尋的聊天介面，並在側欄提供四個統計期間快選按鈕。

### 新增與改善

- **聊天式會話檢視**：依日誌順序顯示訊息，使用者提問靠右，助理回覆靠左。長訊息提供六行預覽與展開操作，保留附件、Markdown 渲染與複製功能。支援鍵盤操作、深淺色主題及五種語言。
- **會話內搜尋與顯示控制**：搜尋完整提問及回覆，並在長訊息中顯示命中摘錄。預設顯示對話，可另外開啟工具、推理與系統訊息，或切換時間與 Token。瀏覽器會記住顯示偏好。
- **在日誌提供資料時顯示會話細節**：補上回覆的獨立推理欄位、耗時及工具狀態。Codex 可查看已記錄的系統指示、開發者指示與可讀的推理摘要。Antigravity 會區分使用者提問與代理間訊息。

### 變更

- **期間快速切換**：側欄以「每日、月度、年度、區間」四個按鈕取代下拉選單，並以底線標示目前的報表。
- 助理回覆標籤只顯示名稱，例如 `MINIMAX CODE`、`CLAUDE CODE` 和 `CODEX`。

### 修正

- **Claude Code 重複對話**：會話解析排除 `api-request-blob` 請求快照，避免重播的訊息與工具事件重複出現，並保留真正發出、內容相同的回覆。
- **舊版後端的會話回覆**：前端支援舊版 `reply` 欄位，並將欄位內的推理與正文分開，讓「僅顯示對話」仍可閱讀及搜尋回覆。
- **快速切換統計期間**：延遲抵達的報表回應不會覆蓋目前報表的標題、資料或載入狀態。

### 相容性

- 會話詳情 API 保留既有欄位並新增結構化對話資料。可以直接使用既有 SQLite 資料庫，CLI、環境變數與安裝流程沿用原有介面。

## [1.7.0] - 2026-11-15

### 新增與改善

- **補齊 Antigravity 與新模型官方定價規則**（#85）：
  - 補上 `Claude Fable 5.2` 與 `Claude Mythos 5.2`（含 `Cursor` 部署條目）的官方標準定價規則（輸入 `8.00`、快取輸入 `0.20`、輸出 `40.00` 美元／每百萬 Token）。
  - 補上 `Orchestrator (Carbon)` 與 `Orchestrator (Argon)` 的 `Google AI` 官方標準定價規則（依各自規劃模型標準價設定為輸入 `4.00`、快取輸入 `0.20`、輸出 `20.00` 美元／每百萬 Token）。
- **Antigravity CLI 模型別名正規化與統一映射**（#85）：
  - 補齊透過 `agy models` 與會話實測查證的模型顯示名稱對應，包含 `Gemini 4 Hydrogen (Low/Medium/High/XHigh)`、`Orchestrator (Carbon)`、`Orchestrator (Argon)`、`gemini-flash-worker-agy`（對應 `Gemini 4 Hydrogen`）、`Claude Opus 5.5 (Low/Medium/High)`、`Claude Sonnet 5.5 (Low/Medium/High)` 與 `GPT-OSS 120B (Medium)`。
  - 對 JSONL 明確 `model_id`/`model`、hook 紀錄與匯入紀錄（`insert_imported_entries`）統一套用別名映射。
- **Copilot App 事件檔補匯與逐次呼叫對帳**（#74）：
  - 新增 Copilot App `events.jsonl`（`session.usage_record`）來源限定同步，與 `session-store.db` 及 `data.db.sessions` 進行保守的逐次呼叫對帳與合併，補齊僅寫入事件檔的新 session 與游標超前時遺漏的歷史用量，並保留主從 Agent 歸屬與原生推理強度。
- **匯入衝突三向裁決與前端可見性、搜尋與渲染效能強化**（#74）：
  - 資料匯入改為依回合覆蓋範圍進行三向裁決去重，支援家族代表權判定，避免跨回合歷史被誤判重複，並於匯入批次中記錄跳過衝突筆數（於五語系前端介面顯示）。
  - 前端 Session 表改用預建父層索引消除二次方掃描，並強化 Prompt 搜尋於即時資料刷新／背景重排期間的穩定性與成長指紋追蹤。

### 變更

- **每日定價檢查腳本聚焦 Antigravity 支援模型**（#83、#85）：
  - 將原本泛稱的 `Google Gemini` 來源項目改為針對 `Antigravity`：結合 Antigravity 官方模型文件（`antigravity.google/docs/models.md`）與 Google AI Studio 官方定價頁（`aistudio.google.com/docs/pricing.md`），僅對 Antigravity 官方支援模型檢查收錄完整性、逐一驗證每個 Orchestrator 的 Planner 對應與一般 Google AI 模型（除明確標記於 `unpricedModels` 的 `Gemini 3.7 Flash` 與非 Google 模型外）的官方標準價格解析是否成功，同時核對所有 `Google AI` 部署列的標準牌價。

### 修正

- **每日定價檢查與 Markdoc／括號解析修正**（#83、#85）：
  - 修正 Google AI Studio 官方定價頁新版 Markdoc 格式（`{% tab title="Standard" %}` / `{% table %}`）與跨行促銷價解析，並修正 Anthropic retired 模型巢狀括號備註的 `officialKey` 正規化處理，消除誤報。
- **Copilot App／CLI 總量計算、會話身分隔離與時間軸回合歸屬修正**（#74）：
  - 修正 Copilot App 用量總量將 `cache_write` 與 `reasoning` 額外重加導致偏高的問題，統一為來源 raw `input + output`（保留 `cache` 與 `reasoning` 明細）；並改採依涵蓋範圍聚合耗時。
  - 徹底分離獨立 session 與合成子 Agent 身分，將正規化後的 `parent_session_id` 納入 `usage_entries` 唯一索引與搜尋指紋，並修正 Codex `parent_thread_id` 正規化與匯入批次回合細節 API 查詢。
  - 修正時間軸回覆訊息累計用量計算（含同時間戳呼叫順序、無專屬事件子 Agent 的共享提示邊界推算、缺欄衝突一秒配對窗及撤銷匯入批次後本機事件未重建問題）。

### 資料影響

- SQLite `import_batches` 新增 `skipped_conflicts INTEGER NOT NULL DEFAULT 0` 欄位，記錄匯入時略過的衝突筆數。
- `usage_entries` 唯一索引納入正規化 `parent_session_id`，並透過一次性資料庫遷移完成既有 Copilot 父層碰撞與 ID／父層空白正規化（v1–v3）、Codex `parent_thread_id` 重解析（`v10`），以及 Antigravity 模型別名正規化（`migration:antigravity_model_labels_v1`）。
- Copilot App 與 Antigravity（`PARSER_VERSION` 升至 5）會在啟動同步時自動對既有資料執行冪等對帳與重歸屬修正，不遺失歷史紀錄。

### 相容性

- **向後相容**：所有資料表結構變更、索引更新與一次性遷移皆於既有 SQLite 資料庫就地自動完成，無破壞性 API、CLI 參數或環境變數異動；匯入／匯出 JSON 與既有多助理儀表板介面完全相容。

## [1.6.7] - 2026-11-13

本次 patch release 新增 Gemini 4 Hydrogen 的費用估算規則，並升級自我更新功能使用的 ZIP 解壓縮套件。

### 新增與改善

- 新增 Gemini 4 Hydrogen 及 Low、Medium、High、Extra 思考層級的 Google AI 定價規則；使用 Gemini 4 Hydrogen 的會話可估算成本，不再出現找不到價格規則的提示。Antigravity 的 `gemini-4-hydrogen-*` 模型代號（例如 `gemini-4-hydrogen-xhigh`）也會套用同一組價格，但儀表板暫時顯示原始代號。

### 變更

- 將 `zip` 套件從 2.4.2 升級至 9.0.5；自我更新在 Windows 解開 ZIP 發行封裝時改用新版套件，行為不變。

### 資料影響

- Gemini 4 Hydrogen 標準價為每百萬 Token 輸入 1.50、快取輸入 0.075、輸出 7.50 美元（批次 API 為 0.75／0.0375／3.75）。官方未公告優惠價或日後調價，也沒有長上下文分層，既有 Hydrogen 用量現在可計算費用估算。

### 相容性

- 未變更 SQLite 資料表結構、公開 API、CLI 參數、環境變數或安裝流程。

## [1.6.6] - 2026-11-12

本次 patch release 補上 Gemini 4 Carbon 的費用估算規則與 Antigravity 模型名稱對應。

### 新增與改善

- 新增 Gemini 4 Carbon 及 Medium、High、Low 思考層級的 Google AI 定價規則，並將 Antigravity 模型代號 `gemini-4-carbon-medium`、`gemini-4-carbon-high`、`gemini-4-carbon-low` 對應為顯示名稱；使用這些模型的會話可估算成本，不再出現找不到價格規則的提示。

### 資料影響

- Gemini 4 Carbon 標準價為每百萬 Token 輸入 4.00、快取輸入 0.20、輸出 20.00 美元；官方優惠價將持續至 2026-11-30，標準價自 2026-12-01 生效。`pricing.csv` 採用標準價，因此 2026-11-30 以前的用量估算約為優惠價的 2 倍。

### 相容性

- 未變更 SQLite 資料表結構、公開 API、CLI 參數、環境變數或安裝流程。

## [1.6.5] - 2026-11-06

本次 patch release 擴充缺少價格規則時的靜默清單，減少內部工具模型與無法識別模型造成的日誌雜訊。

### 修正

- 擴充缺少價格規則時的靜默清單：內部工具模型 `copilot-search-a` 與無法識別的 `Unknown Model` 會保留 Token 用量統計，並略過「計算成本失敗」的重複提示，與既有的 `copilot-search-b` 行為一致；其他缺少價格規則的模型仍會提示。

### 資料影響

- 僅調整日誌提示行為：Token 用量統計與成本計算結果不變。

### 相容性

- 未變更 SQLite 資料表結構、API、環境變數或安裝流程。

## [1.6.4] - 2026-11-05

本次 patch release 補上 Kimi K3.1 Pro 定價規則，修正其使用量被套用 Kimi K3 費率而高估約五成的問題。

### 修正

- 補上 Kimi K3.1 Pro（`kimi-k3.1-pro`）的定價規則：先前該模型的使用量會被包含比對套用 Kimi K3 費率（輸入 3.00、快取輸入 0.30、輸出 15.00 美元），高估約五成。依 Ollama 與 Kimi 官方公布費率新增 `Kimi K3.1 Pro` 與 `kimi-k3.1-pro` 雙格式規則（輸入 2.00、快取輸入 0.20、輸出 10.00 美元／每百萬 tokens），`kimi-k3.1-pro:cloud` 等名稱亦可正確計價。

### 資料影響

- 僅新增費率規則：`kimi-k3.1-pro` 相關 session 的費用估算會改用新費率計算，其他模型的估算結果不變。

### 相容性

- 未變更 SQLite 資料表結構、API 或執行期環境變數。

## [1.6.3] - 2026-11-03

本次 patch release 新增小米 MiMo-V2.6 系列模型定價規則，補齊對應 session 的費用估算。

### 新增與改善

- `pricing.csv` 新增小米 MiMo-V2.6 系列 `mimo-v2.6-pro` 與 `mimo-v2.6-flash` 的標準費率規則，讓對應 session 的成本估算不再擲回「找不到可用的模型價格規則」。定價採小米 MiMo 官方牌價（Pro：輸入 0.435、快取輸入 0.0036、輸出 0.87；Flash：輸入 0.14、快取輸入 0.0028、輸出 0.28 美元／每百萬 tokens），並新增單元測試驗證小寫 API 型號（`mimo-v2.6-pro`）、大小寫變體（`MiMo-V2.6-Pro`）與前綴變體（`xiaomi/mimo-v2.6-pro`）等名稱格式皆能正確套用定價。

### 變更

- `.gitignore` 排除本地 JSON 設定檔，僅影響開發端儲存庫整潔，不影響執行期行為。

### 資料影響

- 僅新增費率規則：使用 MiMo-V2.6 系列的 session 會開始產生費用估算，其他模型的估算結果不變。

### 相容性

- 未變更 SQLite 資料表結構、API 或執行期環境變數。

## [1.6.2] - 2026-10-29

本次 patch release 新增週／自訂區間分析與 Antigravity 子代理資訊，並更新官方模型定價及看板修正。

### 新增與改善

- 新增「週／區間」用量分析分頁，提供 ISO 週、本週、上週、最近 2／4 週、自訂日期範圍與前後區間切換；顯示區間總量、費用、每日趨勢與彙總，並支援網址還原期間。新增 `GET /api/:assistant/range/:start/:end`，最長 366 天；模型 Session 期間查詢新增 `start~end` 格式。
- Antigravity 原生會話新增子代理階層、名稱與角色標籤，並在時間軸呈現父子代理傳遞的提示詞及系統生命週期訊息；支援巢狀子代理與提示詞搜尋。
- 新增每日模型定價檢查 workflow，解析 Anthropic、OpenAI、Google Gemini 與 xAI 的官方定價文件，回報 `pricing.csv` 價格差異、促銷價期限、尚未收錄的模型及抓取／解析錯誤；發現異動時建立或更新 `pricing-drift` issue。此檢查只產生報告，不會自動改寫定價檔。

### 修正

- 依官方定價文件校正 `pricing.csv`：`gpt-5.6-sol`（含 `gpt-daybreak-blue`、`gpt-daybreak-blue-latest`）調整為輸入／快取輸入／輸出 4.00／0.40／20.00 美元，`gpt-5.6-terra` 為 2.00／0.20／12.00，`gpt-5.6-luna`（含 `gpt-reserve`）為 0.20／0.02／1.20；`GPT-5.4-mini` 快取輸入調整為 0.075，`gemini-3-flash-preview` 快取輸入調整為 0.05。上述價格會改變相關用量的費用估算。
- 修正日、年報與區間看板的遲到回應互相覆蓋、區間匯入後未重新載入，以及只有在資料確實更新時才顯示重新整理成功通知的問題；調整日／月／年與區間分頁的選擇器及分頁控制版面。
- 修正區間標題與無資料畫面的 HTML 插入處理，避免文字被當成標記解析，並解除 CodeQL 高風險警示。

### 資料影響

- Antigravity 解析器版本升級後，既有原生會話會在後續同步時重新解析並補上子代理階層與角色資料；無須清除資料庫或執行破壞性遷移。

### 相容性

- 未變更 SQLite 資料表結構或執行期環境變數。新增區間查詢 API 與模型 Session 區間參數；既有日、月、年查詢行為維持不變。

### 變更

- 將 `rustls` 更新至 0.23.46，並更新 GitHub Actions runner 與 workflow action 版本，以維持 CI 建置環境。

## [1.6.1] - 2026-10-29

本次 patch release 新增 Docker 隔離式用量看板與管理腳本，並修正 Windows 透過 `npx` 安裝時 GNU tar 顯示誤導錯誤訊息的問題。

### 新增與改善

- 新增 `docker/` 資料夾，提供最小化容器映像檔與管理腳本 `docker/tui-docker.sh`，用來分開檢視不同人的用量資料。`Dockerfile` 以 `rust:1-alpine` 編譯 musl 靜態執行檔、執行階段僅使用 `alpine:3.22`，以非 root 使用者執行並停用自我更新；資料庫固定在 `/data` 具名磁碟區，容器內不讀取任何本機 AI 工具日誌。
- `tui-docker.sh up <名稱> [檔案|SAS URL...]` 一行命令完成建置映像檔、建立 `tui-<名稱>` 容器與 `tui-<名稱>-data` 磁碟區、自動挑選僅綁定 `127.0.0.1` 的本機埠號、匯入資料並開啟瀏覽器；另提供 `import`、`open`、`url`、`export`、`logs`、`stop`、`rm [--purge]`、`ls`、`build` 子命令。匯入以 `docker exec` 執行，SAS URL 不會寫入容器設定，終端機也只顯示不含 query string 的網址。

### 修正

- 修正 Windows 透過 `npx` 安裝時，若 PATH 上 Git for Windows / MSYS2 的 GNU tar 排在系統 `tar.exe` 之前，下載後會出現 `tar: Cannot connect to C: resolve failed` 錯誤訊息的問題。安裝程式改以 `%SystemRoot%\System32\tar.exe`（Windows 內建 bsdtar）的絕對路徑解壓 zip，找不到時直接改用 PowerShell 的 .NET ZipFile 解壓；先前雖會自動退回 PowerShell 而完成安裝，但會顯示誤導性的錯誤訊息。

### 相容性

- 未變更既有本機資料庫結構、公開 API、執行期環境變數或原生安裝流程；Docker 容器是新增的隔離式使用方式。

## [1.6.0] - 2026-10-28

本次 minor release 新增 Azure Blob Storage SAS 匯出與 HTTPS 網址匯入，讓多台電腦可透過完整用量匯出檔交換資料。

### 新增與改善

- `export-all --out` 支援 Azure Blob Storage SAS URL：`--out` 為 `https://` 開頭時改以 `PUT`（BlockBlob）上傳，不寫入本機檔案。容器 SAS 不需指定檔名，預設為 `yyyy-MM-dd_HH-mm-ss_<電腦名稱>.json`（本機時間）；Blob SAS（`sr=b`）則寫入 URL 指定的 Blob。SAS URL 的 query string 原樣保留，錯誤訊息不輸出 SAS 簽章，`http://`、缺少 `sig` 或缺少容器名稱的 URL 會在讀取資料庫前以參數錯誤（結束碼 2）拒絕；上傳失敗時顯示 HTTP 狀態與 Azure 錯誤代碼。
- 上傳成功後印出不含 SAS 的 Blob 位址與可直接在另一台電腦執行的 `token-usage-insights import --url '<含 SAS 的完整網址>'` 命令；SAS 不含讀取權限（`sp` 無 `r`）時額外警告。該命令含 SAS 簽章，請妥善保管。
- `import` 新增 `--url <URL>`，與 `--file` 擇一：以 HTTPS `GET` 下載（上限 200 MB、不跟隨重新導向）後沿用既有匯入與去重流程，匯入批次的來源檔名記錄 Blob 檔名；`http://`、容器網址（無檔名）、`--file` 與 `--url` 同時指定會在讀取資料庫前以參數錯誤（結束碼 2）拒絕，下載失敗時顯示 HTTP 狀態與 Azure 錯誤代碼。

### 變更

- 新增維護者用的 `fix-pr` 技能，驗證 PR 有效性、安全性及描述與差異的一致性；通過後留下分析、請求 Copilot Code Review，並核准對應提交的待核准 workflows。

### 相容性

- 本機檔案與 stdout 輸出行為、匯出 JSON 格式、資料庫結構與環境變數均未變更；`export`（單一 Agent）暫不支援 SAS URL。

## [1.5.1] - 2026-10-27

本次 patch release 補上 OpenAI GPT-6.1 Terra 的官方定價資料。

### 新增與改善

- `pricing.csv` 新增 GPT-6.1 Terra 的 Global 定價，涵蓋 272K 上下文門檻：短上下文每百萬 Token 輸入 1.00 美元、快取輸入 0.05 美元、輸出 5.00 美元，長上下文分別為 2.00、0.10 與 7.50 美元；批次 API 短上下文為 0.50、0.025、2.50 美元，長上下文為 1.00、0.05、3.75 美元。
- 新增 GPT-6.1 Terra 的 Cursor 定價條目，沿用 OpenAI 官方定價；費用估算與「AI 模型費用標準表」可直接顯示並計算此模型的成本，不再因缺少價格規則而無法估算。

### 相容性

- 本次僅新增定價資料，未變更資料庫結構、公開 API、CLI 參數或環境變數。

## [1.5.0] - 2026-10-23

本次 minor release 新增每日報表模型佔比，並強化發佈前的跨平台驗證流程。

### 新增與改善

- 每日報表新增「使用的模型佔比」區塊，沿用月度與年度報表的模型彙總、費用估算與 Session 明細展開；`/api/:assistant/usage/:date` 新增 `models` 欄位，模型 Session 明細 API 支援 `YYYY-MM-DD` 期間。

### 變更

- 將四平台 Rust 測試、零警告 release 建置與安裝驗證提前至 PR 與 `main` 推送時執行；建立正式標籤前須先確認同一 commit 驗證成功，避免首次發佈才發現跨平台問題而消耗原定版本號。正式 Release workflow 亦會核對此驗證結果，一般 CI 不建立公開 Release 或發布 npm。

### 相容性

- `/api/:assistant/usage/:date` 新增 `models` 欄位，模型 Session 明細 API 新增 `YYYY-MM-DD` 期間支援，兩者皆為向後相容的擴充；未變更資料庫結構、環境變數或安裝流程。

## [1.4.1] - 2026-10-21

承接未完成發佈的 `v1.4.0`，修正 Windows 測試清理問題。以下列出相較上一個正式版本 `v1.3.2` 的完整變更。

### 修正

- 修正 4 項 Copilot CLI 回歸測試在 Windows 清理暫存目錄前未關閉 SQLite 連線的問題，避免檔案仍被占用而阻擋發佈。
- 補上 Ollama `muse-spark-open` 模型價格，支援 `:cloud` 名稱，修正成本計算找不到價格規則的問題；每百萬 Token 的輸入、快取輸入與輸出費率分別為 1.25、0.15 與 4.25 美元。
- 修正 Copilot CLI 跨日接續同一個 session 時，後續用量被歸入該模型首次使用日期，導致當日看不到 session 的問題；現在依實際 UTC 日期、代理與模型分別統計，支援切換模型及子代理跨日續用。
- 修正 Copilot CLI 當日 K 線將晚間用量集中到較早時段、看似晚間沒有使用紀錄的問題；現在逐筆保留 API 呼叫的實際時間與用量，讓小時及分鐘級圖表呈現正確分布，兩筆時間與數值相同的不同呼叫也分別保留。
- 補讀 Copilot CLI 原生事件檔的逐筆使用量，與 `session-store.db` 以一對一方式去重，補齊 SQLite 未完整記錄的續用用量；累計快照不重複加入統計。

### 資料影響

- 更新後首次同步會自動重新核對既有 Copilot CLI 歷史資料，不受舊同步游標限制，無須清除資料庫或手動匯入。每日修補結果也會反映於月度及年度報表。
- 已套用舊版每日彙總修補的資料庫也會自動重建為逐筆紀錄，不需要來源檔案再有新增內容；以穩定呼叫識別碼避免重複同步累加，並維持每日、月度與年度用量總計。
- 修補依來源目錄隔離並逐 session 交易寫入；事件檔尚未寫完、資料無法唯一配對或來源用量尚未補齊時，保留既有資料並自動重試。保留手動匯入與其他 Copilot 來源資料，原始 Copilot 檔案維持唯讀。

### 相容性

- 沿用目前的 UTC 日期與 Token 計算規則，保留舊版 SQLite／Status Line Hook 收集相容性；未新增公開 API、資料表或環境變數。

## [1.4.0] - 2026-10-21

此標籤的 Windows CI 有 4 項 Copilot CLI 測試在清理暫存目錄時因 SQLite 連線未關閉而失敗，發佈未完成；未建立正式 GitHub Release 或 npm 版本，標籤維持原狀。相關修正合併記錄於 `1.4.1`。

## [1.3.2] - 2026-10-15

### 新增與改善

- 側邊欄版本資訊會依建置來源 commit 日期顯示日期，無須在 HTML 手動維護；可用建置期環境變數 `APP_BUILD_DATE` 指定日期，缺少有效日期時隱藏日期。

### 相容性

- `/api/version` 新增 `build_date` 欄位，既有欄位維持不變；未變更資料庫結構、執行期環境變數或安裝流程。

## [1.3.1] - 2026-10-15

承接未完成發佈的 `v1.3.0`，納入 Antigravity 同步根目錄正規化順序修正。以下列出相較上一個正式版本 `v1.2.2` 的完整變更。

### 新增與改善

- Antigravity CLI 可直接讀取原生會話記錄中的 Token 與會話資料庫模型資訊，不再需要事先設定 Status Line；保留舊版 `usage/` 收集檔相容性，並更新資料來源偵測、五種語言的使用指南與空白狀態說明。模型或價格不明時，費用無法可靠估算。
- 補齊 Antigravity 原生會話的工作目錄（CWD），從會話 workspace URI 還原路徑，並在同步時補齊既有歷史資料；不以工具臨時工作目錄猜測會話目錄。

### 修正

- 修正舊版或尚未初始化 Composer／Agent DiskKV 儲存的 Cursor `state.vscdb` 缺少 `cursorDiskKV` 資料表時，每次同步皆輸出 `同步 Cursor composerData Session 中繼資料失敗` 與 `同步 Cursor agentKv 模型資訊失敗` 錯誤訊息的問題；現在缺少 `cursorDiskKV` 表時視為空表處理，並在資料庫重置時正常清理快取。
- 修正 Antigravity 同步在根目錄包含符號連結（如 macOS `/var` → `/private/var`）或 Windows 8.3 短檔名時，先以未正規化路徑執行舊版 Hook 同步再正規化掃描原生會話，導致 `transcript_path` 不一致而無法去重的問題。

### 資料影響

- Antigravity CLI 同步會自動掃描原生會話記錄（`brain/<session-id>/.system_generated/logs/transcript_full.jsonl`）與會話資料庫模型中繼資料，並為既有原生會話回補工作目錄（CWD），同時與舊版 `usage/` 收集檔去重；原始會話檔案維持唯讀不變。

### 相容性

- 保留舊版 Antigravity `usage/` 狀態列收集檔相容性；未變更資料庫結構、環境變數或安裝流程。

## [1.3.0] - 2026-10-15

此標籤於 macOS 與 Windows 執行 Antigravity 舊版 Hook 與原生會話混合去重單元測試時，因暫存目錄符號連結與 Windows 8.3 短路徑正規化順序不一致而失敗，發佈未完成；未建立正式 GitHub Release 或 npm 版本，標籤維持原狀。相關功能與修正合併記錄於 `1.3.1`。

## [1.2.2] - 2026-10-14

### 新增與改善

- 大幅加速背景日誌同步並支援協作式停機中斷（Cooperative Cancellation）：收到 `Ctrl+C` 或 `SIGTERM` 時於完成目前單檔交易後立即安全結束背景同步，解決背景尚有日誌同步時關閉程式需長時間等待的問題。
- 各 Agent 日誌掃描改採「最新檔案優先（Newest-first）」順序，搭配預載入 `sync_state` 記憶體快取、SQLite `WAL` 模式、複合索引（`idx_assistant_date`、`idx_assistant_session`、`idx_codex_local_transcript_path`）與 Codex / Claude 串流輕量解析，讓近期最新資料在啟動後數秒內優先入庫，並消除歷史檔案重複掃描與逐筆 `fs::metadata` 造成的大量 I/O。
- 前端啟動期間透過 `/api/version` 追蹤背景同步的 `data_revision`，當最新日誌同步完成時自動漸進刷新目前檢視畫面與日期清單，無須等待歷史舊檔全部掃描完成或手動重新整理。
- 重新設計頂部工具列深淺色主題切換按鈕（`#theme-toggle-btn`）圖示，改用直覺的標準太陽（深色模式）與新月（淺色模式）動態切換線條圖示，並支援平滑旋轉過渡與 `prefers-reduced-motion` 無障礙設定。

### 修正

- 修正從「月度」檢視切換至「每日」檢視時，因網址月份參數（`YYYY-MM`）被套用至 `<input type="date">` 導致日期欄位留白的問題，並確保從月度或年度分頁切換至每日分頁時預設顯示 UTC 今天日期。

### 相容性

- SQLite 連線自動啟用 `WAL` 模式與 `synchronous = NORMAL` 並自動建立複合索引；`/api/version` 回應新增 `syncing`、`initial_sync_completed`、`data_revision` 欄位（向下相容）；未變更環境變數或安裝流程。

## [1.2.1] - 2026-10-10

### 新增與改善

- 新增 `Claude Opus 5.5`（`claude-opus-5-5`）、`Claude Opus 5.5-fast`（`claude-opus-5-5-fast`，Fast Mode 2x 計價）與 `Claude Sonnet 5.5`（`claude-sonnet-5-5`）的 Anthropic 官方標準定價規則，含 Global 與 Cursor 清單條目；快取讀取依官方公告採輸入價格的 0.05x 計算。
- Claude Code 會話解析現會讀取 `usage.speed`，Fast Mode 回合的模型名稱自動加上 `-fast` 後綴（例如 `claude-opus-5-5-fast`），以套用 Fast Mode 2x 計價，避免費用被低估一半。
- 新增 GitHub Actions 工作流程 `windows-statusline.yml`，於 Windows 執行 Rust 測試、原生 collector 測試，並以空白切割與 `cmd.exe` 兩種方式實際執行看板產生的 `statusLine.command` 進行端對端驗證。

### 修正

- 修正 `Claude Sonnet 5` / `claude-sonnet-5` 價格：官方已將上市優惠價 $2 / $10 轉為正式價格並取消原訂 2026/9/1 調漲，原本登錄的 $3 / $15 會高估估算費用。
- 修正價格規則模糊比對：簡短模型名稱（如 `opus-5`）改以名稱長度最接近的規則為準，避免新增 `Claude Opus 5.5-fast` 等較長名稱後被誤配成 Fast Mode 價格。
- 修正 Windows 設定精靈產生的 `statusLine.command`：Antigravity CLI / Copilot CLI 會以空白切割命令後直接執行，原本以 `\"...\"` 包住的腳本路徑會讓 `powershell.exe -File` 找不到檔案。現改為不加引號並以 `/` 分隔路徑；腳本路徑含空白、`&`、非 ASCII 等非安全字元時改用 `-EncodedCommand <Base64>` 形式，避免被空白切割或被 `cmd.exe` 解讀。另修正 Windows 設定精靈顯示的資料目錄與腳本路徑帶有 `\\?\` verbatim 前綴的問題。命令字串改由後端 `/api/<assistant>/setup-info` 的 `statusline_command` 欄位提供（#64）。

### 相容性

- 未變更資料庫結構、API、環境變數或安裝流程。

## [1.2.0] - 2026-10-08

### 新增與改善

- 月度與年度報表的「最常活動的專案目錄」表格新增估算費用欄位，呈現各專案累計估算費用。

### 修正

- 估算費用四捨五入後達 1,000 美元時改以整數及千分位分隔符顯示；未達此金額時保留兩位小數。

### 相容性

- 未變更資料庫結構、API、環境變數或安裝流程。

## [1.1.6] - 2026-10-08

### 新增與改善

- Claude Code 現可將主會話、一般子代理與工作流子代理分開記錄，並顯示子代理階層及中介資料；同步會自動重新解析既有逐字稿，復原先前遭子代理覆蓋的主會話與其他子代理紀錄。
- Claude Code 對話時間軸可正確合併分行記錄的思考內容與文字回覆；同一回合收到較完整的串流用量時會更新 Token 數，並改善斜線命令提示詞與子代理名稱的辨識。
- Antigravity、Copilot 與 Windows Statusline Hook 改用 UTC 時間戳記及日期檔名，避免本機時區造成跨日歸類不一致。

### 修正

- 補上 `Claude Haiku 5.5`（`claude-haiku-5-5`，含 `≤100K` 與 `>100K` 上下文門檻及 Cursor 清單條目）的 Anthropic 官方標準定價規則，修正 Claude 會話出現 `claude-haiku-5-5` 時找不到可用模型價格規則、無法估算成本的問題。

### 資料影響

- Claude Code 下次同步時會自動重新解析既有逐字稿，以分離主會話與子代理資料並清除舊的重複紀錄；資料來源檔案不會變更。

### 相容性

- 未變更資料庫結構或環境變數；新增的 Claude 子代理辨識與 UTC 時戳記沿用既有資料來源及安裝方式。

## [1.1.5] - 2026-10-08

### 修正

- 補上 `Gemini 4 Argon`（含 `Medium`、`High`、`Low` 思考層級變體）的 Google AI 官方標準定價規則，修正 Antigravity 會話出現 `Gemini 4 Argon (Medium)` 時找不到可用模型價格規則、無法估算成本的問題；快取輸入價格依官方費率設為一般輸入的 5%（折減 95%）。

### 相容性

- 本次新增模型定價資料與回歸測試；未變更資料庫結構或環境變數。

## [1.1.4] - 2026-10-04

承接未完成發佈的 `v1.1.3`，納入 Windows 測試環境修正。以下列出相較上一個正式版本 `v1.1.2` 的完整變更。

### 新增與改善

- `config.yaml` 新增 `additional_sources`，支援每種工具追加多個資料根目錄；可集中分析不同 `CODEX_HOME` 或由雲端硬碟同步到本機的多台電腦紀錄。
- 啟動、背景同步與「立即同步」會重新載入額外來源；Codex 自動掃描 `sessions` 與 `archived_sessions`，跨目錄的相同 rollout 副本維持去重。
- 額外來源採用獨立同步游標，對話明細與來源安裝狀態也支援設定的目錄；更新 README 與多語系介紹網頁的設定範例。
- 會話列表的提示詞欄位由 150px 加寬至 210px（增加 40%），讓提示詞與子代理任務名稱更容易辨識。

### 修正

- 修正多資料來源整合測試在 Windows 清空子程序環境時遺漏 `SystemRoot`，導致 Winsock 初始化失敗（錯誤 10106）而阻斷 Release 工作流程的問題；保留測試資料目錄隔離。
- 子代理會話改為顯示自身名稱，不再被主代理的提示詞覆蓋。Codex 會優先使用交辦給該子代理的首次 `NEW_TASK` 明文內容；交辦內容加密時顯示任務名稱，並省略內部代理路徑。
- 繁體與簡體中文的子代理標籤統一為「子代理」，並翻譯上層代理的提示文字。
- 修正展開模型佔比後，Session 清單中的 `CLI` 等來源標籤被擠壓換行的問題。
- 修正會話列表的樹狀連接線覆蓋「子代理」標籤的問題，線條與標籤保留固定間距。

### 資料影響

- Codex 解析遷移標記升級至 `migration:codex_session_identity_v9`，首次同步會重新解析預設與額外來源中的既有紀錄，更新子代理名稱；不需手動重建資料庫。
- 額外來源只讀取本機可用檔案，不負責雲端傳輸；請先下載同步資料並保留各工具的子目錄結構。移除來源設定不會刪除已收集的用量。

### 相容性

- `additional_sources` 為選用設定；未設定時沿用預設目錄與既有環境變數。相對路徑以設定檔所在目錄為準，僅使用搜尋順序中第一份存在的設定檔。
- 不變更資料庫結構或新增環境變數；除上述 Codex 一次性重新解析外，保留主要來源既有的同步進度。

## [1.1.3] - 2026-10-04

此標籤的 Windows 多資料來源整合測試因測試環境缺少 `SystemRoot` 而失敗，發佈未完成；未建立正式 GitHub Release 或 npm 版本，標籤維持原狀。相關功能與修正合併記錄於 `1.1.4`。

## [1.1.2] - 2026-09-30

### 修正

- 補上 `gpt-6.1-sol` 的 Global 與 Cursor 定價規則，修正該模型找不到可用價格規則、無法估算成本的問題；涵蓋 272K 上下文門檻與 Batch/Flex 費率，快取輸入價格依官方費率設為一般輸入的 5%。

### 相容性

- 僅新增模型定價資料；既有資料、API、CLI 參數與安裝流程均可沿用，未變更資料庫結構或環境變數。

## [1.1.1] - 2026-09-28

### 修正

- 自動忽略 `copilot-search-b` 缺少模型價格規則的錯誤提示，保留 Token 用量統計與既有成本計算；其他缺少價格規則的模型仍會提示。

### 相容性

- 既有資料、API、CLI 參數與安裝流程均可沿用；未變更資料庫結構或環境變數。

## [1.1.0] - 2026-09-28

### 新增與改善

- 新增「全部 Agent」合併檢視：側欄 Agent 選擇器最上方的「全部 Agent」按鈕（或網址參數 `agent=all`）會合併本機所有 Coding Agent 的資料，每日、月度、年度視圖的指標卡片、趨勢圖、Session 清單、專案與模型排行都改以整台電腦的合計呈現，合併後的 Token 與估算費用等於各 Agent 分別統計的加總。
- 合併檢視新增「Agent 用量分佈」區塊：以費用佔比條與表格列出各 Agent 的 Session 數、輸入、輸出、快取讀取、總 Token、Token 佔比、估算費用與費用佔比，並附合計列；點選任一 Agent 會切換到該 Agent 的同一期間報表。
- 月度與年度的合併檢視新增依 Agent 堆疊的每日／每月長條圖，可在「費用」與「Token」指標間切換（選擇會記住），點選長條可下鑽到該日或該月。
- 合併檢視的「前置作業啟用教學」改為「本機 Agent 資料來源」清單，顯示每個 Agent 的偵測路徑與狀態，並可進入個別 Agent 的設定教學後返回清單；模型 Session 明細會標示每個 Session 的來源 Agent。

### 修正

- 修正月度「單月每日 Token 消耗與會話數趨勢」圖的「每日會話數」曲線永遠空白的問題：前端讀取不存在的 `total_sessions` 欄位，現改為 API 實際提供的 `sessions_count`，與年度趨勢圖一致。

### 相容性

- 報表 API 的 `:assistant` 路徑參數新增接受 `all`（每日、月度、年度、可用日期／月份／年份、模型 Session、Session 提示詞搜尋、費用標準、手動同步與 setup-info）；匯出、匯入、匯入紀錄與撤銷、Session 詳情與 Codex rate limit 仍只接受單一 Agent，傳入 `all` 會回傳 400。
- 月度 `daily_breakdown` 與年度 `monthly_breakdown` 的每個項目新增 `agents` 欄位，依 Agent 提供該區段的 `total_tokens`、`cost_usd` 與 `sessions_count`；既有欄位不變。未變更資料庫結構、環境變數或安裝流程。

## [1.0.6] - 2026-09-23

### 修正

- 修正 Windows 依 README 執行 `irm https://raw.githubusercontent.com/doggy8088/TokenUsageInsights/main/scripts/get.ps1 | iex` 時直接出現 `Missing closing ')'`（`子運算式中缺少結尾 ')'`）ParserError、installer 完全無法啟動的問題（Issue #62）：`scripts/get.ps1` 開頭的 UTF-8 BOM 會被 `irm` 保留成字串第一個字元 `U+FEFF`，PowerShell 剖析器不把它當成空白，`<#` 因此不被視為區塊註解開頭，說明文字被當成程式碼剖析。`[scriptblock]::Create((irm ...)) -Service` 與 `Invoke-Expression "& { $script } ..."` 兩種 README 記載的帶參數寫法同樣受影響。`get.ps1` 現已改存為不含 BOM、且只包含 ASCII 字元的檔案（原本唯一的非 ASCII 內容是註解中的產品名稱），因此不論經由 `irm` 取得或下載後在 Windows PowerShell 5.1 以 `.\get.ps1` 執行，剖析結果都一致。

### 測試

- 新增 `tests/get-ps1-bootstrap.test.ps1`：以 `irm` 的方式把 `get.ps1` 的位元組解碼成字串（不剝除 BOM），再依 README 記載的 `irm | iex`、`[scriptblock]::Create` 與 `Invoke-Expression "& { $script } ..."` 三種方式剖析，並檢查檔案不含 BOM 且只包含 ASCII。原有的 `Parser::ParseFile` 檢查讀檔時會自動剝除 BOM，因此先前的 CI 無法發現此問題。此測試已納入 Release workflow 的 installer lint 步驟，並由 installer 檢查 workflow 在 PR 觸及 `get.ps1` 時執行。

### 相容性

- 僅 `scripts/get.ps1` 的檔案編碼與一行註解改變，參數與安裝流程不變；未變更資料庫結構與環境變數。`install.ps1`、`run-service.ps1` 等以檔案形式執行的腳本仍保留 UTF-8 BOM，以維持 Windows PowerShell 5.1 的中文訊息解析。

## [1.0.5] - 2026-09-23

### 新增與改善

- 新增 GPT-6 Sol 與 GPT-6 Luna 的 Global、Cursor 定價規則，涵蓋 272K 長上下文門檻及 Batch/Flex 費率；看板可依模型名稱與上下文長度估算 Token 成本。

### 相容性

- 本次僅新增模型定價資料與對應測試，不涉及資料庫結構、環境變數或安裝流程變更。

## [1.0.4] - 2026-09-23

### 修正

- 修正 `scripts/install.sh --service` 在 Linux 產生的 systemd 使用者服務單元把 `WorkingDirectory` 以雙引號包住的問題（Issue #59）：systemd 取用該值時不會剝除引號，會將引號視為路徑的一部分，並以 `WorkingDirectory= path is not absolute` 拒絕載入單元，導致透過 `get.sh --service` 安裝或更新後服務無法啟動。`WorkingDirectory` 現在以未加引號、且只轉義規格符（`%` → `%%`）的形式輸出，`ExecStart` 仍保留雙引號；重新執行 installer 會就地修正既有單元。

### 測試

- 新增 `tests/install-systemd.test.sh`：以 stub 取代 `uname` 與 `systemctl`，在暫存目錄中執行真正的 `scripts/install.sh --service`，驗證產生的單元內容（`WorkingDirectory` 未加引號且為絕對路徑、`ExecStart` 保留雙引號、`%` 正確轉義、由舊版加引號單元升級後仍保留 `PORT` 與 `HOST`），並確認 `shell/token-usage-insights.service` 範本同樣不加引號；環境中若有 `systemd-analyze` 時，會額外執行 `systemd-analyze --user verify` 驗證產生的單元。此測試已納入 Release workflow，並由新增的 installer 檢查 workflow 在 PR 觸及安裝腳本時執行。

### 相容性

- 重新執行 `get.sh --service` 或 `install.sh --service` 即會就地覆寫既有單元，帶引號的舊 `WorkingDirectory` 會自動修正，無須手動 `sed -i`；使用者自訂的 `PORT`、`HOST` 與 `Environment` 設定仍會沿用。
- 未變更資料庫結構、環境變數與安裝流程；僅 Linux `--service` 產生的 systemd 單元內容不同。

## [1.0.3] - 2026-09-22

> 註：先前的 `v1.0.2` 標籤因 Release workflow 的 Windows 測試失敗而未產生任何 Release 成品，本節內容與該測試修正一併以 `v1.0.3` 發佈；`v1.0.2` 標籤維持原狀，未移動或刪除。

### 新增與改善

- 新增 Grok 4.7 定價規則（`pricing.csv`），涵蓋 200k 上下文門檻的短／長上下文費率、Low／Medium／High／Extra High 推理層級，以及價格為一般版 2 倍的 Fast 模式，共 30 筆 xAI API 規則（輸入 2.00／4.00、快取輸入 0.50／1.00、輸出 6.00／12.00，Fast 模式為兩倍）。
- 看板可辨識 Grok 4.7 的模型 ID（`grok-4.7`、`grok-4.7-latest`），並依推理層級顯示為「Grok 4.7 (High)」等名稱；xAI 的最高推理層級 `xhigh` 以「Extra High」呈現。
- 新增 Fast 模式辨識（`grok-4.7-fast`、`grok-4.7-fast-latest`），模型名稱顯示為「Grok 4.7 Fast」並套用 2 倍費率，避免 Fast 模式用量被以一般版價格低估。

### 修正

- 修正 Codex Session 在 `~/.codex/sessions` 與 `~/.codex/archived_sessions` 之間移動、或同一 Session 同時存在多個 rollout 檔案時，看板數字每隔幾秒在兩組數值間反覆跳動的問題（Issue #54）。
- 修正 Codex 同步可能誤刪匯入資料的問題：rollout 身分遷移與本地 transcript 清除流程現在一律排除 `import_source_id` / `import_batch_id` 非空的資料列，匯入批次的生命週期不再被本機檔案同步影響。
- 修正非 rollout 檔名的 `.jsonl`（例如 `notes.jsonl`、`history.jsonl`）被誤判為 rollout 身分而可能誤刪同名資料列的問題；現在僅接受 `rollout-` 前綴的檔名。
- 修正重複 rollout 副本的清除與 canonical 檔案的寫入分屬不同交易、導致讀取端可能觀察到短暫空窗的問題；副本清除已納入同一個交易，canonical 檔案為空、解析失敗，或檔案仍在寫入而含有無法解析的行時，都不會先行刪除既有資料與副本。
- 修正匯入資料列與本機 rollout 資料列佔用同一唯一鍵時，本機同步會因唯一鍵衝突而整批回滾、導致該 rollout 較新回合永遠無法寫入並每隔數秒重試失敗的問題；本機寫入改為 `INSERT OR IGNORE`，同鍵的匯入資料優先保留，其餘回合仍正常寫入。
- 修正舊版匯出檔（未含 `usage_identity`）匯入後與本機 rollout 資料列以不同身分並存、同一回合被重複計算的問題；匯入時會由 transcript 路徑推導 rollout 身分，身分遷移也會為既有匯入資料列補上身分（附 `NOT EXISTS` 保護，避免唯一鍵衝突中斷遷移）。
- 撤銷 Codex 匯入批次時會一併清除受影響 rollout 的同步狀態，下一次同步會重新解析該 rollout，將讓位給匯入資料的本機資料列補回。
- 修正舊匯出檔（未含 `source_kind`）匯入 Codex 資料時，因來源類型預設為 `legacy` 而無法與本機的 `codex-desktop` / `codex-cli` 資料列落在同一個唯一鍵、同一回合仍被重複計算的問題；匯入時會沿用本機既有資料列的來源類型，讓匯入列正確去重。
- 修正身分遷移的孤兒清除可能把僅有匯入資料的 Session 視為已追蹤，而誤刪本機無 transcript 路徑的舊資料列的問題；孤兒判定現在只採計本機資料列。
- 修正匯出檔帶有 `legacy` 來源類型時仍無法與本機資料列去重的問題；匯入時只要來源類型不是可辨識的 Codex 類型，就會改用本機既有資料列的來源類型。
- 修正 rollout 先匯入、後才被本機同步解析時，因來源類型不同而多出一筆重複資料列的問題；本機同步現在會讓位給同一 rollout 與回合的匯入資料，即使來源類型不同。
- 修正「本機是否已存有某個 rollout」的判斷把匯入資料列一併算入的問題；同步狀態現在只反映本機資料列，全部回合都由匯入批次提供的 rollout 會以既有的空內容標記記錄狀態，避免每個同步週期重複解析，撤銷匯入後下一次同步即補回本機資料列。
- 修正 canonical 檔案因正在寫入或損毀而無法完整解析時，仍可能被視為該 rollout 的唯一來源的問題；此時若副本能完整解析且涵蓋更多回合，會改由該副本提供資料，避免新資料庫永久漏掉整個 rollout 的用量。
- 修正只解析到部分內容的 rollout 仍會以「已同步」狀態記錄、進而在後續週期被當成可安全刪除副本的問題；解析不完整的狀態不再觸發副本清除，直到 canonical 檔案能完整解析。
- 修正 rollout 身分判定未檢查副檔名，導致同名的非 `.jsonl` 檔案（例如 `rollout-x.txt`）與真正的 `rollout-x.jsonl` 共用身分而可能互相清除資料的問題；現在只接受 `.jsonl` 副檔名（不分大小寫）。
- 修正舊版本遺留的跨來源重複資料列在該 rollout 的同步狀態已是最新時仍會永久重複計算的問題；身分遷移現在會清除與匯入資料屬於同一回合的本機資料列，讓同鍵的匯入資料優先保留。
- 修正身分遷移的孤兒資料清除未比對來源類型、可能把其他來源類型中同樣沒有 transcript 路徑的資料列一併刪除的問題；孤兒判定現在限定相同的 `source_kind`。
- 修正匯入時查詢本機既有資料列來源類型的語句未帶 `usage_identity <> ''`、無法命中部分索引的問題；大型資料庫改走 `idx_assistant_usage_identity`，避免逐筆掃描 `idx_assistant_type` 或 `idx_assistant_transcript_path`。
- 修正 rollout 身分遷移在大型資料庫上耗時過久的效能問題：遷移的三個相互關聯子查詢原先無法使用部分索引、退化成每個資料列各掃描一次全部 Codex 資料列，179,312 筆的資料庫會卡在同步中數十分鐘以上；遷移期間改為建立兩個非部分索引供其尋址並於交易內移除，同一資料庫的首次同步實測 74 秒完成。
- 修正 Codex 同步測試在 Windows 上以混合路徑分隔符號（`sessions/2026/09/11`）建立測試目錄，導致字串比對與 collector 實際寫入的原生分隔符號不一致、Release workflow 的 Windows 測試（330 passed / 36 failed）失敗而阻斷 `v1.0.2` 發佈的問題；測試改以逐層 `join` 建立路徑，三個平台的行為與資料列寫入路徑拼法一致。產品邏輯本身不受影響。

### 資料影響

- Grok Build 解析器版本提升至 `migration:grok_parser_v8`，啟動時會重新解析既有的 Grok Session，讓先前以原始模型 ID（例如 `grok-4.7`）儲存的資料列改用新的顯示名稱與價格規則；重解析僅更新模型、推理層級與未回報成本的估算值，不會刪除 Session 或歷史資料。
- `usage_entries` 既有的 `usage_identity` 欄位（1.0.0 導入，預設空字串不需人工調整）自本次起由 Codex 的 rollout 檔案以檔名寫入穩定身分；啟動時會自動執行一次性遷移 `migration:codex_rollout_identity_v1`，回填既有資料並清除已無對應檔案的孤兒資料列（僅影響 `assistant_type = 'codex'` 且非匯入的資料列）。
- 新增部分索引 `idx_assistant_usage_identity`（`WHERE usage_identity <> ''`）以加速身分範圍的刪除；大型資料庫可顯著降低同步時的刪除耗時。
- 身分遷移另行建立兩個暫時索引（`tmp_codex_rollout_identity_guard`、`tmp_codex_rollout_import_identity`）並在同一交易內移除，遷移結束後資料庫結構與先前相同。
- 手動匯入的資料列（`import_source_id` / `import_batch_id` 非空）改由匯入批次管理：本機 Codex transcript 同步不再刪除或改寫其 `usage_identity`，rollout 遷移亦不會將其視為孤兒資料清除；「本機已存有此 rollout」的判定與重複副本清除也只採計本機資料列。

### 相容性

- 同一 Session ID 的不同 rollout 檔案（續傳分段）改為各自保留資料列，報表由既有 Session 身分模型自動合併，每日、每月、年度、模型明細與時間軸的計算結果維持一致或更完整。
- 匯出／匯入格式新增選用的 `usage_identity` 欄位；缺少該欄位的既有匯出檔仍可正常匯入。

## [1.0.1] - 2026-09-20

### 新增與改善

- 新增 `mcode`（MiniMax Code）Agent 類型。看板會掃描 `~/.minimax/v2/sessions` 下的 Session 目錄，合併 `messages.jsonl` 與 `snapshots/*.jsonl`、依 `message_id` 去重且以 `message.timestamp` 排序後，呈現 Token 用量、模型分布、工作目錄分布、Session 清單與完整時間軸。
- 工作目錄與 Session 名稱以唯讀方式取自 MiniMax Code 執行期的 `runtime-state.sqlite`（`local_runtime_sessions.workspace_dir` 與 `title`），不寫入或修改該資料庫；若資料庫或資料表不存在，Session 仍可正常匯入，僅缺少工作目錄與名稱。
- 新增 `MCODE_DIR` 與 `MCODE_STATE_DB` 環境變數，可分別自訂 MiniMax Code 資料目錄與執行期資料庫路徑。

### 變更

- 服務常駐安裝腳本（`install.sh`、`install.ps1`）與更新流程的關鍵環境變數清單納入 `MCODE_DIR`、`MCODE_STATE_DB`，確保自訂路徑在服務重啟時仍可正確帶入。

### 資料影響

- MiniMax Code 的 Session 以 `assistant_type = 'mcode'`、`source_kind = 'mcode-session'` 寫入既有 `usage_entries` 資料表，無需額外資料庫結構遷移。
- MiniMax Code 本地日誌未提供費用欄位（`cost.total` 一律為 0），費用改以 Session 回報的 Token 數量對照 `pricing.csv` 模型單價估算；`pricing.csv` 未新增任何項目。

### 相容性

- 本次不涉及資料庫結構、HTTP API 或既有資料來源的變更；既有 Agent 的同步邏輯與資料不受影響。新增的 `MCODE_DIR`、`MCODE_STATE_DB` 均為選用環境變數，未設定時沿用 MiniMax Code 的預設路徑。

## [1.0.0] - 2026-09-14

### 新增與改善

- 看板側邊欄底部新增固定且水平置中的版本與日期標示；版本由後端 `GET /api/version` 讀取 Cargo 套件版本，終端機啟動橫幅亦使用相同來源，後續版本升級不需再修改前端字串。
- 建立完整 Session 身分模型，以助理類型、來源類型、來源目錄與 Session ID 隔離每日、每月、年度報表、模型明細、USER prompt 搜尋、工作目錄篩選、時間軸與 K 線成本，讓不同來源的同名 Session 可正確並存。

### 變更

- 將報表彙整、Session 身分、檔案解析、詳情重建與搜尋邏輯拆分為專責模組，統一日期查詢解碼、JSONL 掃描、路徑安全驗證、最新記錄決勝與 delta 用量彙總規則；HTTP handler 維持輸入驗證與回應轉換責任。
- 使用量匯出會保留 `source_dir_key` 與選用的 `usage_identity`；匯入會以完整來源身分建立穩定識別碼，既有未包含新欄位的匯出檔仍可匯入。

### 修正

- 修正不同助理、來源類型或 Copilot App 目錄共用 Session ID 時，資料可能在報表、清單、搜尋、抽屜、圖表或匯入流程被合併、覆寫或靜默略過的問題；Copilot App 時間軸現在只會解析資料列所屬且由本機同步登錄的來源目錄。
- 修正累計型用量的 Session 跨越月份或年份時，各期間桶重複加總累計值而放大 Token 與費用的問題；delta 型來源維持逐筆加總。
- 限制無資料狀態卡片的 Agent 圖示尺寸，避免 Antigravity 與 GitHub Copilot 點陣圖依原始尺寸覆蓋主要內容。

### 資料影響

- SQLite 啟動時會自動建立 `usage_source_directories` 資料表，以助理、來源類型與來源目錄鍵保存本機已驗證路徑，供 Copilot App 詳情與搜尋精確定位；不刪除或重寫既有使用量資料。
- 匯出 JSON 新增選用的 `usage_identity` 欄位並保留既有 `source_dir_key`；舊版匯出檔與既有匯入批次維持相容。

### 相容性

- 新增 `GET /api/version` 並在每日原始用量項目加入助理身分，皆為附加資訊；既有 HTTP 路由、CLI 參數、環境變數、資料來源目錄與 Release 資產格式維持相容。
- 本次沒有破壞性變更；資料庫新增表由啟動流程自動建立，不需人工遷移。

## [0.9.9] - 2026-09-14

### 新增與改善

- 強化看板啟動訊息：在互動式終端機以醒目的粗體亮色分隔橫幅顯示實際看板網址；非互動輸出維持純文字，不會在服務日誌中寫入 ANSI 控制碼。
- 手動於互動式終端機啟動時，連接埠監聽成功後會自動使用平台預設瀏覽器開啟看板。macOS 使用 `open`，Linux 依序使用 `xdg-open` 與 `gio open`，Windows 使用 `cmd.exe start`，WSL 則優先交由 Windows 預設瀏覽器處理並提供 `wslview`、`xdg-open` 後援；瀏覽器啟動失敗只會提示手動網址，不影響看板服務。

### 變更

- Linux systemd、macOS launchd 與 Windows 背景 runner 會明確設定內部服務模式標記 `TOKEN_USAGE_INSIGHTS_SERVICE=1`；程式同時要求標準輸入與標準輸出皆連接終端機，只有非服務的手動互動模式才會自動開啟瀏覽器。

### 相容性

- 本次不涉及資料庫結構、HTTP API、既有資料來源或公開設定介面的變更。手動互動式啟動新增自動開啟瀏覽器行為；背景服務與非互動模式維持不開啟瀏覽器。

## [0.9.8] - 2026-09-14

### 新增與改善

- 新增原地自動更新功能：`update`／`--update`／`-u` CLI 子命令可檢查並安裝最新版本，支援 `--check`（僅檢查不下載）、`--force`（強制重新下載覆蓋）與 `--target-version <TAG>`（指定版本）等參數；看板啟動後亦會依設定的間隔自動檢查更新，更新流程以 `.backup` 備份交易搭配 `.update.lock` 更新鎖執行，並在檔案替換前完成下載與 SHA256 校驗（比對 Release 的 `SHA256SUMS`）。
- 新增 `config.yaml` 設定檔與環境變數支援：可於資料目錄（預設 `~/.token-usage-insights/config.yaml`，Windows 為 `%LOCALAPPDATA%\TokenUsageInsights\config.yaml`）設定 `auto_update` 與 `update_check_interval`（天），並新增 `TOKEN_USAGE_INSIGHTS_AUTO_UPDATE`（預設 `true`）、`TOKEN_USAGE_INSIGHTS_UPDATE_INTERVAL_HOURS`（預設 `24`，有效範圍 1 至 87600）與 `TOKEN_USAGE_INSIGHTS_INSTALL_DIR`（自訂安裝目錄）環境變數；設定優先順序為命令列旗標（如 `--no-auto-update`）> 環境變數 > `config.yaml` > 預設值。
- 新增雙平台重啟移交協定：更新完成後由新版看板（Unix 由 systemd／launchd 監管重啟，Windows 由 `run-service.ps1` 或延遲重啟守護進程接手）完成健康確認，健康就緒即標記 `.committed` 並清理備份，啟動失敗則自備份自動回滾至先前版本；服務 runner 於健康驗證通過後才提交更新，並以 `.service_stop_requested` 要求看板優雅停機，Windows 服務管理器可依退出碼 75 接手重啟新版程序。
- 更新流程支援終止訊號取消（下載與校驗期間收到 SIGTERM／CTRL+C 即中止且不變更任何檔案），並於停機時等待背景日誌同步（含 SQLite 寫入）完成後才結束程序。
- 五種語言 README（正體中文、英文、日文、韓文、簡體中文）同步補齊自動更新子命令、`config.yaml` 設定檔、環境變數與 `--no-auto-update` 旗標說明。

### 修正

- 修復 Codex 工作階段耗時永遠顯示為「-」的問題（[#43](https://github.com/doggy8088/TokenUsageInsights/issues/43)、[#48](https://github.com/doggy8088/TokenUsageInsights/pull/48)）。解析 Codex transcript 中的 `event_msg/task_complete` 事件並累加已完成 task 的 `payload.duration_ms`，寫入資料庫的 `duration_ms` 欄位；更新 parser migration marker 至 `migration:codex_session_identity_v7`，觸發既有 Codex transcript 重新同步以補齊耗時資訊。
- 補充 DeepSeek V4.1-Flash（`deepseek-v4.1-flash`）定價規則，依 DeepSeek API 官方尖峰費率設定輸入 0.30、快取輸入 0.006、輸出 1.20 美元／每百萬 Token，修復該模型工作階段無法估算成本的問題。
- 修正更新流程多項韌性問題：非同步移交與延遲重啟的備份提交時機、已提交備份不再被誤回滾、服務重啟與停機的訊號協商、Windows 服務重裝時的設定與捷徑繼承，以及資料庫初始化異常時終止啟動並回滾。
- 修正 Windows 目標（`x86_64-pc-windows-msvc`）編譯失敗：回退重啟路徑改以 `Some(spec)` 傳遞已停止行程規格，回滾清單於非 Unix 平台改用不可變綁定，並補強 Windows 端命令列測試，使 Windows 建置與測試恢復零警告。
- 修正 Windows PowerShell 5.1 無法解析 PowerShell 腳本的問題：為 `scripts/` 下五個 `.ps1` 腳本（`build.ps1`、`get.ps1`、`install.ps1`、`run-service.ps1`、`test-windows.ps1`）加上 UTF-8 BOM。5.1 在沒有 BOM 時會以系統 ANSI 字碼頁解讀 UTF-8 內容，導致繁體中文訊息被誤判為引號而產生 ParserError（`test-windows.ps1` 12 個、`run-service.ps1` 6 個解析錯誤），`run-service.ps1` 更是由 Windows 工作排程器以 `powershell.exe` 啟動的實際執行路徑；同時修復 5.1 環境下中文訊息顯示為亂碼的問題。

### 安全性

- 更新下載於正式建置強制使用 HTTPS（僅測試環境允許 loopback HTTP），解壓與檔案替換前會拒絕符號連結、驗證備份清單完整性並阻擋解壓路徑穿越，避免惡意壓縮檔覆寫安裝目錄以外的檔案。
- 更新鎖改用作業系統檔案顧問鎖並搭配有界重試與 TOCTOU 防護，更新與回滾會獨占更新鎖；備份提交前須先通過健康驗證，回滾失敗將停止重啟並回報錯誤，避免留下無法啟動的安裝。
- Windows 服務更新改以 `safe_write_file` 寫入 PID 標記、以 Win32 原生 API 驗證行程歸屬，並限制只有標記持有者能移除標記；`update` 子命令在開發／原始碼目錄執行時會以退出碼 2 拒絕原地更新。

### 資料影響

- 資料庫新增 `system_metadata` 資料表（`key`／`value`／`updated_at`），用於保存最後一次更新檢查時間等系統狀態，升級後首次啟動即自動建立，不影響既有資料表。
- Codex 解析器遷移版本提升至 `migration:codex_session_identity_v7`，既有資料庫升級後會清除舊版同步游標並重新解析 Codex transcript，以補齊工作階段耗時。

### 相容性

- 自動更新預設啟用；若需維持舊行為，可設定 `TOKEN_USAGE_INSIGHTS_AUTO_UPDATE=0`、於 `config.yaml` 設定 `auto_update: false`，或啟動時加上 `--no-auto-update`。
- 原地更新僅支援已安裝環境（含 npx 安裝與 `install.sh`／`install.ps1` 安裝）；在開發或原始碼目錄執行 `update` 會受安全防護拒絕，僅 `update --check` 可正常查詢版本。
- 其餘 CLI 子命令、看板 HTTP API、資料來源目錄與既有環境變數皆維持相容，未安裝的使用者可續用 `cargo run` 或 npx 啟動。

## [0.9.5] - 2026-09-11

### 修正

- 修正 Windows 環境下 Grok 測試因混合路徑分隔符號（`/` 與 `\`）導致 SQLite 記錄比對失敗的問題，將測試中的工作階段目錄拼接全面改為跨平台的 `.join("sessions").join("work").join(...)`。

### 相容性

- 本次僅修正測試案例中的路徑拼接方式，不涉及資料庫結構、環境變數或執行檔行為變更。

## [0.9.4] - 2026-09-11

### 新增與改善

- 支援 macOS `launchd` 背景常駐服務安裝：`scripts/install.sh` 新增 `--service`、`--uninstall`、`--status` 參數與全域模式支援，自動建立並載入 `com.user.token-usage-insights.plist`，支援開機自動載入、異常自動重啟與標準／錯誤日誌輸出至 `~/.token-usage-insights/logs/service.log`（[#42](https://github.com/doggy8088/TokenUsageInsights/pull/42)）。
- 支援 Windows 常駐服務安裝與背景排程執行：`scripts/install.ps1` 新增 `-InstallService` 參數與非破壞性重裝邏輯，透過 Windows 工作排程器建立開機自動啟動的背景 runner（`scripts/run-service.ps1`）；支援日誌自動輪替（預設 10MB、最多保留 5 份歷史檔）、終端機動態大小監控、跨目錄重裝與隔離舊版排程任務，並提供服務狀態查詢與解除安裝支援（[#50](https://github.com/doggy8088/TokenUsageInsights/issues/50)、[#51](https://github.com/doggy8088/TokenUsageInsights/pull/51)）。
- 五種語言 README（正體中文、英文、日文、韓文、簡體中文）同步補齊 macOS launchd 服務與 Windows 工作排程服務的安裝、狀態查詢、日誌檢視與解除安裝說明。

### 修正

- 補充 xAI Grok 4.6 模型定價與模型辨識：`pricing.csv` 新增 Grok 4.6 一般版與 Low、Medium、High 推理層級的短／長上下文定價（共 12 筆規則）；`src/grok.rs` 辨識 `grok-4.6` 與 `grok-4.6-latest` 並依 reasoning effort 顯示推理層級名稱（[#47](https://github.com/doggy8088/TokenUsageInsights/pull/47)）。
- 將 Grok 解析器遷移版本升級至 `migration:grok_parser_v7`，確保現有資料庫升級時能清理舊版 v6 標記並重設同步狀態，使既有 raw `grok-4.6` 工作階段能正確重解析為標準化顯示名稱與推理層級。
- 補充 Muse Code 模型 `muse-spark-1.3` 與 `muse-spark-1.3-contributor` 的標準費率規則，修復 Muse 使用量記錄出現 `muse-spark-1.3-contributor` 時因缺少價格條目導致的「找不到可用的模型價格規則」錯誤。費率採 Meta 官方 model-catalog 牌價（標準版 `muse-spark-1.3` 輸入 1.25、快取 0.15、輸出 4.25 美元／每百萬 tokens；貢獻者優惠版 `muse-spark-1.3-contributor` 輸入 0.10、快取 0.002、輸出 0.20 美元）。
- 修復 GitHub Copilot Chat（VS Code）Session 的「快取讀取 Token」永遠顯示 0 的問題（[#41](https://github.com/doggy8088/TokenUsageInsights/issues/41)）。VS Code 的 `chatSessions` 檔案本身不記錄快取讀取數；看板現在會一併讀取 Copilot Chat 擴充功能寫入的 `GitHub.copilot-chat/debug-logs/<sessionId>/main.jsonl`，依 `user_message` 回合加總 `inputTokens`、`outputTokens` 與 `cachedTokens`，並以提示文字與時間戳配對到對應的聊天請求。
- VS Code Copilot Chat 的同步狀態現在會納入除錯記錄檔的大小與修改時間，確保擴充功能在聊天檔案寫入後數秒才刷寫的除錯記錄能在下一次同步被補上。

### 變更

- 有除錯記錄的 VS Code Copilot Chat 回合，輸入 Token 改為該回合所有模型呼叫的非快取輸入總和（原本只採用最後一次呼叫的 `promptTokens`），輸出 Token 為各呼叫輸出的總和，成本估算因此能依快取讀取費率計價；沒有除錯記錄的回合維持原有行為。

### 相容性

- Grok 解析器遷移至 v7，現有資料庫升級後首次啟動會自動重設 Grok 同步狀態並重新解析，不影響其他 Agent 資料。無環境變數變更。既有 VS Code Copilot Chat Session 會在下一次同步時依除錯記錄重新計算 Token。macOS 與 Windows 服務安裝為選用功能，不影響直接執行二進位檔或 npx 啟動。

## [0.9.3] - 2026-09-10

### 修正

- 修復在 PowerShell 7 (pwsh) 中執行 `npx token-usage-insights` 時，Windows 解壓步驟因 `Expand-Archive` 無法載入 `Microsoft.PowerShell.Archive`（`CouldNotAutoloadMatchingModule`）而安裝失敗的問題。npm 包裝改為優先使用 Windows 內建的 `tar.exe` 解壓 zip，備援改用 .NET `System.IO.Compression.ZipFile` API，並在呼叫 `powershell.exe` 時移除從 pwsh 繼承的 `PSModulePath`，不再依賴 `Microsoft.PowerShell.Archive` 模組。

### 相容性

- 本次僅變更 npm 包裝的 Windows 解壓流程，不涉及資料庫結構、環境變數或 Release 資產格式變更。

## [0.9.2] - 2026-09-10

### 修正

- 補上 `gpt-reserve` 定價規則，依 `gpt-5.6-luna` 費率計算使用成本，修復對應 Session 無法估算成本的問題。
- 補上 `MAI-Code-1.1-Flash` 定價規則，並涵蓋小寫、大小寫與 Picker 變體名稱，修復相關使用量成本計算失敗的問題。

### 相容性

- 本次僅新增定價規則與回歸測試，無資料庫結構、環境變數或安裝流程變更。

## [0.9.1] - 2026-09-09

### 變更

- 將 npm 套件作者名稱更新為 `Will 保哥`，使套件中繼資料與目前維護者身分一致。

### 修正

- 補齊五種語系 README 的 Muse Code、Cursor 與 GitHub Copilot App 支援資訊，加入資料來源、零設定使用方式、Cursor 與 Muse Code 說明、Windows 路徑、深層連結、CLI Agent 值、`MUSE_DIR` 與疑難排查命令；並將介面 Agent 數量、語系數量及 v0.9.0 單一執行檔狀態修正為目前實際行為。
- 更新公開首頁的支援來源區塊，加入 Pi Coding Agent、OMP 與 Muse Code，將五種語系的來源數量同步修正為十種，並改用可存取的語意清單與桌面雙列、行動版橫向捲動配置。

## [0.9.0] - 2026-09-09

### 新增與改善

- 新增官方 npm 套件 `token-usage-insights` 的跨平台 npx 包裝：首次執行時依 Windows x64、Linux x64、Intel Mac 或 Apple Silicon Mac 下載同版本 GitHub Release，強制使用 `SHA256SUMS` 驗證完整壓縮包，再啟動原生 `token-usage-insights`；不依賴 npm 12 預設封鎖的安裝生命週期腳本。
- Release workflow 新增 npm Trusted Publishing job，使用 GitHub Actions OIDC、Node.js 24 與最新版 npm 發布，不保存長效 npm Token；首次上架前以 Repository variable 保持停用，並加入 npm 套件 CI、版本／tag／Release 資產檢查及發布後 npx 驗證。
- README 五種語言與 public 網頁新增 `npx --yes token-usage-insights` 啟動方式；public 安裝區加入 npx 分頁、Node.js 版本需求及鍵盤可操作的既有分頁互動。
- 新增正體中文 npm 首次上架與 Trusted Publishing 維護文件，列出 npm、GitHub Environment、Repository variable 的完整人工設定值、首次手動發布流程及常見錯誤排查。
- 新增 CLI `export-all [--out <path>]`，一次匯出資料庫中所有 Agent、所有日期的使用量記錄，保留既有匯出欄位與去重識別碼，支援檔案與 stdout 輸出。
- CLI `import --file` 自動依檔案辨識 Agent，一次匯入完整匯出檔的所有 Agent 與日期；`--agent` 改為選填，可用於篩選或補足舊檔的 Agent 資訊。匯入結果改為逐 Agent 的 JSON 陣列，維持既有檔案格式與重複匯入去重行為。

### 變更

- 將看板與 CLI 整合為單一 `token-usage-insights` 執行檔，無參數時啟動看板，並提供 `export`、`export-all`、`import` 子命令，以及主命令與子命令的 `--help`、`-h`。

### 資料影響

- `export` 與 `export-all` 的記錄欄位及既有 JSON 格式維持不變；完整匯出檔會依 Agent 與日期分組，`import` 仍沿用既有資料表與去重識別碼，不需資料庫遷移。

### 相容性

- 移除獨立的 `token-usage-insights-cli` 建置目標；既有指令與自動化腳本需改用 `token-usage-insights`。未使用獨立 CLI 執行檔的看板使用方式不受影響。
- `import` 的成功結果改為逐 Agent 的 JSON 陣列；依賴舊版單一結果物件的自動化需同步調整。
- npx 執行需要 Node.js 18.18 以上版本；原有 GitHub Release 壓縮包與一行安裝腳本仍可使用，且沒有新增應用程式執行階段環境變數。

## [0.8.3] - 2026-09-06

### 修正

- 修復切換 Coding Agent 類型時任意切換與自動回退月份／年份的問題：
  - 當使用者在特定月份（例如 2026-09）或年份下切換 Coding Agent（例如從 Antigravity 切換至 Pi coding agent），若目標 Agent 該月無數據，原本會自動降級回退至最新有紀錄的月份（如 2026-08），造成使用者操作體驗混亂與困惑。
  - 在 `fetchMonths` 與 `fetchYears` 中引入期間保留機制（`keepMonth` / `keepYear`），當所選月份或年份未在目標 Agent 的紀錄清單中時，自動按降冪排列將該期間補入下拉選單並維持選取，不再任意跳轉其他月份。
  - 當後端回應 404（該期間無紀錄）時，實作 `showNoDataForMonth` 與 `showNoDataForYear` 函式，顯示清晰友善的「此 Agent 於當月／當年無資料」提示卡片（如「Pi Coding Agent 在 2026-09 無資料」），並保留前置設定與重新整理按鈕，不再以錯誤彈窗（Toast）干擾或擅自回退歷史期間。
  - 在 `static/i18n.js` 中補充 `no_data_for_month`、`no_data_for_month_desc`、`no_data_for_year`、`no_data_for_year_desc` 多語系翻譯支援（含正體中文、簡體中文、英文、日文、韓文）。
  - 修復切換至無資料期間或後端回傳 404 時日期／月份標題載入旋轉指示器（Loading Indicator）未停止轉動之問題，並將指示器由日期左側移至右側以消除文字位移晃動：
    - 將 `setTitleMarkup` 中的旋轉圖示置於 `<span class="title-text">` 後方（右側），確保日期文字保持向左對齊且在載入前後維持零像素位移（0px shift），徹底杜絕畫面跳動。
    - 於 `.app-main` 樣式引入 `scrollbar-gutter: stable;`，避免內容增減造成縱向捲軸出現／消失時整個主看板頂部標題產生橫向晃動。
    - 新增 `clearTitleSpinner` 函式，於日報、月報、年報載入之 `finally` 區塊、無資料提示畫面及空狀態切換時確實移除 `.title-sync-icon`，並更新靜態資源快取版本號（`styles.css?v=30`、`app.js?v=61`）。
  - 修復切換語系時當前顯示之期間無資料卡片會被誤判為初始空狀態而重置為安裝設定教學卡片的問題，切換語系後立即以新語言正確刷新無資料提示。
- 修復切換至無數據助理時右側看板殘留前一助理數據的問題：
  - 當切換至未安裝或無任何使用日誌之助理（如 Grok Build）時，原本因保留當前日期與月度／年度清單為空直接返回，導致右側視圖未被隱藏，誤顯示前一個助理（如 Pi coding agent）的統計數據與圖表。
  - 在 `fetchDates` 中，當可選日期清單為空時，一律清空快取數據、重設日期選取欄位並強制切換至空狀態。
  - 在 `fetchMonths` 與 `fetchYears` 中，當清單為空且位於對應分頁時，清空當前數據並顯示空狀態卡片。
  - 在切換助理徽章點擊事件中，當助理變更時立即清空暫存數據、重設側邊欄指標卡片並顯示載入中遮罩，避免異步載入期間閃爍前一助理的殘留數據。
  - 新增 `resetMiniStats()` 工具函式，於空狀態與無資料時重置側邊欄當日彙整指標為預設值 `-`。
  - 在 `switchTab` 中完整同步空狀態容器與各視圖的隱藏狀態，避免切換分頁時空狀態失效。

## [0.8.2] - 2026-09-06

### 新增與改善

- 補充 OpenAI 於 2026-09-03 正式發布的 **GPT-6 Astra** 模型標準費率規則（含短上下文 `GPT-6 Astra (<272k)`、長上下文 `GPT-6 Astra (>272k)` 與預設規則條目），修復 Codex 使用量記錄出現 `gpt-6-astra` 時因缺少價格條目導致的「找不到可用的模型價格規則」錯誤。費率採 OpenAI 官方非邊際階梯牌價（Prompt ≤ 272K：輸入 10.00、快取 1.00、輸出 50.00 美元／每百萬 tokens；Prompt > 272K：輸入 20.00、快取 2.00、輸出 75.00 美元；批次 API 50% 牌價）。
- 補充 `gpt-daybreak-blue-latest` 與 `gpt-daybreak-blue` 模型費率規則，費率完全等同於 `gpt-5.6-sol`（輸入 5.00、快取 0.50、輸出 30.00 美元／每百萬 tokens），修復對應 session 成本計算失敗的問題。
- 新增未定價模型日誌去重抑制機制：在 `src/handlers/mod.rs` 引入執行緒安全之全域紀錄 `WARNED_PRICING_MODELS`，對同一未定價模型（如 `copilot/auto` 或各類地端模型）在執行期間僅於首次發生時輸出警告日誌，徹底解決相同模型在連續 Turn 與每次聚合請求中連續重複輸出「計算成本失敗」刷屏的問題。
- 新增單元測試驗證 `GPT-6 Astra` 長短上下文階梯切換、`gpt-daybreak-blue` 費率對照，以及未定價模型單次日誌抑制機制，並加入實際 turn 用量的回歸斷言。
- 新增 GPT-6 Astra（`docs/research/gpt-6-astra-pricing.md`）與 GPT-Daybreak-Blue（`docs/research/gpt-daybreak-blue-pricing.md`）定價研究文件。

### 相容性

- 本次僅補充模型價格規則、日誌輸出抑制、單元測試與研究文件，無資料庫結構、環境變數或安裝流程變更。

## [0.8.1] - 2026-09-06

### 新增與改善

- 補充 Google 於 2026-09-02 正式發布的 **Gemini 3.8 Flash** 模型標準費率規則（含 Base、Medium、High、Low 四種思考層級變體），修復 Antigravity 使用量記錄出現 `Gemini 3.8 Flash (High)` 時因缺少價格條目導致的「找不到可用的模型價格規則」錯誤。費率採 Google 官方標準牌價（輸入 1.50、快取輸入 0.15、輸出 7.50 美元／每百萬 tokens；批次 API 0.75/0.075/3.75 美元）。
- 新增單元測試驗證 `Gemini 3.8 Flash` 各思考層級與 API 識別碼 `gemini-3.8-flash` 皆能正確套用費率，並加入實際 turn Token 用量的回歸斷言。
- 新增 Gemini 3.8 Flash 官方定價研究文件（`docs/research/gemini-3-8-flash-pricing.md`），記錄官方公布費率與思考層級費率推導說明。

### 相容性

- 本次僅補充模型價格規則、單元測試與研究文件，無資料庫結構、環境變數或安裝流程變更。

## [0.8.0] - 2026-09-02

### 新增與改善

- 新增支援 **Muse Code**（由 Meta 提供的 Muse Spark 模型驅動的 Coding Agent），完整涵蓋 Token 使用量分析與 Session 還原。新增 `src/muse.rs` 解析器，讀取 `~/.local/share/muse/sessions/YYYY/MM/DD/<session_id>/session.jsonl` 的 `model_completed` 事件並還原 `input / cached / output / reasoning` Token；以 `runtime.user_intent.accepted` 首句提示產生會話名稱，並支援日期分片掃描與 `MUSE_DIR` 環境變數自訂。
- 資料庫同步新增 `get_muse_dir()` 與 `sync_muse_usage_logs()`，沿用 `pi / omp / grok` 共用的 `sync_pi_family_usage_logs` 增量機制（`sync_state` + `transcript_path` 去重），確保重跑不重複寫入。
- 前端新增 Muse Code 徽章（`static/index.html`）、`assistantMeta.muse`（`Muse Code` 品牌色 `#3b82f6` 整段高亮）與 `assistantAliasMap` 別名（`muse-code` / `muse_code` / `musecode` 等），並在 `static/i18n.js` 為 zh-TW / zh-CN / en / ja / ko 五語系補齊 `muse_header_description` 與 `assistant_muse`，使副標題正確顯示為「本地監控與分析您的 Muse Code 的 Token 消耗與會話詳細數據」並以品牌色標示。
- `pricing.csv` 依官方 `model-catalog` 新增 `muse-spark-1.2`（輸入 1.25 / 快取 0.15 / 輸出 4.25）與 `muse-spark-1.2-contributor`（0.10 / 0.002 / 0.20），單位 1M Tokens，對應 Meta 公開成本。
- CLI 工具 `src/bin/token-usage-insights-cli.rs` 同步支援 `--agent muse` 的匯入／匯出、別名正規化與說明文件；同步更新 `static/app.js` 的 Agent 切換與搜尋邏輯。

### 修正

- 修正 Muse 在 macOS 上因 `dirs::data_local_dir()` 指向 `~/Library/Application Support` 而漏掃 `~/.local/share/muse/sessions` 的問題；`get_muse_dir()` 改為優先檢查 `~/.local/share/muse/sessions` 是否存在，避免資料為 0。
- 修正 Muse `recorded_at` 時間戳單位錯誤（誤以 nanoseconds 解析導致 date 落在 1970-01-21），改以 microseconds 優先並加入 2020-2100 合理性檢查，同步修正 `src/timeline.rs` 的同類轉換，使 `2026-09-01` 等日期的統計與時間軸正常顯示。
- 修正先前 `pricing.csv` 中 Muse 模型的佔位價格，改為與官方成本一致。

### 資料影響

- `usage_entries` 新增 `assistant_type='muse'` 與 `source_kind='muse-code'` 的資料；既有 8 個 Agent 的資料與索引（`assistant_type, source_kind, session_id, turn_no, usage_identity`）保持不變，無需遷移。
- 既有 `muse` 的錯誤日期資料（1970）會在下次增量同步時由 `sync_state` 重新寫入正確日期，無需手動清理（已於驗證期間清理）。

### 相容性

- 新增選用環境變數 `MUSE_DIR`，未設定時自動偵測 `~/.local/share/muse`；既有 `ANTIGRAVITY_DIR`、`COPILOT_DIR` 等維持相容。
- `GET /api/:assistant/*` 對 `muse` 完全相容，既有前端路由與匯入匯出流程不受影響。

### 其他

- 完成 `cargo fmt` / `cargo clippy --all-targets --all-features` / `cargo test`（143 項）零警告驗證，並以本機真實 `~/.local/share/muse` 資料（220 筆 turn，`GET /api/muse/usage/2026-09-01`）驗證統計與費用估算正確。

## [0.7.5] - 2026-08-30

### 新增與改善

- 新增支援兩個 Agent 類型：**Pi Coding Agent**（<https://pi.dev/>）與 **OMP**（<https://omp.sh/>，Pi 的開源分支）。兩者共用相同的樹狀結構 JSONL session 格式（`<dir>/agent/sessions/**/*.jsonl`），新增 `src/pi.rs` 共用解析器與 `src/omp.rs` 薄封裝，並整合進資料庫同步（`sync_pi_usage_logs` / `sync_omp_usage_logs`）、API handlers、Session 時間軸重建與 CLI 工具；兩者的成本一律直接讀取 session 每個 turn 自行回報的 `usage.cost`，不需要額外的 `pricing.csv` 估算。
- 前端新增 Pi／OMP 的 Agent 徽章、原創 Logo（`pi-logo.svg`／`omp-logo.svg`，避免使用官方商標圖檔）、設定精靈內容，並補齊 zh-TW／zh-CN／en／ja／ko 五語系文案。
- 「AGENT 類型」側欄圖示改為 4 欄 × 2 列的格線排列（`repeat(4, minmax(0, 1fr))`），因應圖示數量增加到 8 個仍維持整齊排版。
- 各 Agent 專屬副標題（首頁描述文字）現在會將該 Agent 的產品名稱以品牌色標示（新增 `agent-name-highlight` 樣式與 `highlightAgentName()`），並修正 Pi／OMP 繁簡中文副標題缺漏「的」字的文法問題。
- 5 份 README（README.md／README.zh-CN.md／README.en.md／README.ja.md／README.ko.md）同步補上 Pi Coding Agent 與 OMP 的說明段落（總覽、setup 需求表、Windows 原生路徑表、專屬設定章節、環境變數表）。
- 靜態檔案伺服器（`/static` 與 fallback 路由）一律附加 `Cache-Control: no-cache` 標頭，強制瀏覽器每次都向伺服器重新驗證（仍透過既有的 ETag／Last-Modified 條件式請求機制回傳 304，不增加頻寬成本），避免部署更新後使用者因瀏覽器快取仍看到舊版 JS／CSS。

### 修正

- 修復 OMP session 檔案因在 `{"type":"session",...}` 標頭前多一行 `{"type":"title",...}`，導致 `read_session_header()` 只讀取檔案第一行而抓不到 `cwd`／`session_id`，畫面顯示為「Unknown CWD」的問題；改為掃描前 10 行尋找 `type == "session"` 的項目。
- 修復 OMP 的 `model_change` 事件使用 `"model"` 欄位（Pi 使用 `"modelId"`）而未被 Session 時間軸解析辨識，導致「Model changed to X」系統訊息遺漏的問題。
- 修復 Pi／OMP usage 資料中的 `usage.reasoning`（推理 Token 數）未被解析、恆為 0 的問題。

以上變更均已通過 `cargo build --release --all-targets`（零警告）、`cargo test`（346 項全數通過）、`cargo clippy --all-targets --all-features`（零警告），並以本機真實 `~/.pi`、`~/.omp` 資料驗證同步結果正確。

## [0.7.4] - 2026-08-28

### 新增與改善

- 切換日期、月份或年份時顯示「資料載入中…」提示層，內容區淡化並停用互動，資料抵達後立即替換；同一期間重整（即時監控、重新整理按鈕）不遮蔽內容，僅在標題顯示旋轉同步圖示提示。
- 日／月／年報載入加入請求序號保護：快速切換期間時僅讓最新一次請求的結果生效，舊回應不再覆蓋新畫面，也不再閃現過期的錯誤通知；同一期間已在載入時不重複發送請求。
- 新增 `loading_data` i18n 鍵（zh-TW／zh-CN／en／ja／ko 五語），並更新靜態資源快取版本號。

### 修正

- 修復在月／年報分頁時誤呼叫日報 API 的問題：網址上的 `month`／`year` 查詢參數先前會被誤當日期請求，404 後閃現「無資料」畫面蓋掉月／年報；現在改為重載當前期間或重建清單。
- 修復月／年報表「最常活動的專案目錄」與「使用的模型佔比」雙欄卡片在常見視窗寬度下，右側卡片被表格 `min-width` 撐出可視範圍且無法捲動找回的問題，改為上下堆疊。

### 效能

- 新增 `PreparedPricingRules`：價格規則標籤（長文閾值、Claude 判定）於載入時一次性解析，日／月／年報聚合計價不再對每筆 usage 反覆執行字串剖析，顯著降低大量 usage 聚合的 CPU 耗時。

### 其他

- `make run` 改為先建置 Release 並直接執行二進位、`make dev` 改為 Debug 版本快速迭代、`make run-release` 等同 `run`，並同步更新說明文字。

## [0.7.3] - 2026-08-27

### 修正

- 補充 GLM-5.3-Flash 模型的標準費率規則，修復對應 session 成本計算擲回「找不到可用的模型價格規則」的問題。定價採 Z.ai 官方標準牌價（輸入 0.15、快取輸入 0.03、輸出 0.50 美元／每百萬 tokens），並新增單元測試驗證 `glm-5.3-flash`、`glm-5.3-flash:cloud`（Ollama 雲端路由）與 `GLM-5.3-Flash`（大小寫變體）三種名稱格式皆能正確套用定價。

## [0.7.2] - 2026-08-27

### 修正

- 補充 Gemini 3.7 Flash 模型（含 Base、Medium、High、Low 四種思考層級變體）的標準費率規則，修復對應 session 成本計算擲回「找不到可用的模型價格規則」的問題。新增單元測試驗證思考層級定價，並附上 API 定價研究文件。

## [0.7.1] - 2026-08-25

### 修正

- 修正只安裝 GitHub Copilot CLI（未安裝 Copilot Desktop App）時，主控台每 5 秒重複輸出「找不到 data.db」警告造成洗版的問題。缺少 `data.db` 屬 CLI-only 用戶的正常狀態，現在改為整個執行期間僅提示一次，並註明屬正常狀態。
- 修正 CLI-only 用戶的 Copilot CLI agent reconciliation 被整個跳過的問題。先前 `data.db` 不存在時會直接放棄校正，導致 subagent 用量永遠停留在 hook 合併列；現在改以空的 App session registry 照常執行拆分校正。App session 的歸類仍以 CLI transcript 存在與否把關，不會被誤判。
- 補充 Cursor Composer 2.5 兩種速度層級（`composer-2.5`、`composer-2.5-fast`）的模型價格規則，修復對應 session 成本計算擲回「找不到可用的模型價格規則」的問題。先前計算失敗的 turn 不會自動補算，需重新匯入或重算該 session 才會顯示成本。

## [0.7.0] - 2026-08-11

### 新增與改善

- 看板支援以網址查詢參數直接開啟指定狀態的畫面：`agent` 指定 Coding Agent、`tab` 指定日 / 月 / 年視圖、`date` 指定日期、月份或年份，並新增 `dir`（每日視圖工作目錄篩選，支援完整路徑、`~` 家目錄寫法與唯一路徑尾碼比對）與 `chart`（每日圖表類型 `kline` / `trend`）參數。切換 Agent、視圖、日期、工作目錄或圖表類型時網址會自動同步，方便加入書籤與分享連結。五種語系的 README 皆已補上用法說明。

### 修正

- 修正每日視圖工作目錄篩選的尾碼比對，改以路徑分隔邊界為準並統一不分大小寫，避免誤配較長的目錄名稱。
- 通知訊息改用 `textContent` 寫入，消除 XSS 注入風險（CodeQL `js/xss-through-exception`）。
- 補充 kimi-k3 模型價格規則，修復成本計算失敗的問題。

## [0.6.4] - 2026-08-08

### 修正

- 修正 GitHub Copilot CLI 與 App 工作目錄 (CWD) 無法顯示的問題。CLI Agent 覆蓋原本含 CWD 的 hook rows 時硬編碼 `cwd = NULL`，App 路徑也從未設定 CWD。現在改從 `session-store.db.sessions` 表取得 CWD，並新增一次性回填遷移補齊既有資料。

### 資料影響

- 新增 `migration:copilot_cwd_backfill_v1` 一次性遷移：掃描 `usage_entries` 中 `assistant_type = 'copilot'` 且 `cwd IS NULL` 的記錄，從 `session-store.db.sessions` 補填工作目錄，不影響其他助理資料。

## [0.6.3] - 2026-08-07

### 新增與改善

- 新增 Claude Opus 5 模型定價規則。
- 完成五語系文件（繁中、簡中、英文、日文、韓文）與網站介面本地化。
- 整理一頁式介紹頁總結並完成 GitHub Pages 發佈設定。
- 調整首頁 footer 版面與課程連結呈現。

### 修正

- 修正每日 Token 摘要重複計算的問題，避免同一 Session 跨多筆記錄時總量被加倍。
- 容錯處理 VS Code Copilot 聊天記錄中的未成對 UTF-16 代理字元（lone surrogate），避免解析時發生 panic。

## [0.6.2] - 2026-08-01

### 新增與改善

- 支援 GitHub Copilot App（Tauri 桌面應用）的 Token 使用量同步，自動讀取 `~/.copilot/data.db` 與 `~/.copilot/session-store.db`，依 Session、Turn、Agent 與模型保存 `assistant_usage_events`，並以 `source_kind = "copilot-app"` 與 CLI / VS Code 區分；Session 清單以 `App` 標示來源。新增 `COPILOT_APP_DIR` 環境變數自訂 App 資料目錄。
- 新增 Grok Build 助理支援，掃描 `~/.grok/sessions` 的 `updates.jsonl`，提供每日、月度、年度統計、Session 清單與時間軸還原。
- 支援 Grok Build 的 provider usage、model alias、reasoning effort、快取讀取與 context-only snapshot，並在 Session 清單標示 `Usage` 或 `Context` 來源。
- 模型用量明細新增 Session 下鑽，可從每日、月度與年度模型統計直接查看對應 Session。
- 看板匯出會依目前報表範圍輸出完整日、月或年資料；CLI 同步支援 `YYYY`、`YYYY-MM` 與 `YYYY-MM-DD`。
- 匯入改為逐筆依 `timestamp` 決定日期，可一次匯入跨日、跨月或跨年的完整檔案。
- 新增 `HOST` 環境變數控制看板綁定位址，啟動訊息會顯示實際可連線網址。

### 變更

- Grok Build Session 若包含 provider 回報成本，統計頁面會優先使用該成本；只有 context snapshot 時才依 xAI API pricing 估算。
- Cursor 會從本機 `state.vscdb` 的 `agentKv` 記錄歸因實際模型與 Mode；無法唯一比對時保留為未知模型，避免錯誤歸因。
- Session 清單改依實際時間排序，統一各來源時間戳解析。
- 費用統計改依每筆資料的實際模型計算，不再以整個 Session 的單一模型套用價格。

### 資料影響

- SQLite `usage_entries` 新增 `reported_cost_usd` 欄位，並以一次性 migration 重新解析既有 Grok Build Session；不會刪除其他助理的資料。
- Copilot App 會依來源目錄、Session、Turn、Agent 與模型隔離記錄，並清理舊版可能合併的資料；既有匯入批次與其他助理資料不受影響。

### 相容性

- 新增 `GROK_DIR`、`COPILOT_APP_DIR`、`CURSOR_STATE_DB` 與 `HOST` 環境變數；既有助理識別碼、API 與資料目錄維持相容。
- 匯入檔案的頂層 `date` 與 CLI `--date` 僅保留作為批次標籤；資料實際日期一律由每筆 `timestamp` 決定。

### 修正

- 防止匯入檔案被寫入不同 Agent，保留來源驗證、重複資料去重、批次追蹤與撤銷能力。
- 修正 Claude 快取寫入費用、每日舊格式用量彙整，以及多模型 Session 的成本計算。
- 新增 Claude Opus 5 與 Gemini 3.6 Flash 費率，並移除已下架的 Grok 模型定價。
- 修正非 Codex 長上下文模型的計價門檻，改由 `pricing.csv` 動態解析各模型的實際門檻，並將 Gemini 3.1 Pro 與 Claude Opus 4.6 的門檻修正為 200K。
- 修正 Gemini 3.1 Pro 的快取價格，改用 Google Standard Context caching 的 0.20／0.40 美元費率。
- 修正模型名稱 contains fallback，優先套用最具體的模型 base，避免 `GPT-5.4-mini-picker` 誤用 `GPT-5.4` 價格。
- 修正 Copilot App 與 CLI 同一 Agent 使用多個模型時可能合併或覆寫用量，以及 CLI 總量暫時不符時錯誤推進同步游標的問題。
- 修正 Grok Build provider cost、headless 快取輸入、同回合多模型歸因、未知模型與時間軸 EOF 回合的解析行為。
- 保留 `grok-build-0.1` 的獨立歷史定價規則，避免誤套 Grok 4.5 定價。

## [0.6.1] - 2026-07-26

### 修正

- 修正 Windows 上既有 Codex transcript 路徑使用不同大小寫或斜線格式時，重新同步可能無法移除舊路徑記錄，造成同一 Session 留下重複資料的問題。
- transcript 路徑會以正規化鍵進行跨格式比對，刪除資料時則使用資料庫保存的原始路徑精確命中索引。

### 相容性

- Windows、macOS 與 Linux 的既有 Codex Session、API、資料庫結構及 `CODEX_DIR` 設定維持相容，不需要手動遷移。

## [0.6.0] - 2026-07-26

### 新增與改善

- Codex 用量收集擴充至 Codex Desktop，並在每日 Session 清單以 `Desktop` 或 `CLI` 標記來源。
- 同時掃描 `~/.codex/sessions` 與 `~/.codex/archived_sessions`，納入作用中及已封存的 Codex Session。
- 保存 Codex transcript 提供的 cache-write Token，讓快取寫入統計更完整。

### 修正

- 修正 Codex Session 封存後因 transcript 移動至 `archived_sessions` 而無法同步或開啟時間軸的問題。
- 修正 Session 從封存狀態還原後，既有同步狀態可能讓資料庫保留舊 transcript 路徑的問題。
- 修正大量 Codex transcript 會讓啟動同步阻塞 HTTP 服務的問題；看板現在會先開始監聽，再於背景執行增量同步。
- 修正背景同步逐檔掃描全部 Codex 資料列，並重複解析沒有 Token 事件之 transcript 的效能問題。

### 資料影響

- 新增一次性 Codex 來源分類遷移；下次同步會重新掃描既有 Codex transcript，將可辨識的記錄分類為 Desktop 或 CLI。
- 自動建立 `(assistant_type, transcript_path)` 複合索引，加速 transcript 路徑查詢與重建。
- 沒有 Token 事件的 Codex transcript 會以同步狀態標記為已檢查；後續只有檔案大小改變時才重新解析，不會新增虛構的用量資料。

### 相容性

- `codex` 助理識別碼、既有 API 與 `CODEX_DIR` 環境變數維持相容；Codex Session 的 `source_kind` 會由 `legacy` 更新為可辨識的來源值。
- 資料庫索引與同步狀態會自動建立，不需要手動遷移或調整安裝設定。

## [0.5.0] - 2026-07-20

### 新增與改善

- 在「今日會話列表」加入工作目錄下拉選單，自動彙整當日所有 Session 的工作目錄、正規化路徑並去除重複。
- 選取工作目錄後，同步篩選每日摘要、側欄快速統計、Token 與成本指標卡、K 線圖、趨勢圖及 Sessions 清單。
- 將使用者家目錄前綴縮寫為 `~`，並支援 Unix 與 Windows 路徑格式，縮短選單、列表、時間軸與設定資訊中的路徑顯示。
- 調整 Sessions 標題、工作目錄選單與提示詞搜尋欄的響應式排版，避免長路徑或窄螢幕造成控制項擠壓。

### 變更

- 工作目錄篩選不寫入瀏覽器持久化儲存空間；重新整理頁面、切換日期或手動重新載入每日資料時，會恢復顯示整天資料。
- 即時資料更新與圖表模式切換會保留當下工作目錄篩選，避免操作過程中突然重設。

### 相容性

- 每日明細 API 新增 `home_dir`，Session 摘要新增 `total_requests`；既有欄位與端點維持相容。
- 資料庫結構、環境變數與安裝流程沒有變更，不需要資料遷移或設定調整。

## [0.4.1] - 2026-07-16

### 修正

- 修正透過一行安裝腳本安裝後，從 `~/.local/bin/token-usage-insights` symlink 在任意工作目錄啟動時，無法定位套件內 `static/` 資源而結束的問題。
- 資源定位會先解析執行檔的真實路徑，並在解析失敗或原始路徑不同時保留既有搜尋路徑作為備援。

### 相容性

- 既有 API、資料庫結構、環境變數與安裝流程維持相容。

## [0.4.0] - 2026-07-16

### 新增

- 在「今日會話列表」加入 USER 提示詞搜尋，可不區分大小寫搜尋當日所有 Session 的完整 USER 提示詞內容。
- 搜尋介面提供防抖、請求取消、符合筆數、無結果、部分檔案無法搜尋與失敗狀態，並在資料自動刷新時保留搜尋條件。
- 在 Session 列表最右側加入可排序的工作路徑欄位；過長路徑以省略號呈現，並保留完整路徑提示。
- 新增每日 Session 搜尋 API，支援 Antigravity、Copilot CLI、VS Code Copilot Chat、Codex、Claude Code 與 Cursor。

### 變更

- Session 名稱改為採用開頭連續 USER 提示詞中的最後一筆；若開頭只有一筆則維持第一筆，若開頭不是 USER 訊息則退回後續第一筆 USER 提示詞。
- 將一致的 Session 名稱選取規則套用至所有支援的本機助理來源。
- 更新前端靜態資源版本，確保瀏覽器載入新增的搜尋翻譯與工作路徑欄位。

### 資料影響

- 新增一次性同步遷移，重設受影響來源的同步狀態並依新規則重建 Session 名稱；既有用量資料不會直接刪除。

### 相容性

- 搜尋 API 為新增端點，既有 API、環境變數與安裝流程維持相容。
- 未新增破壞性資料庫結構變更。

## [0.3.2] - 2026-07-16

### 修正

- 側邊欄切換快捷鍵只在單獨按下 `Command+B` 或 `Ctrl+B` 時觸發。
- 同時按下 `Ctrl`、`Option` 或 `Shift` 等額外修飾鍵時，不再攔截作業系統或瀏覽器的既有快捷鍵。
- 保留輸入框、文字區域、選取欄位與 `contenteditable` 元素的按鍵排除行為。

## [0.3.1] - 2026-07-16

### 修正

- 不再同步沒有任何請求、模型或 Token 資料的空白 VS Code Copilot Chat 工作階段，避免灌高工作階段數並產生無效的模型計價警告。
- 新增一次性資料清理，精確移除既有的空白 VS Code Copilot Chat 佔位紀錄，同時保留具有實際用量的異常紀錄。
- 零 Token 工作階段直接以零成本處理；存在 Token 卻缺少模型時，改為回報明確的中繼資料錯誤。
- 修正 Copilot CLI 的 `inputTokens` 已包含 `cacheReadTokens`，卻再次計入輸入 Token 與費用的問題。
- 在 Copilot CLI 日誌同步、資料匯入、既有統一資料庫及舊版獨立資料庫遷移等路徑統一套用可重複執行的 Token 正規化。
- 統一每日、每月、年度與多助理統計的非快取輸入 Token 定義，移除前端重複扣除快取或額外加入推理 Token 的推算。

### 測試

- 新增空白 Copilot 工作階段、既有佔位資料清理、缺少模型計價、快取輸入正規化、匯入與資料庫遷移的回歸測試。

## [0.3.0] - 2026-07-15

### 新增

- 在每日用量加入可與 Session 趨勢圖切換的實驗性 Token K 線圖。
- 提供 5 分鐘、15 分鐘、30 分鐘、1 小時、2 小時與 4 小時六種時間刻度。
- 依事件時間彙整輸入、輸出及快取讀寫 Token，並在每個有效區間顯示估算費用。
- 加入 MA5 累積用量移動平均線、每小時 Token 斜率，以及加速、降溫或平穩的動能判定。
- 為高密度刻度加入最多 24 根 K 棒的可視視窗、拖曳、觸控板、滾輪、範圍滑桿、方向按鈕與鍵盤操作。

### 變更

- 每日資料邊界維持 UTC 00:00–24:00，圖表刻度、浮動資訊、Session 列表與對話時間則以瀏覽器本地時區顯示。
- 即時刷新會保留使用者正在檢視的歷史視窗；位於最新端時才會自動跟隨新資料。
- 依可視區間動態調整 Y 軸範圍、MA5 與動能標記，並隱藏未來或視窗外的圖形。
- 補齊深色與淺色主題、ARIA 說明、鍵盤焦點、減少動作偏好及行動版操作樣式。

### 修正

- 修正分類軸自動略過刻度時，後半段 K 棒外框與費用標籤錯置到圖表左側的問題。
- 忽略未來時間戳的 Token，避免提前納入累積量、費用與趨勢線。
- 將自訂圖形裁切在圖表範圍內，避免覆蓋座標軸與控制項。

## [0.2.2] - 2026-07-14

### 新增

- 在工作階段重建抽屜加入估算費用，沿用每日工作階段資料的 `cost_usd`，使列表與明細顯示一致。
- 新增專案專用的版本升級與正式發佈技能，涵蓋版本同步、零警告驗證、標籤、GitHub Actions 與 Release 資產檢查。

### 變更

- 統一從表格列與 Token 圖表開啟工作階段抽屜的資料傳遞方式，改為傳入完整 Session 物件。
- 桌面版工作階段統計區擴充為七欄，並調整 900px 與 480px 以下的響應式排列。

### 修正

- 修正 `scripts/get.sh` 透過管線解析最新版號時，因 `grep -m1` 提前關閉管線而間歇觸發 `curl: (23)` 的問題。
- 最新版號改由 GitHub `/releases/latest` 的最終重新導向網址取得，並檢查未發生重新導向的邊界情況。

## [0.2.1] - 2026-07-12

### 修正

- 修正 Antigravity 與 GitHub Copilot CLI 共用同步 SQL 寫入 26 個欄位、卻只有 25 個 `VALUES` 佔位符，導致 SQLite 拒絕整批資料的問題。
- 補齊 Antigravity 完整同步路徑回歸測試，驗證 `source_kind`、`tokens_cache_write` 與 `delta_cache_write` 等欄位可正確保存。
- 將 README、`scripts/get.sh` 與 `scripts/get.ps1` 的 GitHub Raw 來源分支修正為 `main`。

## [0.2.0] - 2026-07-12

### 新增

- 新增 VS Code 工作區儲存資料與 GitHub Copilot Chat 工作階段解析器。
- 解析工作階段、對話要求、模型、Token 用量、工具呼叫與時間軸內容，並重播 VS Code 操作紀錄以處理更新及刪除。
- 加入來源識別與來源範圍唯一索引，讓 Copilot CLI 與 VS Code Copilot Chat 可在相同助理類型下分來源同步，避免互相覆蓋或重複。
- 將新來源整合進每日明細、工作階段時間軸、CLI 匯出與匯入流程。
- 新增解析、重播、資料保存及既有 Copilot 資料來源遷移測試。

### 變更

- 將 Linux、macOS 與 Windows 的一行安裝命令改為 README 的主要上手方式。
- 統一前端中英文顯示名稱為 GitHub Copilot。

## [0.1.5] - 2026-07-11

### 修正

- 將匯入 API 的請求內容上限提高至 200 MiB，避免大型 JSON 被 Axum 預設限制拒絕。
- 修正每日匯入 SQL 的欄位、佔位符與參數數量不一致問題。
- 強化匯入交易與錯誤處理，避免部分寫入造成資料不一致。
- 在 `Cargo.toml` 設定預設執行目標並調整 Makefile，使 `make run` 在多執行檔專案中仍會啟動儀表板伺服器。

### 測試

- 新增大型請求與匯入資料寫入的回歸測試。

## [0.1.4] - 2026-07-11

### 新增

- 新增 `scripts/get.sh`，可偵測 Linux 或 macOS 的平台與 CPU 架構，下載指定或最新 Release 後執行安裝。
- 新增 `scripts/get.ps1`，提供對應的 Windows 一行安裝流程。
- 新增 `scripts/build.ps1`，在 Windows 執行 release 測試與全部 targets 建置。

### 變更

- 改善執行檔資源定位，確保從 Release 套件安裝後仍可讀取前端與定價資產。
- 將 Rust 編譯警告視為建置失敗，涵蓋儀表板與 CLI 兩個 binary targets。
- Release workflow 新增安裝腳本語法檢查、實際安裝、服務啟動與 API 煙霧測試。

## [0.1.3] - 2026-07-11

### 新增

- 新增每日使用量 JSON 匯出與匯入 API。
- 新增 `token-usage-insights-cli`，支援依助理與日期匯出、匯入資料。
- 加入匯入來源識別、重複資料排除及延伸 Codex 欄位保存。
- 在 Web 介面加入匯出、匯入操作與結果提示。

### 變更

- 將語言切換按鈕改為台灣與美國國旗圖示，並記錄素材來源。

### 修正

- 修正 `token-usage-insights-cli` 共用主程式模組時的路徑解析，恢復兩個 binary targets 的正常編譯。

## [0.1.2] - 2026-07-10

### 新增

- 新增 PowerShell Status Line，以及 Antigravity 與 GitHub Copilot 的 Windows 啟動腳本。
- 重整 `install.ps1`，提供 Windows 原生安裝流程。
- 新增 Windows 測試腳本，並在 GitHub Actions Release workflow 執行 Windows 測試與安裝煙霧測試。
- 新增跨平台 Release 資源定位模組，使執行檔可找到 `static/` 與 `pricing.csv`。

### 修正

- 改善 Windows 環境變數、使用者目錄、路徑分隔符與執行檔資源定位。
- 修正 Codex 工作階段重建、增量 Token 計算、重複事件與累積計數重設處理。
- 改善前端載入、錯誤顯示與跨平台路徑處理。

## [0.1.1] - 2026-07-10

### 新增

- 新增 Cursor 助理類型、本機日誌解析、API、時間軸、工作階段清單與前端篩選介面。
- 新增 Cursor 圖示與中英文介面文字。
- 擴充 Cursor 的 GPT-5、Claude Sonnet、Haiku、Opus 與 Fable 系列模型定價。
- 新增 GPT-5.6 模型 ID 與定價資料。

### 變更

- 將助理選擇器調整為單行顯示。
- 加入跨平台換行正規化設定，並更新 repository URL、專案歸屬與畫面截圖來源。

### 修正

- Codex 工作階段日誌缺少 `model` 欄位時，不再套用可能造成錯誤費用估算的預設模型。

## [0.1.0] - 2026-07-07

### 新增

- 建立 Axum、SQLite 與靜態前端組成的統一儀表板，同步 Antigravity、GitHub Copilot CLI、Codex CLI 與 Claude Code 的本機使用紀錄。
- 提供每日、每月與年度彙整，以及圖表、明細表、專案與模型統計。
- 顯示輸入、輸出、快取讀取、快取寫入與推理 Token，並依 `pricing.csv` 估算費用及處理 272K context 定價門檻。
- 重建 Codex 與 Antigravity 對話時間軸，解析工具呼叫、推理能力、壓縮事件、Git 分支及儲存庫資訊。
- 從 Codex 與 Antigravity 對話內容產生工作階段名稱。
- 提供 Codex 額度限制、手動重置查詢、憑證清單、憑證切換與過期檢查。
- 提供 Linux systemd user service、Antigravity 與 Copilot Status Line、Makefile、安裝腳本及 tag 驅動的跨平台 GitHub Release workflow。
- 建立正體中文與英文介面、行動版側邊欄、偏好保存與圖表導覽。

### 變更

- 將統一資料庫預設位置改為 `~/.token-usage-insights`，並提供舊資料庫自動遷移。
- 將後端拆分為 handlers、資料庫、定價與時間軸模組，前端拆分語系與樣式資源。
- 將 API 讀取路徑上的同步改為每 5 秒執行的背景增量同步。

### 修正

- 修正硬編碼的個人家目錄路徑、Codex 設定語系及跨平台資源路徑。
- 修正 Codex 與 Antigravity 時間軸解析、Codex Token 增量計算及 Antigravity Git 資訊顯示。
- 修正行動版側邊欄遮擋、黑畫面、標題擠壓、圖表導覽索引與年度版面問題。
- 修正並補齊多個 Gemini、Claude、GPT 與 GPT-OSS 模型的定價規則。

[未發行]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.11.3...HEAD
[1.11.3]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.11.2...v1.11.3
[1.11.2]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.11.1...v1.11.2
[1.11.1]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.11.0...v1.11.1
[1.11.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.8.2...v1.9.0
[1.8.1]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.6.7...v1.7.0
[1.6.7]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.6.6...v1.6.7
[1.6.6]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.6.5...v1.6.6
[1.6.5]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.6.4...v1.6.5
[1.6.4]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.6.3...v1.6.4
[1.6.3]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.6.2...v1.6.3
[1.6.2]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.6.1...v1.6.2
[1.1.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.0.6...v1.1.0
[1.0.6]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.0.5...v1.0.6
[1.0.5]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.0.4...v1.0.5
[1.0.4]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.0.3...v1.0.4
[1.0.3]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.0.1...v1.0.3
[1.0.1]: https://github.com/doggy8088/TokenUsageInsights/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.9.9...v1.0.0
[0.9.9]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.9.8...v0.9.9
[0.9.8]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.9.5...v0.9.8
[0.9.5]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.9.4...v0.9.5
[0.9.4]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.9.3...v0.9.4
[0.9.3]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.8.3...v0.9.0
[0.8.3]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.8.2...v0.8.3
[0.8.2]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.7.5...v0.8.0
[0.6.1]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.1.5...v0.2.0
[0.1.5]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/doggy8088/TokenUsageInsights/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/doggy8088/TokenUsageInsights/releases/tag/v0.1.0
