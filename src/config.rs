use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

/// Keys deliberately match dashboard assistant identifiers, with separate
/// entries for the collectors that split one assistant across two data roots:
/// Copilot CLI/App share a home, while Antigravity CLI/App use distinct homes.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Ord, PartialEq, PartialOrd)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Harness {
    Antigravity,
    AntigravityApp,
    Copilot,
    CopilotApp,
    Vscode,
    Codex,
    Claude,
    Cursor,
    Grok,
    Pi,
    Omp,
    Muse,
    Mcode,
}

impl Harness {
    /// `additional_sources` 在 `config.yaml` 中使用的鍵名；啟動訊息需要它才能
    /// 印出使用者看得懂的來源名稱（而不是 Rust 的 `Debug` 變體名）。
    pub(crate) fn config_key(self) -> &'static str {
        match self {
            Self::Antigravity => "antigravity",
            Self::AntigravityApp => "antigravity_app",
            Self::Copilot => "copilot",
            Self::CopilotApp => "copilot_app",
            Self::Vscode => "vscode",
            Self::Codex => "codex",
            Self::Claude => "claude",
            Self::Cursor => "cursor",
            Self::Grok => "grok",
            Self::Pi => "pi",
            Self::Omp => "omp",
            Self::Muse => "muse",
            Self::Mcode => "mcode",
        }
    }

    pub(crate) fn primary_root(self) -> Option<PathBuf> {
        use crate::db;
        Some(match self {
            Self::Antigravity => db::get_antigravity_dir(),
            Self::AntigravityApp => crate::paths::antigravity_app_dir(),
            Self::Copilot => db::get_copilot_dir(),
            Self::CopilotApp => crate::paths::copilot_app_dir(),
            Self::Vscode => return None, // VS Code discovers multiple platform defaults.
            Self::Codex => db::get_codex_dir(),
            Self::Claude => db::get_claude_dir(),
            Self::Cursor => db::get_cursor_dir(),
            Self::Grok => db::get_grok_dir(),
            Self::Pi => db::get_pi_dir(),
            Self::Omp => db::get_omp_dir(),
            Self::Muse => db::get_muse_dir(),
            Self::Mcode => db::get_mcode_dir(),
        })
    }
}

#[derive(Debug, Default, Deserialize)]
pub(crate) struct SourceConfig {
    #[serde(default)]
    additional_sources: BTreeMap<Harness, Vec<PathBuf>>,
    /// 實際載入的設定檔路徑；由 [`SourceConfig::parse`] 填入，僅供啟動訊息顯示，
    /// 不屬於使用者可設定的欄位。
    #[serde(skip)]
    config_path: Option<PathBuf>,
}

/// Keep the existing config search order shared with the updater. The first
/// existing file wins; a malformed or unreadable file must not silently select
/// a different set of source directories from a fallback file.
pub(crate) fn read_config_file() -> Result<Option<(PathBuf, String)>, String> {
    let mut candidates = vec![crate::db::get_insights_dir().join("config.yaml")];
    #[cfg(windows)]
    if let Some(dir) = dirs::data_local_dir() {
        candidates.push(dir.join("TokenUsageInsights/config.yaml"));
    }
    #[cfg(not(windows))]
    if let Some(home) = dirs::home_dir() {
        candidates.push(home.join(".token-usage-insights/config.yaml"));
    }
    candidates.push(PathBuf::from("config.yaml"));
    for path in candidates {
        match std::fs::read_to_string(&path) {
            Ok(content) => return Ok(Some((path, content))),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(format!("無法讀取 {}: {error}", path.display())),
        }
    }
    Ok(None)
}

impl SourceConfig {
    pub(crate) fn load() -> Result<Self, String> {
        match read_config_file()? {
            Some((path, content)) => Self::parse(&content, &path),
            None => Ok(Self::default()),
        }
    }

    fn parse(content: &str, config_path: &Path) -> Result<Self, String> {
        let mut config: Self = serde_yaml_ng::from_str(content)
            .map_err(|error| format!("{} 設定格式錯誤: {error}", config_path.display()))?;
        config.config_path = Some(config_path.to_path_buf());
        let base = config_path.parent().unwrap_or_else(|| Path::new("."));
        for (harness, paths) in &mut config.additional_sources {
            for path in paths {
                if path.as_os_str().to_string_lossy().trim().is_empty() {
                    return Err(format!(
                        "{} 的 additional_sources.{harness:?} 不可包含空白路徑",
                        config_path.display()
                    ));
                }
                *path = crate::paths::expand_common_prefix(path.clone());
                if path.is_relative() {
                    *path = base.join(&path);
                }
                *path = absolute_root(path);
            }
        }
        Ok(config)
    }

    /// 啟動時回報實際載入的 `additional_sources`：使用者才能確認設定檔是否真的
    /// 被讀到、路徑是否還存在，以及哪些路徑因為重複而未生效。
    ///
    /// 沒有任何額外來源時回傳 `None`，避免預設安裝每次啟動都多印一段沒有內容的訊息。
    pub(crate) fn additional_sources_report(&self) -> Option<String> {
        let total: usize = self.additional_sources.values().map(Vec::len).sum();
        if total == 0 {
            return None;
        }

        let location = self
            .config_path
            .as_ref()
            .map(|path| format!("，設定檔：{}", path.display()))
            .unwrap_or_default();
        let mut lines = Vec::with_capacity(total + 1);
        lines.push(format!(
            "📁 已載入 additional_sources 額外來源（共 {total} 個路徑{location}）"
        ));

        for (harness, paths) in &self.additional_sources {
            // 實際同步時採用的清單（含去重與 Antigravity CLI/App 互斥規則），
            // 據此標示哪些設定路徑不會被讀取，避免訊息與實際行為不一致。
            let roots = self.roots(*harness);
            let mut reported: HashSet<&Path> = HashSet::new();
            for path in paths {
                let note =
                    if !reported.insert(path.as_path()) || !roots.iter().any(|root| root == path) {
                        "（與其他來源重複，已略過）"
                    } else if !path.exists() {
                        "（目前不存在）"
                    } else {
                        ""
                    };
                lines.push(format!(
                    "   • {}：{}{note}",
                    harness.config_key(),
                    path.display()
                ));
            }
        }

        Some(lines.join("\n"))
    }

    pub(crate) fn roots(&self, harness: Harness) -> Vec<PathBuf> {
        let mut roots: Vec<_> = harness.primary_root().into_iter().collect();
        if let Some(additional) = self.additional_sources.get(&harness) {
            roots.extend(additional.iter().cloned());
        }
        // Copilot CLI and App share the same home layout. A configured Copilot
        // home can contain both kinds of sessions, just like the default home.
        if harness == Harness::CopilotApp {
            if let Some(additional) = self.additional_sources.get(&Harness::Copilot) {
                roots.extend(additional.iter().cloned());
            }
        }
        let roots = deduplicate_roots(roots);
        if matches!(harness, Harness::Antigravity | Harness::AntigravityApp) {
            return retain_distinct_antigravity_roots(
                harness,
                roots,
                &crate::db::get_antigravity_dir(),
                &crate::paths::antigravity_app_dir(),
            );
        }
        roots
    }
}

/// Antigravity CLI and App keep separate homes, but `additional_sources` is
/// user supplied and may list the other collector's directory (older docs even
/// suggested adding the App home under `antigravity`). Importing one directory
/// under two source kinds would count the same transcript twice, so each
/// Antigravity harness drops the other's root and keeps every other configured
/// path untouched.
fn retain_distinct_antigravity_roots(
    harness: Harness,
    roots: Vec<PathBuf>,
    cli_root: &Path,
    app_root: &Path,
) -> Vec<PathBuf> {
    let excluded = match harness {
        Harness::Antigravity => app_root,
        Harness::AntigravityApp => cli_root,
        _ => return roots,
    };
    let excluded = absolute_root(excluded);
    roots
        .into_iter()
        .filter(|root| absolute_root(root) != excluded)
        .collect()
}

pub(crate) fn absolute_root(path: &Path) -> PathBuf {
    let absolute = path.canonicalize().unwrap_or_else(|_| {
        if path.is_absolute() {
            path.to_path_buf()
        } else {
            std::env::current_dir().unwrap_or_default().join(path)
        }
    });
    crate::paths::strip_windows_verbatim_prefix(absolute)
}

pub(crate) fn deduplicate_roots(roots: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    roots
        .into_iter()
        .map(|path| absolute_root(&path))
        .filter(|path| seen.insert(path.clone()))
        .collect()
}

pub(crate) fn configured_roots(harness: Harness) -> Result<Vec<PathBuf>, String> {
    Ok(SourceConfig::load()?.roots(harness))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn existing_update_config_and_empty_documents_keep_default_sources() {
        for yaml in [
            "",
            "# comment\n",
            "auto_update: yes\nupdate_check_interval: '7'\n",
        ] {
            let config = SourceConfig::parse(yaml, Path::new("config.yaml")).unwrap();
            assert!(config.additional_sources.is_empty());
            assert_eq!(
                config.roots(Harness::Codex),
                vec![absolute_root(&crate::db::get_codex_dir())]
            );
        }
    }

    #[test]
    fn paths_accept_yaml_quotes_home_prefixes_and_config_relative_locations() {
        let base = std::env::temp_dir().join("insights-config-tests");
        let config = SourceConfig::parse(
            "additional_sources:\n  codex:\n    - '../Cloud Drive/laptop/.codex'\n    - '~/cloud/desktop/.codex'\n    - '$HOME/cloud/desktop/.codex'\n    - '../Cloud Drive/hash # directory/.codex'\n  claude: []\n",
            &base.join("config.yaml"),
        ).unwrap();
        let roots = config.roots(Harness::Codex);
        assert!(roots.contains(&base.join("../Cloud Drive/laptop/.codex")));
        assert!(roots.contains(&base.join("../Cloud Drive/hash # directory/.codex")));
        if let Some(home) = dirs::home_dir() {
            assert_eq!(
                roots
                    .iter()
                    .filter(|p| **p == home.join("cloud/desktop/.codex"))
                    .count(),
                1
            );
        }
        assert_eq!(config.roots(Harness::Claude).len(), 1);
    }

    #[test]
    fn every_harness_accepts_multiple_roots_and_copilot_shares_app_homes() {
        let keys = [
            "antigravity",
            "antigravity_app",
            "copilot",
            "copilot_app",
            "vscode",
            "codex",
            "claude",
            "cursor",
            "grok",
            "pi",
            "omp",
            "muse",
            "mcode",
        ];
        let yaml = format!(
            "additional_sources:\n{}",
            keys.iter()
                .map(|key| format!("  {key}: ['first/{key}', 'second/{key}']\n"))
                .collect::<String>()
        );
        let config = SourceConfig::parse(&yaml, Path::new("config.yaml")).unwrap();
        assert_eq!(config.additional_sources.len(), keys.len());
        for (harness, paths) in &config.additional_sources {
            assert_eq!(paths.len(), 2);
            assert!(paths
                .iter()
                .all(|path| config.roots(*harness).contains(path)));
        }
        for path in &config.additional_sources[&Harness::Copilot] {
            assert!(config.roots(Harness::CopilotApp).contains(path));
        }
    }

    #[test]
    fn additional_sources_report_stays_silent_without_configured_paths() {
        for yaml in ["", "additional_sources:\n  codex: []\n  claude: []\n"] {
            let config = SourceConfig::parse(yaml, Path::new("config.yaml")).unwrap();
            assert!(config.additional_sources_report().is_none());
        }
        assert!(SourceConfig::default()
            .additional_sources_report()
            .is_none());
    }

    #[test]
    fn additional_sources_report_lists_paths_and_flags_missing_or_repeated_ones() {
        let base =
            std::env::temp_dir().join(format!("insights-source-report-{}", std::process::id()));
        let existing = base.join("cloud/laptop/.codex");
        std::fs::create_dir_all(&existing).unwrap();
        let missing = base.join("offline/.codex");
        let existing = absolute_root(&existing);
        let config = SourceConfig::parse(
            &format!(
                "additional_sources:\n  codex:\n    - '{}'\n    - '{}'\n    - '{}'\n",
                existing.display(),
                existing.display(),
                missing.display()
            ),
            &base.join("config.yaml"),
        )
        .unwrap();

        let report = config.additional_sources_report().unwrap();
        let lines: Vec<&str> = report.lines().collect();
        assert_eq!(lines.len(), 4, "{report}");
        assert_eq!(
            lines[0],
            format!(
                "📁 已載入 additional_sources 額外來源（共 3 個路徑，設定檔：{}）",
                base.join("config.yaml").display()
            )
        );
        assert_eq!(lines[1], format!("   • codex：{}", existing.display()));
        assert_eq!(
            lines[2],
            format!(
                "   • codex：{}（與其他來源重複，已略過）",
                existing.display()
            )
        );
        assert_eq!(
            lines[3],
            format!("   • codex：{}（目前不存在）", missing.display())
        );

        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn harness_config_keys_round_trip_through_the_config_parser() {
        let harnesses = [
            Harness::Antigravity,
            Harness::AntigravityApp,
            Harness::Copilot,
            Harness::CopilotApp,
            Harness::Vscode,
            Harness::Codex,
            Harness::Claude,
            Harness::Cursor,
            Harness::Grok,
            Harness::Pi,
            Harness::Omp,
            Harness::Muse,
            Harness::Mcode,
        ];
        let mut keys = HashSet::new();
        for harness in harnesses {
            let key = harness.config_key();
            assert!(keys.insert(key), "duplicate config key: {key}");
            let config = SourceConfig::parse(
                &format!("additional_sources:\n  {key}: ['key-probe/{key}']\n"),
                Path::new("config.yaml"),
            )
            .unwrap();
            assert_eq!(
                config
                    .additional_sources
                    .keys()
                    .copied()
                    .collect::<Vec<_>>(),
                vec![harness],
                "{key} must deserialize back to {harness:?}"
            );
        }
    }

    #[test]
    fn invalid_source_shapes_and_typos_report_the_config_file() {
        for yaml in [
            "additional_sources: [codex]",
            "additional_sources: {codxe: []}",
            "additional_sources: {codex: /tmp/codex}",
            "additional_sources: {codex: ['']}",
            "additional_sources: {codex: ['   ']}",
            "additional_sources: {codex: [}",
        ] {
            let error = SourceConfig::parse(yaml, Path::new("test-config.yaml")).unwrap_err();
            assert!(error.contains("test-config.yaml"), "{error}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn repeated_and_symlinked_roots_are_scanned_once() {
        let root =
            std::env::temp_dir().join(format!("insights-source-links-{}", std::process::id()));
        std::fs::create_dir_all(root.join("original")).unwrap();
        std::os::unix::fs::symlink(root.join("original"), root.join("alias")).unwrap();
        assert_eq!(
            deduplicate_roots(vec![
                root.join("original"),
                root.join("alias"),
                root.join("original/.")
            ])
            .len(),
            1
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn antigravity_cli_and_app_homes_are_never_scanned_twice() {
        let base = std::env::temp_dir().join("insights-antigravity-roots");
        let cli = base.join("antigravity-cli");
        let app = base.join("antigravity");
        let other = base.join("cloud/antigravity-cli");

        // The App home listed under the CLI harness is dropped; every other
        // configured root (e.g. another computer's CLI home) is kept.
        assert_eq!(
            retain_distinct_antigravity_roots(
                Harness::Antigravity,
                vec![cli.clone(), app.clone(), other.clone()],
                &cli,
                &app,
            ),
            vec![cli.clone(), other.clone()]
        );

        // And the CLI home listed under the App harness is dropped as well.
        assert_eq!(
            retain_distinct_antigravity_roots(
                Harness::AntigravityApp,
                vec![app.clone(), cli.clone(), other.clone()],
                &cli,
                &app,
            ),
            vec![app.clone(), other.clone()]
        );

        // Other collectors are unaffected by the Antigravity split.
        assert_eq!(
            retain_distinct_antigravity_roots(
                Harness::Copilot,
                vec![app.clone(), cli.clone()],
                &cli,
                &app,
            ),
            vec![app, cli]
        );
    }
}
