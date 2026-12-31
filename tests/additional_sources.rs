use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

struct TestServer {
    child: Child,
    root: PathBuf,
    url: String,
}

impl Drop for TestServer {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn write_jsonl(path: &Path, entries: &[Value]) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let content = entries
        .iter()
        .map(|entry| format!("{entry}\n"))
        .collect::<String>();
    fs::write(path, content).unwrap();
}

fn codex_session(path: &Path, session: &str, input: u64) {
    write_jsonl(
        path,
        &[
            json!({"timestamp":"2026-09-11T10:00:00Z","type":"session_meta","payload":{"id":session,"originator":"codex_cli_rs","source":"cli","cwd":"/example/project"}}),
            json!({"timestamp":"2026-09-11T10:00:01Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Test extra sources"}]}}),
            json!({"timestamp":"2026-09-11T10:00:02Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":input,"cached_input_tokens":0,"output_tokens":10,"reasoning_output_tokens":0,"total_tokens":input+10}}}}),
        ],
    );
}

fn hook_session(root: &Path, session: &str) {
    write_jsonl(
        &root.join("usage/usage-2026-09-11.jsonl"),
        &[
            json!({"timestamp":"2026-09-11T10:00:00Z","session_id":session,"turn_no":1,
            "transcript_path":"/another-computer/session.jsonl",
            "tokens":{"input":100,"output":10,"total":110},
            "delta_tokens":{"input":100,"output":10,"total":110}}),
        ],
    );
    write_jsonl(
        &root
            .join("session-state")
            .join(session)
            .join("events.jsonl"),
        &[json!({"type":"user.message","data":{"content":"A remote Copilot session"}})],
    );
}

fn antigravity_session(root: &Path, session: &str, input: u64) {
    write_jsonl(
        &root
            .join("brain")
            .join(session)
            .join(".system_generated/logs/transcript_full.jsonl"),
        &[
            json!({"type":"USER_INPUT","created_at":"2026-09-11T10:00:00Z","content":"Native session without statusline"}),
            json!({"type":"PLANNER_RESPONSE","step_index":1,"created_at":"2026-09-11T10:00:01Z","thinking":"Check the tool","input_tokens":input,"cache_read_tokens":200,"output_tokens":10,"tool_calls":[{"name":"list_directory","args":{"Cwd":"/temporary/tool-directory"}}]}),
            json!({"type":"PLANNER_RESPONSE","step_index":2,"created_at":"2026-09-11T10:00:02Z","content":"Done","input_tokens":20,"cache_read_tokens":300,"output_tokens":5}),
        ],
    );
    fs::create_dir_all(root.join("conversations")).unwrap();
    let metadata =
        rusqlite::Connection::open(root.join("conversations").join(format!("{session}.db")))
            .unwrap();
    metadata
        .execute_batch("CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);")
        .unwrap();
    let uri = b"file:///example/project";
    let mut blob = vec![0x3a, uri.len() as u8];
    blob.extend_from_slice(uri);
    metadata
        .execute(
            "INSERT INTO trajectory_metadata_blob VALUES ('main', ?)",
            rusqlite::params![blob],
        )
        .unwrap();
}

fn pi_session(root: &Path, session: &str, input: u64) {
    write_jsonl(
        &root.join("agent/sessions/project/same-name.jsonl"),
        &[
            json!({"type":"session","version":3,"id":session,"timestamp":"2026-09-11T10:00:00Z","cwd":"/example/project"}),
            json!({"type":"message","id":"m1","timestamp":"2026-09-11T10:00:01Z","message":{"role":"user","content":"Hello"}}),
            json!({"type":"message","id":"m2","parentId":"m1","timestamp":"2026-09-11T10:00:02Z","message":{"role":"assistant","content":[{"type":"text","text":"Hi"}],"provider":"anthropic","model":"claude-sonnet-4-5","usage":{"input":input,"output":10,"totalTokens":input+10},"stopReason":"stop"}}),
        ],
    );
}

async fn records(client: &reqwest::Client, server: &TestServer, assistant: &str) -> Vec<Value> {
    client
        .get(format!(
            "{}/api/{assistant}/usage/2026-09-11/export",
            server.url
        ))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json::<Value>()
        .await
        .unwrap()["records"]
        .as_array()
        .unwrap()
        .clone()
}

/// setup-info 回傳給使用者看的路徑：已 canonicalize，但在 Windows 會去除 `\\?\` verbatim 前綴
/// （避免寫入 `settings.json` 的 statusLine 命令出現 `//?/C:/...`，見 issue #64）。
fn displayed_root(path: &std::path::Path) -> PathBuf {
    let canonical = path.canonicalize().unwrap();
    let raw = canonical.to_string_lossy();
    match raw.strip_prefix(r"\\?\") {
        Some(rest) => PathBuf::from(rest),
        None => canonical,
    }
}

#[tokio::test]
async fn startup_and_manual_sync_reload_extra_homes_without_losing_defaults() {
    let root = std::env::temp_dir().join(format!(
        "insights-extra-sources-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(root.join("insights")).unwrap();
    let primary = root.join("primary");
    let remote = root.join("cloud/laptop");
    let later = root.join("cloud/desktop");
    let rollout = "rollout-2026-09-11T10-00-00-local.jsonl";
    codex_session(&primary.join("codex/sessions").join(rollout), "local", 100);
    let archived = remote.join("codex/archived_sessions/rollout-2026-09-11T10-00-00-remote.jsonl");
    codex_session(&archived, "remote", 200);
    let compressed = zstd::encode_all(fs::File::open(&archived).unwrap(), 1).unwrap();
    fs::write(archived.with_extension("jsonl.zst"), compressed).unwrap();
    fs::remove_file(&archived).unwrap();
    hook_session(&primary.join("copilot"), "copilot-a");
    hook_session(&remote.join("copilot"), "copilot-b");
    pi_session(&primary.join("pi"), "pi-a", 100);
    pi_session(&remote.join("pi"), "pi-b", 200);
    write_jsonl(
        &remote.join("claude/projects/project/extra-only.jsonl"),
        &[
            json!({"type":"assistant","timestamp":"2026-09-11T10:00:00Z","sessionId":"extra-only","message":{"id":"response-1","role":"assistant","model":"claude-sonnet-4-5","content":[{"type":"text","text":"Extra Claude home"}],"usage":{"input_tokens":123,"output_tokens":10}}}),
        ],
    );
    antigravity_session(&remote.join("antigravity"), "native-only", 100);
    let config_path = root.join("insights/config.yaml");
    fs::write(&config_path, "auto_update: false\nadditional_sources:\n  codex: ['../cloud/laptop/codex']\n  copilot: ['../cloud/laptop/copilot']\n  pi: ['../cloud/laptop/pi']\n  claude: ['../cloud/laptop/claude']\n  antigravity: ['../cloud/laptop/antigravity']\n").unwrap();

    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let mut command = Command::new(env!("CARGO_BIN_EXE_token-usage-insights"));
    // Isolate the child from every real source, including platform VS Code homes.
    command
        .env_clear()
        .env("HOME", &primary)
        .env("USERPROFILE", &primary)
        .env("APPDATA", primary.join("appdata"))
        .env("LOCALAPPDATA", primary.join("localappdata"))
        .env("XDG_CONFIG_HOME", primary.join("config"))
        .env("XDG_DATA_HOME", primary.join("data"))
        .env("INSIGHTS_DIR", root.join("insights"))
        .env("HOST", "127.0.0.1")
        .env("PORT", port.to_string())
        .env("CURSOR_STATE_DB", primary.join("cursor/state.vscdb"))
        .env(
            "MCODE_STATE_DB",
            primary.join("mcode/sqlite/runtime-state.sqlite"),
        )
        .arg("--no-auto-update")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::from(
            fs::File::create(root.join("server.log")).unwrap(),
        ));
    // Winsock loads its providers through SystemRoot even with isolated user data.
    #[cfg(windows)]
    command.env(
        "SystemRoot",
        std::env::var_os("SystemRoot")
            .expect("Windows test server requires SystemRoot for Winsock"),
    );
    for tool in [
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
    ] {
        command.env(format!("{}_DIR", tool.to_uppercase()), primary.join(tool));
    }
    command.env("COPILOT_APP_DIR", primary.join("copilot"));
    let mut server = TestServer {
        child: command.spawn().unwrap(),
        root,
        url: format!("http://127.0.0.1:{port}"),
    };
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(10))
        .build()
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        if let Ok(response) = client
            .get(format!("{}/api/codex/dates", server.url))
            .send()
            .await
        {
            if response.status().is_success() {
                let dates = response.json::<Value>().await.unwrap();
                if dates["dates"]
                    .as_array()
                    .is_some_and(|dates| !dates.is_empty())
                    && records(&client, &server, "pi").await.len() == 2
                {
                    break;
                }
            }
        }
        assert!(
            Instant::now() < deadline && server.child.try_wait().unwrap().is_none(),
            "startup failed: {}",
            fs::read_to_string(server.root.join("server.log")).unwrap()
        );
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(records(&client, &server, "codex").await.len(), 2);
    assert_eq!(records(&client, &server, "copilot").await.len(), 2);

    // Reload on the same running process. Include a missing cloud mount, duplicate
    // root, and a copy of an existing rollout to exercise all three cases.
    codex_session(
        &later.join("codex/sessions/rollout-2026-09-11T11-00-00-later.jsonl"),
        "later",
        300,
    );
    fs::copy(
        primary.join("codex/sessions").join(rollout),
        later.join("codex/sessions").join(rollout),
    )
    .unwrap();
    fs::write(&config_path, "auto_update: false\nadditional_sources:\n  codex:\n    - '../cloud/laptop/codex'\n    - '../cloud/desktop/codex'\n    - '../cloud/desktop/codex'\n    - '../offline/codex'\n  copilot: ['../cloud/laptop/copilot']\n  pi: ['../cloud/laptop/pi']\n  claude: ['../cloud/laptop/claude']\n  antigravity: ['../cloud/laptop/antigravity']\n").unwrap();
    for _ in 0..2 {
        client
            .get(format!("{}/api/codex/sync", server.url))
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap();
        let rows = records(&client, &server, "codex").await;
        assert_eq!(rows.len(), 3);
        assert_eq!(
            rows.iter()
                .map(|row| row["delta_tokens"]["input"].as_u64().unwrap())
                .sum::<u64>(),
            600
        );
        assert_eq!(records(&client, &server, "copilot").await.len(), 2);
        assert_eq!(records(&client, &server, "pi").await.len(), 2);
    }
    for (assistant, session) in [
        ("codex", "remote"),
        ("codex", "later"),
        ("copilot", "copilot-b"),
        ("pi", "pi-b"),
        ("claude", "extra-only"),
    ] {
        let response = client
            .get(format!("{}/api/{assistant}/session/{session}", server.url))
            .send()
            .await
            .unwrap();
        assert!(
            response.status().is_success(),
            "{assistant}/{session}: {}",
            response.text().await.unwrap()
        );
    }

    let search = client
        .get(format!("{}/api/codex/search?q=extra", server.url))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    assert!(search["results"]
        .as_array()
        .unwrap()
        .iter()
        .any(|hit| hit["session_id"] == "remote"));
    let details = client
        .get(format!("{}/api/codex/session/remote", server.url))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    assert!(details["timeline"]
        .to_string()
        .contains("Test extra sources"));

    let setup = client
        .get(format!("{}/api/claude/setup-info", server.url))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    assert_eq!(setup["antigravity"]["exists"], true);
    assert_eq!(
        PathBuf::from(setup["antigravity"]["data_path"].as_str().unwrap()),
        displayed_root(&remote.join("antigravity/brain"))
    );
    assert!(!remote.join("antigravity/usage").exists());
    let native_rows = records(&client, &server, "antigravity").await;
    assert!(native_rows
        .iter()
        .all(|row| row["cwd"] == "/example/project"));
    assert_eq!(
        native_rows.len(),
        2,
        "repeated sync must not duplicate native usage"
    );
    assert_eq!(
        native_rows
            .iter()
            .map(|row| row["delta_tokens"]["input"].as_u64().unwrap())
            .sum::<u64>(),
        120
    );
    assert_eq!(
        native_rows
            .iter()
            .map(|row| row["delta_tokens"]["cache_read"].as_u64().unwrap())
            .sum::<u64>(),
        500
    );
    let details = client
        .get(format!(
            "{}/api/antigravity/session/native-only?source_kind=antigravity-session&source_dir_key={}",
            server.url, native_rows[0]["source_dir_key"].as_str().unwrap()
        ))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    assert_eq!(details["metadata"]["cwd"], "/example/project");
    let replies: Vec<_> = details["timeline"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["event_type"] == "AssistantReply")
        .collect();
    assert_eq!(
        replies.len(),
        2,
        "tool-only native replies must retain usage in timeline"
    );
    assert_eq!(replies[0]["event_data"]["input_tokens"], 100);
    assert_eq!(replies[1]["event_data"]["input_tokens"], 20);
    assert_eq!(setup["claude"]["exists"], true);
    assert_eq!(
        PathBuf::from(setup["claude"]["dir_path"].as_str().unwrap()),
        displayed_root(&remote.join("claude"))
    );
    assert_eq!(records(&client, &server, "claude").await.len(), 1);

    // A more complete remote copy of a rollout replaces its older local copy.
    codex_session(&later.join("codex/sessions").join(rollout), "local", 1000);
    client
        .get(format!("{}/api/codex/sync", server.url))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    let rows = records(&client, &server, "codex").await;
    assert_eq!(rows.len(), 3);
    assert_eq!(
        rows.iter()
            .map(|row| row["delta_tokens"]["input"].as_u64().unwrap())
            .sum::<u64>(),
        1500
    );

    // Preserve the established empty-state reason even when the missing events
    // directory belongs to an extra source rather than the primary home.
    fs::remove_file(remote.join("copilot/session-state/copilot-b/events.jsonl")).unwrap();
    let missing = client
        .get(format!("{}/api/copilot/session/copilot-b", server.url))
        .send()
        .await
        .unwrap();
    assert_eq!(missing.status(), reqwest::StatusCode::NOT_FOUND);
    assert_eq!(
        missing.json::<Value>().await.unwrap()["reason"],
        "no_events_yet"
    );

    check_codex_segments(&client, &server, &primary, &remote).await;

    // Invalid configuration must surface through Sync Now and preserve existing data.
    fs::write(&config_path, "additional_sources: {codex: 'not-a-list'}\n").unwrap();
    let response = client
        .get(format!("{}/api/codex/sync", server.url))
        .send()
        .await
        .unwrap();
    assert_eq!(
        response.status(),
        reqwest::StatusCode::INTERNAL_SERVER_ERROR
    );
    assert!(response.text().await.unwrap().contains("config.yaml"));
    assert_eq!(records(&client, &server, "codex").await.len(), 3);
}

async fn check_codex_segments(
    client: &reqwest::Client,
    server: &TestServer,
    primary: &Path,
    remote: &Path,
) {
    let get = |path: &str| {
        let request = client.get(format!("{}/api/codex/{path}", server.url));
        async move {
            request
                .send()
                .await
                .unwrap()
                .error_for_status()
                .unwrap()
                .json::<Value>()
                .await
                .unwrap()
        }
    };
    // A manual sync skips indexing while the background pass is doing it, so
    // wait on both sides to know that the index covers the latest files.
    let index_idle = || async {
        let deadline = Instant::now() + Duration::from_secs(20);
        while get("search?q=needle").await["index_status"]["indexing"] == true {
            assert!(Instant::now() < deadline, "search indexing did not finish");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    };
    let sync = || async {
        index_idle().await;
        get("sync").await;
        index_idle().await;
    };
    let segment = |hour: u32, text: &str, input: u64| {
        let ts = format!("2026-09-12T{hour:02}:00:00Z");
        [
            json!({"timestamp":ts,"type":"session_meta","payload":{"id":"split","source":"cli"}}),
            json!({"timestamp":ts,"type":"event_msg","payload":{"type":"user_message","message":text}}),
            json!({"timestamp":ts,"type":"event_msg","payload":{"type":"agent_message","message":"answer"}}),
            json!({"timestamp":ts,"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":input,"output_tokens":10}}}}),
        ].into_iter().map(|event| format!("{event}\n")).collect::<String>()
    };
    let later = primary.join("codex/sessions/rollout-2026-09-12T11-00-00-split_b.jsonl");
    let earlier =
        remote.join("codex/archived_sessions/rollout-2026-09-12T10-00-00-split.jsonl.zst");
    fs::write(&later, segment(11, "secondneedle", 200)).unwrap();
    sync().await;
    assert_eq!(get("search?q=secondneedle").await["total_matches"], 1);
    let packed = zstd::encode_all(segment(10, "firstneedle", 100).as_bytes(), 1).unwrap();
    fs::write(&earlier, &packed).unwrap();
    sync().await;

    let daily = get("usage/2026-09-12").await;
    assert_eq!(daily["sessions"][0]["max_turn_no"], 2);
    let period = get("model-sessions?period=2026-09&model=GPT-5.3-Codex").await;
    let split = period["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["session_id"] == "split")
        .unwrap();
    assert_eq!(split["max_turn_no"], 2);
    let export = get("usage/2026-09-12/export").await;
    assert_eq!(export["records"].as_array().unwrap().len(), 2);
    assert!(export["records"]
        .as_array()
        .unwrap()
        .iter()
        .all(|entry| entry["turn_no"] == 1));

    for second in ["secondneedle", "updatedneedle"] {
        if second == "updatedneedle" {
            fs::write(&later, segment(11, second, 200)).unwrap();
            sync().await;
            assert_eq!(get("search?q=secondneedle").await["total_matches"], 0);
        }
        let details = get("session/split").await;
        assert_eq!(details["metadata"]["total_tokens"], 320);
        let timeline = details["timeline"].as_array().unwrap();
        let replies: Vec<_> = timeline
            .iter()
            .filter(|item| item["event_type"] == "AssistantReply")
            .collect();
        assert_eq!(replies.len(), 2);
        for (index, term) in ["firstneedle", second].into_iter().enumerate() {
            let result = get(&format!("search?q={term}")).await;
            assert_eq!(result["total_matches"], 1);
            let hit = &result["results"][0];
            let position = hit["item_index"].as_u64().unwrap() as usize;
            assert_eq!(timeline[position]["event_data"]["prompt"], term);
            assert_eq!(hit["turn_no"], index + 1);
            assert_eq!(replies[index]["event_data"]["turn_no"], index + 1);
            assert_eq!(
                replies[index]["event_data"]["total_tokens"],
                110 + index * 100
            );
            let daily = get(&format!("usage/2026-09-12/session-search?q={term}")).await;
            assert_eq!(daily["matches"][0]["session_id"], "split");
        }
    }
    // A failed read of one segment must not replace the complete search index.
    // Issue #97: broken content is read once, not on every pass.
    let index_signature = || {
        rusqlite::Connection::open(server.root.join("insights/token_usage_insights.db"))
            .unwrap()
            .query_row(
                "SELECT file_size, file_mtime FROM search_indexed_files WHERE session_id = 'split'",
                [],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
            )
            .unwrap()
    };
    let failures = || {
        fs::read_to_string(server.root.join("server.log"))
            .unwrap()
            .matches("解析 Codex 會話檔案")
            .count()
    };
    let healthy = index_signature();
    let earlier_failures = failures();
    fs::write(&earlier, &packed[..packed.len() - 1]).unwrap();
    sync().await;
    let damaged = index_signature();
    assert_ne!(damaged, healthy);
    for _ in 0..4 {
        sync().await;
    }
    assert_eq!(index_signature(), damaged);
    // The background pass may also have caught the file halfway through the write.
    let new_failures = failures() - earlier_failures;
    assert!((1..=2).contains(&new_failures), "{new_failures} failures");
    let unavailable = client
        .get(format!("{}/api/codex/session/split", server.url))
        .send()
        .await
        .unwrap();
    assert_eq!(unavailable.status(), reqwest::StatusCode::NOT_FOUND);
    assert_eq!(
        unavailable.json::<Value>().await.unwrap()["reason"],
        "content_unavailable"
    );
    for term in ["firstneedle", "updatedneedle"] {
        assert_eq!(get(&format!("search?q={term}")).await["total_matches"], 1);
    }
    fs::write(&earlier, &packed).unwrap();
    sync().await;
    assert_eq!(get("session/split").await["metadata"]["total_tokens"], 320);

    // Issue #95: a deleted segment leaves a gap instead of hiding the others.
    let prompts = |details: &Value| {
        details["timeline"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|item| {
                let data = &item["event_data"];
                if data["status_type"] == "segment_missing" {
                    return Some(("missing".to_string(), 0));
                }
                Some((
                    data["prompt"].as_str()?.to_string(),
                    data["turn_no"].as_u64()?,
                ))
            })
            .collect::<Vec<_>>()
    };
    let expected = |items: &[(&str, u64)]| {
        items
            .iter()
            .map(|(text, turn)| (text.to_string(), *turn))
            .collect::<Vec<_>>()
    };
    let later_content = fs::read_to_string(&later).unwrap();
    fs::remove_file(&earlier).unwrap();
    let appended = json!({"timestamp":"2026-09-12T12:00:00Z","type":"event_msg","payload":{"type":"user_message","message":"thirdneedle"}});
    fs::write(&later, format!("{later_content}{appended}\n")).unwrap();
    // Repeat to prove that reindexing with a gap is stable.
    for _ in 0..2 {
        sync().await;
        let details = get("session/split").await;
        assert_eq!(
            prompts(&details),
            expected(&[("missing", 0), ("updatedneedle", 2), ("thirdneedle", 3)])
        );
        assert_eq!(details["metadata"]["total_tokens"], 320);
        for term in ["updatedneedle", "thirdneedle"] {
            let result = get(&format!("search?q={term}")).await;
            assert_eq!(result["total_matches"], 1);
            let position = result["results"][0]["item_index"].as_u64().unwrap() as usize;
            assert_eq!(details["timeline"][position]["event_data"]["prompt"], term);
        }
        // The lost segment stays searchable but has no row to jump to.
        let result = get("search?q=firstneedle").await;
        assert_eq!(result["total_matches"], 1);
        assert_eq!(result["results"][0]["item_index"], Value::Null);
    }
    for (term, matches, unavailable) in [("updatedneedle", 1, 0), ("firstneedle", 0, 1)] {
        let daily = get(&format!("usage/2026-09-12/session-search?q={term}")).await;
        assert_eq!(daily["matches"].as_array().unwrap().len(), matches);
        assert_eq!(daily["unavailable_sessions"], unavailable);
    }

    // The gap follows the segment order, wherever the missing file was.
    fs::write(&earlier, &packed).unwrap();
    fs::remove_file(&later).unwrap();
    sync().await;
    assert_eq!(
        prompts(&get("session/split").await),
        expected(&[("firstneedle", 1), ("missing", 0)])
    );

    // With every segment gone the reason is explicit and the index survives.
    fs::remove_file(&earlier).unwrap();
    sync().await;
    let gone = client
        .get(format!("{}/api/codex/session/split", server.url))
        .send()
        .await
        .unwrap();
    assert_eq!(gone.status(), reqwest::StatusCode::NOT_FOUND);
    assert_eq!(
        gone.json::<Value>().await.unwrap()["reason"],
        "file_missing"
    );
    for term in ["firstneedle", "updatedneedle", "thirdneedle"] {
        assert_eq!(get(&format!("search?q={term}")).await["total_matches"], 1);
    }

    // Restoring the files brings back every row and its search position.
    fs::write(&earlier, &packed).unwrap();
    fs::write(&later, format!("{later_content}{appended}\n")).unwrap();
    sync().await;
    let details = get("session/split").await;
    assert_eq!(
        prompts(&details),
        expected(&[("firstneedle", 1), ("updatedneedle", 2), ("thirdneedle", 3)])
    );
    for term in ["firstneedle", "updatedneedle", "thirdneedle"] {
        let result = get(&format!("search?q={term}")).await;
        assert_eq!(result["total_matches"], 1);
        let position = result["results"][0]["item_index"].as_u64().unwrap() as usize;
        assert_eq!(details["timeline"][position]["event_data"]["prompt"], term);
    }
}
