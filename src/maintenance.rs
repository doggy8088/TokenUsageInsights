//! 來源診斷（`sources`）與快取重置（`reset`）的資料存取層。
//!
//! 這一層刻意集中所有判斷，`cli.rs` 只負責參數解析與輸出，符合專案「handler 薄、
//! 資料存取下沉」的慣例。兩個子命令都不改任何 collector 的身分規則，也不改 schema。

use crate::config::{absolute_root, Harness, SourceConfig};
use crate::db;
use rusqlite::{params, params_from_iter, Connection, TransactionBehavior};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

/// 看板支援的 assistant 識別碼；順序即 `sources` 表格的預設輸出順序。
pub(crate) const SUPPORTED_ASSISTANTS: [&str; 10] = [
    "antigravity",
    "copilot",
    "codex",
    "claude",
    "cursor",
    "grok",
    "pi",
    "omp",
    "muse",
    "mcode",
];

/// 一個 assistant 可能對應多個 collector 根目錄：Antigravity CLI/App 分開，
/// Copilot CLI/App 共用家目錄，VS Code Chat 另外存放。
fn harnesses_for(assistant: &str) -> &'static [Harness] {
    match assistant {
        "antigravity" => &[Harness::Antigravity, Harness::AntigravityApp],
        "copilot" => &[Harness::Copilot, Harness::CopilotApp, Harness::Vscode],
        "codex" => &[Harness::Codex],
        "claude" => &[Harness::Claude],
        "cursor" => &[Harness::Cursor],
        "grok" => &[Harness::Grok],
        "pi" => &[Harness::Pi],
        "omp" => &[Harness::Omp],
        "muse" => &[Harness::Muse],
        "mcode" => &[Harness::Mcode],
        _ => &[],
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum ResetMode {
    /// 只清逐字稿游標後重建；不刪任何列。
    Cache,
    /// 刪除本機收集的列，保留匯入資料。
    Rows,
    /// 連匯入資料與匯入批次一起刪除。
    All,
}

impl ResetMode {
    pub(crate) fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "cache" => Some(Self::Cache),
            "rows" => Some(Self::Rows),
            "all" => Some(Self::All),
            _ => None,
        }
    }

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Cache => "cache",
            Self::Rows => "rows",
            Self::All => "all",
        }
    }

    pub(crate) fn deletes_rows(self) -> bool {
        matches!(self, Self::Rows | Self::All)
    }

    /// Hook 游標（`usage-YYYY-MM-DD.jsonl`）與逐筆列之間存在覆蓋認領關係：
    /// 只清游標卻保留列時，重讀舊 hook 檔會把已拆分的每日聚合寫回來，變成重複計算。
    /// 因此只有在列真的被刪掉（`rows` / `all`）時才連 hook 游標一起清。
    pub(crate) fn clears_hook_cursors(self) -> bool {
        self.deletes_rows()
    }
}

#[derive(Clone, Debug, Default)]
pub(crate) struct ResetScope {
    /// `None` 代表全部 agent（`--all-agents`）。
    pub(crate) assistants: Option<Vec<String>>,
    /// 只允許搭配 `ResetMode::Rows`，用來精準清除某個舊來源目錄的殘留列。
    pub(crate) source_dir: Option<PathBuf>,
}

impl ResetScope {
    pub(crate) fn includes(&self, assistant: &str) -> bool {
        match &self.assistants {
            None => true,
            Some(list) => list.iter().any(|name| name == assistant),
        }
    }

    /// `--source-dir` 只有在列真的會被刪除時才有意義；搭配 `cache` 會清掉游標卻
    /// 留下目標目錄的列，結果是「看起來重置了但資料還在」，因此直接視為用法錯誤。
    pub(crate) fn validate(&self, mode: ResetMode) -> Result<(), String> {
        if self.source_dir.is_some() && mode != ResetMode::Rows {
            return Err(format!(
                "--source-dir 只能搭配 --mode rows（目前為 --mode {}）",
                mode.as_str()
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Default)]
pub(crate) struct ResetReport {
    pub(crate) usage_rows_before: i64,
    pub(crate) usage_rows_after: i64,
    pub(crate) usage_rows_deleted: usize,
    pub(crate) import_rows_kept: i64,
    pub(crate) import_rows_deleted: i64,
    pub(crate) cursor_keys_deleted: usize,
    pub(crate) cursor_keys_kept_hook: usize,
    pub(crate) cursor_keys_kept_migration: usize,
    pub(crate) source_dirs_deleted: usize,
    pub(crate) import_batches_deleted: usize,
}

/// `--source-dir` 解析結果。
struct SourceDirScope {
    dir: PathBuf,
    /// 已登錄的 `source_dir_key` 原值；**不可自行重算**，因為各 collector 產生 key 的
    /// 方式不同（Antigravity 用 `absolute_root`、Copilot App 用 `canonicalize`），
    /// 同一個目錄在 symlink 或尾端斜線的情況下可能得到不同 hex。
    keys: Vec<String>,
}

fn resolve_source_dir(conn: &Connection, dir: &Path) -> Result<SourceDirScope, String> {
    let target = absolute_root(dir);
    let mut keys = Vec::new();
    for (_assistant, _kind, key, registered) in db::list_usage_source_directories(conn)? {
        if absolute_root(&registered) == target {
            keys.push(key);
        }
    }
    keys.sort();
    keys.dedup();
    Ok(SourceDirScope { dir: target, keys })
}

/// `--source-dir` 是否對得上任何已登錄的來源目錄。對不上時呼叫端必須要求 `--agent`，
/// 因為此時只能用 `transcript_path` 前綴比對，範圍無法收斂到單一 agent。
pub(crate) fn source_dir_is_registered(conn: &Connection, dir: &Path) -> Result<bool, String> {
    Ok(!resolve_source_dir(conn, dir)?.keys.is_empty())
}

fn count_usage_rows(
    conn: &Connection,
    conditions: &[String],
    values: &[String],
) -> Result<i64, String> {
    let mut sql = String::from("SELECT COUNT(*) FROM usage_entries");
    if !conditions.is_empty() {
        sql.push_str(" WHERE ");
        sql.push_str(&conditions.join(" AND "));
    }
    conn.query_row(&sql, params_from_iter(values.iter()), |row| row.get(0))
        .map_err(|error| format!("計算使用量筆數失敗: {error}"))
}

fn delete_usage_rows(
    conn: &Connection,
    conditions: &[String],
    values: &[String],
) -> Result<usize, String> {
    let mut sql = String::from("DELETE FROM usage_entries");
    if !conditions.is_empty() {
        sql.push_str(" WHERE ");
        sql.push_str(&conditions.join(" AND "));
    }
    conn.execute(&sql, params_from_iter(values.iter()))
        .map_err(|error| format!("刪除使用量筆數失敗: {error}"))
}

/// 建立 agent 範圍條件（`assistant_type IN (...)` 與 `--source-dir` 的目錄條件）。
///
/// 目錄條件刻意用 `substr` 加分隔符邊界比對，而不是 `LIKE`：
/// `LIKE` 會把 `transcript_path` 內的 `%` / `_` 當成萬用字元，且 `/a/b` 會誤中 `/a/bc`。
fn agent_conditions(
    scope: &ResetScope,
    dir_scope: Option<&SourceDirScope>,
) -> (Vec<String>, Vec<String>) {
    let mut conditions = Vec::new();
    let mut values = Vec::new();

    if let Some(assistants) = &scope.assistants {
        let placeholders = vec!["?"; assistants.len()].join(", ");
        conditions.push(format!("assistant_type IN ({placeholders})"));
        values.extend(assistants.iter().cloned());
    }

    if let Some(dir_scope) = dir_scope {
        let mut alternatives = Vec::new();
        if !dir_scope.keys.is_empty() {
            let placeholders = vec!["?"; dir_scope.keys.len()].join(", ");
            alternatives.push(format!("source_dir_key IN ({placeholders})"));
            values.extend(dir_scope.keys.iter().cloned());
        }
        // `'\'` 在 SQLite 是單一字元字串（SQLite 沒有反斜線跳脫），
        // 因此這裡同時涵蓋 Unix 與 Windows 的路徑分隔符。
        let dir = dir_scope.dir.to_string_lossy().to_string();
        alternatives.push(
            "(source_dir_key IS NULL
              AND substr(transcript_path, 1, length(?)) = ?
              AND (length(transcript_path) = length(?)
                   OR substr(transcript_path, length(?) + 1, 1) IN ('/', '\\')))"
                .to_string(),
        );
        values.push(dir.clone());
        values.push(dir.clone());
        values.push(dir.clone());
        values.push(dir);
        conditions.push(format!("({})", alternatives.join(" OR ")));
    }

    (conditions, values)
}

/// Hook 游標的檔名形狀：`usage-YYYY-MM-DD.jsonl`（Status Line / hook 的每日聚合）。
fn is_hook_cursor_key(key: &str) -> bool {
    let Some(relative) = key.rsplit(':').next() else {
        return false;
    };
    let file_name = relative.rsplit(['/', '\\']).next().unwrap_or(relative);
    file_name.starts_with("usage-") && file_name.ends_with(".jsonl")
}

/// 執行重置。`dry_run` 仍然會在同一個交易內完成所有刪除以取得真實筆數，
/// 但最後 rollback，因此不會留下任何變更。
pub(crate) fn reset_cached_usage(
    conn: &mut Connection,
    mode: ResetMode,
    scope: &ResetScope,
    dry_run: bool,
) -> Result<ResetReport, String> {
    scope.validate(mode)?;
    let dir_scope = match &scope.source_dir {
        Some(dir) => Some(resolve_source_dir(conn, dir)?),
        None => None,
    };

    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| format!("開始重置交易失敗: {error}"))?;

    let (conditions, values) = agent_conditions(scope, dir_scope.as_ref());
    let mut import_conditions = conditions.clone();
    import_conditions
        .push("(import_source_id IS NOT NULL OR import_batch_id IS NOT NULL)".to_string());

    let usage_rows_before = count_usage_rows(&tx, &conditions, &values)?;
    let import_rows_before = count_usage_rows(&tx, &import_conditions, &values)?;

    let mut report = ResetReport {
        usage_rows_before,
        ..ResetReport::default()
    };

    // 1. 依模式刪除用量列。
    if mode.deletes_rows() {
        let mut delete_conditions = conditions.clone();
        if mode == ResetMode::Rows {
            delete_conditions.push("import_source_id IS NULL".to_string());
            delete_conditions.push("import_batch_id IS NULL".to_string());
        }
        report.usage_rows_deleted = delete_usage_rows(&tx, &delete_conditions, &values)?;
    }

    // 2. 分類並刪除同步游標。`migration:` 是一次性資料修復閘門，任何模式都保留
    //    （例如 `migration:antigravity_user_request_names` 未設定時會刪掉全部
    //    antigravity 列），因此絕不能當成一般游標清掉。
    let cursor_keys: Vec<String> = {
        let mut stmt = tx
            .prepare("SELECT filename FROM sync_state ORDER BY filename")
            .map_err(|error| format!("讀取同步游標失敗: {error}"))?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|error| format!("讀取同步游標失敗: {error}"))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("讀取同步游標失敗: {error}"))?
    };

    let mut cursor_keys_to_delete = Vec::new();
    for key in cursor_keys {
        if key.starts_with("migration:") {
            report.cursor_keys_kept_migration += 1;
            continue;
        }
        // 未指定 --agent 時清掉所有非 migration 游標，不依賴前綴對照表，
        // 這樣未來新增的 collector 也不會被漏清。
        let in_scope = match &scope.assistants {
            None => true,
            Some(_) => db::sync_state_owner(&key).is_some_and(|owner| scope.includes(owner)),
        };
        if !in_scope {
            continue;
        }
        if is_hook_cursor_key(&key) && !mode.clears_hook_cursors() {
            report.cursor_keys_kept_hook += 1;
            continue;
        }
        cursor_keys_to_delete.push(key);
    }
    for key in &cursor_keys_to_delete {
        tx.execute("DELETE FROM sync_state WHERE filename = ?", params![key])
            .map_err(|error| format!("刪除同步游標失敗: {error}"))?;
    }
    report.cursor_keys_deleted = cursor_keys_to_delete.len();

    // 3. 來源目錄登錄只在列真的被刪除時跟著清。`cache` 模式保留列，
    //    若同時刪掉登錄，`sources` 與會話明細就無法把 `source_dir_key` 解回路徑。
    if mode.deletes_rows() {
        let mut dir_conditions = Vec::new();
        let mut dir_values: Vec<String> = Vec::new();
        if let Some(assistants) = &scope.assistants {
            let placeholders = vec!["?"; assistants.len()].join(", ");
            dir_conditions.push(format!("assistant_type IN ({placeholders})"));
            dir_values.extend(assistants.iter().cloned());
        }
        if let Some(dir_scope) = dir_scope.as_ref() {
            if dir_scope.keys.is_empty() {
                // 沒有已登錄的 key，代表這個目錄本來就沒有任何登錄列可刪。
                dir_conditions.push("1 = 0".to_string());
            } else {
                let placeholders = vec!["?"; dir_scope.keys.len()].join(", ");
                dir_conditions.push(format!("source_dir_key IN ({placeholders})"));
                dir_values.extend(dir_scope.keys.iter().cloned());
            }
        }
        let mut sql = String::from("DELETE FROM usage_source_directories");
        if !dir_conditions.is_empty() {
            sql.push_str(" WHERE ");
            sql.push_str(&dir_conditions.join(" AND "));
        }
        report.source_dirs_deleted = tx
            .execute(&sql, params_from_iter(dir_values.iter()))
            .map_err(|error| format!("刪除來源目錄登錄失敗: {error}"))?;
    }

    // 4. 匯入批次只跟著 `all` 模式刪除；`cache` / `rows` 一律保留匯入資料。
    if mode == ResetMode::All {
        report.import_batches_deleted = match &scope.assistants {
            None => tx
                .execute("DELETE FROM import_batches", [])
                .map_err(|error| format!("刪除匯入批次失敗: {error}"))?,
            Some(assistants) => {
                let placeholders = vec!["?"; assistants.len()].join(", ");
                let sql =
                    format!("DELETE FROM import_batches WHERE assistant_type IN ({placeholders})");
                tx.execute(&sql, params_from_iter(assistants.iter()))
                    .map_err(|error| format!("刪除匯入批次失敗: {error}"))?
            }
        };
    }

    let usage_rows_after = count_usage_rows(&tx, &conditions, &values)?;
    let import_rows_after = count_usage_rows(&tx, &import_conditions, &values)?;

    if dry_run {
        tx.rollback()
            .map_err(|error| format!("取消重置交易失敗: {error}"))?;
        report.usage_rows_after = usage_rows_before;
        report.import_rows_kept = import_rows_before;
        report.import_rows_deleted = 0;
    } else {
        tx.commit()
            .map_err(|error| format!("提交重置交易失敗: {error}"))?;
        report.usage_rows_after = usage_rows_after;
        report.import_rows_kept = import_rows_after;
        report.import_rows_deleted = import_rows_before - import_rows_after;
    }

    Ok(report)
}

#[derive(Debug)]
pub(crate) struct SourceUsageRow {
    pub(crate) assistant: String,
    pub(crate) source_kind: String,
    /// 給使用者看的根目錄字串；未登錄 key 時是佔位說明而不是路徑。
    pub(crate) label: String,
    pub(crate) rows: usize,
    pub(crate) sessions: usize,
    pub(crate) exists: bool,
    pub(crate) configured: bool,
    pub(crate) registered: bool,
}

#[derive(Debug)]
pub(crate) struct UnconfiguredBucket {
    pub(crate) assistant: String,
    pub(crate) rows: usize,
    /// 逐字稿所在目錄與筆數，依筆數由多到少排序。
    pub(crate) dirs: Vec<(PathBuf, usize)>,
}

#[derive(Default)]
struct Bucket {
    rows: usize,
    sessions: BTreeSet<(String, String)>,
    root: Option<PathBuf>,
    configured: bool,
    registered: bool,
}

fn match_configured_root<'a>(transcript: &Path, roots: &'a [PathBuf]) -> Option<&'a Path> {
    roots
        .iter()
        .filter(|root| transcript.starts_with(root))
        .max_by_key(|root| root.components().count())
        .map(|root| root.as_path())
}

fn transcript_parent(transcript: &str) -> PathBuf {
    Path::new(transcript)
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_default()
}

fn record_unconfigured(
    unconfigured: &mut BTreeMap<String, (usize, BTreeMap<PathBuf, usize>)>,
    assistant: &str,
    parent: PathBuf,
) {
    let entry = unconfigured.entry(assistant.to_string()).or_default();
    entry.0 += 1;
    *entry.1.entry(parent).or_insert(0) += 1;
}

/// 列出目前資料庫內的來源分佈。
///
/// 逐筆串流 `usage_entries` 並在 Rust 端聚合，而不是用 SQL `LIKE` 比對路徑：
/// `LIKE` 會把路徑內的 `%` / `_` 當成萬用字元，且 `Path::starts_with` 天然以
/// 路徑元件為邊界（`/a/b` 不會匹配 `/a/bc`）。
pub(crate) fn list_sources(
    conn: &Connection,
    assistants: Option<&[String]>,
) -> Result<(Vec<SourceUsageRow>, Vec<UnconfiguredBucket>), String> {
    let config = SourceConfig::load()?;
    let scope: Vec<&str> = match assistants {
        Some(list) => SUPPORTED_ASSISTANTS
            .iter()
            .copied()
            .filter(|name| list.iter().any(|value| value == name))
            .collect(),
        None => SUPPORTED_ASSISTANTS.to_vec(),
    };

    // 已設定的來源根目錄（含平台預設家目錄與 additional_sources）。
    let mut configured_roots: BTreeMap<&str, Vec<PathBuf>> = BTreeMap::new();
    for assistant in &scope {
        let mut seen = HashSet::new();
        let mut roots = Vec::new();
        for harness in harnesses_for(assistant) {
            for root in config.roots(*harness) {
                let root = absolute_root(&root);
                if seen.insert(root.clone()) {
                    roots.push(root);
                }
            }
        }
        configured_roots.insert(assistant, roots);
    }

    // 已登錄的 source_dir_key → 實際目錄。
    let mut registry: HashMap<(String, String, String), PathBuf> = HashMap::new();
    for (assistant, kind, key, dir) in db::list_usage_source_directories(conn)? {
        registry.insert((assistant, kind, key), dir);
    }

    let mut buckets: BTreeMap<(String, String, String), Bucket> = BTreeMap::new();
    let mut unconfigured: BTreeMap<String, (usize, BTreeMap<PathBuf, usize>)> = BTreeMap::new();
    // 已出現過的 (assistant, 根目錄字串)，避免為同一個根目錄再補一列 0 筆的列。
    let mut seen_roots: BTreeSet<(String, String)> = BTreeSet::new();

    {
        let mut stmt = conn
            .prepare(
                "SELECT assistant_type, source_kind, source_dir_key, session_id,
                        COALESCE(parent_session_id, ''), transcript_path
                 FROM usage_entries",
            )
            .map_err(|error| format!("讀取使用量來源失敗: {error}"))?;
        let mut rows = stmt
            .query([])
            .map_err(|error| format!("讀取使用量來源失敗: {error}"))?;
        while let Some(row) = rows
            .next()
            .map_err(|error| format!("讀取使用量來源失敗: {error}"))?
        {
            let assistant: String = row.get(0).map_err(|error| error.to_string())?;
            if !scope.iter().any(|name| *name == assistant) {
                continue;
            }
            let source_kind: String = row.get(1).map_err(|error| error.to_string())?;
            let dir_key: Option<String> = row.get(2).map_err(|error| error.to_string())?;
            let session_id: String = row.get(3).map_err(|error| error.to_string())?;
            let parent_session_id: String = row.get(4).map_err(|error| error.to_string())?;
            let transcript: Option<String> = row.get(5).map_err(|error| error.to_string())?;
            let roots = configured_roots
                .get(assistant.as_str())
                .cloned()
                .unwrap_or_default();

            // 這一列屬於哪個顯示 bucket；`None` 代表落在「未設定路徑」。
            let placement: Option<(String, String, Option<PathBuf>, bool, bool)> = match &dir_key {
                Some(key) => {
                    match registry.get(&(assistant.clone(), source_kind.clone(), key.clone())) {
                        Some(dir) => {
                            let normalized = absolute_root(dir);
                            let configured =
                                roots.iter().any(|root| absolute_root(root) == normalized);
                            let label = dir.to_string_lossy().to_string();
                            seen_roots.insert((assistant.clone(), label.clone()));
                            Some((
                                label,
                                source_kind.clone(),
                                Some(dir.clone()),
                                configured,
                                true,
                            ))
                        }
                        None => Some((
                            format!("(未登錄 key: {key})"),
                            source_kind.clone(),
                            None,
                            false,
                            false,
                        )),
                    }
                }
                None => match transcript.as_deref() {
                    Some(transcript) => {
                        match match_configured_root(Path::new(transcript), &roots) {
                            Some(root) => {
                                let label = root.to_string_lossy().to_string();
                                seen_roots.insert((assistant.clone(), label.clone()));
                                Some((
                                    label,
                                    source_kind.clone(),
                                    Some(root.to_path_buf()),
                                    true,
                                    false,
                                ))
                            }
                            None => {
                                record_unconfigured(
                                    &mut unconfigured,
                                    &assistant,
                                    transcript_parent(transcript),
                                );
                                None
                            }
                        }
                    }
                    None => {
                        record_unconfigured(&mut unconfigured, &assistant, PathBuf::new());
                        None
                    }
                },
            };

            let Some((label, kind, root, configured, registered)) = placement else {
                continue;
            };
            let bucket = buckets.entry((assistant, kind, label)).or_default();
            bucket.rows += 1;
            bucket.sessions.insert((session_id, parent_session_id));
            bucket.root = root;
            bucket.configured |= configured;
            bucket.registered |= registered;
        }
    }

    // 已設定但完全沒有資料的根目錄也要列出來：使用者剛換路徑時，
    // 這是確認「新路徑有沒有被讀到」最快的方法。
    for (assistant, roots) in &configured_roots {
        for root in roots {
            let label = root.to_string_lossy().to_string();
            if seen_roots.contains(&((*assistant).to_string(), label.clone())) {
                continue;
            }
            let bucket = buckets
                .entry(((*assistant).to_string(), "-".to_string(), label))
                .or_default();
            bucket.root = Some(root.clone());
            bucket.configured = true;
        }
    }

    let rows = buckets
        .into_iter()
        .map(|((assistant, source_kind, label), bucket)| SourceUsageRow {
            assistant,
            source_kind,
            label,
            rows: bucket.rows,
            sessions: bucket.sessions.len(),
            exists: bucket
                .root
                .as_ref()
                .map(|root| root.exists())
                .unwrap_or(false),
            configured: bucket.configured,
            registered: bucket.registered,
        })
        .collect();

    let unconfigured = unconfigured
        .into_iter()
        .map(|(assistant, (rows, dirs))| {
            let mut dirs: Vec<(PathBuf, usize)> = dirs.into_iter().collect();
            dirs.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| left.0.cmp(&right.0)));
            UnconfiguredBucket {
                assistant,
                rows,
                dirs,
            }
        })
        .collect();

    Ok((rows, unconfigured))
}

/// 目前是否有看板服務在跑（讀 `<INSIGHTS_DIR>/.server.pid`）。
pub(crate) fn running_server_pid() -> Option<u32> {
    running_server_pid_at(&db::get_insights_dir().join(".server.pid"))
}

fn running_server_pid_at(path: &Path) -> Option<u32> {
    let raw = std::fs::read_to_string(path).ok()?;
    let pid = raw.trim().parse::<u32>().ok()?;
    crate::updater::is_process_alive(pid).then_some(pid)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        db::init_db(&conn).unwrap();
        conn
    }

    /// 建立真實存在的暫存目錄，並回傳 `absolute_root` 正規化後的路徑。
    ///
    /// `--source-dir` 的比對基準是 `absolute_root`，而 production 的 `transcript_path`
    /// 也都是真實絕對路徑。若測試改寫死 POSIX 字串（`/tmp/...`），Windows 上
    /// `Path::is_absolute()` 回 false，`absolute_root` 會把它接上 cwd，前綴比對就
    /// 永遠對不上，測試會以和平常不同的原因失敗。
    fn temp_dir(tag: &str) -> PathBuf {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("tui-maint-{}-{unique}-{tag}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        absolute_root(&dir)
    }

    #[allow(clippy::too_many_arguments)]
    fn insert_row(
        conn: &Connection,
        assistant: &str,
        source_kind: &str,
        session_id: &str,
        transcript: Option<&str>,
        dir_key: Option<&str>,
        import_batch: Option<&str>,
    ) {
        conn.execute(
            "INSERT INTO usage_entries (
                assistant_type, timestamp, date, session_id, transcript_path,
                turn_no, source_kind, source_dir_key, import_source_id, import_batch_id
             ) VALUES (?, '2026-01-01T00:00:00Z', '2026-01-01', ?, ?, 0, ?, ?, ?, ?)",
            params![
                assistant,
                session_id,
                transcript,
                source_kind,
                dir_key,
                import_batch,
                import_batch
            ],
        )
        .unwrap();
    }

    fn insert_batch(conn: &Connection, id: &str, assistant: &str) {
        conn.execute(
            "INSERT INTO import_batches (
                id, assistant_type, import_date, total_records, imported_records,
                skipped_duplicates, created_at
             ) VALUES (?, ?, '2026-01-01', 1, 1, 0, 0)",
            params![id, assistant],
        )
        .unwrap();
    }

    /// 與 `db.rs` 的 `encode_registered_path` 相同的編碼；測試不能直接呼叫私有函式。
    #[cfg(unix)]
    fn registered_path_bytes(path: &Path) -> Vec<u8> {
        use std::os::unix::ffi::OsStrExt;
        path.as_os_str().as_bytes().to_vec()
    }

    #[cfg(windows)]
    fn registered_path_bytes(path: &Path) -> Vec<u8> {
        use std::os::windows::ffi::OsStrExt;
        path.as_os_str()
            .encode_wide()
            .flat_map(u16::to_le_bytes)
            .collect()
    }

    fn register_dir(conn: &Connection, assistant: &str, kind: &str, key: &str, dir: &str) {
        conn.execute(
            "INSERT OR REPLACE INTO usage_source_directories (
                assistant_type, source_kind, source_dir_key, dir_path
             ) VALUES (?, ?, ?, ?)",
            params![assistant, kind, key, registered_path_bytes(Path::new(dir))],
        )
        .unwrap();
    }

    fn set_cursor(conn: &Connection, key: &str) {
        conn.execute(
            "INSERT OR REPLACE INTO sync_state (filename, last_synced_size, last_synced_time)
             VALUES (?, 1, 0)",
            params![key],
        )
        .unwrap();
    }

    fn cursor_keys(conn: &Connection) -> Vec<String> {
        let mut stmt = conn.prepare("SELECT filename FROM sync_state").unwrap();
        stmt.query_map([], |row| row.get::<_, String>(0))
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap()
    }

    fn session_ids(conn: &Connection) -> Vec<String> {
        let mut stmt = conn
            .prepare("SELECT session_id FROM usage_entries ORDER BY session_id")
            .unwrap();
        stmt.query_map([], |row| row.get::<_, String>(0))
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap()
    }

    fn scoped(assistant: &str) -> ResetScope {
        ResetScope {
            assistants: Some(vec![assistant.to_string()]),
            source_dir: None,
        }
    }

    #[test]
    fn cache_mode_keeps_rows_and_imports_but_clears_transcript_cursors() {
        let mut conn = test_conn();
        insert_row(
            &conn,
            "claude",
            "legacy",
            "sess-local",
            Some("/old/root/projects/p/sess-local.jsonl"),
            None,
            None,
        );
        insert_row(
            &conn,
            "claude",
            "legacy",
            "sess-import",
            None,
            None,
            Some("batch-1"),
        );
        set_cursor(&conn, "claude:projects/p/sess-local.jsonl");
        set_cursor(&conn, "claude:usage-2026-01-01.jsonl");
        set_cursor(&conn, "migration:claude_parser_v1");
        set_cursor(&conn, "codex:sessions/rollout-a.jsonl");

        let report = reset_cached_usage(&mut conn, ResetMode::Cache, &scoped("claude"), false)
            .expect("cache reset should succeed");

        assert_eq!(report.usage_rows_deleted, 0);
        assert_eq!(report.usage_rows_before, 2);
        assert_eq!(report.usage_rows_after, 2);
        assert_eq!(report.import_rows_kept, 1);
        assert_eq!(report.import_rows_deleted, 0);
        assert_eq!(report.cursor_keys_deleted, 1);
        assert_eq!(report.cursor_keys_kept_hook, 1);
        assert!(report.cursor_keys_kept_migration >= 1);

        let keys = cursor_keys(&conn);
        assert!(keys.contains(&"claude:usage-2026-01-01.jsonl".to_string()));
        assert!(keys.contains(&"migration:claude_parser_v1".to_string()));
        // 未列入範圍的 agent 游標必須原封不動。
        assert!(keys.contains(&"codex:sessions/rollout-a.jsonl".to_string()));
        assert!(!keys.contains(&"claude:projects/p/sess-local.jsonl".to_string()));
        // cache 模式保留列，來源目錄登錄也必須保留。
        assert_eq!(report.source_dirs_deleted, 0);
        assert_eq!(session_ids(&conn).len(), 2);
    }

    #[test]
    fn rows_mode_clears_hook_cursors_and_keeps_imports() {
        let mut conn = test_conn();
        insert_row(
            &conn,
            "claude",
            "legacy",
            "sess-local",
            Some("/old/root/projects/p/sess-local.jsonl"),
            None,
            None,
        );
        insert_row(
            &conn,
            "claude",
            "legacy",
            "sess-import",
            None,
            None,
            Some("batch-1"),
        );
        insert_batch(&conn, "batch-1", "claude");
        set_cursor(&conn, "claude:projects/p/sess-local.jsonl");
        set_cursor(&conn, "claude:usage-2026-01-01.jsonl");
        set_cursor(&conn, "migration:claude_parser_v1");

        let report = reset_cached_usage(&mut conn, ResetMode::Rows, &scoped("claude"), false)
            .expect("rows reset should succeed");

        assert_eq!(report.usage_rows_deleted, 1);
        assert_eq!(report.usage_rows_after, 1);
        assert_eq!(report.import_rows_kept, 1);
        assert_eq!(report.import_rows_deleted, 0);
        assert_eq!(report.import_batches_deleted, 0);
        // 列已刪除，hook 游標也必須一起清，否則重讀每日聚合會重複計算。
        assert_eq!(report.cursor_keys_kept_hook, 0);

        let keys = cursor_keys(&conn);
        assert!(!keys.iter().any(|key| key.contains("usage-2026-01-01")));
        assert!(keys.contains(&"migration:claude_parser_v1".to_string()));
        assert_eq!(session_ids(&conn), vec!["sess-import".to_string()]);
    }

    #[test]
    fn all_mode_deletes_imports_and_batches() {
        let mut conn = test_conn();
        insert_row(
            &conn,
            "claude",
            "legacy",
            "sess-local",
            Some("/old/root/a.jsonl"),
            None,
            None,
        );
        insert_row(
            &conn,
            "claude",
            "legacy",
            "sess-import",
            None,
            None,
            Some("batch-1"),
        );
        insert_batch(&conn, "batch-1", "claude");

        let report = reset_cached_usage(&mut conn, ResetMode::All, &scoped("claude"), false)
            .expect("all reset should succeed");

        assert_eq!(report.usage_rows_deleted, 2);
        assert_eq!(report.usage_rows_after, 0);
        assert_eq!(report.import_rows_kept, 0);
        assert_eq!(report.import_rows_deleted, 1);
        assert_eq!(report.import_batches_deleted, 1);
        assert!(session_ids(&conn).is_empty());
    }

    #[test]
    fn rows_mode_source_dir_scope_deletes_only_that_root() {
        let mut conn = test_conn();
        let old_root = temp_dir("old-root");
        let new_root = temp_dir("new-root");
        let old = old_root.to_string_lossy().to_string();
        let new = new_root.to_string_lossy().to_string();
        register_dir(&conn, "antigravity", "antigravity", "key-old", &old);
        register_dir(&conn, "antigravity", "antigravity", "key-new", &new);
        insert_row(
            &conn,
            "antigravity",
            "antigravity",
            "sess-old",
            Some(&format!("{old}/brain/x/transcript.jsonl")),
            Some("key-old"),
            None,
        );
        insert_row(
            &conn,
            "antigravity",
            "antigravity",
            "sess-new",
            Some(&format!("{new}/brain/y/transcript.jsonl")),
            Some("key-new"),
            None,
        );
        // 沒有 source_dir_key 的列（Claude/Codex/Cursor 型）改用 transcript_path 前綴比對。
        insert_row(
            &conn,
            "antigravity",
            "legacy",
            "sess-legacy",
            Some(&format!("{old}/usage-2026-01-01.jsonl")),
            None,
            None,
        );

        let scope = ResetScope {
            assistants: Some(vec!["antigravity".to_string()]),
            source_dir: Some(old_root.clone()),
        };
        let report = reset_cached_usage(&mut conn, ResetMode::Rows, &scope, false)
            .expect("scoped rows reset should succeed");

        assert_eq!(report.usage_rows_deleted, 2);
        assert_eq!(report.source_dirs_deleted, 1);
        assert_eq!(session_ids(&conn), vec!["sess-new".to_string()]);

        let registered: Vec<String> = {
            let mut stmt = conn
                .prepare("SELECT source_dir_key FROM usage_source_directories")
                .unwrap();
            stmt.query_map([], |row| row.get::<_, String>(0))
                .unwrap()
                .collect::<Result<Vec<_>, _>>()
                .unwrap()
        };
        assert_eq!(registered, vec!["key-new".to_string()]);

        let _ = std::fs::remove_dir_all(&old_root);
        let _ = std::fs::remove_dir_all(&new_root);
    }

    #[test]
    fn sibling_directory_prefix_is_not_matched() {
        let mut conn = test_conn();
        // `root-b` 與 `root-bc` 必須是同一層的兄弟目錄，才能驗證「只比前綴字串」
        // 會誤刪兄弟目錄的問題。
        let parent = temp_dir("sibling-parent");
        let inside_root = parent.join("root-b");
        let sibling_root = parent.join("root-bc");
        std::fs::create_dir_all(&inside_root).unwrap();
        std::fs::create_dir_all(&sibling_root).unwrap();
        let inside_root = absolute_root(&inside_root);
        let sibling_root = absolute_root(&sibling_root);
        let inside = inside_root.to_string_lossy().to_string();
        let sibling = sibling_root.to_string_lossy().to_string();

        insert_row(
            &conn,
            "claude",
            "legacy",
            "sess-inside",
            Some(&format!("{inside}/projects/p/a.jsonl")),
            None,
            None,
        );
        insert_row(
            &conn,
            "claude",
            "legacy",
            "sess-sibling",
            Some(&format!("{sibling}/projects/p/b.jsonl")),
            None,
            None,
        );

        let scope = ResetScope {
            assistants: Some(vec!["claude".to_string()]),
            source_dir: Some(inside_root.clone()),
        };
        let report = reset_cached_usage(&mut conn, ResetMode::Rows, &scope, false)
            .expect("scoped rows reset should succeed");

        assert_eq!(report.usage_rows_deleted, 1);
        assert_eq!(session_ids(&conn), vec!["sess-sibling".to_string()]);

        let _ = std::fs::remove_dir_all(&parent);
    }

    #[test]
    fn source_dir_scope_rejects_cache_and_all_modes() {
        let scope = ResetScope {
            assistants: Some(vec!["claude".to_string()]),
            source_dir: Some(PathBuf::from("/tmp/root-b")),
        };
        assert!(scope.validate(ResetMode::Cache).is_err());
        assert!(scope.validate(ResetMode::All).is_err());
        assert!(scope.validate(ResetMode::Rows).is_ok());

        let no_dir = ResetScope {
            assistants: None,
            source_dir: None,
        };
        assert!(no_dir.validate(ResetMode::Cache).is_ok());
    }

    #[test]
    fn sync_state_owner_covers_every_collector_cursor() {
        // 每個 collector 實際寫入的鍵形狀；漏掉任何一個都會讓 scoped reset 清不乾淨。
        for (key, expected) in [
            ("claude:projects/-Users-me-app/session.jsonl", "claude"),
            ("claude:source:2f686f6d65:projects/session.jsonl", "claude"),
            ("codex:sessions/2026/01/01/rollout-a.jsonl", "codex"),
            ("cursor:source:2f686f6d65:projects/a.jsonl", "cursor"),
            ("cursor-agent-kv:v2:abc123", "cursor"),
            ("cursor-composer-data:v3:abc123", "cursor"),
            ("antigravity:usage-2026-01-01.jsonl", "antigravity"),
            (
                "antigravity_app:source:2f686f6d65:brain/x/transcript_full.jsonl",
                "antigravity",
            ),
            ("copilot:usage-2026-01-01.jsonl", "copilot"),
            ("copilot-app-transcript:2f686f6d65:sess-x", "copilot"),
            ("copilot-cli-transcript:2f686f6d65:sess-x", "copilot"),
            (
                "sync:copilot_app:cursor:2f686f6d65::2026-01-01T00:00:00Z::1",
                "copilot",
            ),
            (
                "sync:copilot_app_transcript:pending:2f686f6d65::sess-x",
                "copilot",
            ),
            (
                "sync:copilot_cli_agents:2f686f6d65::2026-01-01T00:00:00Z::1",
                "copilot",
            ),
            (
                "vscode:/Users/me/Library/Application Support/Code/x.jsonl",
                "copilot",
            ),
            ("grok:sessions/a.jsonl", "grok"),
            ("pi:sessions/a.jsonl", "pi"),
            ("omp:sessions/a.jsonl", "omp"),
            ("muse:sessions/a.jsonl", "muse"),
            ("mcode:2026/01/01/session_x/messages.jsonl", "mcode"),
        ] {
            assert_eq!(
                db::sync_state_owner(key),
                Some(expected),
                "游標鍵 {key} 未被正確分類"
            );
        }

        // 遷移閘門與未知前綴都不可被 scoped reset 視為某個 agent 的游標。
        assert_eq!(
            db::sync_state_owner("migration:antigravity_user_request_names"),
            None
        );
        assert_eq!(db::sync_state_owner("unknown-collector:whatever"), None);
        assert_eq!(db::sync_state_owner("sync:other_agent:cursor"), None);
    }

    #[test]
    fn hook_cursor_detection_matches_daily_aggregate_names_only() {
        assert!(is_hook_cursor_key("copilot:usage-2026-01-01.jsonl"));
        assert!(is_hook_cursor_key(
            "antigravity:source:2f686f6d65:usage-202601.jsonl"
        ));
        assert!(is_hook_cursor_key(
            "antigravity:usage/usage-2026-01-01.jsonl"
        ));
        assert!(!is_hook_cursor_key("claude:projects/p/usage-notes.md"));
        assert!(!is_hook_cursor_key("codex:sessions/rollout-a.jsonl"));
    }

    #[test]
    fn dry_run_reports_counts_without_writing() {
        let mut conn = test_conn();
        insert_row(
            &conn,
            "claude",
            "legacy",
            "sess-local",
            Some("/old/root/a.jsonl"),
            None,
            None,
        );
        set_cursor(&conn, "claude:projects/a.jsonl");

        let report = reset_cached_usage(&mut conn, ResetMode::Rows, &scoped("claude"), true)
            .expect("dry run should succeed");

        assert_eq!(report.usage_rows_deleted, 1);
        // 試跑必須回報「重置前」的狀態，且資料庫保持原樣。
        assert_eq!(report.usage_rows_after, report.usage_rows_before);
        assert_eq!(session_ids(&conn), vec!["sess-local".to_string()]);
        assert!(cursor_keys(&conn).contains(&"claude:projects/a.jsonl".to_string()));
    }

    #[test]
    fn list_sources_matches_configured_root_by_path_component() {
        let conn = test_conn();
        let root = crate::db::get_claude_dir();
        let label = absolute_root(&root).to_string_lossy().to_string();
        let inside = root.join("projects/p/sess-a.jsonl");
        let sibling = PathBuf::from(format!("{}-old", root.to_string_lossy()))
            .join("projects/p/sess-b.jsonl");
        insert_row(
            &conn,
            "claude",
            "legacy",
            "sess-a",
            Some(&inside.to_string_lossy()),
            None,
            None,
        );
        insert_row(
            &conn,
            "claude",
            "legacy",
            "sess-b",
            Some(&sibling.to_string_lossy()),
            None,
            None,
        );

        let (rows, unconfigured) =
            list_sources(&conn, Some(&["claude".to_string()])).expect("listing should succeed");

        let root_rows: usize = rows
            .iter()
            .filter(|row| row.assistant == "claude" && row.label == label)
            .map(|row| row.rows)
            .sum();
        assert_eq!(root_rows, 1, "同名前綴的兄弟目錄不可併入已設定根目錄");
        assert!(
            unconfigured
                .iter()
                .any(|bucket| bucket.assistant == "claude" && bucket.rows >= 1),
            "不在任何已設定根目錄下的列必須落在「未設定路徑」"
        );
    }

    #[test]
    fn running_server_pid_at_reads_live_pid_and_ignores_missing_or_malformed_files() {
        let dir = std::env::temp_dir().join(format!(
            "token-usage-insights-reset-pid-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();

        let live = dir.join(".server.pid");
        std::fs::write(&live, std::process::id().to_string()).unwrap();
        assert_eq!(running_server_pid_at(&live), Some(std::process::id()));

        assert_eq!(running_server_pid_at(&dir.join(".missing.pid")), None);

        let malformed = dir.join(".malformed.pid");
        std::fs::write(&malformed, "not-a-pid").unwrap();
        assert_eq!(running_server_pid_at(&malformed), None);

        std::fs::remove_dir_all(&dir).ok();
    }
}
