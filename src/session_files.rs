use axum::http::StatusCode;
use std::path::{Path as StdPath, PathBuf};

use crate::{
    config::{self, Harness},
    db,
};

pub(crate) fn is_safe_session_id(session_id: &str) -> bool {
    if session_id.is_empty() || session_id.len() > 128 {
        return false;
    }

    if session_id == "." || session_id == ".." {
        return false;
    }

    session_id
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.')
}

enum TranscriptValidation<'a> {
    Any,
    FileNameContains(&'a str),
    Jsonl,
    ExactSessionFile {
        file_name: &'a str,
        session_id: &'a str,
    },
}

struct TranscriptPathPolicy<'a> {
    assistant_label: &'a str,
    validation: TranscriptValidation<'a>,
}

impl TranscriptPathPolicy<'_> {
    fn validate(&self, path: &StdPath) -> Result<(), String> {
        let format_error = || format!("{} session 日誌格式不受支援。", self.assistant_label);
        let identity_error = || {
            format!(
                "{} session 日誌路徑與 session id 不一致。",
                self.assistant_label
            )
        };

        match &self.validation {
            TranscriptValidation::Any => Ok(()),
            TranscriptValidation::FileNameContains(session_id) => {
                let matches_session = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.contains(session_id));
                if matches_session {
                    Ok(())
                } else {
                    Err(identity_error())
                }
            }
            TranscriptValidation::Jsonl => {
                if path.extension().and_then(|ext| ext.to_str()) == Some("jsonl") {
                    Ok(())
                } else {
                    Err(format_error())
                }
            }
            TranscriptValidation::ExactSessionFile {
                file_name,
                session_id,
            } => {
                if path.file_name().and_then(|name| name.to_str()) != Some(file_name) {
                    return Err(format_error());
                }
                let matches_session = path
                    .parent()
                    .and_then(|parent| parent.file_name())
                    .and_then(|name| name.to_str())
                    == Some(session_id);
                if matches_session {
                    Ok(())
                } else {
                    Err(identity_error())
                }
            }
        }
    }
}

fn resolve_transcript_path(
    base_dir: &StdPath,
    transcript_path_db: &str,
    policy: TranscriptPathPolicy<'_>,
) -> Result<PathBuf, String> {
    let mut path = PathBuf::from(transcript_path_db);
    if path.is_relative() {
        path = base_dir.join(path);
    }

    if !path.exists() {
        return Err(format!(
            "找不到該 {} session 的本地日誌檔案。",
            policy.assistant_label
        ));
    }

    let base_root = base_dir
        .canonicalize()
        .map_err(|_| format!("無法存取 {} 根目錄。", policy.assistant_label))?;
    let canonical_path = path
        .canonicalize()
        .map_err(|_| format!("無法解析 {} session 日誌路徑。", policy.assistant_label))?;

    if !canonical_path.starts_with(&base_root) {
        return Err(format!(
            "{} session 日誌路徑不在預期目錄內。",
            policy.assistant_label
        ));
    }

    policy.validate(&canonical_path)?;
    Ok(canonical_path)
}

fn resolve_claude_transcript_path(
    claude_dir: &StdPath,
    session_id: &str,
    transcript_path_db: &str,
) -> Result<PathBuf, String> {
    resolve_transcript_path(
        claude_dir,
        transcript_path_db,
        TranscriptPathPolicy {
            assistant_label: "Claude Code",
            validation: TranscriptValidation::FileNameContains(session_id),
        },
    )
}

fn resolve_codex_transcript_path(
    codex_dir: &StdPath,
    transcript_path_db: &str,
) -> Result<PathBuf, String> {
    resolve_transcript_path(
        codex_dir,
        transcript_path_db,
        TranscriptPathPolicy {
            assistant_label: "Codex",
            validation: TranscriptValidation::Any,
        },
    )
}

fn resolve_pi_family_transcript_path(
    base_dir: &StdPath,
    assistant_label: &str,
    transcript_path_db: &str,
) -> Result<PathBuf, String> {
    resolve_transcript_path(
        base_dir,
        transcript_path_db,
        TranscriptPathPolicy {
            assistant_label,
            validation: TranscriptValidation::Jsonl,
        },
    )
}

fn resolve_cursor_transcript_path(
    cursor_dir: &StdPath,
    session_id: &str,
    transcript_path_db: &str,
) -> Result<PathBuf, String> {
    resolve_transcript_path(
        cursor_dir,
        transcript_path_db,
        TranscriptPathPolicy {
            assistant_label: "Cursor",
            validation: TranscriptValidation::FileNameContains(session_id),
        },
    )
}

fn resolve_grok_transcript_path(
    grok_dir: &StdPath,
    session_id: &str,
    transcript_path_db: &str,
) -> Result<PathBuf, String> {
    resolve_transcript_path(
        grok_dir,
        transcript_path_db,
        TranscriptPathPolicy {
            assistant_label: "Grok Build",
            validation: TranscriptValidation::ExactSessionFile {
                file_name: "updates.jsonl",
                session_id,
            },
        },
    )
}
fn resolve_vscode_transcript_path(transcript_path_db: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(transcript_path_db);
    if !path.exists() {
        return Err("找不到該 VS Code Copilot 聊天檔案。".to_string());
    }

    let canonical_path = path
        .canonicalize()
        .map_err(|_| "無法解析 VS Code Copilot 聊天檔案路徑。".to_string())?;
    let is_allowed = crate::vscode::discover_workspace_storage_roots()
        .into_iter()
        .filter_map(|root| root.canonicalize().ok())
        .any(|root| {
            canonical_path.starts_with(&root)
                && canonical_path
                    .parent()
                    .and_then(|parent| parent.file_name())
                    .and_then(|name| name.to_str())
                    == Some("chatSessions")
        });
    if !is_allowed {
        return Err("VS Code Copilot 聊天檔案不在允許的 workspaceStorage 目錄內。".to_string());
    }

    let extension = canonical_path.extension().and_then(|value| value.to_str());
    if !matches!(extension, Some("json") | Some("jsonl")) {
        return Err("VS Code Copilot 聊天檔案格式不受支援。".to_string());
    }
    Ok(canonical_path)
}

/// Resolve the `events.jsonl` path for a Copilot App session drawer request.
///
/// `events_session_id` is the *parent* (original main) session id when the
/// request is for a subagent synthetic session (`<main>__<agent_id>`), or the
/// session id itself for a main agent request. Callers MUST obtain this from
/// the database `parent_session_id` column rather than splitting the synthetic
/// id, so a tampered id cannot escape the session-state root.
///
/// `agent_nickname` only distinguishes the missing-directory message for a
/// subagent request; it does not affect path construction or validation.
///
/// Security: the canonicalized path must remain within the
/// `<copilot_app_dir>/session-state` root. Any traversal attempt (synthetic id
/// with `..`, symlinks pointing outside, ...) is rejected with `file_missing`.
pub(crate) fn resolve_copilot_app_events_path(
    copilot_app_dir: &StdPath,
    events_session_id: &str,
    agent_nickname: Option<&str>,
) -> Result<PathBuf, SessionFileError> {
    resolve_copilot_events_path(
        copilot_app_dir,
        events_session_id,
        CopilotEventsSource::App {
            is_subagent: agent_nickname.is_some(),
        },
    )
}

/// Resolve the `events.jsonl` path for a Copilot CLI subagent drawer request.
///
/// CLI subagent rows use a synthetic session id (`<parent_session_id>__<agent_id>`)
/// and share the parent's `events.jsonl` under
/// `<copilot_dir>/session-state/<parent_session_id>/events.jsonl`. The caller
/// MUST pass the database-sourced `parent_session_id` (never a string-split
/// synthetic id) so a tampered id cannot escape the session-state root.
///
/// Mirrors [`resolve_copilot_app_events_path`] security checks but against the
/// Copilot CLI directory ([`db::get_copilot_dir`]).
pub(crate) fn resolve_copilot_cli_subagent_events_path(
    copilot_dir: &StdPath,
    parent_session_id: &str,
) -> Result<PathBuf, SessionFileError> {
    resolve_copilot_events_path(
        copilot_dir,
        parent_session_id,
        CopilotEventsSource::CliSubagent,
    )
}

#[derive(Clone, Copy)]
enum CopilotEventsSource {
    App { is_subagent: bool },
    CliSubagent,
}

impl CopilotEventsSource {
    fn invalid_id_message(self) -> &'static str {
        match self {
            Self::App { .. } => "Copilot App session id 格式不正確，無法定位 events.jsonl。",
            Self::CliSubagent => {
                "Copilot CLI subagent 的 parent session id 格式不正確，無法定位 events.jsonl。"
            }
        }
    }

    fn missing_message(self, session_dir_exists: bool) -> &'static str {
        match (self, session_dir_exists) {
            (Self::App { .. }, true) => {
                "找不到 Copilot App session 的 events.jsonl（session 目錄存在但尚未產生事件檔）。"
            }
            (Self::App { is_subagent: true }, false) => {
                "找不到 Copilot App session 的 events.jsonl（subagent 對應的主 session 目錄不存在）。"
            }
            (Self::App { .. }, false) => "找不到 Copilot App session 的 events.jsonl。",
            (Self::CliSubagent, true) => {
                "找不到 Copilot CLI subagent 對應的主 session events.jsonl（主 session 目錄存在但尚未產生事件檔）。"
            }
            (Self::CliSubagent, false) => {
                "找不到 Copilot CLI subagent 對應的主 session events.jsonl（subagent 對應的主 session 目錄不存在）。"
            }
        }
    }

    fn root_error_message(self) -> &'static str {
        match self {
            Self::App { .. } => "無法存取 Copilot App session-state 根目錄。",
            Self::CliSubagent => "無法存取 Copilot CLI session-state 根目錄。",
        }
    }

    fn path_error_message(self) -> &'static str {
        match self {
            Self::App { .. } => "無法解析 Copilot App events.jsonl 路徑。",
            Self::CliSubagent => "無法解析 Copilot CLI subagent events.jsonl 路徑。",
        }
    }

    fn outside_root_message(self) -> &'static str {
        match self {
            Self::App { .. } => "Copilot App events.jsonl 路徑不在允許的 session-state 目錄內。",
            Self::CliSubagent => {
                "Copilot CLI subagent events.jsonl 路徑不在允許的 session-state 目錄內。"
            }
        }
    }

    fn parent_mismatch_message(self) -> &'static str {
        match self {
            Self::App { .. } => "Copilot App events.jsonl 路徑與 session id 不一致。",
            Self::CliSubagent => {
                "Copilot CLI subagent events.jsonl 路徑與 parent session id 不一致。"
            }
        }
    }

    fn filename_mismatch_message(self) -> &'static str {
        match self {
            Self::App { .. } => "Copilot App session 路徑未指向 events.jsonl。",
            Self::CliSubagent => "Copilot CLI subagent 路徑未指向 events.jsonl。",
        }
    }
}

fn resolve_copilot_events_path(
    copilot_dir: &StdPath,
    session_id: &str,
    source: CopilotEventsSource,
) -> Result<PathBuf, SessionFileError> {
    if !is_safe_session_id(session_id) {
        return Err(SessionFileError::with_reason(
            StatusCode::NOT_FOUND,
            source.invalid_id_message(),
            SessionFileReason::FileMissing,
        ));
    }

    let session_state_root = copilot_dir.join("session-state");
    let session_dir = session_state_root.join(session_id);
    let events_path = session_dir.join("events.jsonl");
    if !events_path.exists() {
        let session_dir_exists = session_dir.exists();
        return Err(SessionFileError::with_reason(
            StatusCode::NOT_FOUND,
            source.missing_message(session_dir_exists),
            if session_dir_exists {
                SessionFileReason::NoEventsYet
            } else {
                SessionFileReason::FileMissing
            },
        ));
    }

    let root_canonical = session_state_root.canonicalize().map_err(|_| {
        SessionFileError::with_reason(
            StatusCode::NOT_FOUND,
            source.root_error_message(),
            SessionFileReason::FileMissing,
        )
    })?;
    let canonical_path = events_path.canonicalize().map_err(|_| {
        SessionFileError::with_reason(
            StatusCode::NOT_FOUND,
            source.path_error_message(),
            SessionFileReason::FileMissing,
        )
    })?;

    if !canonical_path.starts_with(&root_canonical) {
        return Err(SessionFileError::with_reason(
            StatusCode::NOT_FOUND,
            source.outside_root_message(),
            SessionFileReason::FileMissing,
        ));
    }
    let parent_name = canonical_path
        .parent()
        .and_then(|parent| parent.file_name())
        .and_then(|name| name.to_str());
    if parent_name != Some(session_id) {
        return Err(SessionFileError::with_reason(
            StatusCode::NOT_FOUND,
            source.parent_mismatch_message(),
            SessionFileReason::FileMissing,
        ));
    }
    if canonical_path.file_name().and_then(|name| name.to_str()) != Some("events.jsonl") {
        return Err(SessionFileError::with_reason(
            StatusCode::NOT_FOUND,
            source.filename_mismatch_message(),
            SessionFileReason::FileMissing,
        ));
    }

    Ok(canonical_path)
}

/// Error locating a session transcript, optionally carrying a stable reason
/// code used by the frontend to choose an empty-state message.
#[derive(Debug)]
pub(crate) struct SessionFileError {
    pub status: StatusCode,
    pub error: String,
    pub reason: Option<SessionFileReason>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum SessionFileReason {
    NoEventsYet,
    FileMissing,
    ContentUnavailable,
}

impl SessionFileReason {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::NoEventsYet => "no_events_yet",
            Self::FileMissing => "file_missing",
            Self::ContentUnavailable => "content_unavailable",
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct SessionFileResolutionContext<'a> {
    pub copilot_app_source_dir: Option<&'a StdPath>,
    pub parent_session_id: Option<&'a str>,
    pub agent_nickname: Option<&'a str>,
}

impl SessionFileError {
    fn new(status: StatusCode, error: impl Into<String>) -> Self {
        Self {
            status,
            error: error.into(),
            reason: None,
        }
    }

    fn with_reason(
        status: StatusCode,
        error: impl Into<String>,
        reason: SessionFileReason,
    ) -> Self {
        Self {
            status,
            error: error.into(),
            reason: Some(reason),
        }
    }
}

fn resolve_in_roots(
    roots: &[PathBuf],
    resolve: impl Fn(&StdPath) -> Result<PathBuf, String>,
) -> Result<PathBuf, String> {
    let mut error = "找不到可用的資料來源目錄。".to_string();
    for root in roots {
        match resolve(root) {
            Ok(path) => return Ok(path),
            Err(message) => error = message,
        }
    }
    Err(error)
}

fn resolve_configured_transcript(
    harness: Harness,
    resolve: impl Fn(&StdPath) -> Result<PathBuf, String>,
) -> Result<PathBuf, String> {
    resolve_in_roots(&config::configured_roots(harness)?, resolve)
}

fn resolve_hook_transcript(
    harness: Harness,
    assistant: &str,
    session_id: &str,
    stored_path: Option<&str>,
) -> Result<PathBuf, SessionFileError> {
    let roots = config::configured_roots(harness)
        .map_err(|error| SessionFileError::new(StatusCode::BAD_REQUEST, error))?;
    if !is_safe_session_id(session_id) {
        return Err(SessionFileError::new(
            StatusCode::BAD_REQUEST,
            "Session id 格式不正確。",
        ));
    }
    let mut candidates: Vec<_> = roots
        .iter()
        .filter_map(|root| {
            let path = db::hook_transcript_path(root, assistant, session_id)?;
            // Hook logs may have been copied from another computer. Construct the
            // local path from the session id and retain the same containment check.
            resolve_transcript_path(
                root,
                path.to_str()?,
                TranscriptPathPolicy {
                    assistant_label: assistant,
                    validation: TranscriptValidation::Any,
                },
            )
            .ok()
        })
        .collect();
    let stored = stored_path.and_then(|path| StdPath::new(path).canonicalize().ok());
    candidates.sort_by_key(|path| Some(path) != stored.as_ref());
    candidates.into_iter().next().ok_or_else(|| {
        let session_dir_exists = assistant == "copilot"
            && roots
                .iter()
                .any(|root| root.join("session-state").join(session_id).is_dir());
        SessionFileError::with_reason(
            StatusCode::NOT_FOUND,
            "找不到該會話的本地日誌檔。",
            if session_dir_exists {
                SessionFileReason::NoEventsYet
            } else {
                SessionFileReason::FileMissing
            },
        )
    })
}

pub(crate) struct SessionFile {
    /// `None` when one segment of a session cannot be read. Its slot stays so
    /// the other segments keep their turn numbers and the gap can be shown.
    pub(crate) path: Option<PathBuf>,
    pub(crate) turn_offset: u32,
    pub(crate) last_turn: u32,
}

/// Apply the same root and source validation to every continuation. Some
/// sources derive their own path even when there is none in the database.
/// Fails only when no segment can be resolved.
pub(crate) fn resolve_session_files(
    assistant: &str,
    session_id: &str,
    transcripts: &db::SessionTranscripts,
    source_kind: &str,
    context: SessionFileResolutionContext<'_>,
) -> Result<Vec<SessionFile>, SessionFileError> {
    let resolve =
        |path| resolve_session_file_path(assistant, session_id, path, source_kind, context);
    if transcripts.files.is_empty() {
        return Ok(vec![SessionFile {
            path: Some(resolve(None)?),
            turn_offset: 0,
            last_turn: 0,
        }]);
    }
    let mut first_error = None;
    let files: Vec<_> = transcripts
        .with_offsets()
        .map(|(file, turn_offset)| SessionFile {
            path: match resolve(Some(&file.path)) {
                Ok(path) => Some(path),
                Err(error) => {
                    first_error.get_or_insert(error);
                    None
                }
            },
            turn_offset,
            last_turn: file.last_turn,
        })
        .collect();
    match first_error {
        Some(error) if files.iter().all(|file| file.path.is_none()) => Err(error),
        _ => Ok(files),
    }
}

pub(crate) fn resolve_session_file_path(
    assistant: &str,
    session_id: &str,
    transcript_path_db: Option<&str>,
    source_kind: &str,
    context: SessionFileResolutionContext<'_>,
) -> Result<PathBuf, SessionFileError> {
    match assistant {
        "antigravity" if source_kind == crate::antigravity::APP_SOURCE_KIND => {
            resolve_hook_transcript(
                Harness::AntigravityApp,
                assistant,
                session_id,
                transcript_path_db,
            )
        }
        "antigravity" => resolve_hook_transcript(
            Harness::Antigravity,
            assistant,
            session_id,
            transcript_path_db,
        ),
        "copilot" if source_kind == crate::vscode::SOURCE_KIND => {
            let path = transcript_path_db.ok_or_else(|| {
                SessionFileError::new(
                    StatusCode::NOT_FOUND,
                    "找不到 VS Code Copilot 聊天檔案路徑。",
                )
            })?;
            resolve_vscode_transcript_path(path)
                .map_err(|error| SessionFileError::new(StatusCode::BAD_REQUEST, error))
        }
        "copilot" if source_kind == "copilot-app" => {
            let source_dir = context.copilot_app_source_dir.ok_or_else(|| {
                SessionFileError::with_reason(
                    StatusCode::NOT_FOUND,
                    "找不到 Copilot App session 對應的已登錄來源目錄。",
                    SessionFileReason::FileMissing,
                )
            })?;
            resolve_copilot_app_events_path(
                source_dir,
                context.parent_session_id.unwrap_or(session_id),
                context.agent_nickname,
            )
        }
        "copilot" if source_kind == "copilot-cli" && context.parent_session_id.is_some() => {
            // CLI subagent synthetic session: locate the shared events.jsonl
            // under the parent session's directory, not the synthetic id's.
            let Some(parent_session_id) = context.parent_session_id else {
                return Err(SessionFileError::new(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Copilot CLI subagent 缺少 parent session id。",
                ));
            };
            let mut roots = config::configured_roots(Harness::Copilot)
                .map_err(|error| SessionFileError::new(StatusCode::BAD_REQUEST, error))?;
            let stored = transcript_path_db.and_then(|path| StdPath::new(path).canonicalize().ok());
            roots.sort_by_key(|root| !stored.as_ref().is_some_and(|path| path.starts_with(root)));
            let mut error = None;
            for root in &roots {
                match resolve_copilot_cli_subagent_events_path(root, parent_session_id) {
                    Ok(path) => return Ok(path),
                    Err(message) => {
                        if error.as_ref().is_none_or(|previous: &SessionFileError| {
                            previous.reason != Some(SessionFileReason::NoEventsYet)
                        }) {
                            error = Some(message);
                        }
                    }
                }
            }
            Err(error.unwrap_or_else(|| {
                SessionFileError::new(StatusCode::NOT_FOUND, "找不到 Copilot 資料來源。")
            }))
        }
        "copilot" => {
            resolve_hook_transcript(Harness::Copilot, assistant, session_id, transcript_path_db)
        }
        "codex" => {
            let path = transcript_path_db.ok_or_else(|| {
                SessionFileError::new(
                    StatusCode::NOT_FOUND,
                    "找不到 Codex 會話日誌檔案路徑。".to_string(),
                )
            })?;
            let roots = config::configured_roots(Harness::Codex)
                .map_err(|error| SessionFileError::new(StatusCode::BAD_REQUEST, error))?;
            resolve_in_roots(&roots, |root| resolve_codex_transcript_path(root, path)).map_err(
                |error| {
                    // Joining an absolute path ignores the root. A file that does
                    // exist was rejected by validation and is not reported as lost.
                    if roots.iter().any(|root| root.join(path).exists()) {
                        SessionFileError::new(StatusCode::BAD_REQUEST, error)
                    } else {
                        SessionFileError::with_reason(
                            StatusCode::NOT_FOUND,
                            error,
                            SessionFileReason::FileMissing,
                        )
                    }
                },
            )
        }
        "claude" => {
            let path = transcript_path_db.ok_or_else(|| {
                SessionFileError::new(
                    StatusCode::NOT_FOUND,
                    "找不到 Claude Code 會話日誌檔案路徑。",
                )
            })?;
            resolve_configured_transcript(Harness::Claude, |root| {
                resolve_claude_transcript_path(root, session_id, path)
            })
            .map_err(|error| SessionFileError::new(StatusCode::BAD_REQUEST, error))
        }
        "cursor" => {
            let path = transcript_path_db.ok_or_else(|| {
                SessionFileError::new(StatusCode::NOT_FOUND, "找不到 Cursor 會話日誌檔案路徑。")
            })?;
            resolve_configured_transcript(Harness::Cursor, |root| {
                resolve_cursor_transcript_path(root, session_id, path)
            })
            .map_err(|error| SessionFileError::new(StatusCode::BAD_REQUEST, error))
        }
        "grok" => {
            let path = transcript_path_db.ok_or_else(|| {
                SessionFileError::new(
                    StatusCode::NOT_FOUND,
                    "找不到 Grok Build session 日誌檔案路徑。".to_string(),
                )
            })?;
            resolve_configured_transcript(Harness::Grok, |root| {
                resolve_grok_transcript_path(root, session_id, path)
            })
            .map_err(|error| SessionFileError::new(StatusCode::BAD_REQUEST, error))
        }
        "pi" => {
            let path = transcript_path_db.ok_or_else(|| {
                SessionFileError::new(
                    StatusCode::NOT_FOUND,
                    "找不到 Pi Coding Agent session 日誌檔案路徑。".to_string(),
                )
            })?;
            resolve_configured_transcript(Harness::Pi, |root| {
                resolve_pi_family_transcript_path(root, "Pi Coding Agent", path)
            })
            .map_err(|error| SessionFileError::new(StatusCode::BAD_REQUEST, error))
        }
        "omp" => {
            let path = transcript_path_db.ok_or_else(|| {
                SessionFileError::new(
                    StatusCode::NOT_FOUND,
                    "找不到 OMP session 日誌檔案路徑。".to_string(),
                )
            })?;
            resolve_configured_transcript(Harness::Omp, |root| {
                resolve_pi_family_transcript_path(root, "OMP", path)
            })
            .map_err(|error| SessionFileError::new(StatusCode::BAD_REQUEST, error))
        }
        "muse" => {
            let path = transcript_path_db.ok_or_else(|| {
                SessionFileError::new(
                    StatusCode::NOT_FOUND,
                    "找不到 Muse session 日誌檔案路徑。".to_string(),
                )
            })?;
            resolve_configured_transcript(Harness::Muse, |root| {
                resolve_pi_family_transcript_path(root, "Muse", path)
            })
            .map_err(|error| SessionFileError::new(StatusCode::BAD_REQUEST, error))
        }
        "mcode" => {
            let path = transcript_path_db.ok_or_else(|| {
                SessionFileError::new(
                    StatusCode::NOT_FOUND,
                    "找不到 MiniMax Code session 日誌檔案路徑。".to_string(),
                )
            })?;
            resolve_configured_transcript(Harness::Mcode, |root| {
                resolve_pi_family_transcript_path(root, "MiniMax Code", path)
            })
            .map_err(|error| SessionFileError::new(StatusCode::BAD_REQUEST, error))
        }
        _ => Err(SessionFileError::new(
            StatusCode::BAD_REQUEST,
            "不支援的助理類型",
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, time::SystemTime};

    #[test]
    fn multiple_roots_accept_only_transcripts_within_an_allowed_directory() {
        let root = copilot_app_fixture_dir("multiple-roots");
        let primary = root.join("primary");
        let extra = root.join("extra");
        fs::create_dir_all(&primary).unwrap();
        fs::create_dir_all(&extra).unwrap();
        let transcript = extra.join("session.jsonl");
        let outside = root.join("outside.jsonl");
        fs::write(&transcript, "{}\n").unwrap();
        fs::write(&outside, "{}\n").unwrap();
        let roots = vec![root.join("offline"), primary, extra];
        assert_eq!(
            resolve_in_roots(&roots, |base| resolve_codex_transcript_path(
                base,
                transcript.to_str().unwrap()
            ))
            .unwrap(),
            transcript.canonicalize().unwrap()
        );
        assert!(
            resolve_in_roots(&roots, |base| resolve_codex_transcript_path(
                base,
                outside.to_str().unwrap()
            ))
            .is_err()
        );
        assert!(
            resolve_in_roots(&roots, |base| resolve_codex_transcript_path(
                base,
                "../outside.jsonl"
            ))
            .is_err()
        );
        #[cfg(unix)]
        {
            let link = roots[2].join("escape.jsonl");
            std::os::unix::fs::symlink(&outside, &link).unwrap();
            assert!(
                resolve_in_roots(&roots, |base| resolve_codex_transcript_path(
                    base,
                    link.to_str().unwrap()
                ))
                .is_err()
            );
        }
        fs::remove_dir_all(root).unwrap();
    }

    fn copilot_app_fixture_dir(prefix: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        std::env::temp_dir().join(format!(
            "token-insights-test-{prefix}-{}-{unique}",
            std::process::id()
        ))
    }

    #[test]
    fn transcript_resolvers_share_containment_and_enforce_source_shape() {
        let root = copilot_app_fixture_dir("transcript-resolvers");
        fs::create_dir_all(&root).unwrap();
        let claude_path = root.join("claude-session.jsonl");
        let text_path = root.join("session.txt");
        let grok_session_dir = root.join("grok-session");
        let grok_path = grok_session_dir.join("updates.jsonl");
        fs::create_dir_all(&grok_session_dir).unwrap();
        fs::write(&claude_path, "{}\n").unwrap();
        fs::write(&text_path, "{}\n").unwrap();
        fs::write(&grok_path, "{}\n").unwrap();

        assert_eq!(
            resolve_claude_transcript_path(&root, "claude-session", &claude_path.to_string_lossy())
                .unwrap(),
            claude_path.canonicalize().unwrap()
        );
        assert!(resolve_claude_transcript_path(
            &root,
            "another-session",
            &claude_path.to_string_lossy()
        )
        .is_err());
        assert!(resolve_pi_family_transcript_path(
            &root,
            "Pi Coding Agent",
            &text_path.to_string_lossy()
        )
        .is_err());
        assert_eq!(
            resolve_grok_transcript_path(&root, "grok-session", &grok_path.to_string_lossy())
                .unwrap(),
            grok_path.canonicalize().unwrap()
        );

        let outside_path = root.with_extension("outside.jsonl");
        fs::write(&outside_path, "{}\n").unwrap();
        assert!(resolve_codex_transcript_path(&root, &outside_path.to_string_lossy()).is_err());

        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_file(&outside_path);
    }

    fn write_copilot_app_events(app_dir: &StdPath, session_id: &str, lines: &[&str]) {
        let session_dir = app_dir.join("session-state").join(session_id);
        fs::create_dir_all(&session_dir).unwrap();
        fs::write(session_dir.join("events.jsonl"), lines.join("\n")).unwrap();
    }

    #[test]
    fn copilot_app_main_session_resolves_events_jsonl_under_session_state() {
        let app_dir = copilot_app_fixture_dir("app-main-resolve");
        let session_id = "74b6d236-d311-4675-9855-fee91bc508e5";
        write_copilot_app_events(&app_dir, session_id, &["{}"]);

        let resolved = resolve_copilot_app_events_path(&app_dir, session_id, None).unwrap();
        assert!(resolved.ends_with("events.jsonl"));
        assert!(resolved.parent().unwrap().ends_with(session_id));

        let _ = fs::remove_dir_all(&app_dir);
    }

    #[test]
    fn copilot_app_subagent_uses_parent_session_id_for_path() {
        let app_dir = copilot_app_fixture_dir("app-sub-resolve");
        let parent = "74b6d236-d311-4675-9855-fee91bc508e5";
        let agent = "call_v4b32z66";
        write_copilot_app_events(&app_dir, parent, &["{}"]);

        let resolved = resolve_copilot_app_events_path(&app_dir, parent, Some(agent)).unwrap();
        assert!(resolved.parent().unwrap().ends_with(parent));
        assert!(!resolved.to_string_lossy().contains(&format!("__{agent}")));

        let _ = fs::remove_dir_all(&app_dir);
    }

    #[test]
    fn copilot_app_missing_session_dir_returns_file_missing_reason() {
        let app_dir = copilot_app_fixture_dir("app-missing-dir");
        let session_id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

        let error = resolve_copilot_app_events_path(&app_dir, session_id, None).unwrap_err();
        assert_eq!(error.status, StatusCode::NOT_FOUND);
        assert_eq!(error.reason, Some(SessionFileReason::FileMissing));

        let _ = fs::remove_dir_all(&app_dir);
    }

    #[test]
    fn copilot_app_session_dir_without_events_returns_no_events_yet_reason() {
        let app_dir = copilot_app_fixture_dir("app-no-events-yet");
        let session_id = "55555555-6666-7777-8888-999999999999";
        fs::create_dir_all(app_dir.join("session-state").join(session_id)).unwrap();

        let error = resolve_copilot_app_events_path(&app_dir, session_id, None).unwrap_err();
        assert_eq!(error.status, StatusCode::NOT_FOUND);
        assert_eq!(error.reason, Some(SessionFileReason::NoEventsYet));

        let _ = fs::remove_dir_all(&app_dir);
    }

    #[test]
    fn copilot_app_rejects_unsafe_session_id_before_path_lookup() {
        let app_dir = copilot_app_fixture_dir("app-unsafe-id");
        let error = resolve_copilot_app_events_path(&app_dir, "..", None).unwrap_err();
        assert_eq!(error.status, StatusCode::NOT_FOUND);
        assert_eq!(error.reason, Some(SessionFileReason::FileMissing));

        let _ = fs::remove_dir_all(&app_dir);
    }

    #[test]
    fn copilot_app_resolution_uses_the_registered_source_directory() {
        let source_a = copilot_app_fixture_dir("app-source-a");
        let source_b = copilot_app_fixture_dir("app-source-b");
        let session_id = "shared-session-id";
        write_copilot_app_events(&source_a, session_id, &[r#"{"source":"a"}"#]);
        write_copilot_app_events(&source_b, session_id, &[r#"{"source":"b"}"#]);

        let resolved = resolve_session_file_path(
            "copilot",
            session_id,
            None,
            "copilot-app",
            SessionFileResolutionContext {
                copilot_app_source_dir: Some(&source_b),
                ..SessionFileResolutionContext::default()
            },
        )
        .unwrap();

        assert!(resolved.starts_with(source_b.canonicalize().unwrap()));
        assert!(!resolved.starts_with(source_a.canonicalize().unwrap()));

        let _ = fs::remove_dir_all(&source_a);
        let _ = fs::remove_dir_all(&source_b);
    }
}
