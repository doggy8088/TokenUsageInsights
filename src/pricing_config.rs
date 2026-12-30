use serde_yaml_ng::{Mapping, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use crate::pricing::{parse_threshold_rule, PricingEntry, PricingRule};

/// 「費用標準」表格中標示自訂價格來源的部署類型文字。
const CUSTOM_DEPLOYMENT: &str = "config.yaml 自訂";
const ALIAS_DEPLOYMENT: &str = "config.yaml 別名";

/// `config.yaml` 的 `pricing.models` 解析結果。
#[derive(Debug, Default)]
pub(crate) struct PricingOverrides {
    /// 自訂數值價格（設定檔順序），會排在 pricing.csv 規則之前。
    pub(crate) rules: Vec<PricingRule>,
    /// 正規化別名 → 已解析的目標模型標籤。
    pub(crate) aliases: Vec<(String, String)>,
    /// 供「費用標準」表格與啟動訊息顯示的列。
    pub(crate) entries: Vec<PricingEntry>,
    /// 別名原名 → 目標模型標籤（啟動訊息用）。
    pub(crate) alias_targets: Vec<(String, String)>,
    pub(crate) config_path: Option<PathBuf>,
    pub(crate) warnings: Vec<String>,
}

/// 讀取 `config.yaml` 的 `pricing` 區塊；任何錯誤都只回報 warning，不影響看板。
pub(crate) fn load_overrides(base_rules: &[PricingRule]) -> PricingOverrides {
    let (path, content) = match crate::config::read_config_file() {
        Ok(Some(found)) => found,
        Ok(None) => return PricingOverrides::default(),
        Err(error) => {
            let mut overrides = PricingOverrides::default();
            overrides.warnings.push(error);
            return overrides;
        }
    };
    let mut overrides = parse_overrides(&content, &path, base_rules);
    overrides.config_path = Some(path);
    overrides
}

/// 解析設定檔內容；抽離檔案讀取以便測試。
pub(crate) fn parse_overrides(
    content: &str,
    config_path: &Path,
    base_rules: &[PricingRule],
) -> PricingOverrides {
    let mut overrides = PricingOverrides::default();
    let document: Value = match serde_yaml_ng::from_str(content) {
        Ok(value) => value,
        Err(error) => {
            overrides.warnings.push(format!(
                "{} 設定格式錯誤，pricing 自訂價格未載入：{error}",
                config_path.display()
            ));
            return overrides;
        }
    };

    let Some(pricing) = document.get("pricing").filter(|value| !value.is_null()) else {
        return overrides;
    };
    let Value::Mapping(pricing) = pricing else {
        overrides.warnings.push(format!(
            "{} 的 pricing 必須是對照表，格式為 `pricing: {{ models: {{ ... }} }}`",
            config_path.display()
        ));
        return overrides;
    };
    // 打錯鍵名時若不提示，使用者只會看到費用仍然估算失敗。
    let unknown: Vec<String> = pricing
        .keys()
        .filter_map(|key| key.as_str())
        .filter(|key| *key != "models")
        .map(str::to_string)
        .collect();
    if !unknown.is_empty() {
        overrides.warnings.push(format!(
            "{} 的 pricing 只支援 models 鍵，已忽略：{}",
            config_path.display(),
            unknown.join("、")
        ));
    }
    let Some(models) = pricing.get("models").filter(|value| !value.is_null()) else {
        return overrides;
    };
    let Value::Mapping(models) = models else {
        overrides.warnings.push(format!(
            "{} 的 pricing.models 必須是「模型名稱: 價格」對照表",
            config_path.display()
        ));
        return overrides;
    };

    let mut aliases: Vec<(String, String)> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for (key, value) in models {
        let Some(raw_name) = key.as_str() else {
            overrides.warnings.push(format!(
                "{} 的 pricing.models 有非字串的模型名稱，已忽略",
                config_path.display()
            ));
            continue;
        };
        let name = raw_name.trim().to_string();
        if name.is_empty() {
            overrides.warnings.push(format!(
                "{} 的 pricing.models 有空白的模型名稱，已忽略",
                config_path.display()
            ));
            continue;
        }
        let normalized = normalize(&name);
        if normalized.is_empty() {
            overrides
                .warnings
                .push(format!("{name} 不是有效的模型名稱，已忽略"));
            continue;
        }
        if !seen.insert(normalized) {
            overrides.warnings.push(format!(
                "{} 的 pricing.models.{name} 與先前的名稱重複（比對時忽略大小寫與符號），已忽略",
                config_path.display()
            ));
            continue;
        }

        match value {
            Value::String(target) => {
                let target = target.trim();
                if target.is_empty() {
                    overrides.warnings.push(format!(
                        "{} 的 pricing.models.{name} 已忽略：別名不可為空白字串",
                        config_path.display()
                    ));
                    continue;
                }
                aliases.push((name, target.to_string()));
            }
            _ => match parse_prices(value) {
                Ok((input_price, cache_input_price, output_price)) => {
                    overrides.rules.push(PricingRule {
                        model_name: name.clone(),
                        input_price,
                        cache_input_price,
                        output_price,
                    });
                    overrides.entries.push(PricingEntry {
                        model_name: name,
                        deployment_type: CUSTOM_DEPLOYMENT.to_string(),
                        unit: "1M Tokens".to_string(),
                        input_price,
                        cache_input_price,
                        output_price,
                        batch_api_price: "N/A".to_string(),
                    });
                }
                Err(reason) => overrides.warnings.push(format!(
                    "{} 的 pricing.models.{name} 已忽略：{reason}",
                    config_path.display()
                )),
            },
        }
    }

    let alias_map: HashMap<String, (String, String)> = aliases
        .iter()
        .map(|(name, target)| (normalize(name), (name.clone(), target.clone())))
        .collect();
    let available: Vec<PricingRule> = overrides
        .rules
        .iter()
        .cloned()
        .chain(base_rules.iter().cloned())
        .collect();

    for (name, _) in &aliases {
        let key = normalize(name);
        match resolve_alias(&key, &alias_map, &available) {
            Ok((label, rule)) => {
                overrides.aliases.push((key, label.clone()));
                overrides.alias_targets.push((name.clone(), label));
                overrides.entries.push(PricingEntry {
                    model_name: name.clone(),
                    deployment_type: ALIAS_DEPLOYMENT.to_string(),
                    unit: "1M Tokens".to_string(),
                    input_price: rule.input_price,
                    cache_input_price: rule.cache_input_price,
                    output_price: rule.output_price,
                    batch_api_price: "N/A".to_string(),
                });
            }
            Err(reason) => overrides.warnings.push(format!(
                "{} 的 pricing.models.{name} 已忽略：{reason}",
                config_path.display()
            )),
        }
    }

    overrides
}

/// 啟動訊息：列出已載入的自訂價格與所有被忽略的設定；沒有任何內容時回傳 `None`。
pub(crate) fn startup_report(overrides: &PricingOverrides) -> Option<String> {
    if overrides.entries.is_empty() && overrides.warnings.is_empty() {
        return None;
    }

    let location = overrides
        .config_path
        .as_ref()
        .map(|path| format!("，設定檔：{}", path.display()))
        .unwrap_or_default();
    let mut lines = Vec::new();
    if !overrides.entries.is_empty() {
        lines.push(format!(
            "💰 已載入 config.yaml 自訂模型價格：{} 筆{location}",
            overrides.entries.len()
        ));
        for entry in &overrides.entries {
            if entry.deployment_type == ALIAS_DEPLOYMENT {
                let target = overrides
                    .alias_targets
                    .iter()
                    .find(|(name, _)| name == &entry.model_name)
                    .map(|(_, target)| target.as_str())
                    .unwrap_or("?");
                lines.push(format!(
                    "   • {}：等同「{target}」（沿用該模型的完整價格規則）",
                    entry.model_name
                ));
            } else {
                lines.push(format!(
                    "   • {}：輸入 ${:.2}／快取輸入 ${:.2}／輸出 ${:.2}（每 1M tokens）",
                    entry.model_name,
                    entry.input_price,
                    entry.cache_input_price,
                    entry.output_price
                ));
            }
        }
    }
    for warning in &overrides.warnings {
        lines.push(format!("⚠️ {warning}"));
    }

    Some(lines.join("\n"))
}

fn normalize(name: &str) -> String {
    parse_threshold_rule(name).0
}

fn parse_prices(value: &Value) -> Result<(f64, f64, f64), String> {
    let Value::Mapping(map) = value else {
        return Err("值必須是模型名稱字串（別名）或含 input／output 的價格對照表".to_string());
    };
    let input_price = price_field(map, "input")?;
    let output_price = price_field(map, "output")?;
    let cache_input_price = match map.get("cache_input") {
        None => 0.0,
        Some(value) if value.is_null() => 0.0,
        Some(value) => price_value(value, "cache_input")?,
    };
    Ok((input_price, cache_input_price, output_price))
}

fn price_field(map: &Mapping, key: &str) -> Result<f64, String> {
    match map.get(key) {
        Some(value) if !value.is_null() => price_value(value, key),
        _ => Err(format!("缺少 {key} 單價（每 1M tokens 的美金金額）")),
    }
}

fn price_value(value: &Value, key: &str) -> Result<f64, String> {
    let Some(number) = value.as_f64() else {
        return Err(format!("{key} 必須是數字"));
    };
    if !number.is_finite() {
        return Err(format!("{key} 必須是有限數字"));
    }
    if number < 0.0 {
        return Err(format!("{key} 不可為負數"));
    }
    Ok(number)
}

/// 解析別名鏈結，回傳（目標模型標籤, 目標規則）。
fn resolve_alias<'a>(
    alias_key: &str,
    alias_map: &HashMap<String, (String, String)>,
    rules: &'a [PricingRule],
) -> Result<(String, &'a PricingRule), String> {
    let mut visited = HashSet::new();
    let mut current = alias_key.to_string();
    loop {
        if !visited.insert(current.clone()) {
            return Err("別名循環：別名互相指向或指回自己".to_string());
        }
        let Some((_, target)) = alias_map.get(&current) else {
            return Err(format!("別名「{current}」不存在"));
        };
        let (target_base, _) = parse_threshold_rule(target);
        if target_base.is_empty() {
            return Err(format!("別名目標「{target}」不是有效的模型名稱"));
        }
        if alias_map.contains_key(&target_base) {
            current = target_base;
            continue;
        }
        let label = find_target_label(target, &target_base, rules)?;
        let rule = rules
            .iter()
            .find(|rule| rule.model_name == label)
            .ok_or_else(|| format!("找不到模型「{target}」對應的價格規則"))?;
        return Ok((label, rule));
    }
}

/// 優先採用完整的基底名稱，只有子字串能唯一識別模型時才接受簡稱。
fn find_target_label(
    target: &str,
    target_base: &str,
    rules: &[PricingRule],
) -> Result<String, String> {
    let mut matches = BTreeMap::new();
    for rule in rules {
        let (base, threshold) = parse_threshold_rule(&rule.model_name);
        if base.is_empty() || (!base.contains(target_base) && !target_base.contains(&base)) {
            continue;
        }
        // 同一模型的分段和部署列共用一個候選。顯示時優先取第一筆無門檻的規則，
        // 實際計價仍由 PreparedPricingRules 依請求的 Token 數選擇分段。
        let label = rule.model_name.as_str();
        let (selected, tiered) = matches.entry(base).or_insert((label, threshold.is_some()));
        if *tiered && threshold.is_none() {
            *selected = label;
            *tiered = false;
        }
    }

    if let Some(&(label, _)) = matches.get(target_base) {
        return Ok(label.to_string());
    }
    if let Some(&(label, _)) = matches.values().next() {
        if matches.len() == 1 {
            return Ok(label.to_string());
        }
        let candidates = matches
            .values()
            .take(3)
            .map(|(label, _)| format!("「{label}」"))
            .collect::<Vec<_>>()
            .join("、");
        return Err(format!(
            "目標「{target}」對應到多個價格規則（{candidates}），請改用完整的模型名稱"
        ));
    }

    let mut suggestions: Vec<(&str, usize)> = rules
        .iter()
        .filter_map(|rule| {
            let (base, _) = parse_threshold_rule(&rule.model_name);
            if base.is_empty() {
                return None;
            }
            Some((
                rule.model_name.as_str(),
                base.len().abs_diff(target_base.len()),
            ))
        })
        .collect();
    suggestions.sort_by_key(|(_, distance)| *distance);
    let hint = suggestions
        .iter()
        .take(3)
        .map(|(label, _)| format!("「{label}」"))
        .collect::<Vec<_>>()
        .join("、");
    if hint.is_empty() {
        Err(format!("找不到模型「{target}」對應的價格規則"))
    } else {
        Err(format!(
            "找不到模型「{target}」對應的價格規則，相近的標籤有：{hint}"
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(name: &str, input: f64, cache: f64, output: f64) -> PricingRule {
        PricingRule {
            model_name: name.to_string(),
            input_price: input,
            cache_input_price: cache,
            output_price: output,
        }
    }

    fn parse(yaml: &str, base_rules: &[PricingRule]) -> PricingOverrides {
        parse_overrides(yaml, Path::new("config.yaml"), base_rules)
    }

    #[test]
    fn custom_prices_and_aliases_are_listed_for_the_pricing_table() {
        let base = [rule("GPT-5.1", 1.25, 0.125, 10.0)];
        let overrides = parse(
            "pricing:\n  models:\n    qwen3-coder-local:\n      input: 0.20\n      cache_input: 0.02\n      output: 0.80\n    duotify-dev: 'gpt-5.1'\n",
            &base,
        );

        assert!(overrides.warnings.is_empty(), "{:?}", overrides.warnings);
        assert_eq!(overrides.rules.len(), 1);
        assert_eq!(overrides.rules[0].model_name, "qwen3-coder-local");
        assert_eq!(overrides.rules[0].input_price, 0.20);
        assert_eq!(overrides.rules[0].cache_input_price, 0.02);
        assert_eq!(overrides.rules[0].output_price, 0.80);

        assert_eq!(
            overrides.aliases,
            vec![("duotifydev".to_string(), "GPT-5.1".to_string())]
        );
        assert_eq!(overrides.entries.len(), 2);
        assert_eq!(overrides.entries[0].deployment_type, CUSTOM_DEPLOYMENT);
        assert_eq!(overrides.entries[1].deployment_type, ALIAS_DEPLOYMENT);
        assert_eq!(overrides.entries[1].input_price, 1.25);
        assert_eq!(overrides.entries[1].output_price, 10.0);
    }

    #[test]
    fn empty_or_missing_sections_stay_silent() {
        for yaml in [
            "",
            "auto_update: false\n",
            "pricing:\n",
            "pricing:\n  models:\n",
            "additional_sources:\n  codex: ['/tmp/codex']\n",
        ] {
            let overrides = parse(yaml, &[]);
            assert!(
                overrides.warnings.is_empty(),
                "{yaml}: {:?}",
                overrides.warnings
            );
            assert!(overrides.entries.is_empty());
            assert!(startup_report(&overrides).is_none());
        }
    }

    #[test]
    fn invalid_entries_report_precise_warnings_and_keep_valid_ones() {
        let overrides = parse(
            "pricing:\n  models:\n    good:\n      input: 1\n      output: 2\n    missing_output:\n      input: 1\n    negative:\n      input: -1\n      output: 2\n    not_a_number:\n      input: abc\n      output: 2\n    blank_alias: '   '\n    list_value: [1, 2]\n",
            &[],
        );

        assert_eq!(overrides.rules.len(), 1);
        assert_eq!(overrides.rules[0].model_name, "good");
        assert_eq!(overrides.warnings.len(), 5, "{:?}", overrides.warnings);
        let joined = overrides.warnings.join("\n");
        assert!(joined.contains("pricing.models.missing_output"), "{joined}");
        assert!(joined.contains("缺少 output"), "{joined}");
        assert!(joined.contains("不可為負數"), "{joined}");
        assert!(joined.contains("必須是數字"), "{joined}");
        assert!(joined.contains("空白字串"), "{joined}");
        assert!(joined.contains("值必須是模型名稱字串"), "{joined}");
    }

    #[test]
    fn mistyped_pricing_sections_report_warnings() {
        let overrides = parse("pricing: 5\n", &[]);
        assert_eq!(overrides.warnings.len(), 1, "{:?}", overrides.warnings);
        assert!(overrides.warnings[0].contains("必須是對照表"));

        let overrides = parse(
            "pricing:\n  model:\n    qwen3-local:\n      input: 1\n",
            &[],
        );
        assert_eq!(overrides.warnings.len(), 1, "{:?}", overrides.warnings);
        assert!(
            overrides.warnings[0].contains("只支援 models 鍵"),
            "{:?}",
            overrides.warnings
        );
        assert!(
            overrides.warnings[0].contains("已忽略：model"),
            "{:?}",
            overrides.warnings
        );
        assert!(overrides.entries.is_empty());
    }

    #[test]
    fn non_mapping_models_and_broken_yaml_report_warnings() {
        let overrides = parse("pricing:\n  models: [codex]\n", &[]);
        assert_eq!(overrides.warnings.len(), 1);
        assert!(overrides.warnings[0].contains("pricing.models"));

        let overrides = parse("pricing: [\n", &[]);
        assert_eq!(overrides.warnings.len(), 1);
        assert!(overrides.warnings[0].contains("設定格式錯誤"));
    }

    #[test]
    fn aliases_resolve_through_chains_and_reject_cycles() {
        let base = [rule("GPT-5.1", 1.25, 0.125, 10.0)];
        let overrides = parse(
            "pricing:\n  models:\n    a: b\n    b: c\n    c: 'gpt-5.1'\n    x: y\n    y: x\n",
            &base,
        );

        assert!(
            overrides
                .aliases
                .contains(&("a".to_string(), "GPT-5.1".to_string())),
            "{:?}",
            overrides.aliases
        );
        assert!(overrides
            .aliases
            .contains(&("b".to_string(), "GPT-5.1".to_string())));
        assert!(overrides
            .aliases
            .contains(&("c".to_string(), "GPT-5.1".to_string())));
        assert!(overrides
            .aliases
            .iter()
            .all(|(key, _)| key != "x" && key != "y"));
        assert!(
            overrides
                .warnings
                .iter()
                .any(|warning| warning.contains("循環")),
            "{:?}",
            overrides.warnings
        );
    }

    #[test]
    fn partial_alias_uses_one_model_across_tiers_and_deployments() {
        let base = vec![
            rule("gpt-5.6-sol (<272k)", 5.0, 0.5, 30.0),
            rule("gpt-5.6-sol (>272k)", 10.0, 1.0, 45.0),
            rule("gpt-5.6-sol", 5.0, 0.5, 30.0),
            rule("GPT-5.6 Sol", 5.0, 0.5, 30.0),
        ];
        let overrides = parse("pricing:\n  models:\n    corp-llm: '5.6-sol'\n", &base);
        assert!(overrides.warnings.is_empty(), "{:?}", overrides.warnings);
        assert_eq!(overrides.alias_targets[0].1, "gpt-5.6-sol");
        assert_eq!(overrides.entries[0].input_price, 5.0);

        let rules =
            crate::pricing::PreparedPricingRules::from_rules_with_aliases(base, overrides.aliases);
        for (cached, expected) in [(72_000, 1.156), (72_001, 2.252_001)] {
            let cost = rules
                .calculate_cost("corp-llm · high", 200_000, 4_000, cached, 0, 0)
                .unwrap();
            assert!((cost - expected).abs() < 1e-9, "{cached}: {cost}");
        }
    }

    #[test]
    fn partial_alias_reports_distinct_models_and_keeps_exact_matches() {
        let base = [
            rule("GPT-5.6", 5.0, 0.5, 30.0),
            rule("GPT-5.6 Sol (<272k)", 5.0, 0.5, 30.0),
            rule("GPT-5.6 Sol (>272k)", 10.0, 1.0, 45.0),
            rule("GPT-5.6 Sol", 5.0, 0.5, 30.0),
            rule("gpt-5.6-sol", 5.0, 0.5, 30.0),
            rule("GPT-5.6 Terra", 2.0, 0.2, 12.0),
        ];
        let overrides = parse(
            "pricing:\n  models:\n    ambiguous: '5.6'\n    exact: 'gpt-5.6-sol'\n",
            &base,
        );
        assert_eq!(overrides.warnings.len(), 1);
        let warning = &overrides.warnings[0];
        assert!(warning.contains("對應到多個價格規則"), "{warning}");
        assert_eq!(warning.matches("GPT-5.6 Sol").count(), 1, "{warning}");
        assert!(warning.contains("GPT-5.6 Terra"), "{warning}");
        assert_eq!(overrides.aliases.len(), 1);
        assert_eq!(overrides.alias_targets[0].1, "GPT-5.6 Sol");
    }

    #[test]
    fn partial_alias_prefers_custom_prices_even_with_packaged_tiers() {
        let base = [
            rule("GPT-5.6 Sol (>272k)", 10.0, 1.0, 45.0),
            rule("GPT-5.6 Sol", 5.0, 0.5, 30.0),
        ];
        let overrides = parse(
            "pricing:\n  models:\n    gpt-5.6-sol: { input: 3, output: 12 }\n    corp-llm: '5.6-sol'\n",
            &base,
        );
        assert!(overrides.warnings.is_empty(), "{:?}", overrides.warnings);
        assert_eq!(overrides.alias_targets[0].1, "gpt-5.6-sol");
        assert_eq!(overrides.entries[1].input_price, 3.0);
    }

    #[test]
    fn ambiguous_or_unknown_alias_targets_report_candidates() {
        let base = [
            rule("Claude Opus 5", 5.0, 0.5, 25.0),
            rule("Claude Opus 4.8", 5.0, 0.5, 25.0),
        ];
        let overrides = parse(
            "pricing:\n  models:\n    my-opus: opus\n    mystery: totally-unknown\n",
            &base,
        );

        let joined = overrides.warnings.join("\n");
        assert!(joined.contains("對應到多個價格規則"), "{joined}");
        assert!(joined.contains("Claude Opus 5"), "{joined}");
        assert!(joined.contains("找不到模型「totally-unknown」"), "{joined}");
        assert!(overrides.aliases.is_empty());
    }

    #[test]
    fn normalized_duplicate_names_are_rejected() {
        let base = [rule("GPT-5.1", 1.25, 0.125, 10.0)];
        let overrides = parse(
            "pricing:\n  models:\n    duotify-dev: 'gpt-5.1'\n    Duotify Dev: 'gpt-5.1'\n",
            &base,
        );

        assert_eq!(overrides.aliases.len(), 1);
        assert_eq!(overrides.warnings.len(), 1);
        assert!(
            overrides.warnings[0].contains("重複"),
            "{:?}",
            overrides.warnings
        );
    }

    #[test]
    fn startup_report_lists_custom_alias_and_warning_lines() {
        let base = [rule("GPT-5.1", 1.25, 0.125, 10.0)];
        let mut overrides = parse(
            "pricing:\n  models:\n    duotify-dev: 'gpt-5.1'\n    qwen3-coder-local:\n      input: 0.2\n      output: 0.8\n    broken:\n      input: 1\n",
            &base,
        );
        overrides.config_path = Some(PathBuf::from("/tmp/config.yaml"));

        let report = startup_report(&overrides).unwrap();
        let lines: Vec<&str> = report.lines().collect();
        assert_eq!(
            lines[0],
            "💰 已載入 config.yaml 自訂模型價格：2 筆，設定檔：/tmp/config.yaml"
        );
        assert!(lines[1].contains("qwen3-coder-local：輸入 $0.20／快取輸入 $0.00／輸出 $0.80"));
        assert!(lines[2].contains("duotify-dev：等同「GPT-5.1」"));
        assert!(lines[3].starts_with("⚠️ "));
    }

    #[test]
    fn alias_target_matching_prefers_the_rule_without_thresholds() {
        let base = [
            rule("Grok 4.5 (<200k)", 2.0, 0.3, 6.0),
            rule("Grok 4.5 (>200k)", 4.0, 0.6, 12.0),
            rule("Grok 4.5", 2.0, 0.3, 6.0),
        ];
        let overrides = parse("pricing:\n  models:\n    duotify-dev: 'Grok 4.5'\n", &base);
        assert_eq!(
            overrides.alias_targets,
            vec![("duotify-dev".to_string(), "Grok 4.5".to_string())]
        );
        assert!(overrides.warnings.is_empty(), "{:?}", overrides.warnings);
    }
}
