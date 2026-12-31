use axum::http::StatusCode;
use serde::Serialize;
use std::{collections::HashMap, fs::File, io::BufReader, path::Path};

use crate::{
    db::{self, TokenStats},
    session_files::{
        resolve_session_files, SessionFile, SessionFileError, SessionFileReason,
        SessionFileResolutionContext,
    },
    timeline::{
        parse_antigravity_timeline, parse_claude_timeline, parse_codex_timeline,
        parse_copilot_timeline_filtered, parse_cursor_timeline, parse_grok_timeline,
        parse_mcode_timeline, parse_muse_timeline, parse_omp_timeline, parse_pi_timeline,
        parse_vscode_timeline, TimelineItem,
    },
};

type TimelineMetadata = HashMap<String, serde_json::Value>;
type SessionTimelineResult = Result<(Vec<TimelineItem>, TimelineMetadata), SessionDetailsError>;

#[derive(Debug)]
pub(crate) struct SessionDetailsError {
    pub status: StatusCode,
    pub payload: serde_json::Value,
}

impl SessionDetailsError {
    fn new(status: StatusCode, error: impl Into<String>) -> Self {
        Self {
            status,
            payload: serde_json::json!({ "error": error.into() }),
        }
    }

    fn with_reason(
        status: StatusCode,
        error: impl Into<String>,
        reason: SessionFileReason,
    ) -> Self {
        Self {
            status,
            payload: serde_json::json!({
                "error": error.into(),
                "reason": reason.as_str(),
            }),
        }
    }
}

impl SessionDetailsError {
    /// The files were read, but their content cannot be restored.
    pub(crate) fn is_content_unavailable(&self) -> bool {
        self.payload["reason"] == SessionFileReason::ContentUnavailable.as_str()
    }
}

impl From<SessionFileError> for SessionDetailsError {
    fn from(error: SessionFileError) -> Self {
        match error.reason {
            Some(reason) => Self::with_reason(error.status, error.error, reason),
            None => Self::new(error.status, error.error),
        }
    }
}

/// Marks where the content of lost segments would be. Search indexing parses
/// the same timeline, so the marker also keeps its item positions aligned.
fn push_missing_segment(timeline: &mut Vec<TimelineItem>) {
    const STATUS_TYPE: &str = "segment_missing";
    if matches!(
        timeline.last(),
        Some(TimelineItem::SystemStatus { status_type, .. }) if status_type == STATUS_TYPE
    ) {
        return;
    }
    timeline.push(TimelineItem::SystemStatus {
        timestamp: String::new(),
        status_type: STATUS_TYPE.to_string(),
        message: "找不到這一段對話的紀錄檔 (Session Segment Missing)".to_string(),
    });
}

pub(crate) fn parse_session_timeline_files(
    assistant: &str,
    source_kind: &str,
    files: &[SessionFile],
    db_entries: &HashMap<u32, (TokenStats, String)>,
    copilot_turn_call_checkpoints: Option<&HashMap<u32, Vec<(String, TokenStats)>>>,
    copilot_agent_filter: Option<&str>,
    copilot_session_model: Option<&str>,
) -> SessionTimelineResult {
    let mut timeline = Vec::new();
    let mut metadata = HashMap::new();
    let Some(filepath) = files.iter().find_map(|file| file.path.as_deref()) else {
        return Err(SessionDetailsError::new(
            StatusCode::NOT_FOUND,
            "找不到會話日誌檔案。",
        ));
    };

    if assistant == "codex" {
        let mut shown_turns = 0u32;
        for file in files {
            let Some(path) = &file.path else {
                push_missing_segment(&mut timeline);
                // The lost prompts cannot be counted. Its usage count is the
                // closest estimate and keeps later numbers from repeating.
                shown_turns = shown_turns.saturating_add(file.last_turn);
                continue;
            };
            let input = File::open(path).map_err(|error| {
                SessionDetailsError::new(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    format!("開啟 Codex 紀錄失敗: {error}"),
                )
            })?;
            shown_turns = crate::codex_rollout::reader(path, BufReader::new(input))
                .and_then(|reader| {
                    parse_codex_timeline(
                        reader,
                        shown_turns,
                        file.turn_offset,
                        file.last_turn,
                        db_entries,
                        &mut timeline,
                        &mut metadata,
                    )
                })
                .map_err(|error| {
                    if !crate::codex_rollout::is_damaged(&error) {
                        return SessionDetailsError::new(
                            StatusCode::INTERNAL_SERVER_ERROR,
                            format!("讀取 Codex 紀錄失敗: {error}"),
                        );
                    }
                    SessionDetailsError::with_reason(
                        StatusCode::NOT_FOUND,
                        format!("無法還原完整的 Codex 時間軸: {error}"),
                        SessionFileReason::ContentUnavailable,
                    )
                })?;
        }
        return Ok((timeline, metadata));
    }

    if source_kind == crate::vscode::SOURCE_KIND {
        let session = crate::vscode::read_session_file(filepath)
            .map_err(|error| SessionDetailsError::new(StatusCode::BAD_REQUEST, error))?;
        parse_vscode_timeline(&session, db_entries, &mut timeline, &mut metadata);
        return Ok((timeline, metadata));
    }

    if source_kind == crate::mcode::SOURCE_KIND {
        // A MiniMax Code session is spread over several JSONL files, so the
        // whole session directory is needed rather than the single transcript
        // path recorded in the DB.
        let Some(session_dir) = filepath.parent() else {
            return Err(SessionDetailsError::new(
                StatusCode::BAD_REQUEST,
                "無法解析 MiniMax Code session 目錄。",
            ));
        };
        parse_mcode_timeline(session_dir, db_entries, &mut timeline, &mut metadata);
        return Ok((timeline, metadata));
    }

    let file = File::open(filepath).map_err(|error| {
        SessionDetailsError::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("開啟日誌檔案失敗: {error}"),
        )
    })?;
    let reader = BufReader::new(file);
    match assistant {
        "antigravity" => parse_antigravity_timeline(
            reader,
            db_entries,
            &mut timeline,
            &mut metadata,
            crate::antigravity::is_native_source_kind(source_kind),
        ),
        "copilot" => parse_copilot_timeline_filtered(
            reader,
            db_entries,
            copilot_turn_call_checkpoints,
            &mut timeline,
            &mut metadata,
            copilot_agent_filter,
            copilot_session_model,
        ),
        "claude" => parse_claude_timeline(reader, db_entries, &mut timeline, &mut metadata),
        "cursor" => parse_cursor_timeline(reader, db_entries, &mut timeline, &mut metadata),
        "grok" => parse_grok_timeline(reader, db_entries, &mut timeline, &mut metadata),
        "pi" => parse_pi_timeline(reader, db_entries, &mut timeline, &mut metadata),
        "omp" => parse_omp_timeline(reader, db_entries, &mut timeline, &mut metadata),
        "muse" => parse_muse_timeline(reader, db_entries, &mut timeline, &mut metadata),
        _ => {
            return Err(SessionDetailsError::new(
                StatusCode::BAD_REQUEST,
                "不支援的助理類型",
            ))
        }
    }

    Ok((timeline, metadata))
}

fn get_git_info(cwd: &str) -> (Option<String>, Option<String>) {
    let path = Path::new(cwd);
    if !path.exists() {
        return (None, None);
    }

    let command_output = |args: &[&str]| {
        std::process::Command::new("git")
            .args(args)
            .current_dir(path)
            .output()
            .ok()
            .filter(|output| output.status.success())
            .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
    };
    (
        command_output(&["symbolic-ref", "--short", "HEAD"]),
        command_output(&["config", "--get", "remote.origin.url"]),
    )
}

#[derive(Serialize)]
struct LegacyEventWrapper {
    event_type: String,
    event_data: serde_json::Value,
}

fn legacy_timeline(assistant: &str, timeline: Vec<TimelineItem>) -> Vec<LegacyEventWrapper> {
    timeline
        .into_iter()
        .map(|item| match item {
            TimelineItem::UserPrompt {
                timestamp,
                prompt,
                context,
                turn_no,
            } => {
                let attachments = context
                    .as_ref()
                    .and_then(|value| value.get("attachments"))
                    .and_then(serde_json::Value::as_array)
                    .cloned()
                    .unwrap_or_default();
                let sender = context
                    .as_ref()
                    .and_then(|value| value.get("antigravity_agent_sender"))
                    .and_then(serde_json::Value::as_str);
                let prompt_text = if assistant == "antigravity" && sender.is_none() {
                    crate::antigravity::extract_user_request_text(&prompt)
                } else {
                    &prompt
                };
                LegacyEventWrapper {
                    event_type: "UserPrompt".to_string(),
                    event_data: serde_json::json!({
                        "timestamp": timestamp,
                        "prompt": prompt,
                        "prompt_text": prompt_text,
                        "transformed_prompt": None::<String>,
                        "attachments": attachments,
                        "turn_no": turn_no,
                        "sender_role": sender.map(|_| "agent"),
                        "sender": sender,
                    }),
                }
            }
            TimelineItem::AgentReply {
                timestamp,
                reply,
                reasoning,
                turn_no,
                model,
                tokens,
                duration_ms,
                reasoning_effort,
            } => {
                let legacy_reply = reasoning.as_ref().map(|reasoning| {
                    format!(
                        "<details><summary>🧠 LLM Reasoning Process</summary>\n{reasoning}\n</details>\n\n{reply}"
                    )
                });
                LegacyEventWrapper {
                    event_type: "AssistantReply".to_string(),
                    event_data: serde_json::json!({
                        "timestamp": timestamp,
                        "reply": legacy_reply.as_deref().unwrap_or(&reply),
                        "reply_text": reply,
                        "reasoning": reasoning,
                        "duration_ms": duration_ms,
                        "model": model,
                        "reasoning_effort": reasoning_effort,
                        "input_tokens": tokens.as_ref().map(|value| value.input),
                        "output_tokens": tokens.as_ref().map(|value| value.output),
                        "cache_read_tokens": tokens.as_ref().and_then(|value| value.cache_read),
                        "cache_write_tokens": tokens.as_ref().and_then(|value| value.cache_write),
                        "reasoning_tokens": tokens.as_ref().and_then(|value| value.reasoning),
                        "total_tokens": tokens.as_ref().map(|value| value.total),
                        "tool_requests": Vec::<serde_json::Value>::new(),
                        "turn_no": turn_no,
                    }),
                }
            }
            TimelineItem::ToolStep {
                timestamp,
                tool_name,
                arguments,
                env: _,
                exit_code,
                stdout,
                stderr,
                tool_call_id: _,
                status,
            } => {
                let content = if stderr.is_empty() {
                    stdout
                } else {
                    format!("Stdout:\n{stdout}\n\nStderr:\n{stderr}")
                };
                LegacyEventWrapper {
                    event_type: "ToolStep".to_string(),
                    event_data: serde_json::json!({
                        "timestamp": timestamp,
                        "tool_name": tool_name,
                        "arguments": arguments,
                        "status": status,
                        "result": matches!(status.as_str(), "success" | "failed").then(|| {
                            serde_json::json!({
                                "content": content,
                                "exitCode": exit_code,
                            })
                        }),
                        "turn_no": 1,
                    }),
                }
            }
            TimelineItem::SystemStatus {
                timestamp,
                status_type,
                message,
            } => LegacyEventWrapper {
                event_type: "SystemStatus".to_string(),
                event_data: serde_json::json!({
                    "timestamp": timestamp,
                    "status_type": status_type,
                    "message": message,
                }),
            },
            TimelineItem::Reasoning { timestamp, reasoning } => LegacyEventWrapper {
                event_type: "Reasoning".to_string(),
                event_data: serde_json::json!({
                    "timestamp": timestamp,
                    "reasoning": reasoning,
                }),
            },
        })
        .collect()
}

/// `parent_session_id` disambiguates a Copilot App / CLI synthetic sub-agent
/// session (`<parent>__<agent>`, stored with `parent_session_id = <parent>`)
/// from a standalone session that shares the same `session_id` (review
/// comment 4403291365, thread PRRT_kwDOTOgsec6xOCAC):
///
/// * `None` — the caller did not pass a parent;
///   [`db::ParentSessionScope::Unfiltered`] keeps the existing API behaviour
///   (main-session lookups are unaffected).
/// * `Some(p)` with empty `p` — explicitly select the parentless
///   (main / standalone) rows.
/// * `Some(p)` — select only session `p`'s sub-agent rows, so the detail page
///   can open the sub-agent alone.
pub(crate) fn load_session_details(
    assistant: String,
    session_id: String,
    requested_source_kind: Option<String>,
    source_dir_key: Option<String>,
    parent_session_id: Option<String>,
) -> Result<serde_json::Value, SessionDetailsError> {
    let parent_scope = match parent_session_id.as_deref() {
        None => db::ParentSessionScope::Unfiltered,
        Some("") => db::ParentSessionScope::RootOnly,
        Some(parent) => db::ParentSessionScope::ChildOf(parent),
    };
    let conn = db::get_db_conn()
        .map_err(|error| SessionDetailsError::new(StatusCode::INTERNAL_SERVER_ERROR, error))?;
    let lookup = db::get_session_assistant_and_transcript_in_parent_scope(
        &conn,
        &assistant,
        &session_id,
        requested_source_kind.as_deref(),
        source_dir_key.as_deref(),
        parent_scope,
    )
    .map_err(|error| SessionDetailsError::new(StatusCode::NOT_FOUND, error))?;
    if lookup.assistant_type != assistant {
        return Err(SessionDetailsError::new(
            StatusCode::NOT_FOUND,
            "找不到該會話資料或助理類型不符",
        ));
    }

    let copilot_app_source_dir = if lookup.source_kind == "copilot-app" {
        let key = lookup.source_dir_key.as_deref().ok_or_else(|| {
            SessionDetailsError::with_reason(
                StatusCode::NOT_FOUND,
                "Copilot App session 缺少來源目錄識別。",
                SessionFileReason::FileMissing,
            )
        })?;
        Some(
            db::get_usage_source_directory(&conn, &lookup.assistant_type, &lookup.source_kind, key)
                .map_err(|error| {
                    SessionDetailsError::new(StatusCode::INTERNAL_SERVER_ERROR, error)
                })?
                .ok_or_else(|| {
                    SessionDetailsError::with_reason(
                        StatusCode::NOT_FOUND,
                        "找不到 Copilot App session 對應的已登錄來源目錄。",
                        SessionFileReason::FileMissing,
                    )
                })?,
        )
    } else {
        None
    };

    let session_data = lookup
        .load_data_in_parent_scope(&conn, &session_id, parent_scope)
        .map_err(|error| SessionDetailsError::new(StatusCode::INTERNAL_SERVER_ERROR, error))?;
    let files = resolve_session_files(
        &lookup.assistant_type,
        &session_id,
        &session_data.transcripts,
        &lookup.source_kind,
        SessionFileResolutionContext {
            copilot_app_source_dir: copilot_app_source_dir.as_deref(),
            parent_session_id: lookup.parent_session_id.as_deref(),
            agent_nickname: lookup.agent_nickname.as_deref(),
        },
    )?;
    if files
        .iter()
        .filter_map(|file| file.path.as_ref())
        .any(|path| !path.exists())
    {
        let session_dir_exists = if lookup.assistant_type == "copilot" {
            let base_dir = if lookup.source_kind == "copilot-app" {
                copilot_app_source_dir
                    .clone()
                    .unwrap_or_else(crate::paths::copilot_app_dir)
            } else {
                db::get_copilot_dir()
            };
            let directory_id =
                if matches!(lookup.source_kind.as_str(), "copilot-app" | "copilot-cli") {
                    lookup.parent_session_id.as_deref().unwrap_or(&session_id)
                } else {
                    &session_id
                };
            base_dir.join("session-state").join(directory_id).exists()
        } else {
            false
        };
        return Err(SessionDetailsError::with_reason(
            StatusCode::NOT_FOUND,
            "找不到該會話的本地日誌檔。",
            if session_dir_exists {
                SessionFileReason::NoEventsYet
            } else {
                SessionFileReason::FileMissing
            },
        ));
    }

    let session_cwd = session_data.cwd;
    let session_model = session_data.model;
    let db_entries = session_data.turn_stats;

    let agent_filter = (lookup.assistant_type == "copilot"
        && matches!(lookup.source_kind.as_str(), "copilot-app" | "copilot-cli"))
    .then_some(lookup.agent_nickname.as_deref())
    .flatten();
    let (timeline, mut metadata) = parse_session_timeline_files(
        &lookup.assistant_type,
        &lookup.source_kind,
        &files,
        &db_entries,
        Some(&session_data.turn_call_checkpoints),
        agent_filter,
        session_model.as_deref(),
    )?;

    if agent_filter.is_some()
        && !timeline.iter().any(|item| match item {
            TimelineItem::AgentReply { .. } | TimelineItem::ToolStep { .. } => true,
            TimelineItem::SystemStatus { status_type, .. } => matches!(
                status_type.as_str(),
                "subagent_started" | "subagent_completed" | "subagent_failed"
            ),
            TimelineItem::UserPrompt { .. } | TimelineItem::Reasoning { .. } => false,
        })
    {
        return Err(SessionDetailsError::with_reason(
            StatusCode::NOT_FOUND,
            "Copilot subagent 的 events.jsonl 中找不到對應 agentId 的事件，可能該 subagent 尚未寫入事件或檔案已被置換。",
            SessionFileReason::ContentUnavailable,
        ));
    }

    if let Some(cwd) = session_cwd {
        metadata
            .entry("cwd".to_string())
            .or_insert_with(|| serde_json::Value::String(cwd.clone()));
        let (branch, repository) = get_git_info(&cwd);
        if let Some(branch) = branch {
            metadata
                .entry("git_branch".to_string())
                .or_insert_with(|| serde_json::Value::String(branch));
        }
        if let Some(repository) = repository {
            metadata
                .entry("repository".to_string())
                .or_insert_with(|| serde_json::Value::String(repository));
        }
    }
    if let Some(parent_session_id) = lookup.parent_session_id {
        metadata
            .entry("parent_session_id".to_string())
            .or_insert_with(|| serde_json::Value::String(parent_session_id));
    }
    if let Some(agent_nickname) = lookup.agent_nickname {
        metadata
            .entry("agent_nickname".to_string())
            .or_insert_with(|| serde_json::Value::String(agent_nickname));
    }
    if let Some(agent_role) = lookup.agent_role {
        metadata
            .entry("agent_role".to_string())
            .or_insert_with(|| serde_json::Value::String(agent_role));
    }

    let mut total_tokens = 0;
    let mut total_input_tokens = 0;
    let mut total_output_tokens = 0;
    let mut total_cache_read_tokens = 0;
    let mut total_reasoning_tokens = 0;
    for (tokens, _) in db_entries.values() {
        total_tokens += tokens.total;
        total_input_tokens += tokens.input;
        total_output_tokens += tokens.output;
        total_cache_read_tokens += tokens.cache_read.unwrap_or(0);
        total_reasoning_tokens += tokens.reasoning.unwrap_or(0);
    }
    metadata.insert("total_tokens".to_string(), total_tokens.into());
    metadata.insert("total_input_tokens".to_string(), total_input_tokens.into());
    metadata.insert(
        "total_output_tokens".to_string(),
        total_output_tokens.into(),
    );
    metadata.insert(
        "total_cache_read_tokens".to_string(),
        total_cache_read_tokens.into(),
    );
    metadata.insert(
        "total_reasoning_tokens".to_string(),
        total_reasoning_tokens.into(),
    );

    Ok(serde_json::json!({
        "session_id": session_id,
        "metadata": metadata,
        "timeline": legacy_timeline(&assistant, timeline),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session_files::resolve_copilot_cli_subagent_events_path;
    use std::{collections::HashMap, fs};

    /// Issue #96: prompts and stored usage advance at different speeds, so the
    /// visible numbers and the usage lookup must not share one offset.
    #[test]
    fn codex_segments_number_turns_continuously_and_keep_their_own_usage() {
        let dir = std::env::temp_dir().join(format!("codex-turns-{}", unique_suffix()));
        fs::create_dir_all(&dir).unwrap();
        // Each entry is (prompt, usage events). An empty prompt is a bare reply.
        let mut hour = 0;
        let mut segment = |turns: &[(&str, u32)]| {
            hour += 1;
            let mut second = 0;
            let mut lines = String::new();
            let mut event = |payload: serde_json::Value| {
                second += 1;
                let timestamp = format!("2026-09-12T{hour:02}:00:{second:02}.000Z");
                let line = serde_json::json!({
                    "timestamp": timestamp, "type": "event_msg", "payload": payload,
                });
                lines.push_str(&format!("{line}\n"));
            };
            for (prompt, usage) in turns {
                if !prompt.is_empty() {
                    event(serde_json::json!({"type":"user_message","message":prompt}));
                }
                event(serde_json::json!({
                    "type":"agent_message","message":format!("re:{prompt}"),
                }));
                for _ in 0..*usage {
                    event(serde_json::json!({
                        "type":"token_count","info":{"total_token_usage":{"input_tokens":1}},
                    }));
                }
            }
            let path = dir.join(format!("rollout-{hour}.jsonl"));
            fs::write(&path, lines).unwrap();
            Some(path)
        };
        // Usage totals equal their stored turn number to make lookups visible.
        let db_entries: HashMap<u32, (TokenStats, String)> = (1..=9)
            .map(|turn| {
                let stats = serde_json::from_value(
                    serde_json::json!({"input": 0, "output": 0, "total": turn}),
                )
                .unwrap();
                (turn, (stats, "gpt".to_string()))
            })
            .collect();
        let parse = |segments: Vec<(Option<std::path::PathBuf>, u32)>| {
            let mut turn_offset = 0;
            let files: Vec<_> = segments
                .into_iter()
                .map(|(path, last_turn)| {
                    let file = SessionFile {
                        path,
                        turn_offset,
                        last_turn,
                    };
                    turn_offset += last_turn;
                    file
                })
                .collect();
            let (timeline, _) = parse_session_timeline_files(
                "codex",
                "codex-cli",
                &files,
                &db_entries,
                None,
                None,
                None,
            )
            .unwrap();
            timeline
                .into_iter()
                .filter_map(|item| match item {
                    TimelineItem::AgentReply {
                        reply,
                        turn_no,
                        tokens,
                        ..
                    } => Some((reply, turn_no, tokens.map(|stats| stats.total))),
                    _ => None,
                })
                .collect::<Vec<_>>()
        };
        let reply = |text: &str, turn: u32, usage| (format!("re:{text}"), turn, usage);

        // Several usage events per prompt used to skip numbers.
        let busy = segment(&[("a", 3), ("b", 1)]);
        let next = segment(&[("c", 1), ("d", 1)]);
        assert_eq!(
            parse(vec![(busy.clone(), 4), (next.clone(), 2)]),
            [
                reply("a", 1, Some(1)),
                reply("b", 2, Some(2)),
                reply("c", 3, Some(5)),
                reply("d", 4, Some(6)),
            ]
        );
        // Interrupted prompts used to repeat numbers and borrow later usage.
        let interrupted = segment(&[("a", 1), ("b", 0), ("c", 0)]);
        let after = segment(&[("d", 1), ("e", 1)]);
        assert_eq!(
            parse(vec![(interrupted, 1), (after, 2)]),
            [
                reply("a", 1, Some(1)),
                reply("b", 2, None),
                reply("c", 3, None),
                reply("d", 4, Some(2)),
                reply("e", 5, Some(3)),
            ]
        );
        // A rollout that only holds a reply still uses up a number.
        let bare = segment(&[("", 1)]);
        assert_eq!(
            parse(vec![(bare, 1), (next.clone(), 2)]),
            [
                reply("", 1, Some(1)),
                reply("c", 2, Some(2)),
                reply("d", 3, Some(3)),
            ]
        );
        // Numbers never repeat across a gap, and later usage stays aligned.
        assert_eq!(
            parse(vec![(busy, 4), (None, 2), (next, 2)]),
            [
                reply("a", 1, Some(1)),
                reply("b", 2, Some(2)),
                reply("c", 5, Some(7)),
                reply("d", 6, Some(8)),
            ]
        );
        fs::remove_dir_all(dir).unwrap();
    }

    fn unique_suffix() -> String {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        format!("{}-{nanos}", std::process::id())
    }

    #[test]
    fn chat_metadata_keeps_legacy_prompt_reply_and_tool_fields() {
        let mut timeline = Vec::new();
        parse_antigravity_timeline(
            concat!(
                r#"{"type":"USER_INPUT","content":"<USER_REQUEST>Human prompt</USER_REQUEST>\n<CONTEXT>Injected metadata</CONTEXT>"}"#,
                "\n",
                r#"{"type":"SYSTEM_MESSAGE","content":"[Message] timestamp=2026-07-22T10:00:00Z sender=parent-agent priority=IMMEDIATE content=Agent prompt"}"#,
            )
            .as_bytes(),
            &HashMap::new(),
            &mut timeline,
            &mut HashMap::new(),
            true,
        );
        let prompts = legacy_timeline("antigravity", timeline);
        assert_eq!(prompts[0].event_type, "UserPrompt");
        assert!(prompts[0].event_data["sender_role"].is_null());
        assert_eq!(prompts[0].event_data["prompt_text"], "Human prompt");
        assert!(prompts[0].event_data["prompt"]
            .as_str()
            .unwrap()
            .contains("Injected metadata"));
        assert_eq!(prompts[1].event_type, "UserPrompt");
        assert_eq!(prompts[1].event_data["sender_role"], "agent");
        assert_eq!(prompts[1].event_data["sender"], "parent-agent");

        let events = legacy_timeline(
            "antigravity",
            vec![
                TimelineItem::AgentReply {
                    timestamp: "2026-07-22T10:00:00Z".to_string(),
                    reply: "**Done**".to_string(),
                    reasoning: Some("Recorded reasoning".to_string()),
                    turn_no: 1,
                    model: "Fixture model".to_string(),
                    tokens: None,
                    duration_ms: Some(1200),
                    reasoning_effort: None,
                },
                TimelineItem::ToolStep {
                    timestamp: "2026-07-22T10:00:01Z".to_string(),
                    tool_name: "fixture_tool".to_string(),
                    arguments: serde_json::json!({ "arg": "value" }),
                    env: None,
                    exit_code: Some(2),
                    stdout: String::new(),
                    stderr: "Fixture failure".to_string(),
                    tool_call_id: None,
                    status: "failed".to_string(),
                },
            ],
        );

        assert_eq!(events[0].event_type, "AssistantReply");
        let reply = &events[0].event_data;
        assert_eq!(
            reply["reply"],
            "<details><summary>🧠 LLM Reasoning Process</summary>\nRecorded reasoning\n</details>\n\n**Done**"
        );
        assert_eq!(reply["reply_text"], "**Done**");
        assert_eq!(reply["reasoning"], "Recorded reasoning");
        assert_eq!(reply["duration_ms"], 1200);
        let tool = &events[1].event_data;
        assert_eq!(tool["status"], "failed");
        assert_eq!(tool["result"]["exitCode"], 2);
    }

    #[test]
    fn codex_chat_exposes_recorded_instructions_and_reasoning_in_log_order() {
        let transcript = concat!(
            r#"{"type":"session_meta","timestamp":"2026-07-22T10:00:00Z","payload":{"base_instructions":{"text":"Base system instructions","provenance":"default"}}}"#,
            "\n",
            r#"{"type":"response_item","timestamp":"2026-07-22T10:00:01Z","payload":{"type":"message","role":"system","content":[{"type":"input_text","text":"Explicit system message"}]}}"#,
            "\n",
            r#"{"type":"response_item","timestamp":"2026-07-22T10:00:02Z","payload":{"type":"message","role":"developer","content":[{"type":"input_text","text":"Developer instructions"}]}}"#,
            "\n",
            r#"{"type":"response_item","timestamp":"2026-07-22T10:00:03Z","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"User question"}]}}"#,
            "\n",
            r#"{"type":"response_item","timestamp":"2026-07-22T10:00:04Z","payload":{"type":"reasoning","summary":[],"encrypted_content":"opaque"}}"#,
            "\n",
            r#"{"type":"response_item","timestamp":"2026-07-22T10:00:05Z","payload":{"type":"reasoning","summary":[{"type":"summary_text","text":"First summary"},{"type":"summary_text","text":"Second summary"}],"encrypted_content":"opaque"}}"#,
            "\n",
            r#"{"type":"response_item","timestamp":"2026-07-22T10:00:06Z","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Assistant reply"}]}}"#,
        );
        let mut timeline = Vec::new();
        parse_codex_timeline(
            crate::codex_rollout::reader(Path::new("rollout-test.jsonl"), transcript.as_bytes())
                .unwrap(),
            0,
            0,
            0,
            &HashMap::new(),
            &mut timeline,
            &mut HashMap::new(),
        )
        .unwrap();
        let events = legacy_timeline("codex", timeline);
        assert_eq!(events.len(), 7);
        assert_eq!(events[0].event_data["status_type"], "session_start");
        assert_eq!(events[1].event_data["status_type"], "system_prompt");
        assert_eq!(events[1].event_data["message"], "Base system instructions");
        assert_eq!(events[2].event_data["status_type"], "system_prompt");
        assert_eq!(events[2].event_data["message"], "Explicit system message");
        assert_eq!(events[3].event_data["status_type"], "developer_instruction");
        assert_eq!(events[3].event_data["message"], "Developer instructions");
        assert_eq!(events[4].event_data["prompt"], "User question");
        assert_eq!(events[4].event_data["prompt_text"], "User question");
        assert_eq!(events[5].event_type, "Reasoning");
        assert_eq!(events[5].event_data["timestamp"], "2026-07-22T10:00:05Z");
        assert_eq!(
            events[5].event_data["reasoning"],
            "First summary\n\nSecond summary"
        );
        assert_eq!(events[6].event_data["reply_text"], "Assistant reply");
        assert_eq!(events[6].event_data["turn_no"], 1);
    }

    /// Regression test: a Copilot CLI subagent synthetic session row must
    /// resolve its drawer events.jsonl via the parent session's directory
    /// (not the synthetic id's), and the agent filter must keep only that
    /// subagent's events while preserving shared context.
    #[test]
    fn cli_subagent_drawer_resolves_via_parent_and_filters_by_agent_id() {
        let tmp = std::env::temp_dir().join(format!(
            "cli-drawer-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&tmp).unwrap();
        let parent = "drawer-parent-session";
        let agent = "call_drawer";
        let synthetic = format!("{parent}__{agent}");
        let session_dir = tmp.join("session-state").join(parent);
        fs::create_dir_all(&session_dir).unwrap();
        // Write events: shared context (no agentId), main agent reply (no
        // agentId), and the subagent's reply + tool call (tagged with agentId).
        let events = vec![
            serde_json::json!({
                "type": "session.start",
                "timestamp": "2026-07-22T10:00:00Z",
                "data": { "copilotVersion": "1.0.0", "context": { "cwd": "/tmp" } }
            }),
            serde_json::json!({
                "type": "user.message",
                "timestamp": "2026-07-22T10:00:05Z",
                "payload": { "content": "please run the subagent" }
            }),
            serde_json::json!({
                "type": "assistant.message",
                "timestamp": "2026-07-22T10:00:10Z",
                "payload": { "content": "main agent reply" }
            }),
            serde_json::json!({
                "type": "assistant.message",
                "timestamp": "2026-07-22T10:00:20Z",
                "agentId": agent,
                "payload": { "content": "subagent reply" }
            }),
            serde_json::json!({
                "type": "tool.execution_complete",
                "timestamp": "2026-07-22T10:00:25Z",
                "agentId": agent,
                "payload": { "callId": "tool-1" }
            }),
        ];
        let mut file_content = String::new();
        for ev in &events {
            file_content.push_str(&ev.to_string());
            file_content.push('\n');
        }
        fs::write(session_dir.join("events.jsonl"), file_content).unwrap();

        // Resolve the CLI subagent path directly against the temp copilot dir:
        // must point at the parent's events.jsonl, not the synthetic id's.
        let resolved = resolve_copilot_cli_subagent_events_path(&tmp, parent).unwrap();
        assert!(
            resolved.to_string_lossy().ends_with("events.jsonl"),
            "resolved path must end with events.jsonl: {:?}",
            resolved
        );
        assert!(
            resolved.to_string_lossy().contains(parent),
            "resolved path must be under the parent session dir: {:?}",
            resolved
        );
        assert!(
            !resolved.to_string_lossy().contains(&synthetic),
            "must NOT resolve under the synthetic id dir: {:?}",
            resolved
        );

        // Parse with the agent filter (simulating get_session_details'
        // copilot_agent_filter decision for source_kind = "copilot-cli").
        let file = std::fs::File::open(&resolved).unwrap();
        let reader = std::io::BufReader::new(file);
        let db_entries: HashMap<u32, (crate::db::TokenStats, String)> = HashMap::new();
        let mut timeline = Vec::new();
        let mut metadata = HashMap::new();
        crate::timeline::parse_copilot_timeline_filtered(
            reader,
            &db_entries,
            None,
            &mut timeline,
            &mut metadata,
            Some(agent),
            None,
        );

        // The subagent view must include shared context (session start, user
        // prompt) and the subagent's own reply + tool call, but NOT the main
        // agent's reply.
        let has_main_reply = timeline.iter().any(|item| match item {
            TimelineItem::AgentReply { reply, .. } => reply.contains("main agent reply"),
            _ => false,
        });
        assert!(
            !has_main_reply,
            "main agent reply must be filtered out of subagent view"
        );

        let has_subagent_reply = timeline.iter().any(|item| match item {
            TimelineItem::AgentReply { reply, .. } => reply.contains("subagent reply"),
            _ => false,
        });
        assert!(
            has_subagent_reply,
            "subagent reply must appear in its own view"
        );

        // Shared context preserved for readability.
        let has_user_prompt = timeline
            .iter()
            .any(|item| matches!(item, TimelineItem::UserPrompt { .. }));
        assert!(
            has_user_prompt,
            "shared user prompt must remain visible to subagent"
        );

        let _ = fs::remove_dir_all(tmp);
    }

    /// Regression: `parse_session_timeline_files` must thread the DB-sourced
    /// child session model into the Copilot timeline parser so a subagent
    /// drawer shows the child model, not the shared parent
    /// `session.start.selectedModel`. Covers both `copilot-app` and
    /// `copilot-cli` source kinds (they share `parse_copilot_timeline_filtered`).
    #[test]
    fn parse_session_timeline_file_threads_child_model_for_subagent_drawer() {
        let tmp = std::env::temp_dir().join(format!(
            "drawer-child-model-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&tmp).unwrap();
        let parent = "child-model-parent";
        let agent = "call_child_model";
        let session_dir = tmp.join("session-state").join(parent);
        fs::create_dir_all(&session_dir).unwrap();
        // Parent session.start carries GLM5.2-none, but the child DB model is
        // gpt-5.4-mini. The subagent drawer must show gpt-5.4-mini.
        let events = vec![
            serde_json::json!({
                "type": "session.start",
                "timestamp": "2026-07-22T10:00:00Z",
                "data": {
                    "copilotVersion": "1.0.0",
                    "context": { "cwd": "/tmp" },
                    "selectedModel": "GLM5.2-none"
                }
            }),
            serde_json::json!({
                "type": "user.message",
                "timestamp": "2026-07-22T10:00:01Z",
                "payload": { "content": "please run the subagent" }
            }),
            serde_json::json!({
                "type": "assistant.message",
                "timestamp": "2026-07-22T10:00:02Z",
                "payload": { "content": "main agent reply" }
            }),
            serde_json::json!({
                "type": "subagent.started",
                "timestamp": "2026-07-22T10:00:05Z",
                "agentId": agent,
                "data": { "agentDisplayName": "GPT", "agentName": "GPT" }
            }),
            serde_json::json!({
                "type": "assistant.message",
                "timestamp": "2026-07-22T10:00:06Z",
                "agentId": agent,
                "payload": { "content": "subagent reply" }
            }),
            serde_json::json!({
                "type": "subagent.completed",
                "timestamp": "2026-07-22T10:00:07Z",
                "agentId": agent
            }),
        ];
        let mut file_content = String::new();
        for ev in &events {
            file_content.push_str(&ev.to_string());
            file_content.push('\n');
        }
        fs::write(session_dir.join("events.jsonl"), file_content).unwrap();

        let resolved = resolve_copilot_cli_subagent_events_path(&tmp, parent).unwrap();
        let db_entries: HashMap<u32, (crate::db::TokenStats, String)> = HashMap::new();
        let (timeline, metadata) = parse_session_timeline_files(
            "copilot",
            "copilot-cli",
            &[SessionFile {
                path: Some(resolved),
                turn_offset: 0,
                last_turn: 0,
            }],
            &db_entries,
            None,
            Some(agent),
            Some("gpt-5.4-mini"),
        )
        .unwrap();

        let selected_model = metadata
            .get("selected_model")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        assert_eq!(
            selected_model.as_deref(),
            Some("gpt-5.4-mini"),
            "subagent drawer metadata.selected_model must be the child DB model"
        );

        let reply_models: Vec<(String, String)> = timeline
            .iter()
            .filter_map(|item| match item {
                TimelineItem::AgentReply { model, reply, .. } => {
                    Some((model.clone(), reply.clone()))
                }
                _ => None,
            })
            .collect();
        assert!(
            reply_models.iter().all(|(m, _)| m == "gpt-5.4-mini"),
            "every subagent AgentReply.model must be gpt-5.4-mini, got {:?}",
            reply_models
        );
        assert!(
            !reply_models.iter().any(|(m, _)| m == "GLM5.2-none"),
            "GLM5.2-none must not appear in subagent AgentReply models: {:?}",
            reply_models
        );
        // The main agent reply must be filtered out of the subagent view.
        let replies: Vec<String> = reply_models.into_iter().map(|(_, r)| r).collect();
        assert!(
            !replies.iter().any(|r| r == "main agent reply"),
            "main agent reply must not leak into the subagent drawer"
        );

        let _ = fs::remove_dir_all(tmp);
    }
}
