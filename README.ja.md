# Token 戦情室

**Token 戦情室は、ローカル優先の AI Coding Agent の Token 使用量とセッション復元ダッシュボードです。** Google Antigravity CLI と Antigravity App、GitHub Copilot CLI、GitHub Copilot App、GitHub Copilot Chat（VS Code）、Codex Desktop、Codex CLI、Claude Code、Cursor、Grok Build、Pi Coding Agent、OMP、Muse Code、MiniMax Code のローカル記録を読み取り、日別・月別・年別の Token 消費量、キャッシュ使用量、推論 Token、推定コスト、モデル分布、プロジェクトディレクトリ分布、完全な Session タイムラインをまとめて表示します。

このプロジェクトが AI プロバイダー API を代わりに呼び出してデータを取得することはありません。主なデータソースはローカルログ、Status Line コレクターファイル、ローカル SQLite です。

> システム環境：Windows 10/11 のネイティブ PowerShell、macOS、Linux、WSL に対応しています。

言語： [繁體中文](README.md) · [简体中文](README.zh-CN.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

* * *

## 最短で始める方法

### 1. 1 行でダッシュボードを起動またはインストール

Node.js 18.18 以降がインストールされている場合、グローバル npm コマンドを作成せずに直接実行できます：

```bash
npx --yes token-usage-insights
```

常設のシステムコマンドとしてインストールする場合は、各プラットフォームのインストーラーを使用します。

Linux / macOS：

```bash
curl -fsSL https://raw.githubusercontent.com/doggy8088/TokenUsageInsights/main/scripts/get.sh | bash && "$HOME/.local/bin/token-usage-insights"
```

Windows PowerShell：

```powershell
irm https://raw.githubusercontent.com/doggy8088/TokenUsageInsights/main/scripts/get.ps1 | iex; & "$HOME\bin\token-usage-insights.cmd"
```

`npx` とインストーラーはいずれも現在のプラットフォーム用コンパイル済みバージョンをダウンロードします。Rust、Cargo、WSL、手動展開は必要ありません。コマンドの起動後、ダッシュボードはローカルで実行されます。

開く：

```text
http://localhost:3003
```

### 2. 使用するツールに応じて追加設定の有無を確認

| ツール | 追加設定 | デフォルトのデータソース | 説明 |
| --- | --- | --- | --- |
| Google Antigravity CLI | 不要 | `~/.gemini/antigravity-cli/brain/` / `conversations/` | ネイティブ Session の Token とモデル情報を読み取り、従来の `usage/` にも対応 |
| Google Antigravity App | 不要 | `~/.gemini/antigravity/brain/` / `conversations/` | デスクトップ App のネイティブ Session を読み取り、CLI と統合して「CLI」／「App」で表示 |
| GitHub Copilot CLI | 必要 | `~/.copilot/usage/usage-YYYY-MM-DD.jsonl` | `statusline-token.sh` または Windows の `statusline-token.ps1` で Token データを収集 |
| GitHub Copilot App | 不要 | `~/.copilot/data.db`、`~/.copilot/session-store.db` | デスクトップアプリのローカル SQLite をダッシュボードが直接読み取り |
| GitHub Copilot Chat（VS Code） | 不要 | VS Code `workspaceStorage/chatSessions` | VS Code Stable と Insiders のローカルチャット Session を直接スキャン |
| Codex Desktop / CLI | 不要 | `~/.codex/sessions`、`~/.codex/archived_sessions` | Codex のアクティブおよびアーカイブ済みローカル Session を直接スキャン |
| Claude Code | 不要 | `~/.claude/projects` | Claude Code のローカルプロジェクト Session を直接スキャン |
| Cursor | 不要 | `~/.cursor/projects` | Cursor のローカル transcript をスキャンし、帰属可能なモデル情報を読み取り専用で取得 |
| Grok Build | 不要 | `~/.grok/sessions` | Grok Build が自動保存する `updates.jsonl` Session stream を直接スキャン |
| Pi Coding Agent | 不要 | `~/.pi/agent/sessions` | Pi Coding Agent が自動保存するローカル Session JSONL ファイルを直接スキャン |
| OMP | 不要 | `~/.omp/agent/sessions` | OMP が自動保存するローカル Session JSONL ファイルを直接スキャン |
| Muse Code | 不要 | `~/.local/share/muse/sessions` | Muse Code が自動保存するローカル Session JSONL ファイルを直接スキャン |
| MiniMax Code | 不要 | `~/.minimax/v2/sessions` | MiniMax Code が自動保存するローカル Session JSONL ファイルを直接スキャンし、作業ディレクトリと Session 名を読み取り専用で取得 |

**Copilot App、VS Code Copilot、Codex Desktop、Codex CLI、Claude Code、Cursor、Grok Build、Pi Coding Agent、OMP、Muse Code、MiniMax Code だけを使用する場合は、1 行のインストールコマンドを実行してダッシュボードを開くだけで利用できます。**

### Windows ネイティブでの利用

Windows の 1 行インストーラーは `%USERPROFILE%\bin\token-usage-insights.cmd` を作成します。Rust MSVC toolchain、Visual Studio Build Tools、WSL、Git Bash、`jq` は必要ありません。

Windows ではデフォルトで次のネイティブパスを使用します：

| 用途 | Windows のデフォルトパス |
| --- | --- |
| SQLite | `%LOCALAPPDATA%\TokenUsageInsights\token_usage_insights.db` |
| Antigravity CLI | `%USERPROFILE%\.gemini\antigravity-cli` |
| Antigravity App | `%USERPROFILE%\.gemini\antigravity` |
| Copilot | `%USERPROFILE%\.copilot` |
| Codex | `%USERPROFILE%\.codex` |
| Claude Code | `%USERPROFILE%\.claude` |
| Cursor | `%USERPROFILE%\.cursor` |
| Grok Build | `%USERPROFILE%\.grok` |
| Pi Coding Agent | `%USERPROFILE%\.pi` |
| OMP | `%USERPROFILE%\.omp` |
| Muse Code | `%USERPROFILE%\.local\share\muse` |
| MiniMax Code | `%USERPROFILE%\.minimax\v2` |

ダッシュボードの設定ガイドは Windows で PowerShell のコピー、設定、診断コマンドを表示します。PowerShell collector は .NET JSON とファイル API を使用し、Bash、`jq`、`sed`、`awk` に依存しません。

ドライブ文字、空白や非 ASCII 文字を含むパス、UNC パスはすべてネイティブのパス API で処理されます。ネットワーク共有の locking セマンティクスの違いを避けるため、SQLite データベースはローカルディスクに置くことを推奨します。

* * *

## 主な機能

### データ分析

- 日別・月別・年別の Token 統計
- 「すべての Agent」合算ビュー：マシン上のすべての Coding Agent の Token 使用量と推定費用を集計し、Agent 別の比率と Agent 別に積み上げた日別・月別の推移を表示
- 入力、出力、キャッシュ読み取り、キャッシュ書き込み、推論 Token の内訳
- `pricing.csv` に基づくローカルコスト推定
- Session 数、リクエスト数、API 所要時間の統計
- モデル使用量ランキング
- ローカル `state.vscdb` の `agentKv` 記録から Cursor を具体的なモデルに帰属。 一意に照合できない場合は `Unknown Model` のまま表示
- プロジェクト作業ディレクトリの統計
- 並べ替え可能な Session 一覧
- GitHub Copilot App（デスクトップアプリ）の `~/.copilot/data.db` と `session-store.db` を自動読み込み

### Session の復元

- 右側のドロワーに表示する Session タイムライン
- ユーザープロンプト、アシスタントの返信、推論内容、ツール呼び出し手順
- ツール呼び出しの引数、終了コード、stdout、stderr
- parent session、agent nickname、agent role などの Codex subagent フィールド
- Markdown 返信のレンダリングと内容のサニタイズ

### インターフェース

- 9 種類の Coding Agent バッジを切り替え
- 日別・月別・年別ビュー
- 日付、月、年のクイック切り替え
- 5 秒、10 秒、30 秒間隔の自動ライブ更新
- ローカルログを SQLite に手動同期
- ダークテーマとライトテーマ
- 繁体字中国語、簡体字中国語、英語、日本語、韓国語のインターフェース切り替え
- モデル料金表の表示

* * *

## URL パラメータ（ディープリンク）

ダッシュボードは URL クエリパラメータで特定の状態を直接開くことができ、ブックマークへの追加、リンクの共有、他のツールからの遷移に便利です。ダッシュボード上で Agent、ビュー、日付、作業ディレクトリ、グラフの種類を切り替えると、URL も現在の状態に自動的に更新されます。

| パラメータ | 対象ビュー | 指定できる値 | 説明 |
| --- | --- | --- | --- |
| `agent` | すべて | `all`、`antigravity`、`copilot`、`codex`、`claude`、`cursor`、`grok`、`pi`、`omp`、`muse` | 表示する Coding Agent を指定します。`all` はローカルのすべての Agent を合算します（インポート／エクスポートは利用不可）。`claude-code`、`grok-build`、`pi-coding-agent`、`oh-my-pi`、`muse-code` などのエイリアスも利用可能です |
| `tab` | すべて | `daily`、`monthly`、`yearly` | 日別（daily）、月別（monthly）、年別（yearly）ビューを指定します |
| `date` | すべて | `daily`: `YYYY-MM-DD`、`monthly`: `YYYY-MM`、`yearly`: `YYYY` | 表示する日付・月・年を指定します。形式は `tab` に応じて自動的に対応します |
| `dir` | `daily` | フルパス、`~` で始まるホームディレクトリのパス、または一意のパス末尾（例：`TokenUsageInsights`） | 日別ビューの作業ディレクトリフィルターを指定します。Windows パスは大文字小文字を区別しません。一致するディレクトリがない場合はすべて表示されます |
| `chart` | `daily` | `kline`、`trend` | 日別ビューのグラフの種類（ローソク足チャートまたはトレンドチャート）を指定します |

例（`http://localhost:3003` はデフォルトの URL です。実際の `HOST`/`PORT` に合わせて調整してください）：

```text
http://localhost:3003/?agent=copilot&tab=monthly&date=2026-08
http://localhost:3003/?agent=codex&tab=yearly&date=2026
http://localhost:3003/?agent=all&tab=monthly&date=2026-09
http://localhost:3003/?agent=claude&tab=daily&date=2026-08-09&chart=trend
http://localhost:3003/?agent=copilot&tab=daily&date=2026-08-09&dir=~/projects/TokenUsageInsights
```

> パスに `~`、スペース、非 ASCII 文字が含まれる場合は URL エンコードしてください（`~` は `%7E` にエンコード可能）。指定されなかったパラメータは前回の閲覧状態（Cookie / localStorage）が引き継がれます。

* * *

## Google Antigravity ローカルデータソース

**Antigravity CLI とデスクトップ App はどちらも Status Line の設定、Hook、収集スクリプトが不要です。** どちらかで会話すると、次のネイティブ記録を直接読み取ります：

```text
~/.gemini/antigravity-cli/brain/<session-id>/.system_generated/logs/transcript_full.jsonl
~/.gemini/antigravity-cli/conversations/<session-id>.db
~/.gemini/antigravity/brain/<session-id>/.system_generated/logs/transcript_full.jsonl
~/.gemini/antigravity/conversations/<session-id>.db
```

CLI と App の使用量は同じ **Antigravity** Agent にまとめられ、Session 一覧では「CLI」「App」でソースを表示します。同じ `session_id` が両方に存在する場合は別々の Session として保持され、統合や二重計上は行いません。

各応答の入力、キャッシュ読み取り、出力 Token と Session データベースのモデル情報から費用を推定します。推定値は Antigravity の実際の請求額とは異なります。モデルや料金が不明な場合は正確に推定できず、無料を意味しません。

Windows の既定ディレクトリは `%USERPROFILE%\.gemini\antigravity-cli`（CLI）と `%USERPROFILE%\.gemini\antigravity`（App）です。`ANTIGRAVITY_DIR`、`ANTIGRAVITY_APP_DIR` または追加データソース設定で変更できます。履歴をコピーする際は `brain/` と `conversations/` を両方保持してください。従来の `usage/usage-YYYY-MM-DD.jsonl` も対応しており、既存の記録や設定を削除する必要はありません。

* * *

## GitHub Copilot CLI の設定

Copilot CLI は、このプロジェクトの Status Line スクリプトを `settings.json` に接続する必要があります。スクリプトは Token データを次へ書き込みます：

```text
~/.copilot/usage/usage-YYYY-MM-DD.jsonl
```

### 1. コレクタースクリプトをインストール

1 行インストールの後、次を実行します：

```bash
mkdir -p ~/.copilot && cp ~/.local/share/token-usage-insights/shell/copilot/statusline-token.sh ~/.copilot/statusline-token.sh && chmod +x ~/.copilot/statusline-token.sh
```

カスタムインストール先を使用する場合は、コマンド中の `~/.local/share/token-usage-insights` を `TOKEN_USAGE_INSIGHTS_INSTALL_DIR` で指定した場所に置き換えてください。

### 2. `~/.copilot/settings.json` を設定

ファイルが存在しない場合は、次の内容で作成できます。既存の場合は `statusLine` ブロックだけを統合し、既存の設定を上書きしないでください。

```json
{
  "statusLine": {
    "type": "command",
    "command": "/ABSOLUTE/HOME/.copilot/statusline-token.sh",
    "padding": 1
  }
}
```

`/ABSOLUTE/HOME` を `echo $HOME` で表示される実際のホームディレクトリに置き換えてください。

### 3. 検証

```bash
echo '{}' | ~/.copilot/statusline-token.sh
jq . ~/.copilot/settings.json
```

その後 Copilot CLI Session に入り直すと、Status Line が Token データの出力と蓄積を開始します。

* * *

## GitHub Copilot App（デスクトップアプリ）

**Copilot App（Tauri デスクトップアプリ）に設定は不要です。** ダッシュボードはローカルの `~/.copilot/data.db` と `~/.copilot/session-store.db` を自動的に読み込み、App Session の Token 使用量を CLI / VS Code と Copilot ページで統合表示します。Session 一覧ではソースを `App` と表示し、`CLI`、`VS Code` と区別します。

- バックグラウンド同期（5 秒ごと）のたびに両方の SQLite を確認し、複合カーソル `(created_at, id)` で増分同期します。同じタイムスタンプの複数 event の重複 upsert を防ぎ、同じ `(session_id, turn_index)` は二重に書き込みません。
- App の `assistant_usage_events` は per-API-call 粒度です。ダッシュボードは Session、Turn、Agent、モデル単位で集計し、同一ターン内の複数モデルへの帰属を保持して、タイムラインには per-turn 統計を使用します。
- Session タイトルは `data.db.sessions.title` から取得します。

App と CLI が別ディレクトリにある場合、またはデフォルト以外のディレクトリを使う場合は環境変数を指定できます：

```bash
COPILOT_APP_DIR="/path/to/copilot-app-data" token-usage-insights
```

`COPILOT_APP_DIR` は `COPILOT_DIR` より優先され、未設定時は `~/.copilot` にフォールバックします。

* * *

## GitHub Copilot Chat（VS Code）の設定

**VS Code Copilot Chat に Status Line、Hook、追加の収集スクリプトをインストールする必要はありません。** ダッシュボードはローカルの `workspaceStorage` にあるチャット Session を直接読み込み、Copilot CLI と統合表示します。Session 一覧ではソースを `VS Code` または `CLI` と表示します。

VS Code Stable と Insiders に対応しています：

| プラットフォーム | Stable | Insiders |
| --- | --- | --- |
| Windows | `%APPDATA%\Code\User\workspaceStorage` | `%APPDATA%\Code - Insiders\User\workspaceStorage` |
| macOS | `~/Library/Application Support/Code/User/workspaceStorage` | `~/Library/Application Support/Code - Insiders/User/workspaceStorage` |
| Linux | `~/.config/Code/User/workspaceStorage` | `~/.config/Code - Insiders/User/workspaceStorage` |

使用方法：

1. VS Code で GitHub Copilot Chat を使い、少なくとも 1 つのチャット Session を作成します。
2. ダッシュボードを起動するか、右上の同期ボタンをクリックします。
3. Copilot ページで統合後の統計と Session タイムラインを確認します。

既存の `chatSessions` ファイルは完全に取り込み、ファイルサイズまたは更新日時が変わると再同期します。Token フィールドのないチャット Session も表示されますが、Token 数は 0 です。読み取るのはローカルのチャットファイルだけで、クラウド Session、Remote SSH ホスト、`state.vscdb` は含まれません。

**キャッシュ読み取り Token の取得元**：VS Code の `chatSessions` ファイルには、各リクエストの最後のモデル呼び出しの `promptTokens` と累計の `completionTokens` しか記録されず、Prompt Cache のキャッシュ読み取り数は記録されません。そのためダッシュボードは、同じワークスペースディレクトリに Copilot Chat 拡張機能が書き出すデバッグログ `GitHub.copilot-chat/debug-logs/<sessionId>/main.jsonl` も読み取り、そのターンの全モデル呼び出しの `inputTokens`・`outputTokens`・`cachedTokens` を合計して、非キャッシュ入力・キャッシュ読み取り・出力 Token に分解し、コスト推定にもキャッシュ読み取り単価を適用します。このデバッグログは VS Code 設定 `github.copilot.chat.agentDebugLog.fileLogging.enabled` で制御され（一部ユーザーには実験機能として有効化済み）、既定では最新 50 Session 分のみ保持されます。デバッグログのない Session は VS Code 標準の Token フィールドにフォールバックし、キャッシュ読み取りは 0 と表示されます。

VS Code で `--user-data-dir` または Portable Mode を使う場合は、ダッシュボードのカスタムデータルートを指定できます：

macOS / Linux：

```bash
VSCODE_USER_DATA_DIR="/path/to/vscode-user-data" token-usage-insights
```

Windows PowerShell：

```powershell
$env:VSCODE_USER_DATA_DIR = "C:\path\to\vscode-user-data"; & "$HOME\bin\token-usage-insights.cmd"
```

`VSCODE_USER_DATA_DIR` は `User/workspaceStorage` を含む VS Code ユーザーデータディレクトリを指す必要があります。Portable Mode で環境変数が `data` ディレクトリを指す場合は `VSCODE_PORTABLE_DATA_DIR` を使用してください。ダッシュボードは `data/user-data/User/workspaceStorage` と `data/User/workspaceStorage` の両方を確認します。

* * *

## Codex の設定

**Codex Desktop と Codex CLI のどちらにも Hook、Status Line、追加の収集スクリプトは必要ありません。**

ダッシュボードは次のディレクトリを直接スキャンします：

```text
~/.codex/sessions
~/.codex/archived_sessions
```

どちらのディレクトリでも `.jsonl` と Zstandard 圧縮された `.jsonl.zst` を直接読み込めます。同じ rollout が複数ある場合は、有効なターン数が最も多いものだけを集計します。同数の場合は、最後まで読み取れる非圧縮ファイルを優先します。タイムラインと検索には、同じ Session の各区間がすべて含まれます。

使用方法：

1. Codex Desktop または Codex CLI を通常どおり使い、少なくとも 1 つの Session を作成します。
2. このプロジェクトを起動します。
3. 左側で Codex を選択します。
4. 右上の同期ボタンをクリックするか、バックグラウンド同期を待ちます。

注意事項：

- Codex の認証情報は引き続き Codex 自身が管理します。
- ダッシュボードはローカル Session 記録だけを読み取って分析します。
- 各 Session は transcript の `originator` に基づき `Desktop` または `CLI` のソースラベルを表示します。判定できない古い形式は未分類のままです。
- API クォータ情報が表示される場合、そのソースは最新のローカル Session ログであり、リアルタイムのオンライン照会ではありません。

* * *

## Claude Code の設定

**Claude Code に Hook、Status Line、追加の収集スクリプトは必要ありません。**

ダッシュボードは次のディレクトリを直接スキャンします：

```text
~/.claude/projects
```

使用方法：

1. Claude Code を通常どおり使い、少なくとも 1 つのプロジェクト Session を作成します。
2. このプロジェクトを起動します。
3. 左側で Claude Code を選択します。
4. 右上の同期ボタンをクリックするか、バックグラウンド同期を待ちます。

注意事項：

- Claude Code の認証情報は引き続き Claude Code 自身が管理します。
- ダッシュボードはローカルプロジェクト Session 記録だけを読み取って分析します。
- `~/.claude/projects` が存在しない場合、Claude Code ページにはデータがないと表示されます。

* * *

## Cursor の設定

**Cursor に Hook、Status Line、追加の収集スクリプトは必要ありません。** ダッシュボードは次のディレクトリを直接スキャンします：

```text
~/.cursor/projects
```

Cursor は会話と Agent の transcript をプロジェクトディレクトリ配下に保存します。ダッシュボードはプラットフォーム既定の `Cursor/User/globalStorage/state.vscdb` も読み取り専用でスキャンし、その `agentKv` 記録から実際のモデルを帰属します。一意に照合できない Session は `Unknown Model` のまま表示されます。

使用方法：

1. Cursor で少なくとも 1 つの会話または Agent Session を作成します。
2. ダッシュボードを起動または再読み込みします。
3. 左側で Cursor を選択します。
4. 右上の同期ボタンをクリックするか、バックグラウンド同期を待ちます。

Cursor のローカルデータには正確な Token 数や公式の請求明細が含まれないため、Token はテキスト内容から推定します。コストは `pricing.csv` に対応するモデルがある場合のみ推定され、公式請求額とは一致しません。デフォルト以外の場所には `CURSOR_DIR` と `CURSOR_STATE_DB` を使用できます。

* * *

## Grok Build の設定

**Grok Build に Hook、Status Line、追加の収集スクリプトは必要ありません。** ダッシュボードは次のディレクトリを直接スキャンします：

```text
~/.grok/sessions
```

Grok Build が内部保存する Session stream を使用します。旧形式の
`~/.Grok/build/usage/usage-YYYY-MM-DD.jsonl` は読み取らず、`~/.Grok/build/settings.json` に
`statusLine` を設定する必要もありません。

使用方法：

1. Grok Build を通常どおり使い、少なくとも 1 つの Session を作成します。
2. このプロジェクトを起動します。
3. 左側で Grok Build を選択します。
4. 右上の同期ボタンをクリックするか、バックグラウンド同期を待ちます。

Grok Build Session は context token snapshot だけを提供する場合も、provider usage とコストを含む場合もあります。ダッシュボードは provider usage/cost を優先します。context snapshot だけの場合は、`pricing.csv` の xAI API 価格でコストを推定し、Session 一覧に `Context` と表示します。これは SuperGrok や他のサブスクリプションプランの週間クォータを意味しません。

* * *

## Pi Coding Agent の設定

**Pi Coding Agent に Hook、Status Line、追加の収集スクリプトは必要ありません。** ダッシュボードは次のディレクトリを直接スキャンします：

```text
~/.pi/agent/sessions
```

Pi Coding Agent はツリー構造のディレクトリ配下に Session をローカル JSONL ファイルとして自動保存し、ダッシュボードはそれらの Session 記録を直接読み取ります。

使用方法：

1. Pi Coding Agent を通常どおり使い、少なくとも 1 つの Session を作成します。
2. ダッシュボードを起動または再読み込みします。
3. 左側で Pi Coding Agent を選択します。
4. 右上の同期ボタンをクリックするか、バックグラウンド同期を待ちます。

Pi Coding Agent のコストは、各 Session が各 turn ごとに報告する `usage.cost` と関連 usage データから常に直接読み取られます。Pi は turn ごとの権威ある token / cost 情報をネイティブに提供するため、Grok Build のような context snapshot 推定へのフォールバックはありません。

* * *

## OMP の設定

**OMP に Hook、Status Line、追加の収集スクリプトは必要ありません。** ダッシュボードは次のディレクトリを直接スキャンします：

```text
~/.omp/agent/sessions
```

OMP は Pi Coding Agent のオープンソースフォーク（<https://github.com/can1357/oh-my-pi>）で、まったく同じ JSONL 形式で Session を永続化します。ダッシュボードはそれらのローカル Session 記録を直接読み取ります。

使用方法：

1. OMP を通常どおり使い、少なくとも 1 つの Session を作成します。
2. ダッシュボードを起動または再読み込みします。
3. 左側で OMP を選択します。
4. 右上の同期ボタンをクリックするか、バックグラウンド同期を待ちます。

OMP のコストは、各 Session が各 turn ごとに報告する `usage.cost` と関連 usage データから常に直接読み取られます。OMP は turn ごとの権威ある token / cost 情報をネイティブに提供するため、Grok Build のような context snapshot 推定へのフォールバックはありません。

* * *

## Muse Code の設定

**Muse Code に Hook、Status Line、追加の収集スクリプトは必要ありません。** ダッシュボードは次のディレクトリを直接スキャンします：

```text
~/.local/share/muse/sessions
```

Muse Code は Session を日付と Session ID ごとの `session.jsonl` として保存します。ダッシュボードはモデル完了イベントを解析し、入力、キャッシュ読み取り、出力、推論 Token を分けて集計するとともに、ユーザープロンプト、ツール手順、Agent 応答のタイムラインを復元します。

使用方法：

1. Muse Code を通常どおり使い、少なくとも 1 つの Session を作成します。
2. ダッシュボードを起動または再読み込みします。
3. 左側で Muse Code を選択します。
4. 右上の同期ボタンをクリックするか、バックグラウンド同期を待ちます。

Muse Code のコストは、Session が報告するモデルと `pricing.csv` から推定します。データがデフォルトの場所にない場合は、`MUSE_DIR` に `sessions` を含む Muse Code データディレクトリを指定します。

* * *

## MiniMax Code の設定

**MiniMax Code に Hook、Status Line、追加の収集スクリプトは必要ありません。** ダッシュボードは次のディレクトリを直接スキャンします：

```text
~/.minimax/v2/sessions
```

MiniMax Code は各 Session を年、月、日の階層ディレクトリに保存し、Session ディレクトリ内に `messages.jsonl` と `snapshots/*.jsonl` を書き込みます。ダッシュボードは両方の stream を統合し、`message_id` で重複を排除したうえで、Session ごとにユーザープロンプト、ツール手順、Agent 応答を単一のタイムラインとして復元します。

使用方法：

1. MiniMax Code を通常どおり使い、少なくとも 1 つの Session を作成します。
2. ダッシュボードを起動または再読み込みします。
3. 左側で MiniMax Code を選択します。
4. 右上の同期ボタンをクリックするか、バックグラウンド同期を待ちます。

MiniMax Code のローカルログには費用欄がないため、本ダッシュボードは Session が報告する Token 数から `pricing.csv` のモデル単価で費用を推定します。作業ディレクトリと Session 名は MiniMax Code 実行期の `runtime-state.sqlite` から読み取り専用で取得し、本プロジェクトはこのデータベースへ書き込みや変更を行いません。データがデフォルトの場所にない場合は、`MCODE_DIR` に `sessions` を含む MiniMax Code データディレクトリを指定します。

* * *

## ローカルデータの同期方法

サービス起動時にバックエンドがローカル SQLite を初期化し、直ちに 1 回同期します。起動後は 5 秒ごとにバックグラウンド同期も行います。

SQLite のデフォルト位置：

```text
~/.token-usage-insights/token_usage_insights.db
```

フロントエンド右上の同期ボタンは次を呼び出します：

```text
GET /api/:assistant/sync
```

これによりローカルログの完全な増分同期が実行されます。

## インポート / エクスポート（マシン間集約）

**通常はダッシュボード右上のエクスポートとインポートボタンを使用してください。** インストール版はブラウザーだけでマシン間のデータを集約でき、最大 200 MB のインポートファイルに対応します。

v0.9.0 以降、ダッシュボードと CLI は `token-usage-insights` に統合されています。引数なしでダッシュボードを起動し、`export`、`export-all`、`import` でデータを操作できます。各コマンドは `--help` と `-h` に対応します。旧版では更新またはソースからのビルドが必要です。

`--agent` はアシスタント（`antigravity` / `copilot` / `codex` / `claude` / `cursor` / `grok` / `pi` / `omp` / `muse` / `mcode`）を指定します。

### ソースから CLI を使用

最初に 1 回ビルドします：

```bash
cargo build --release --bin token-usage-insights
```

```bash
# 匯出日、月或年資料（輸出 JSON，含匯入唯一 id）
./target/release/token-usage-insights export --agent codex --date 2026-07 --out monthly-codex-2026-07.json
```

```bash
# 匯入檔案中的所有資料；每筆資料依 timestamp 決定日期
./target/release/token-usage-insights import --agent codex --file monthly-codex-2026-07.json
```

```bash
# CLI usage 説明の取得
./target/release/token-usage-insights --help
./target/release/token-usage-insights update --help
./target/release/token-usage-insights export --help
./target/release/token-usage-insights import --help
./target/release/token-usage-insights sources --help
./target/release/token-usage-insights reset --help

# 新バージョンの確認（注意: 開発およびソースディレクトリでは安全保護のため --check のみ対応しています。直接更新は拒否されるため、インストール後に token-usage-insights update を使用してください）
./target/release/token-usage-insights update --check
```

データ形式はフロントエンドと同じで、次のフィールドを含みます：

- `version`
- `assistant`
- `date`
- `exported_at`
- `records`（各レコードに `import_source_id` が含まれます）

`import_source_id` は `assistant_type` と組み合わせて一意キーになります。同じレコードを再インポートすると重複として検出され自動的にスキップされるため、データベースに二重登録されません。

### ソース診断とキャッシュのリセット（`sources` / `reset`）

`sources` は読み取り専用の診断コマンドです。各 Agent が実際に読んでいるソースルート、行数とセッション数、ディレクトリがまだ存在するか、現在の設定に含まれているかを一覧表示します。

```bash
./target/release/token-usage-insights sources
./target/release/token-usage-insights sources --agent claude --verbose
```

```text
Agent        Source             Root                                           Rows  Sessions  Exists  Configured Registered
claude       legacy             /Users/will/.claude                               2         2  yes     yes        no
claude       legacy             /Volumes/SSD/old-claude                          64         4  no      no         no

設定されたルート外の行（使用量には引き続き計上されます）:
  claude       2 ディレクトリ / 3 行（--verbose で一覧表示）
```

- `Configured no` は、そのパスが `config.yaml` にもプラットフォーム既定値にも含まれていないことを意味します。行は残りますが更新されません。
- `Registered yes` は、そのディレクトリが `usage_source_directories` から来ていることを意味します（Antigravity と Copilot App がソースディレクトリを登録します）。
- 新しいパスにまだデータがなくても `Rows 0` として表示されるため、新しいパスが読まれているかをすぐ確認できます。

`reset` はローカルキャッシュをリセットします。モードによって削除範囲が変わり、実行後は既定でソースを再スキャンし検索インデックスを再構築します。

| モード | 削除範囲 | `--yes` が必要 |
| --- | --- | --- |
| `--mode cache`（既定） | トランスクリプトのカーソルのみ。**行は削除しません** | 不要 |
| `--mode rows` | ローカルで収集した行。インポートしたデータとバッチは保持 | 必要 |
| `--mode all` | ローカル行に加えてインポート行とインポートバッチも削除 | 必要 |

```bash
# ソースパス変更後：トランスクリプトを読み直し旧セッション詳細を修復（データ削除なし）
./target/release/token-usage-insights reset --agent claude --mode cache

# まず試行して削除件数を確認
./target/release/token-usage-insights reset --all-agents --mode rows --dry-run

# 特定の旧ソースディレクトリの残骸だけを削除
./target/release/token-usage-insights reset --agent antigravity --mode rows --source-dir ~/.gemini/antigravity --yes
```

- `cache` は hook カーソル（`usage-YYYY-MM-DD.jsonl`）を保持します。行を残したままカーソルだけを消すと、分割済みの日次集計が再び書き戻されて二重計上になるため、hook カーソルは `rows` / `all` でのみ削除します。
- どのモードでも `migration:%` の一度きりの移行ゲートは保持され、データ修復マイグレーションを誤って再実行しません。
- `--source-dir` は `--mode rows` とのみ併用できます。登録済みのソースがないディレクトリでは `--agent` も指定してください。
- `--source-dir` に指定したパスがデータベースにまったく痕跡を残していない場合（未登録で残存行もない場合）、何もせず黙って終わらずに終了コード `1` で終わり、考えられる原因を表示します。登録済みで残存行がないディレクトリは処理済みとして成功するため、同じコマンドを繰り返し実行できます。
- ダッシュボードのサービスが動作中の場合はリセットを拒否します。先に停止するか `--force` を指定してください（ダッシュボードは一時的に不完全なデータを表示します）。
- `rows` / `all` の実行前に `token_usage_insights.db`（`-wal`、`-shm` を含む）をバックアップしてください。

* * *

## 環境変数

環境変数で指定したパスが正式な設定となり、事前に作成する必要はありません。`INSIGHTS_DIR` は起動時に自動作成されます。ネイティブの絶対パス・相対パス、および `~`、`$HOME`、`%USERPROFILE%`、`%LOCALAPPDATA%`、`%APPDATA%` で始まる一般的な形式に対応します。

| 変数 | デフォルト値 | 用途 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | ダッシュボードサービスがバインドする IPv4 または IPv6 アドレス |
| `PORT` | `3003` | ダッシュボードサービスのポート番号 |
| `INSIGHTS_DIR` | Windows: `%LOCALAPPDATA%\TokenUsageInsights`; その他のプラットフォーム: `~/.token-usage-insights` | SQLite データベースディレクトリ |
| `TOKEN_USAGE_INSIGHTS_AUTO_UPDATE` | `true` | 起動時に自動更新をチェックするかどうか（`0`、`false`、`no`、`off` で無効化） |
| `TOKEN_USAGE_INSIGHTS_UPDATE_INTERVAL_HOURS` | `24` | 自動更新チェックの間隔（時間単位、有効範囲 1 〜 87600） |
| `TOKEN_USAGE_INSIGHTS_INSTALL_DIR` | 自動検出 | カスタムインストールディレクトリ。更新対象と環境の識別に利用 |
| `ANTIGRAVITY_DIR` | `~/.gemini/antigravity-cli` | Antigravity CLI データディレクトリ |
| `ANTIGRAVITY_APP_DIR` | `~/.gemini/antigravity` | Antigravity App（デスクトップアプリ）データディレクトリ |
| `COPILOT_DIR` | `~/.copilot` | Copilot CLI データディレクトリ |
| `COPILOT_APP_DIR` | `COPILOT_DIR` と同じ | Copilot App（デスクトップアプリ）のデータディレクトリ。`data.db` と `session-store.db` を含む必要があります |
| `VSCODE_USER_DATA_DIR` | プラットフォームにより自動検出 | VS Code ユーザーデータディレクトリ。`User/workspaceStorage` を含む必要があります |
| `VSCODE_PORTABLE_DATA_DIR` | 未設定 | VS Code Portable Mode の `data` ディレクトリ |
| `CODEX_DIR` | `~/.codex` | Codex Desktop と Codex CLI が共有するデータディレクトリ |
| `CLAUDE_DIR` | `~/.claude` | Claude Code データディレクトリ |
| `CURSOR_DIR` | `~/.cursor` | Cursor データディレクトリ |
| `CURSOR_STATE_DB` | プラットフォームにより自動検出 | Cursor `User/globalStorage/state.vscdb` のパス。読み取り専用で `agentKv` モデル情報を取得するために使用 |
| `GROK_DIR` | `~/.grok` | Grok Build データディレクトリ |
| `PI_DIR` | `~/.pi` | Pi Coding Agent データディレクトリ |
| `OMP_DIR` | `~/.omp` | OMP データディレクトリ |
| `MUSE_DIR` | `~/.local/share/muse` | Muse Code データディレクトリ。`sessions` を含む必要があります |
| `MCODE_DIR` | `~/.minimax/v2` | MiniMax Code データディレクトリ。`sessions` を含む必要があります |
| `MCODE_STATE_DB` | `~/.minimax/v2/sqlite/runtime-state.sqlite` | MiniMax Code 実行期データベース（読み取り専用）。作業ディレクトリと Session 名を提供します |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:<PORT>,http://127.0.0.1:<PORT>` | カンマ区切りの許可 CORS オリジン |

<a id="config-file"></a>

### 設定ファイル (config.yaml)

環境変数やコマンドラインフラグ（`--no-auto-update` など）に加えて、データディレクトリ内の `config.yaml`（デフォルトは `~/.token-usage-insights/config.yaml`、Windows では `%LOCALAPPDATA%\TokenUsageInsights\config.yaml`；`INSIGHTS_DIR` 環境変数が設定されている場合はそのディレクトリ内の `config.yaml` が優先され、デフォルトパスもフォールバックとしてサポートされます）でも更新動作を設定できます：

```yaml
# ~/.token-usage-insights/config.yaml
auto_update: true          # サービス起動時に自動更新をチェックするかどうか（--no-auto-update や環境変数で上書き可能）
update_check_interval: 1   # 更新チェックの間隔（日数）
```

優先順位：コマンドラインフラグ（例: `--no-auto-update`） > 環境変数（例: `TOKEN_USAGE_INSIGHTS_AUTO_UPDATE`） > `config.yaml` 設定ファイル > デフォルト値。

<a id="additional-sources"></a>

#### 追加データソース：複数のホームと PC を集約

同じ `config.yaml` に `additional_sources` を追加すると、ツールごとに複数のデータルートを指定できます。別々の `CODEX_HOME` や、クラウドドライブからローカルに同期した他の PC のログにも対応します。

```yaml
additional_sources:
  codex:
    - '~/work-codex'
    - '~/Cloud Drive/laptop/.codex'
    - '~/Cloud Drive/desktop/.codex'
  claude: ['~/Cloud Drive/laptop/.claude']
  copilot: ['~/Cloud Drive/laptop/.copilot']
  copilot_app: ['~/Cloud Drive/desktop/.copilot']
  cursor: ['~/Cloud Drive/laptop/.cursor']
  antigravity: ['~/Cloud Drive/laptop/antigravity-cli']
  grok: ['~/Cloud Drive/laptop/.grok']
  pi: ['~/Cloud Drive/laptop/.pi']
  omp: ['~/Cloud Drive/laptop/.omp']
  muse: ['~/Cloud Drive/laptop/muse']
  mcode: ['~/Cloud Drive/laptop/.minimax/v2']
  vscode: ['~/Cloud Drive/laptop/Code']
```

- 追加先は主要ソースに**追加**されます。既定の場所は引き続き読み込まれ、`CODEX_DIR` などの環境変数は主要ソースを上書きします。不要なツールは省略するか `[]` を指定できます。
- **起動時に読み込み結果を確認**：起動ログには実際に読み込んだ `config.yaml` と各追加ソース（例：`codex：/Users/you/.codex-dora`）が表示されます。存在しないパスは「（目前不存在）」、重複して読み飛ばしたパスは「（與其他來源重複，已略過）」と表示されます。追加ソースが未設定の場合は何も出力しません。
- 起動時、バックグラウンド同期、**今すぐ同期**で設定を再読み込みします。保存後に今すぐ同期を押せば、再起動は不要です。
- 絶対パス、`~`、`$HOME`、`%USERPROFILE%`、`%LOCALAPPDATA%`、`%APPDATA%` に対応します。相対パスは選択された設定ファイルのディレクトリが基準です。Windows の例：`'D:\Cloud Drive\laptop\.codex'`（YAML の単一引用符を使用）。
- PC ごとに独立したフォルダーと元のサブディレクトリ構造を維持し、クラウドのファイルをローカルにダウンロードしてください。転送はクラウドドライブが担当し、看板の `token_usage_insights.db` を共有する必要はありません。
- 同じパスや同一ディレクトリへのシンボリックリンクは一度だけ読み込みます。Codex の同じ rollout のコピーは重複排除され、他のツールは既存の Session 識別規則を維持します。存在しないディレクトリはスキップして次回再試行します。設定から削除しても取り込み済み使用量は残りますが、会話詳細には元ファイルが必要です。
- 設定ファイルはデータディレクトリ（`INSIGHTS_DIR` を優先）、プラットフォーム既定のデータディレクトリ、作業ディレクトリの順に検索し、最初に存在する `config.yaml` のみを読みます。YAML やリストが不正な場合、同期エラーを表示します。

| キー | ルート内のデータ |
| --- | --- |
| `codex` | `sessions/` と `archived_sessions/`。この子フォルダーではなく `CODEX_HOME` を指定 |
| `claude`, `cursor` | `projects/` |
| `copilot` | `usage/`, `session-state/`, `session-store.db`。同じホームの App データも取り込み |
| `copilot_app` | 独立した App ホームの `data.db`, `session-store.db`, `session-state/` |
| `antigravity` | ネイティブの `brain/` と `conversations/`。従来の `usage/` にも対応 |
| `grok`, `muse` | `sessions/` |
| `pi`, `omp` | `agent/sessions/` |
| `mcode` | `.minimax/v2` 内の `sessions/` と任意の `sqlite/runtime-state.sqlite` |
| `vscode` | VS Code ユーザーデータルート内の `User/workspaceStorage/` |

Cursor の追加ルートには、その PC の `state.vscdb`（元は `User/globalStorage/` 内）を置くとモデル情報を補完できます。MiniMax Code の追加ルートは独自の `sqlite/runtime-state.sqlite` を読みます。主要ソースは引き続き `CURSOR_STATE_DB` と `MCODE_STATE_DB` を使用します。


<a id="custom-model-pricing"></a>

#### カスタムモデル料金：pricing.csv に未収録のモデル

同じ `config.yaml` に `pricing.models` を追加すると、`pricing.csv` に未収録のモデル（ローカルモデルや社内別名 `duotify-dev` など）に単価を指定したり、既存モデルと同じ料金として扱ったりできます。`計算成本失敗: ... 找不到可用的模型價格規則` の警告も解消されます。

```yaml
pricing:
  models:
    # 1) 1M Token あたりの USD 単価を直接指定
    qwen3-coder-local:
      input: 0.20
      cache_input: 0.02   # 任意、既定値は 0
      output: 0.80
    # 2) 既存モデルと同じ料金：長文コンテキストの段階料金や
    #    キャッシュ書き込み料金も含めてルールを継承
    duotify-dev: 'GPT-5.5'
```

- **単位**：`input`、`cache_input`、`output` はすべて 1M Token あたりの USD です。`input` と `output` は必須で、`0` は無料を意味し警告も解消されます。
- **名前の照合は大文字小文字と記号を無視**：`duotify-dev`、`Duotify Dev`、`duotify-dev:1017`、`duotify-dev · low` は同じ設定に一致します。`duotify` と `duotify-dev` の両方を定義した場合は長いキーが優先されます。
- **別名は pricing.csv より優先**：別名は料金計算の前にモデル名を書き換えるため、対象モデルの段階料金と Claude のキャッシュ書き込み料金もそのまま適用されます。別名は部分文字列で照合し（長いキーが優先）、`:1017`、`-high`、` · low` などの装飾が付いた名前にも一致します。短すぎる一般的な別名は他のモデルに誤って一致する可能性があるため避けてください。
- **同名の上書き**：カスタム名が `pricing.csv` のモデルと一致する場合、そのモデルの段階ルールはまとめてカスタム料金に置き換わります。
- **設定エラーは警告のみ**：書式エラーや項目不足の設定は `⚠️` のログを出してスキップし、残りの有効な設定はそのまま適用されます。サーバーとダッシュボードは停止しません。
- **ファイル名は `config.yaml` 固定**：`config.yml` は読み込まれません。
- **再起動は不要**：料金計算と料金表はリクエストごとに設定を読み直すため、保存してページを再読み込みすれば反映されます。費用は読み取り時に計算されるので、過去のデータにも新しい料金が自動的に適用されます。
- **表示場所**：料金表ではカスタム料金を `config.yaml 自訂`、別名を `config.yaml 別名` と表示し、起動ログには読み込んだ件数と設定ファイルのパスを出力します。
- **優先順位**：プロバイダーが報告した実費（`reported_cost_usd`）は、ここで設定した推定料金より優先されます。


> **デフォルトのバインド先は `0.0.0.0` で、同じローカルネットワーク上の他のデバイスからダッシュボードに接続できる可能性があります。ローカルだけで閲覧する場合は `HOST` を `127.0.0.1` に設定してください。**

例：

```bash
HOST="127.0.0.1" INSIGHTS_DIR="/tmp/token-usage-insights" PORT="3010" "$HOME/.local/bin/token-usage-insights"
```

Windows PowerShell の例：

```powershell
$env:HOST = '127.0.0.1'; $env:INSIGHTS_DIR = 'D:\Token Usage Insights\資料庫'; $env:CODEX_DIR = "$env:USERPROFILE\.codex"; $env:PORT = '3010'; & "$HOME\bin\token-usage-insights.cmd"
```

* * *

## 常駐サービス

### Linux：1 行で systemd ユーザーサービスをインストールして有効化

```bash
curl -fsSL https://raw.githubusercontent.com/doggy8088/TokenUsageInsights/main/scripts/get.sh | bash -s -- --service
```

これはインストール版をダウンロードして `token-usage-insights.service` を直ちに有効化します。systemd ファイルを自分でビルドまたは編集する必要はありません。

### macOS：1 行で launchd LaunchAgent をインストールして有効化

```bash
curl -fsSL https://raw.githubusercontent.com/doggy8088/TokenUsageInsights/main/scripts/get.sh | bash -s -- --service
```

これは `com.tokenusageinsights.plist` を `~/Library/LaunchAgents/` にインストールして直ちにロードします。標準出力とエラーログは `~/Library/Logs/` に出力されます。

### Windows：1 行でバックグラウンド常駐サービス（タスクスケジューラ）をインストールして有効化

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/doggy8088/TokenUsageInsights/main/scripts/get.ps1))) -Service
```

これは Windows タスクスケジューラ（Task Scheduler）に現在のユーザー専用の `TokenUsageInsights_<username>` タスクを登録して直ちに起動します。ユーザーログイン時に自動的にバックグラウンドで実行され、標準出力とエラーログはインストールディレクトリ配下の `logs\`（デフォルトは `%LOCALAPPDATA%\TokenUsageInsights\logs\`）に出力されます。

### サービスを管理

Linux：

```bash
systemctl --user status token-usage-insights.service
journalctl --user -u token-usage-insights.service -n 50 -f
systemctl --user restart token-usage-insights.service
systemctl --user stop token-usage-insights.service
```

macOS：

```bash
launchctl print gui/$(id -u)/com.tokenusageinsights
launchctl kickstart -k gui/$(id -u)/com.tokenusageinsights
launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.tokenusageinsights.plist
```

Windows PowerShell：

```powershell
# インストールディレクトリを解決（デフォルトは %LOCALAPPDATA%\TokenUsageInsights、またはタスク／ショートカットから動的取得）
$TaskName = if ($env:USERNAME) { "TokenUsageInsights_$env:USERNAME" } else { "TokenUsageInsights" }
$InstallDir = $null
$Task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if (-not $Task) {
    $Task = Get-ScheduledTask -TaskName "TokenUsageInsights" -ErrorAction SilentlyContinue
    if ($Task) {
        $TaskName = "TokenUsageInsights"
    }
}
if ($Task -and $Task.Actions) {
    foreach ($Action in @($Task.Actions)) {
        if ($Action.Arguments -match '(?i)-InstallDir(?:\s+|:)(?:"([^"]+)"|(\S+))') {
            $DetectedInstallDir = if ($Matches[1]) { $Matches[1] } else { $Matches[2] }
            $InstallDir = [Environment]::ExpandEnvironmentVariables($DetectedInstallDir)
            break
        } elseif ($Action.WorkingDirectory) {
            $InstallDir = $Action.WorkingDirectory
            break
        }
    }
}
$StartupShortcut = Join-Path ([Environment]::GetFolderPath('Startup')) "token-usage-insights.lnk"
if (!(Test-Path $StartupShortcut)) {
    $StartupShortcut = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Startup\token-usage-insights.lnk"
}
if (-not $InstallDir -and (Test-Path $StartupShortcut)) {
    $WshShell = New-Object -ComObject WScript.Shell
    $Shortcut = $WshShell.CreateShortcut($StartupShortcut)
    if ($Shortcut.Arguments -match '(?i)-InstallDir(?:\s+|:)(?:"([^"]+)"|(\S+))') {
        $DetectedInstallDir = if ($Matches[1]) { $Matches[1] } else { $Matches[2] }
        $InstallDir = [Environment]::ExpandEnvironmentVariables($DetectedInstallDir)
    } elseif ($Shortcut.WorkingDirectory) {
        $InstallDir = $Shortcut.WorkingDirectory
    }
}
if (-not $InstallDir) {
    $InstallDir = Join-Path $env:LOCALAPPDATA "TokenUsageInsights"
}
$TargetExe = "$InstallDir\token-usage-insights.exe".ToLowerInvariant().Replace('/', '\')
$EscapedDir = [regex]::Escape($InstallDir)

# サービス状態を確認（タスクスケジューラまたはバックグラウンドプロセス）
Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    ($_.CommandLine -like "*run-service.ps1*" -and $_.CommandLine -match "(?i)[\s`"'\\]$EscapedDir([\\`"'\s]|$)") -or
    ($_.ExecutablePath -and ($_.ExecutablePath.ToLowerInvariant().Replace('/', '\') -eq $TargetExe))
} | Select-Object ProcessId, Name, CommandLine

# ログをリアルタイム確認
Get-Content (Join-Path $InstallDir "logs\token-usage-insights.out.log") -Tail 50 -Wait

# サービスを再起動（このインストールディレクトリに限定、タスクスケジューラとスタートアップフォルダの両方に対応）
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    ($_.CommandLine -like "*run-service.ps1*" -and $_.CommandLine -match "(?i)[\s`"'\\]$EscapedDir([\\`"'\s]|$)") -or
    ($_.ExecutablePath -and ($_.ExecutablePath.ToLowerInvariant().Replace('/', '\') -eq $TargetExe))
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Start-ScheduledTask -TaskName $TaskName
} elseif (Test-Path $StartupShortcut) {
    Start-Process $StartupShortcut
}

# サービスを停止（このインストールディレクトリに限定）
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    ($_.CommandLine -like "*run-service.ps1*" -and $_.CommandLine -match "(?i)[\s`"'\\]$EscapedDir([\\`"'\s]|$)") -or
    ($_.ExecutablePath -and ($_.ExecutablePath.ToLowerInvariant().Replace('/', '\') -eq $TargetExe))
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# 常駐サービスを登録解除
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName "TokenUsageInsights" -Confirm:$false -ErrorAction SilentlyContinue
if (Test-Path $StartupShortcut) {
    Remove-Item $StartupShortcut -Force -ErrorAction SilentlyContinue
}
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    ($_.CommandLine -like "*run-service.ps1*" -and $_.CommandLine -match "(?i)[\s`"'\\]$EscapedDir([\\`"'\s]|$)") -or
    ($_.ExecutablePath -and ($_.ExecutablePath.ToLowerInvariant().Replace('/', '\') -eq $TargetExe))
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
```

* * *

## インストールオプションと手動インストール

GitHub Release では Linux、macOS、Windows 用のコンパイル済み実行ファイルを提供しています。インストールと実行に Rust や Cargo は必要ありません。

### 1 行インストーラーのオプション引数

`scripts/get.sh`（Linux / macOS）と `scripts/get.ps1`（Windows）は、プラットフォームと CPU アーキテクチャを自動判定し、最新（または指定した）Release から対応するアーカイブをダウンロードして展開し、パッケージ内の `install.sh` / `install.ps1` を呼び出します。手動のダウンロードや展開は不要です：

Linux / macOS：

```bash
curl -fsSL https://raw.githubusercontent.com/doggy8088/TokenUsageInsights/main/scripts/get.sh | bash
```

Linux（systemd user service）または macOS（launchd LaunchAgent）で常駐サービスも同時にインストールして有効化する場合：

```bash
curl -fsSL https://raw.githubusercontent.com/doggy8088/TokenUsageInsights/main/scripts/get.sh | bash -s -- --service
```

Windows PowerShell：

```powershell
irm https://raw.githubusercontent.com/doggy8088/TokenUsageInsights/main/scripts/get.ps1 | iex
```

Windows PowerShell で常駐サービスも同時にインストールして有効化する場合：

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/doggy8088/TokenUsageInsights/main/scripts/get.ps1))) -Service
```

インストール後に実行します（Linux/macOS では `bin_dir` が `PATH` に含まれることを確認してください。Windows では `.cmd` shim が作成されます）：

```bash
# ダッシュボードサービスの起動
token-usage-insights

# 新バージョンの確認
token-usage-insights update --check

# 最新バージョンへの自動更新（--force、--target-version にも対応）
token-usage-insights update
token-usage-insights update --force
token-usage-insights update --target-version v1.11.2
```

環境変数でバージョンとインストール先を指定できます（すべて任意）：

| 変数 | 対応プラットフォーム | 説明 |
| --- | --- | --- |
| `TOKEN_USAGE_INSIGHTS_VERSION` | Linux / macOS / Windows | `v1.11.2` のようなインストール対象の Release tag。デフォルトは `latest` |
| `TOKEN_USAGE_INSIGHTS_INSTALL_DIR` | Linux / macOS | `install.sh` に渡すインストールディレクトリ |
| `TOKEN_USAGE_INSIGHTS_BIN_DIR` | Linux / macOS | `install.sh` に渡す実行ファイルリンクディレクトリ |

Windows でインストール先、bin ディレクトリ、ポートをカスタマイズする場合は、先にスクリプトをダウンロードして引数付きで実行してください（`iex` パイプラインは引数に対応しません）：

```powershell
Invoke-WebRequest -Uri https://raw.githubusercontent.com/doggy8088/TokenUsageInsights/main/scripts/get.ps1 -OutFile get.ps1
.\get.ps1 -InstallDir 'D:\Apps\Token Usage Insights' -Port 3010
```

### 手動ダウンロードとインストール

リモートスクリプトを直接実行したくない場合は、対応プラットフォームのアーカイブを手動でダウンロードし、パッケージ内のインストールスクリプトを実行できます。各 Release アーカイブには次が含まれます：

- 単一プラットフォーム用の実行ファイル
- `static/` のフロントエンドアセット
- モデル料金表 `pricing.csv`
- `shell/` の Status Line およびサービススクリプト
- `scripts/` ディレクトリ（`install.sh`、`install.ps1`、`get.sh`、`get.ps1`、`run-service.ps1` を含む）
- README、LICENSE、VERSION

Linux または macOS：

```bash
tar -xzf token-usage-insights-<tag>-<target>.tar.gz
cd token-usage-insights-<tag>-<target>
./install.sh
```

Linux（systemd user service）または macOS（launchd LaunchAgent）で常駐サービスをインストールして有効化する場合：

```bash
./install.sh --service
```

Windows：

```powershell
Expand-Archive token-usage-insights-<tag>-x86_64-pc-windows-msvc.zip
cd token-usage-insights-<tag>-x86_64-pc-windows-msvc
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Windows でバックグラウンド常駐サービスをインストールして有効化する場合：

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Service
```

Windows のインストール先とポートをカスタマイズ：

```powershell
.\install.ps1 -InstallDir 'D:\Apps\Token Usage Insights' -BinDir "$HOME\bin" -Port 3010
```

### CI 検証

`Release` workflow は各ビルドで Linux、macOS、Windows 上の対応するインストールスクリプト（`install.sh` / `install.ps1`）を実行し、インストール後に実行ファイルを起動して次を確認します：

- 指定したポートでサービスが `/api/<assistant>/pricing` に応答する
- 応答内容がパッケージ内の `pricing.csv` を実際に読み込んでいる
- 新しい `INSIGHTS_DIR` が作成され、SQLite データベースが生成される

`get.sh` と `get.ps1` も各ビルド前に構文チェック（`bash -n` と PowerShell AST 解析）を受け、Release に公開されるバージョンが正常に実行できることを保証します。

### メンテナーによるリリース

Git tag をプッシュすると、GitHub Actions が対応する Release を自動作成します：

```bash
git tag vX.Y.Z
git push origin vX.Y.Z
```

* * *

## 旧データの移行

以前に次のスタンドアロンプロジェクトを使用していた場合、本プロジェクトの起動時に古い SQLite データの移行を自動的に試みます：

- `~/.gemini/antigravity-cli/antigravity_cli_token_insights.db`
- `~/.copilot/copilot_cli_token_insights.db`
- `~/.codex/codex_cli_token_insights.db`

移行に成功すると、古いデータベースは `.bak` にリネームされます。

データ移行が完了したことを確認したら、旧サービスを停止できます：

```bash
systemctl --user stop copilot-cli-token-insights.service
systemctl --user disable copilot-cli-token-insights.service
systemctl --user stop antigravity-cli-token-insights.service
systemctl --user disable antigravity-cli-token-insights.service
systemctl --user stop codex-cli-token-insights.service
systemctl --user disable codex-cli-token-insights.service

rm -f ~/.config/systemd/user/copilot-cli-token-insights.service
rm -f ~/.config/systemd/user/antigravity-cli-token-insights.service
rm -f ~/.config/systemd/user/codex-cli-token-insights.service

systemctl --user daemon-reload
systemctl --user reset-failed
```

* * *

## トラブルシューティング

### ダッシュボードにデータがない

ツールごとにデータソースが存在するか確認します：

```bash
ls ~/.gemini/antigravity-cli/brain
ls ~/.copilot/usage
ls ~/.copilot/data.db ~/.copilot/session-store.db
ls ~/.codex/sessions
ls ~/.codex/archived_sessions
ls ~/.claude/projects
ls ~/.cursor/projects
ls ~/.grok/sessions
ls ~/.pi/agent/sessions
ls ~/.omp/agent/sessions
ls ~/.local/share/muse/sessions
```

Copilot CLI では、`settings.json` に `statusLine` が設定され、スクリプトに実行権限があることも確認してください。

Windows PowerShell ではネイティブデータディレクトリを直接確認できます：

```powershell
Get-ChildItem "$env:USERPROFILE\.gemini\antigravity-cli\brain"
Get-ChildItem "$env:USERPROFILE\.copilot\usage"
Get-ChildItem "$env:USERPROFILE\.copilot\data.db", "$env:USERPROFILE\.copilot\session-store.db"
Get-ChildItem "$env:USERPROFILE\.codex\sessions"
Get-ChildItem "$env:USERPROFILE\.codex\archived_sessions"
Get-ChildItem "$env:USERPROFILE\.claude\projects"
Get-ChildItem "$env:USERPROFILE\.cursor\projects"
Get-ChildItem "$env:USERPROFILE\.grok\sessions"
Get-ChildItem "$env:USERPROFILE\.pi\agent\sessions"
Get-ChildItem "$env:USERPROFILE\.omp\agent\sessions"
Get-ChildItem "$env:USERPROFILE\.local\share\muse\sessions"
```

### データソースのフォルダパスを変更した場合

パス変更後に使用量が二重計上されるかは、その Agent の行の身元にディレクトリが含まれるかで決まります。

| Agent | パス変更後 | 対処 |
| --- | --- | --- |
| Claude Code、Codex、Cursor、Copilot Chat（VS Code） | **二重計上しません**。行の身元はセッション名または rollout ファイル名のみで、新しいパスは同じ行を上書きします。 | 主ソースのパス変更後に旧セッション詳細が開けない場合は `reset --agent <name> --mode cache` で修復します。 |
| Antigravity（CLI / App）、Copilot App、Copilot の呼び出し単位の行 | **二重計上します**。これらの行は `source_dir_key` にディレクトリを含むため、旧パスの行は新パスの同期では削除されません。 | `sources` で確認し、`reset --agent <name> --mode rows --source-dir <旧パス> --yes` で削除します。 |
| Grok、Pi、OMP、Muse、MiniMax Code | 二重計上はしませんが、同期が一意キー競合を報告し続けて再試行します。 | `reset --agent <name> --mode rows --yes` で再構築します。 |

`sources` は、どの設定済みルートにも属さない行を「設定されたルート外の行」として表示します。パス変更後に整理すべき残骸はここに現れます。

手動の代替手段：サービスを停止して `~/.token-usage-insights/token_usage_insights.db`（`-wal`、`-shm` を含む）を削除します。ただし**インポートしたデータ**とインポートバッチも失われ、ソース側に控えはないため、事前に `export-all` を実行してください。

### Status Line スクリプトを実行できない （Copilot CLI または任意の従来の Antigravity 収集スクリプト）

```bash
command -v jq
chmod +x ~/.gemini/antigravity-cli/statusline-token.sh
chmod +x ~/.copilot/statusline-token.sh
```

Status Line スクリプトは CLI から渡される JSON の解析に `jq` を使用します。

上記の `jq` 要件は `.sh` collector のみに適用されます。Windows の `.ps1` collector は次のコマンドでテストできます。バックスラッシュや空白を含むパスもネイティブに処理します：

```powershell
Write-Output '{}' | powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\antigravity-cli\statusline-token.ps1" -Assistant antigravity
```

Windows の `settings.json` にはダッシュボードのセットアップ画面が生成した `command` をそのまま使ってください。パスは `/` 区切りで、引用符は付けません。例：

```json
"command": "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:/Users/YOUR_NAME/.gemini/antigravity-cli/statusline-token.ps1 -Assistant antigravity"
```

Antigravity CLI と Copilot CLI は `command` を空白で分割してシェルを介さず直接実行します。パスを `\"...\"` で囲んだり `\\` を残したりすると、`powershell.exe -File` に引用符付きのパスが渡されスクリプトが見つかりません。スクリプトのパスに空白、`&`、非 ASCII 文字など、分割されたり `cmd.exe` に解釈されたりする可能性のある文字が含まれる場合、ダッシュボードは `-EncodedCommand <Base64>` 形式（`& '<path>' -Assistant antigravity` の UTF-16LE Base64）を生成します。これはどのホストでも単一の安全なトークンになります。

### 設定ファイルの JSON 形式が不正

```bash
jq . ~/.gemini/antigravity-cli/settings.json
jq . ~/.copilot/settings.json
```

他の設定がある場合は、ファイル全体を配列や単なる文字列に置き換えず、`statusLine` オブジェクトを統合してください。

### `localhost:3003` に接続できない

```bash
PORT=3010 "$HOME/.local/bin/token-usage-insights"
```

別のポートを使用する場合は、対応する URL を開きます。例：

```text
http://localhost:3010
```

* * *

## 開発コマンド

このセクションはソースコードを変更またはビルドする開発者向けです。通常の利用では前述の 1 行インストールコマンドを使用してください。

```bash
git clone https://github.com/doggy8088/TokenUsageInsights.git
cd TokenUsageInsights
cargo fmt
cargo test
cargo clippy --all-targets --all-features
cargo build --release
./target/release/token-usage-insights
```

インストーラースクリプトの systemd ユニットテストに systemd は不要です。`uname` と `systemctl` をスタブに置き換え、一時ディレクトリ内で `scripts/install.sh --service` を実行してから、生成されたユニット（`WorkingDirectory` に引用符が付かないこと、規格子がエスケープされることを含む）を検査します。

```bash
bash tests/install-systemd.test.sh
```

* * *

## プロジェクトファイル

```text
src/                 Rust 後端、API、SQLite 同步、價格與時間軸解析
static/              前端 HTML、JavaScript、CSS 與圖片資產
shell/               Bash/PowerShell Status Line collector 與 systemd 服務範本
scripts/             Linux/macOS、Windows 安裝與 Windows smoke test
pricing.csv          模型價格表，本地估算費用依此檔案載入
```

* * *

## スクリーンショット

![Token 戦情室の日次ダッシュボード](screenshots/codex-daily-2026-07-07-desktop-chrome.png)

![Token 戦情室の月次ダッシュボード](screenshots/codex-daily-2026-07-07.png)

![Token 戦情室の Session タイムライン](screenshots/codex-daily-2026-07-07-desktop-chrome.png)
