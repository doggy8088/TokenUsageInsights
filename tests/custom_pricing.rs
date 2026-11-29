//! `config.yaml` 的 `pricing.models` 自訂價格與模型別名整合測試。
//!
//! 這裡用真實的啟動流程（含 `pricing.csv`）驗證三件事：自訂數值價格、
//! 「等同某既有模型」的別名、以及設定檔錯誤時仍能正常服務並套用其餘有效項。

use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const DATE: &str = "2026-09-11";

struct TestServer {
    child: Child,
    root: PathBuf,
    config_path: PathBuf,
    url: String,
}

impl Drop for TestServer {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = fs::remove_dir_all(&self.root);
    }
}

impl TestServer {
    fn write_config(&self, content: &str) {
        fs::write(&self.config_path, content).unwrap();
    }
}

fn claude_session(path: &Path, session: &str, model: &str, input: u64, output: u64) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let entry = json!({
        "type": "assistant",
        "timestamp": format!("{DATE}T10:00:00Z"),
        "sessionId": session,
        "message": {
            "id": "response-1",
            "role": "assistant",
            "model": model,
            "content": [{"type": "text", "text": "local model turn"}],
            "usage": {"input_tokens": input, "output_tokens": output}
        }
    });
    fs::write(path, format!("{entry}\n")).unwrap();
}

async fn json(client: &reqwest::Client, url: String) -> (u16, Value) {
    try_json(client, url).await.expect("request must succeed")
}

/// 啟動輪詢期間連線可能尚未就緒，因此允許回傳 `None`。
async fn try_json(client: &reqwest::Client, url: String) -> Option<(u16, Value)> {
    let response = client.get(url).send().await.ok()?;
    let status = response.status().as_u16();
    let body = response.json::<Value>().await.ok()?;
    Some((status, body))
}

fn model_cost(body: &Value, model: &str) -> f64 {
    body["models"]
        .as_array()
        .expect("models array")
        .iter()
        .find(|entry| entry["model"] == model)
        .unwrap_or_else(|| panic!("model {model} missing from {body}"))["cost_usd"]
        .as_f64()
        .unwrap()
}

#[tokio::test]
async fn custom_prices_and_aliases_drive_daily_cost_estimates() {
    let root = std::env::temp_dir().join(format!(
        "insights-custom-pricing-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let primary = root.join("primary");
    fs::create_dir_all(root.join("insights")).unwrap();
    let projects = primary.join("claude/projects/project");
    // 別名模型（未收錄在 pricing.csv）與帶裝飾後綴的版本必須等價。
    claude_session(
        &projects.join("alias.jsonl"),
        "alias",
        "duotify-dev",
        1_000_000,
        1_000_000,
    );
    claude_session(
        &projects.join("decorated.jsonl"),
        "decorated",
        "duotify-dev:1017",
        1_000_000,
        1_000_000,
    );
    claude_session(
        &projects.join("flat.jsonl"),
        "flat",
        "local-flat",
        1_000_000,
        1_000_000,
    );

    let config_path = root.join("insights/config.yaml");
    fs::write(
        &config_path,
        "pricing:\n  models:\n    local-cheap:\n      input: 1\n      output: 2\n    local-flat:\n      input: 0.5\n      cache_input: 0.05\n      output: 0.5\n    duotify-dev: 'local-cheap'\n",
    )
    .unwrap();

    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let mut command = Command::new(env!("CARGO_BIN_EXE_token-usage-insights"));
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
        config_path,
        url: format!("http://127.0.0.1:{port}"),
    };
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(10))
        .build()
        .unwrap();

    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        if let Some((_, body)) =
            try_json(&client, format!("{}/api/claude/usage/{DATE}", server.url)).await
        {
            if body["summary"]["total_sessions"].as_u64() == Some(3) {
                break;
            }
        }
        assert!(
            Instant::now() < deadline && server.child.try_wait().unwrap().is_none(),
            "startup failed: {}",
            fs::read_to_string(server.root.join("server.log")).unwrap()
        );
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    // 別名 ×2 = 3.0 + 3.0，數值模型 = 0.5 + 0.5。
    let (status, body) = json(&client, format!("{}/api/claude/usage/{DATE}", server.url)).await;
    assert_eq!(status, 200);
    let total = body["summary"]["total_cost_usd"].as_f64().unwrap();
    assert!(
        (total - 7.0).abs() < 1e-9,
        "unexpected total cost: {total}\n{body}"
    );

    let (status, pricing) = json(&client, format!("{}/api/claude/pricing", server.url)).await;
    assert_eq!(status, 200);
    let rows = pricing.as_array().expect("pricing rows");
    let find = |model: &str| {
        rows.iter()
            .find(|row| row["model_name"] == model)
            .unwrap_or_else(|| panic!("{model} missing from pricing table"))
    };
    assert_eq!(find("local-cheap")["deployment_type"], "config.yaml 自訂");
    assert_eq!(find("local-cheap")["input_price"].as_f64().unwrap(), 1.0);
    assert_eq!(
        find("local-flat")["cache_input_price"].as_f64().unwrap(),
        0.05
    );
    assert_eq!(find("duotify-dev")["deployment_type"], "config.yaml 別名");
    assert_eq!(find("duotify-dev")["output_price"].as_f64().unwrap(), 2.0);
    assert!(
        rows.iter().any(|row| row["deployment_type"] == "Google AI"),
        "pricing.csv rows must stay in the table"
    );

    // 設定檔錯誤只影響該筆：其他模型價格不受影響，API 仍正常回應。
    server.write_config(
        "pricing:\n  models:\n    local-cheap:\n      input: 1\n      output: 2\n    local-flat:\n      input: 0.5\n    duotify-dev: 'local-cheap'\n",
    );
    let (status, body) = json(&client, format!("{}/api/claude/usage/{DATE}", server.url)).await;
    assert_eq!(status, 200);
    assert!(
        (model_cost(&body, "duotify-dev") - 3.0).abs() < 1e-9,
        "{body}"
    );
    assert!(
        (model_cost(&body, "duotify-dev:1017") - 3.0).abs() < 1e-9,
        "{body}"
    );

    let log = fs::read_to_string(server.root.join("server.log")).unwrap();
    assert!(
        log.contains("local-flat"),
        "warning missing from log: {log}"
    );
    // 設定檔在每個請求都會重讀，但同一則設定警告只能輸出一次。
    assert_eq!(
        log.matches("pricing.models.local-flat 已忽略").count(),
        1,
        "runtime warnings must be reported once: {log}"
    );
}
