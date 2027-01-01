use serde::Serialize;
use std::collections::HashSet;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone)]
pub struct PricingRule {
    pub model_name: String,
    pub input_price: f64,
    pub cache_input_price: f64,
    pub output_price: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct PricingEntry {
    pub model_name: String,
    pub deployment_type: String,
    pub unit: String,
    pub input_price: f64,
    pub cache_input_price: f64,
    pub output_price: f64,
    pub batch_api_price: String,
}

fn fallback_pricing_entries() -> Vec<PricingEntry> {
    vec![
        PricingEntry {
            model_name: "Gemini 3.5 Flash".to_string(),
            deployment_type: "Google AI".to_string(),
            unit: "1M Tokens".to_string(),
            input_price: 1.50,
            cache_input_price: 0.375,
            output_price: 9.00,
            batch_api_price: "0.75/0.1875/4.50".to_string(),
        },
        PricingEntry {
            model_name: "Gemini 1.5 Flash".to_string(),
            deployment_type: "Google AI".to_string(),
            unit: "1M Tokens".to_string(),
            input_price: 0.075,
            cache_input_price: 0.01875,
            output_price: 0.30,
            batch_api_price: "0.0375/0.009375/0.15".to_string(),
        },
        PricingEntry {
            model_name: "Gemini 1.5 Pro".to_string(),
            deployment_type: "Google AI".to_string(),
            unit: "1M Tokens".to_string(),
            input_price: 1.25,
            cache_input_price: 0.3125,
            output_price: 5.00,
            batch_api_price: "0.625/0.15625/2.50".to_string(),
        },
        PricingEntry {
            model_name: "Gemini 2.0 Flash".to_string(),
            deployment_type: "Google AI".to_string(),
            unit: "1M Tokens".to_string(),
            input_price: 0.10,
            cache_input_price: 0.025,
            output_price: 0.40,
            batch_api_price: "0.05/0.0125/0.20".to_string(),
        },
    ]
}

pub fn load_pricing_entries() -> Vec<PricingEntry> {
    let mut entries = Vec::new();
    let file_path =
        crate::paths::find_resource("pricing.csv").unwrap_or_else(|| PathBuf::from("pricing.csv"));
    if let Ok(file) = File::open(&file_path) {
        let reader = BufReader::new(file);
        let mut lines = reader.lines();
        if let Some(Ok(_header)) = lines.next() {
            for line in lines.map_while(Result::ok) {
                let parts: Vec<&str> = line.split(',').collect();
                if parts.len() >= 6 {
                    let input_price = parts[3].trim().parse::<f64>().unwrap_or(0.0);
                    let cache_input_price = parts[4].trim().parse::<f64>().unwrap_or(0.0);
                    let output_price = parts[5].trim().parse::<f64>().unwrap_or(0.0);
                    entries.push(PricingEntry {
                        model_name: parts[0].trim().to_string(),
                        deployment_type: parts[1].trim().to_string(),
                        unit: parts[2].trim().to_string(),
                        input_price,
                        cache_input_price,
                        output_price,
                        batch_api_price: parts
                            .get(6)
                            .map_or_else(|| "N/A".to_string(), |value| value.trim().to_string()),
                    });
                }
            }
        }
    }
    if entries.is_empty() {
        return fallback_pricing_entries();
    }
    entries
}

pub fn load_pricing_rules() -> Vec<PricingRule> {
    load_pricing_entries()
        .into_iter()
        .map(|entry| PricingRule {
            model_name: entry.model_name,
            input_price: entry.input_price,
            cache_input_price: entry.cache_input_price,
            output_price: entry.output_price,
        })
        .collect()
}

fn rule_from_entry(entry: &PricingEntry) -> PricingRule {
    PricingRule {
        model_name: entry.model_name.clone(),
        input_price: entry.input_price,
        cache_input_price: entry.cache_input_price,
        output_price: entry.output_price,
    }
}

/// 載入價格規則並完成一次性的標籤解析，供大量聚合的 API 重複使用。
///
/// `config.yaml` 的 `pricing.models` 會疊在 `pricing.csv` 之上：自訂價格優先，
/// 別名則在計價時改寫模型名。設定檔每次呼叫都重新讀取，修改後不需重啟。
pub fn load_prepared_pricing_rules() -> PreparedPricingRules {
    let base_rules = load_pricing_rules();
    let overrides = crate::pricing_config::load_overrides(&base_rules);
    report_pricing_config_warnings(&overrides);
    PreparedPricingRules::from_rules_with_aliases(
        merge_pricing_rules(base_rules, &overrides.rules),
        overrides.aliases,
    )
}

/// 把自訂價格規則疊到既有規則上。
///
/// 同名自訂價格必須整組取代 `pricing.csv` 中相同基底名稱的規則（含所有長上下文
/// 分段），否則 `find_rule_index` 在距離相同時會偏好「有門檻」的 CSV 規則，
/// 自訂價在長上下文請求就永遠用不到。基底名稱只做正規化後的完全相等比對，
/// 以免誤刪名稱相近但其實不同的模型。
fn merge_pricing_rules(base: Vec<PricingRule>, overrides: &[PricingRule]) -> Vec<PricingRule> {
    if overrides.is_empty() {
        return base;
    }
    let shadowed: Vec<String> = overrides
        .iter()
        .map(|rule| parse_threshold_rule(&rule.model_name).0)
        .filter(|name| !name.is_empty())
        .collect();
    let mut merged = overrides.to_vec();
    merged.extend(base.into_iter().filter(|rule| {
        let (name, _) = parse_threshold_rule(&rule.model_name);
        !shadowed.contains(&name)
    }));
    merged
}

/// 把 `config.yaml` 的設定警告記為已輸出。
///
/// 啟動訊息已經完整列過一次，若不在這裡登記，執行期第一次計價會再印一次。
pub(crate) fn mark_pricing_config_warnings_reported(
    overrides: &crate::pricing_config::PricingOverrides,
) {
    if overrides.warnings.is_empty() {
        return;
    }
    let mut reported = match reported_warnings().lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    reported.extend(overrides.warnings.iter().cloned());
}

fn reported_warnings() -> &'static Mutex<HashSet<String>> {
    static REPORTED: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    REPORTED.get_or_init(|| Mutex::new(HashSet::new()))
}

/// 啟動後首次需要計價時，把 `config.yaml` 的設定警告印出來（每則只印一次），
/// 避免每個請求都重複洗版。
fn report_pricing_config_warnings(overrides: &crate::pricing_config::PricingOverrides) {
    if overrides.warnings.is_empty() {
        return;
    }
    let mut reported = match reported_warnings().lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    for warning in &overrides.warnings {
        if reported.insert(warning.clone()) {
            eprintln!("⚠️ 自訂模型價格設定：{warning}");
        }
    }
}

/// 「費用標準」表格用：`config.yaml` 的自訂價格與別名列排在最前面，
/// 被自訂價格取代的同名 `pricing.csv` 列則不再顯示。
pub fn load_pricing_table_entries() -> Vec<PricingEntry> {
    let mut entries = load_pricing_entries();
    let base_rules: Vec<PricingRule> = entries.iter().map(rule_from_entry).collect();
    let overrides = crate::pricing_config::load_overrides(&base_rules);
    report_pricing_config_warnings(&overrides);
    if overrides.entries.is_empty() {
        return entries;
    }
    let shadowed: Vec<String> = overrides
        .entries
        .iter()
        .map(|entry| parse_threshold_rule(&entry.model_name).0)
        .filter(|name| !name.is_empty())
        .collect();
    entries.retain(|entry| {
        let (name, _) = parse_threshold_rule(&entry.model_name);
        !shadowed.contains(&name)
    });
    let mut table = overrides.entries;
    table.append(&mut entries);
    table
}

/// Parsed long-context threshold marker from a pricing rule label.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ThresholdRule {
    AtMost(u64),
    Above(u64),
    AtLeast(u64),
}

/// Parse a model/rule label into a normalized base name and optional threshold.
///
/// Legacy `(<Nk)` / `(>Nk)` pairs put equality in the short tier. Use a base
/// price plus `(≥Nk)` when the long tier starts exactly at the threshold.
pub(crate) fn parse_threshold_rule(name: &str) -> (String, Option<ThresholdRule>) {
    let lower = name.to_lowercase();
    let chars: Vec<char> = lower.chars().collect();
    let context_length: Vec<char> = "context length".chars().collect();
    let mut threshold = None;
    let mut cleaned = String::with_capacity(lower.len());
    let mut i = 0;

    while i < chars.len() {
        let c = chars[i];
        if matches!(c, '>' | '<' | '≥') {
            let mut j = i + 1;
            while j < chars.len() && chars[j].is_ascii_whitespace() {
                j += 1;
            }

            let digits_start = j;
            while j < chars.len() && chars[j].is_ascii_digit() {
                j += 1;
            }

            if j > digits_start && j < chars.len() && chars[j] == 'k' {
                let digits: String = chars[digits_start..j].iter().collect();
                if let Ok(value) = digits.parse::<u64>() {
                    if threshold.is_none() {
                        let tokens = value.saturating_mul(1_000);
                        threshold = Some(match c {
                            '≥' => ThresholdRule::AtLeast(tokens),
                            '>' => ThresholdRule::Above(tokens),
                            _ => ThresholdRule::AtMost(tokens),
                        });
                    }

                    j += 1;
                    while j < chars.len() && chars[j].is_ascii_whitespace() {
                        j += 1;
                    }
                    if chars
                        .get(j..j + context_length.len())
                        .is_some_and(|suffix| suffix == context_length.as_slice())
                    {
                        j += context_length.len();
                    }
                    while j < chars.len() && chars[j].is_ascii_whitespace() {
                        j += 1;
                    }
                    if j < chars.len() && chars[j] == ')' {
                        j += 1;
                    }

                    i = j;
                    continue;
                }
            }
        }

        cleaned.push(c);
        i += 1;
    }

    let normalized = cleaned.chars().filter(|c| c.is_alphanumeric()).collect();
    (normalized, threshold)
}

fn threshold_matches(rule: ThresholdRule, prompt_tokens: u64) -> bool {
    match rule {
        ThresholdRule::AtMost(tokens) => prompt_tokens <= tokens,
        ThresholdRule::Above(tokens) => prompt_tokens > tokens,
        ThresholdRule::AtLeast(tokens) => prompt_tokens >= tokens,
    }
}

fn rule_applies_to_context(
    rule_base: &str,
    rule_threshold: Option<ThresholdRule>,
    model_base: &str,
    prompt_tokens: u64,
    contains_match: bool,
) -> bool {
    if rule_base.is_empty() {
        return false;
    }

    let base_matches = if contains_match {
        model_base.contains(rule_base) || rule_base.contains(model_base)
    } else {
        rule_base == model_base
    };
    if !base_matches {
        return false;
    }

    rule_threshold
        .map(|threshold| threshold_matches(threshold, prompt_tokens))
        .unwrap_or(true)
}

#[allow(dead_code)]
pub fn normalize_model_name(name: &str) -> String {
    name.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
}

/// 已解析的單筆價格規則：把模型標籤的閾值解析與 Claude 判定提前算好，
/// 讓每筆 usage 的計價不必重複做字串剖析。
#[derive(Debug, Clone)]
struct PreparedRule {
    base: String,
    threshold: Option<ThresholdRule>,
    is_claude: bool,
}

/// 預先解析完成的價格規則集。
///
/// `find_pricing_rule` 原本每比對一個模型就對所有規則重新做一次
/// `parse_threshold_rule`（每次都有多次字串配置），在數萬筆 usage 的
/// 月報聚合下會佔掉絕大多數 CPU 時間；此型別把解析成本降為一次。
#[derive(Debug, Clone)]
pub struct PreparedPricingRules {
    rules: Vec<PricingRule>,
    parsed: Vec<PreparedRule>,
    /// `config.yaml` 定義的別名：正規化模型名 → 目標模型標籤。
    ///
    /// 依鍵長由長到短排序，讓 `duotify-dev` 優先於 `duotify` 被比對到。
    aliases: Vec<(String, String)>,
}

impl PreparedPricingRules {
    pub fn from_rules(rules: Vec<PricingRule>) -> Self {
        Self::from_rules_with_aliases(rules, Vec::new())
    }

    /// 建立規則集，並附上 `config.yaml` 定義的模型別名。
    ///
    /// 別名不是額外的價格規則，而是在計價前把模型名改寫成目標模型，因此
    /// 目標模型的長上下文分段與 Claude 快取寫入定價都原封不動沿用。
    /// 別名鍵會在這裡再做一次正規化（忽略大小寫、符號與長上下文標記），
    /// 讓呼叫端不必自行處理。
    pub fn from_rules_with_aliases(
        rules: Vec<PricingRule>,
        aliases: Vec<(String, String)>,
    ) -> Self {
        let mut normalized: Vec<(String, String)> = Vec::with_capacity(aliases.len());
        for (key, target) in aliases {
            let key = parse_threshold_rule(&key).0;
            if key.is_empty() || target.trim().is_empty() {
                continue;
            }
            if normalized.iter().any(|(seen, _)| *seen == key) {
                continue;
            }
            normalized.push((key, target));
        }
        normalized.sort_by(|left, right| {
            right
                .0
                .len()
                .cmp(&left.0.len())
                .then_with(|| left.0.cmp(&right.0))
        });
        let aliases = normalized;
        let parsed = rules
            .iter()
            .map(|rule| {
                let (base, threshold) = parse_threshold_rule(&rule.model_name);
                let is_claude = rule.model_name.to_ascii_lowercase().contains("claude");
                PreparedRule {
                    base,
                    threshold,
                    is_claude,
                }
            })
            .collect();
        Self {
            rules,
            parsed,
            aliases,
        }
    }

    /// 依正規化模型名找出別名目標；比對順序為「完全相等」優先，其次取最長的
    /// 子字串別名鍵（`aliases` 已排序），以吸收 `:1017`、` · low` 之類的裝飾。
    fn resolve_alias(&self, model_base: &str) -> Option<&str> {
        if model_base.is_empty() {
            return None;
        }
        if let Some((_, target)) = self
            .aliases
            .iter()
            .find(|(key, _)| key.as_str() == model_base)
        {
            return Some(target.as_str());
        }
        self.aliases
            .iter()
            .find(|(key, _)| model_base.contains(key.as_str()))
            .map(|(_, target)| target.as_str())
    }

    /// 與自由函式 `calculate_usage_cost` 相同的參數與錯誤語意，但走預先解析的規則。
    #[allow(clippy::too_many_arguments)]
    pub fn calculate_usage_cost(
        &self,
        model_name: Option<&str>,
        input: u64,
        output: u64,
        cache_read: u64,
        cache_write_5m: u64,
        cache_write_1h: u64,
    ) -> Result<f64, String> {
        if input == 0
            && output == 0
            && cache_read == 0
            && cache_write_5m == 0
            && cache_write_1h == 0
        {
            return Ok(0.0);
        }

        let model_name = model_name
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .ok_or_else(|| "缺少模型名稱，無法估算成本".to_string())?;
        self.calculate_cost(
            model_name,
            input,
            output,
            cache_read,
            cache_write_5m,
            cache_write_1h,
        )
    }

    fn find_rule_index(
        &self,
        model_base: &str,
        prompt_tokens: u64,
        contains_match: bool,
    ) -> Option<usize> {
        let mut best_rule = None;
        let mut best_distance = usize::MAX;
        let mut best_has_threshold = false;

        for (index, prepared) in self.parsed.iter().enumerate() {
            if !rule_applies_to_context(
                &prepared.base,
                prepared.threshold,
                model_base,
                prompt_tokens,
                contains_match,
            ) {
                continue;
            }

            // 以規則名稱與模型名稱的長度差距作為「貼近程度」：
            // - 模型名稱包含規則名稱（例如 `claude-opus-5-1m · high` 對 `Claude Opus 5`）
            //   時，較長的規則名稱更具體，差距也較小；
            // - 規則名稱包含模型名稱（例如 `opus-5` 對 `Claude Opus 5`）時，
            //   較短的規則才是正確對象，避免被 `Claude Opus 5.5-fast` 之類的
            //   更長名稱搶走。
            let distance = prepared.base.len().abs_diff(model_base.len());
            let has_threshold = prepared.threshold.is_some();
            let is_closer = distance < best_distance;
            let is_same_distance_with_threshold =
                distance == best_distance && has_threshold && !best_has_threshold;
            if best_rule.is_none() || is_closer || is_same_distance_with_threshold {
                best_rule = Some(index);
                best_distance = distance;
                best_has_threshold = has_threshold;
            }
        }

        best_rule
    }

    /// 與 `calculate_cost` 相同的計價邏輯，但規則標籤只解析一次。
    pub fn calculate_cost(
        &self,
        model_name: &str,
        input: u64,
        output: u64,
        cache_read: u64,
        cache_write_5m: u64,
        cache_write_1h: u64,
    ) -> Result<f64, String> {
        if input == 0
            && output == 0
            && cache_read == 0
            && cache_write_5m == 0
            && cache_write_1h == 0
        {
            return Ok(0.0);
        }

        let (original_base, _) = parse_threshold_rule(model_name);
        if original_base.is_empty() {
            return Err(format!(
                "模型名稱為空，無法估算成本。來源模型：{}",
                model_name
            ));
        }

        // `config.yaml` 的別名：直接改用目標模型計價，等同該模型的完整價格規則。
        let alias_target = self.resolve_alias(&original_base);
        let m_base = match alias_target {
            Some(target) => parse_threshold_rule(target).0,
            None => original_base,
        };
        if m_base.is_empty() {
            return Err(format!(
                "別名目標為空，無法估算成本。來源模型：{}",
                model_name
            ));
        }

        let is_claude_model = self.parsed.iter().any(|prepared| {
            !prepared.base.is_empty()
                && (prepared.base == m_base
                    || m_base.contains(&prepared.base)
                    || prepared.base.contains(&m_base))
                && prepared.is_claude
        });
        let (priced_cache_write_5m, priced_cache_write_1h) = if is_claude_model {
            (cache_write_5m, cache_write_1h)
        } else {
            (0, 0)
        };
        // Provider long-context tiers apply to prompt tokens. Output tokens do not
        // increase the prompt size; cached reads and Claude cache writes do.
        let prompt_tokens = input
            .saturating_add(cache_read)
            .saturating_add(priced_cache_write_5m)
            .saturating_add(priced_cache_write_1h);

        // 1. Exact base name match (threshold-aware)
        let matched_index = self
            .find_rule_index(&m_base, prompt_tokens, false)
            // 2. Fallback: contains base name match
            .or_else(|| self.find_rule_index(&m_base, prompt_tokens, true));

        if let Some(index) = matched_index {
            let r = &self.rules[index];
            let input_cost = (input as f64 / 1_000_000.0) * r.input_price;
            let cache_cost = (cache_read as f64 / 1_000_000.0) * r.cache_input_price;
            let cache_write_5m_cost =
                (priced_cache_write_5m as f64 / 1_000_000.0) * r.input_price * 1.25;
            let cache_write_1h_cost =
                (priced_cache_write_1h as f64 / 1_000_000.0) * r.input_price * 2.0;
            let output_cost = (output as f64 / 1_000_000.0) * r.output_price;
            Ok(input_cost + cache_cost + cache_write_5m_cost + cache_write_1h_cost + output_cost)
        } else {
            match alias_target {
                Some(target) => Err(format!(
                    "找不到可用的模型價格規則：{model_name}（別名目標「{target}」也沒有對應的價格規則）"
                )),
                None => Err(format!("找不到可用的模型價格規則：{}", model_name)),
            }
        }
    }
}

/// 便利建構子：直接由規則清單建立。
impl From<Vec<PricingRule>> for PreparedPricingRules {
    fn from(rules: Vec<PricingRule>) -> Self {
        Self::from_rules(rules)
    }
}

/// 測試用相容介面：直接以 `&[PricingRule]` 計價（每次呼叫都會解析規則，
/// 正式程式碼請改用 `PreparedPricingRules`）。
#[cfg(test)]
fn calculate_cost(
    rules: &[PricingRule],
    model_name: &str,
    input: u64,
    output: u64,
    cache_read: u64,
    cache_write_5m: u64,
    cache_write_1h: u64,
) -> Result<f64, String> {
    PreparedPricingRules::from_rules(rules.to_vec()).calculate_cost(
        model_name,
        input,
        output,
        cache_read,
        cache_write_5m,
        cache_write_1h,
    )
}

#[cfg(test)]
fn calculate_usage_cost(
    rules: &[PricingRule],
    model_name: Option<&str>,
    input: u64,
    output: u64,
    cache_read: u64,
    cache_write_5m: u64,
    cache_write_1h: u64,
) -> Result<f64, String> {
    if input == 0 && output == 0 && cache_read == 0 && cache_write_5m == 0 && cache_write_1h == 0 {
        return Ok(0.0);
    }

    let model_name = model_name
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .ok_or_else(|| "缺少模型名稱，無法估算成本".to_string())?;
    calculate_cost(
        rules,
        model_name,
        input,
        output,
        cache_read,
        cache_write_5m,
        cache_write_1h,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zero_token_usage_without_model_costs_zero() {
        let cost = calculate_usage_cost(&[], None, 0, 0, 0, 0, 0).unwrap();
        assert_eq!(cost, 0.0);
    }

    #[test]
    fn token_usage_without_model_reports_missing_metadata() {
        let error = calculate_usage_cost(&[], None, 10, 2, 3, 0, 0).unwrap_err();
        assert_eq!(error, "缺少模型名稱，無法估算成本");
    }

    #[test]
    fn copilot_cli_cost_uses_non_cached_input() {
        let rules = [PricingRule {
            model_name: "MAI-Code-1-Flash".to_string(),
            input_price: 0.75,
            cache_input_price: 0.075,
            output_price: 4.50,
        }];

        let cost = calculate_usage_cost(
            &rules,
            Some("mai-code-1-flash-picker · medium"),
            42_530,
            1_370,
            401_024,
            0,
            0,
        )
        .unwrap();

        assert!((cost - 0.068_139_3).abs() < f64::EPSILON);
    }

    #[test]
    fn claude_opus_5_variants_use_packaged_pricing() {
        let rules = load_pricing_rules();

        for model_name in [
            "claude-opus-5",
            "Claude Opus 5",
            "claude-opus-5-1m · high",
            "opus-5",
        ] {
            let cost = calculate_usage_cost(
                &rules,
                Some(model_name),
                1_000_000,
                1_000_000,
                1_000_000,
                0,
                0,
            )
            .unwrap();

            assert!(
                (cost - 30.5).abs() < 1e-9,
                "unexpected Opus 5 cost for {model_name}: {cost}"
            );
        }
    }

    /// 針對同一組模型標籤逐一驗證：各 1M 輸入、輸出與快取讀取 Token 的總成本。
    fn assert_packaged_cost_per_million(
        rules: &[PricingRule],
        model_names: &[&str],
        expected: f64,
        label: &str,
    ) {
        for model_name in model_names {
            let cost = calculate_usage_cost(
                rules,
                Some(model_name),
                1_000_000,
                1_000_000,
                1_000_000,
                0,
                0,
            )
            .unwrap_or_else(|err| panic!("{label} pricing missing for {model_name}: {err}"));

            assert!(
                (cost - expected).abs() < 1e-9,
                "unexpected {label} cost for {model_name}: {cost}"
            );
        }
    }

    #[test]
    fn claude_5_6_variants_use_packaged_pricing_and_cache_multipliers() {
        let rules = PreparedPricingRules::from_rules(load_pricing_rules());

        // 跨過 200k 仍採同一費率。分別計入快取讀取、5 分鐘及 1 小時寫入。
        for (models, input, cached, output) in [
            (
                [
                    "Claude Opus 5.6",
                    "claude-opus-5-6",
                    "claude-opus-5-6-1m · high",
                    "opus-5-6",
                ],
                4.00,
                0.20,
                20.00,
            ),
            (
                [
                    "Claude Opus 5.6-fast",
                    "claude-opus-5-6-fast",
                    "claude-opus-5-6-fast · high",
                    "opus-5-6-fast",
                ],
                8.00,
                0.40,
                40.00,
            ),
            (
                [
                    "Claude Sonnet 5.6",
                    "claude-sonnet-5-6",
                    "claude-sonnet-5-6-1m · high",
                    "sonnet-5-6",
                ],
                2.00,
                0.10,
                10.00,
            ),
        ] {
            let expected = 0.1 * input
                + 0.3 * cached
                + 0.02 * input * 1.25
                + 0.01 * input * 2.0
                + 0.005 * output;
            for model in models {
                let cost = rules
                    .calculate_cost(model, 100_000, 5_000, 300_000, 20_000, 10_000)
                    .unwrap();
                assert!(
                    (cost - expected).abs() < 1e-9,
                    "{model}: {cost} != {expected}"
                );
            }
        }
    }

    #[test]
    fn claude_opus_5_5_variants_use_packaged_pricing() {
        let rules = load_pricing_rules();

        // 輸入 $4 + 輸出 $20 + 快取讀取 $0.20（0.05x）
        assert_packaged_cost_per_million(
            &rules,
            &[
                "claude-opus-5-5",
                "Claude Opus 5.5",
                "claude-opus-5-5-1m · high",
                "opus-5-5",
            ],
            24.2,
            "Opus 5.5",
        );
    }

    #[test]
    fn claude_opus_5_5_fast_mode_uses_doubled_pricing() {
        let rules = load_pricing_rules();

        // Fast Mode 為 2x：輸入 $8 + 輸出 $40 + 快取讀取 $0.40
        assert_packaged_cost_per_million(
            &rules,
            &[
                "claude-opus-5-5-fast",
                "Claude Opus 5.5-fast",
                "claude-opus-5-5-fast · high",
            ],
            48.4,
            "Opus 5.5 fast",
        );
    }

    #[test]
    fn claude_sonnet_5_5_variants_use_packaged_pricing() {
        let rules = load_pricing_rules();

        // 輸入 $2 + 輸出 $10 + 快取讀取 $0.10（0.05x）
        assert_packaged_cost_per_million(
            &rules,
            &[
                "claude-sonnet-5-5",
                "Claude Sonnet 5.5",
                "claude-sonnet-5-5-1m · high",
            ],
            12.1,
            "Sonnet 5.5",
        );
    }

    #[test]
    fn claude_sonnet_5_uses_standard_price_after_launch_pricing_became_permanent() {
        let rules = load_pricing_rules();

        // 官方已將 $2 / $10 上市價轉為正式價，快取讀取維持 0.1x 即 $0.20；
        // 同時確認不會誤配到 Sonnet 5.5 的規則。
        assert_packaged_cost_per_million(
            &rules,
            &[
                "claude-sonnet-5",
                "Claude Sonnet 5",
                "claude-sonnet-5 · high",
            ],
            12.2,
            "Sonnet 5",
        );
    }

    #[test]
    fn claude_haiku_5_5_context_tiers_use_packaged_pricing() {
        let rules = load_pricing_rules();

        // 1. Short context (prompt tokens <= 100k): $0.10 / $0.01 / $0.50 per 1M tokens
        for model_name in [
            "claude-haiku-5-5",
            "Claude Haiku 5.5",
            "Claude Haiku 5.5 (<100k)",
            "claude-haiku-5.5",
        ] {
            let cost = calculate_usage_cost(
                &rules,
                Some(model_name),
                40_000,
                10_000,
                30_000,
                20_000,
                10_000,
            )
            .unwrap_or_else(|error| panic!("{model_name} should have a pricing rule: {error}"));

            let expected = (40_000.0 / 1_000_000.0) * 0.10
                + (30_000.0 / 1_000_000.0) * 0.01
                + (20_000.0 / 1_000_000.0) * (0.10 * 1.25)
                + (10_000.0 / 1_000_000.0) * (0.10 * 2.0)
                + (10_000.0 / 1_000_000.0) * 0.50;
            assert!(
                (cost - expected).abs() < 1e-9,
                "unexpected short-context cost for {model_name}: {cost}"
            );
        }

        // 2. Long context (prompt tokens > 100k): $0.50 / $0.05 / $2.50 per 1M tokens
        for model_name in [
            "claude-haiku-5-5",
            "Claude Haiku 5.5",
            "Claude Haiku 5.5 (>100k)",
            "claude-haiku-5.5",
        ] {
            let cost =
                calculate_usage_cost(&rules, Some(model_name), 60_000, 10_000, 30_000, 10_001, 0)
                    .unwrap_or_else(|error| {
                        panic!("{model_name} should have a pricing rule: {error}")
                    });

            let expected = (60_000.0 / 1_000_000.0) * 0.50
                + (30_000.0 / 1_000_000.0) * 0.05
                + (10_001.0 / 1_000_000.0) * (0.50 * 1.25)
                + (10_000.0 / 1_000_000.0) * 2.50;
            assert!(
                (cost - expected).abs() < 1e-9,
                "unexpected long-context cost for {model_name}: {cost}"
            );
        }

        // 3. Regression test for session_id=c3e4ba13-5d3e-43aa-b96b-16d97d7c1224
        // Turn 1: input=2, output=5, cache_read=17,871, cache_write_5m=62,584 -> prompt=80,457 (<=100k)
        let turn_1_cost =
            calculate_usage_cost(&rules, Some("claude-haiku-5-5"), 2, 5, 17_871, 62_584, 0)
                .expect("claude-haiku-5-5 turn 1 cost should calculate successfully");
        let expected_turn_1 = (2.0 / 1_000_000.0) * 0.10
            + (17_871.0 / 1_000_000.0) * 0.01
            + (62_584.0 / 1_000_000.0) * 0.125
            + (5.0 / 1_000_000.0) * 0.50;
        assert!((turn_1_cost - expected_turn_1).abs() < 1e-9);

        // Turn 6: input=2, output=8, cache_read=98,807, cache_write_5m=3,546 -> prompt=102,355 (>100k)
        let turn_6_cost =
            calculate_usage_cost(&rules, Some("claude-haiku-5-5"), 2, 8, 98_807, 3_546, 0)
                .expect("claude-haiku-5-5 turn 6 cost should calculate successfully");
        let expected_turn_6 = (2.0 / 1_000_000.0) * 0.50
            + (98_807.0 / 1_000_000.0) * 0.05
            + (3_546.0 / 1_000_000.0) * 0.625
            + (8.0 / 1_000_000.0) * 2.50;
        assert!((turn_6_cost - expected_turn_6).abs() < 1e-9);
    }

    #[test]
    fn glm_5_3_flash_uses_packaged_pricing() {
        let rules = load_pricing_rules();

        for model_name in ["glm-5.3-flash", "glm-5.3-flash:cloud", "GLM-5.3-Flash"] {
            let cost =
                calculate_usage_cost(&rules, Some(model_name), 1_000_000, 0, 1_000_000, 0, 0)
                    .unwrap();

            assert!(
                (cost - 0.18).abs() < 1e-9,
                "unexpected glm-5.3-flash cost for {model_name}: {cost}"
            );
        }
    }

    #[test]
    fn deepseek_v4_1_flash_uses_packaged_pricing() {
        let rules = load_pricing_rules();

        for model_name in [
            "deepseek-v4.1-flash",
            "DeepSeek-V4.1-Flash",
            "deepseek-v4.1-flash:cloud",
        ] {
            let cost = calculate_usage_cost(
                &rules,
                Some(model_name),
                1_000_000,
                1_000_000,
                1_000_000,
                0,
                0,
            )
            .unwrap_or_else(|error| panic!("{model_name} should have a pricing rule: {error}"));

            // Peak input 0.30 + cache read 0.006 + output 1.20 = 1.506.
            assert!(
                (cost - 1.506).abs() < 1e-12,
                "unexpected DeepSeek V4.1-Flash cost for {model_name}: {cost}"
            );
        }
    }

    #[test]
    fn mimo_v2_6_pro_uses_packaged_pricing() {
        let rules = load_pricing_rules();

        for model_name in ["mimo-v2.6-pro", "MiMo-V2.6-Pro", "xiaomi/mimo-v2.6-pro"] {
            let cost = calculate_usage_cost(
                &rules,
                Some(model_name),
                1_000_000,
                1_000_000,
                1_000_000,
                0,
                0,
            )
            .unwrap_or_else(|error| panic!("{model_name} should have a pricing rule: {error}"));

            // Input 0.435 + cache read 0.0036 + output 0.87 = 1.3086.
            assert!(
                (cost - 1.3086).abs() < 1e-12,
                "unexpected MiMo-V2.6-Pro cost for {model_name}: {cost}"
            );
        }
    }

    #[test]
    fn mimo_v2_6_flash_uses_packaged_pricing() {
        let rules = load_pricing_rules();

        for model_name in [
            "mimo-v2.6-flash",
            "MiMo-V2.6-Flash",
            "xiaomi/mimo-v2.6-flash",
        ] {
            let cost = calculate_usage_cost(
                &rules,
                Some(model_name),
                1_000_000,
                1_000_000,
                1_000_000,
                0,
                0,
            )
            .unwrap_or_else(|error| panic!("{model_name} should have a pricing rule: {error}"));

            // Input 0.14 + cache read 0.0028 + output 0.28 = 0.4228.
            assert!(
                (cost - 0.4228).abs() < 1e-12,
                "unexpected MiMo-V2.6-Flash cost for {model_name}: {cost}"
            );
        }
    }

    #[test]
    fn gpt_6_astra_context_tiers_use_packaged_pricing() {
        let rules = load_pricing_rules();

        // 1. Short context (prompt tokens <= 272k): $10.00 / $1.00 / $50.00 per 1M tokens
        for model_name in [
            "GPT-6 Astra",
            "GPT-6 Astra (<272k)",
            "gpt-6-astra",
            "GPT-6-Astra",
        ] {
            let cost =
                calculate_usage_cost(&rules, Some(model_name), 100_000, 50_000, 100_000, 0, 0)
                    .unwrap();

            let expected = (100_000.0 / 1_000_000.0) * 10.00
                + (100_000.0 / 1_000_000.0) * 1.00
                + (50_000.0 / 1_000_000.0) * 50.00;
            assert!(
                (cost - expected).abs() < 1e-9,
                "unexpected short-context cost for {model_name}: {cost}"
            );
        }

        // 2. Long context (prompt tokens > 272k): $20.00 / $2.00 / $75.00 per 1M tokens
        for model_name in [
            "GPT-6 Astra",
            "GPT-6 Astra (>272k)",
            "gpt-6-astra",
            "GPT-6-Astra",
        ] {
            let cost =
                calculate_usage_cost(&rules, Some(model_name), 300_000, 50_000, 0, 0, 0).unwrap();

            let expected = (300_000.0 / 1_000_000.0) * 20.00 + (50_000.0 / 1_000_000.0) * 75.00;
            assert!(
                (cost - expected).abs() < 1e-9,
                "unexpected long-context cost for {model_name}: {cost}"
            );
        }

        // 3. Regression test for session 01a074ab-f530-7cf1-b65f-d2e52a330258 turn 518
        // input: 1,021, output: 1,388, cache_read: 197,760 -> prompt = 198,781 tokens (<= 272k)
        let turn_518_cost =
            calculate_usage_cost(&rules, Some("gpt-6-astra"), 1_021, 1_388, 197_760, 0, 0)
                .expect("gpt-6-astra turn 518 cost should calculate successfully");
        let expected_turn_518 = (1_021.0 / 1_000_000.0) * 10.00
            + (197_760.0 / 1_000_000.0) * 1.00
            + (1_388.0 / 1_000_000.0) * 50.00;
        assert!((turn_518_cost - expected_turn_518).abs() < 1e-9);
    }

    #[test]
    fn gpt_6_2_sol_and_astra_context_tiers_use_packaged_pricing() {
        // https://developers.openai.com/api/docs/pricing
        // 短上下文（<= 272k prompt tokens）：Sol 2.00/0.10/10.00、Astra 8.00/0.40/40.00
        // 長上下文（> 272k prompt tokens）：Sol 4.00/0.20/15.00、Astra 16.00/0.80/60.00
        let rules = load_pricing_rules();
        let cases = [
            (100_000, "GPT-6.2 Sol", 2.00, 0.10, 10.00),
            (100_000, "GPT-6.2 Sol (<272k)", 2.00, 0.10, 10.00),
            (100_000, "gpt-6.2-sol", 2.00, 0.10, 10.00),
            (100_000, "GPT-6.2 Astra", 8.00, 0.40, 40.00),
            (100_000, "GPT-6.2 Astra (<272k)", 8.00, 0.40, 40.00),
            (100_000, "gpt-6.2-astra", 8.00, 0.40, 40.00),
            (300_000, "GPT-6.2 Sol", 4.00, 0.20, 15.00),
            (300_000, "GPT-6.2 Sol (>272k)", 4.00, 0.20, 15.00),
            (300_000, "gpt-6.2-sol", 4.00, 0.20, 15.00),
            (300_000, "GPT-6.2 Astra", 16.00, 0.80, 60.00),
            (300_000, "GPT-6.2 Astra (>272k)", 16.00, 0.80, 60.00),
            (300_000, "gpt-6.2-astra", 16.00, 0.80, 60.00),
        ];

        for (input, model_name, input_price, cached_price, output_price) in cases {
            let cost = calculate_usage_cost(&rules, Some(model_name), input, 50_000, 50_000, 0, 0)
                .unwrap_or_else(|error| panic!("{model_name} should have a pricing rule: {error}"));

            let expected = (input as f64 / 1_000_000.0) * input_price
                + (50_000.0 / 1_000_000.0) * cached_price
                + (50_000.0 / 1_000_000.0) * output_price;
            assert!(
                (cost - expected).abs() < 1e-9,
                "unexpected cost for {model_name} with {input} input tokens: {cost} != {expected}"
            );
        }

        // 既有 GPT-6 Sol／GPT-6 Astra 的短上下文價格不受影響。
        for (model_name, expected) in [("gpt-6-sol", 0.71), ("gpt-6-astra", 3.55)] {
            let cost =
                calculate_usage_cost(&rules, Some(model_name), 100_000, 50_000, 50_000, 0, 0)
                    .expect("existing GPT-6 models should keep their pricing rule");
            assert!(
                (cost - expected).abs() < 1e-9,
                "unexpected cost for {model_name}: {cost} != {expected}"
            );
        }
    }

    #[test]
    fn gpt_6_sol_and_luna_context_tiers_use_packaged_pricing() {
        let rules = load_pricing_rules();

        for (model_name, input_price, cached_price, output_price) in [
            ("GPT-6 Sol", 2.00, 0.20, 10.00),
            ("GPT-6 Sol (<272k)", 2.00, 0.20, 10.00),
            ("gpt-6-sol", 2.00, 0.20, 10.00),
            ("GPT-6-Sol", 2.00, 0.20, 10.00),
            ("GPT-6 Luna", 0.10, 0.01, 0.50),
            ("GPT-6 Luna (<272k)", 0.10, 0.01, 0.50),
            ("gpt-6-luna", 0.10, 0.01, 0.50),
            ("GPT-6-Luna", 0.10, 0.01, 0.50),
        ] {
            let cost =
                calculate_usage_cost(&rules, Some(model_name), 100_000, 50_000, 50_000, 0, 0)
                    .unwrap_or_else(|error| {
                        panic!("{model_name} should have a pricing rule: {error}")
                    });

            let expected = (100_000.0 / 1_000_000.0) * input_price
                + (50_000.0 / 1_000_000.0) * cached_price
                + (50_000.0 / 1_000_000.0) * output_price;
            assert!(
                (cost - expected).abs() < 1e-9,
                "unexpected short-context cost for {model_name}: {cost}"
            );
        }

        for (model_name, input_price, cached_price, output_price) in [
            ("GPT-6 Sol", 4.00, 0.40, 15.00),
            ("GPT-6 Sol (>272k)", 4.00, 0.40, 15.00),
            ("gpt-6-sol", 4.00, 0.40, 15.00),
            ("GPT-6-Sol", 4.00, 0.40, 15.00),
            ("GPT-6 Luna", 0.20, 0.02, 0.75),
            ("GPT-6 Luna (>272k)", 0.20, 0.02, 0.75),
            ("gpt-6-luna", 0.20, 0.02, 0.75),
            ("GPT-6-Luna", 0.20, 0.02, 0.75),
        ] {
            let cost =
                calculate_usage_cost(&rules, Some(model_name), 300_000, 50_000, 50_000, 0, 0)
                    .unwrap_or_else(|error| {
                        panic!("{model_name} should have a pricing rule: {error}")
                    });

            let expected = (300_000.0 / 1_000_000.0) * input_price
                + (50_000.0 / 1_000_000.0) * cached_price
                + (50_000.0 / 1_000_000.0) * output_price;
            assert!(
                (cost - expected).abs() < 1e-9,
                "unexpected long-context cost for {model_name}: {cost}"
            );
        }
    }

    #[test]
    fn gpt_5_6_sol_and_aliases_apply_the_full_request_rate_above_272k() {
        let rules = PreparedPricingRules::from_rules(load_pricing_rules());
        for model_name in [
            "gpt-5.6-sol",
            "GPT-5.6 Sol",
            "gpt-5.6-sol · high",
            "gpt-5.6",
            "gpt-5.6 · high",
            "gpt-daybreak-blue-latest",
            "gpt-daybreak-blue",
            "GPT-Daybreak-Blue-Latest",
            "GPT-Daybreak-Blue",
        ] {
            // 只多讀一個快取 Token 就跨過門檻，輸出不影響上下文長度。
            for (cached, expected) in [
                (72_000, 0.2 * 5.00 + 0.072 * 0.50 + 0.004 * 30.00),
                (72_001, 0.2 * 10.00 + 0.072_001 * 1.00 + 0.004 * 45.00),
            ] {
                let cost = rules
                    .calculate_cost(model_name, 200_000, 4_000, cached, 0, 0)
                    .unwrap();
                assert!(
                    (cost - expected).abs() < 1e-9,
                    "{model_name}, cached={cached}: {cost} != {expected}"
                );
            }
        }

        let daybreak = rules
            .calculate_cost("gpt-daybreak-blue-latest", 227, 180, 42_886, 0, 0)
            .unwrap();
        assert!((daybreak - 0.027_978).abs() < 1e-9);

        // 其他 5.6 系列模型仍使用各自的價格。
        for (model, expected) in [("gpt-5.6-terra · high", 0.26), ("gpt-5.6-luna", 0.026)] {
            let cost = rules
                .calculate_cost(model, 100_000, 5_000, 0, 0, 0)
                .unwrap();
            assert!(
                (cost - expected).abs() < 1e-9,
                "{model}: {cost} != {expected}"
            );
        }
    }

    #[test]
    fn gpt_reserve_matches_gpt_5_6_luna_packaged_pricing() {
        let rules = load_pricing_rules();

        // gpt-reserve is an alias of gpt-5.6-luna: input 0.20, cache read 0.02, output 1.20
        let luna = calculate_usage_cost(
            &rules,
            Some("gpt-5.6-luna"),
            1_000_000,
            1_000_000,
            1_000_000,
            0,
            0,
        )
        .expect("gpt-5.6-luna should have a pricing rule");

        for model_name in ["gpt-reserve", "GPT-Reserve", "gpt-reserve · high"] {
            let cost = calculate_usage_cost(
                &rules,
                Some(model_name),
                1_000_000,
                1_000_000,
                1_000_000,
                0,
                0,
            )
            .unwrap_or_else(|error| panic!("{model_name} should have a pricing rule: {error}"));

            assert!(
                (cost - luna).abs() < 1e-9,
                "unexpected gpt-reserve cost for {model_name}: {cost}"
            );
        }

        // Regression test for session 01a074ab-f530-7cf1-b65f-d2e52a330258 turn 951
        let turn_951_cost =
            calculate_usage_cost(&rules, Some("gpt-reserve"), 1_021, 1_388, 197_760, 0, 0)
                .expect("gpt-reserve turn 951 cost should calculate successfully");
        let expected_turn_951 = (1_021.0 / 1_000_000.0) * 0.20
            + (197_760.0 / 1_000_000.0) * 0.02
            + (1_388.0 / 1_000_000.0) * 1.20;
        assert!((turn_951_cost - expected_turn_951).abs() < 1e-9);
    }

    #[test]
    fn mai_code_1_1_flash_resolves_pricing_from_csv() {
        let rules = load_pricing_rules();

        for model_name in [
            "mai-code-1.1-flash",
            "MAI-Code-1.1-Flash",
            "mai-code-1.1-flash-picker · medium",
        ] {
            let cost = calculate_usage_cost(
                &rules,
                Some(model_name),
                1_000_000,
                1_000_000,
                1_000_000,
                0,
                0,
            )
            .unwrap_or_else(|error| panic!("{model_name} should have a pricing rule: {error}"));

            // input 0.75 + cache read 0.075 + output 4.50 = 5.325
            assert!(
                (cost - 5.325).abs() < 1e-9,
                "unexpected MAI-Code-1.1-Flash cost for {model_name}: {cost}"
            );
        }

        // The 1.1 rule must not shadow the 1.0 rule (or vice versa).
        let flash_1 =
            calculate_usage_cost(&rules, Some("mai-code-1-flash"), 1_000_000, 0, 0, 0, 0).unwrap();
        assert!((flash_1 - 0.75).abs() < 1e-9);
    }

    #[test]
    fn claude_fable_and_mythos_5_2_use_packaged_pricing() {
        let rules = load_pricing_rules();

        assert_packaged_cost_per_million(
            &rules,
            &[
                "Claude Fable 5.2",
                "Claude Mythos 5.2",
                "claude-fable-5-2",
                "claude-mythos-5-2",
            ],
            8.00 + 40.00 + 0.20,
            "Claude Fable/Mythos 5.2",
        );
    }

    #[test]
    fn gemini_helium_neon_and_ollama_ergo_use_packaged_pricing() {
        let rules = PreparedPricingRules::from_rules(load_pricing_rules());
        // 分開驗證三種單價，避免輸入、快取讀取或輸出欄位互換時總額仍相同。
        let rates = |model: &str| {
            let cost = |input, output, cache_read| {
                rules
                    .calculate_usage_cost(Some(model), input, output, cache_read, 0, 0)
                    .unwrap()
            };
            [
                cost(1_000_000, 0, 0),
                cost(0, 0, 1_000_000),
                cost(0, 1_000_000, 0),
            ]
        };

        for model in [
            "gemini-helium",
            "gemini-helium-high",
            "gemini-helium-xhigh",
            "Gemini Helium (High)",
            "Gemini Helium (Extra)",
        ] {
            assert_eq!(rates(model), [1.50, 0.075, 7.50], "{model}");
        }
        for model in [
            "Gemini Neon",
            "Gemini Neon (High)",
            "Gemini Neon (XHigh)",
            "Gemini 4 Neon (High)",
            "gemini-4-neon-high",
            "gemini-4-neon-xhigh",
        ] {
            assert_eq!(rates(model), [3.00, 0.15, 15.00], "{model}");
        }
        for model in ["ergo", "ergo:cloud"] {
            assert_eq!(rates(model), [1.10, 0.033, 3.30], "{model}");
        }
    }

    #[test]
    fn gemini_4_hydrogen_thinking_levels_use_packaged_pricing() {
        let rules = load_pricing_rules();

        for model_name in [
            "Gemini 4 Hydrogen",
            "Gemini 4 Hydrogen (Low)",
            "Gemini 4 Hydrogen (Medium)",
            "Gemini 4 Hydrogen (High)",
            "Gemini 4 Hydrogen (Extra)",
            "Gemini 4 Hydrogen (XHigh)",
            "gemini-4-hydrogen",
            // Antigravity CLI model ID documented at antigravity.google/docs/models;
            // unmapped IDs fall back to the contains match on the base rule.
            "gemini-4-hydrogen-xhigh",
        ] {
            let input =
                calculate_usage_cost(&rules, Some(model_name), 1_000_000, 0, 0, 0, 0).unwrap();
            let output =
                calculate_usage_cost(&rules, Some(model_name), 0, 1_000_000, 0, 0, 0).unwrap();
            let cached =
                calculate_usage_cost(&rules, Some(model_name), 0, 0, 1_000_000, 0, 0).unwrap();

            // Standard paid tier: input 1.50, cached input 0.075, output 7.50.
            assert!(
                (input - 1.50).abs() < 1e-9,
                "unexpected Gemini 4 Hydrogen input cost for {model_name}: {input}"
            );
            assert!(
                (output - 7.50).abs() < 1e-9,
                "unexpected Gemini 4 Hydrogen output cost for {model_name}: {output}"
            );
            assert!(
                (cached - 0.075).abs() < 1e-9,
                "unexpected Gemini 4 Hydrogen cached input cost for {model_name}: {cached}"
            );
        }
    }

    #[test]
    fn gemini_4_carbon_thinking_levels_use_packaged_pricing() {
        let rules = load_pricing_rules();

        for model_name in [
            "Gemini 4 Carbon",
            "Gemini 4 Carbon (Medium)",
            "Gemini 4 Carbon (High)",
            "Gemini 4 Carbon (Low)",
            "gemini-4-carbon",
        ] {
            let input =
                calculate_usage_cost(&rules, Some(model_name), 1_000_000, 0, 0, 0, 0).unwrap();
            let output =
                calculate_usage_cost(&rules, Some(model_name), 0, 1_000_000, 0, 0, 0).unwrap();
            let cached =
                calculate_usage_cost(&rules, Some(model_name), 0, 0, 1_000_000, 0, 0).unwrap();

            // Standard (post-introductory) rates: input 4.00, cached input 0.20, output 20.00.
            assert!(
                (input - 4.00).abs() < 1e-9,
                "unexpected Gemini 4 Carbon input cost for {model_name}: {input}"
            );
            assert!(
                (output - 20.00).abs() < 1e-9,
                "unexpected Gemini 4 Carbon output cost for {model_name}: {output}"
            );
            assert!(
                (cached - 0.20).abs() < 1e-9,
                "unexpected Gemini 4 Carbon cached input cost for {model_name}: {cached}"
            );
        }
    }

    #[test]
    fn gemini_4_argon_thinking_levels_use_packaged_pricing() {
        let rules = load_pricing_rules();

        for model_name in [
            "Gemini 4 Argon",
            "Gemini 4 Argon (Medium)",
            "Gemini 4 Argon (High)",
            "Gemini 4 Argon (Low)",
            "gemini-4-argon",
        ] {
            let cost = calculate_usage_cost(
                &rules,
                Some(model_name),
                1_000_000,
                1_000_000,
                1_000_000,
                0,
                0,
            )
            .unwrap();

            // Standard input 4.00 + cache read 0.20 (95% off) + output 20.00 = 24.20
            assert!(
                (cost - 24.20).abs() < 1e-9,
                "unexpected Gemini 4 Argon cost for {model_name}: {cost}"
            );
        }

        // Regression test for session_id=575e5267-0e01-4a17-acb1-3174ccbe5b61 turn_no=1
        let turn_1_cost = calculate_usage_cost(
            &rules,
            Some("Gemini 4 Argon (Medium)"),
            18_389,
            191,
            0,
            0,
            0,
        )
        .expect("Gemini 4 Argon (Medium) turn 1 cost should calculate successfully");
        let expected_turn_1 = (18_389.0 / 1_000_000.0) * 4.00 + (191.0 / 1_000_000.0) * 20.00;
        assert!((turn_1_cost - expected_turn_1).abs() < 1e-9);
    }

    #[test]
    fn gemini_3_8_flash_thinking_levels_use_packaged_pricing() {
        let rules = load_pricing_rules();

        for model_name in [
            "Gemini 3.8 Flash",
            "Gemini 3.8 Flash (Medium)",
            "Gemini 3.8 Flash (High)",
            "Gemini 3.8 Flash (Low)",
            "gemini-3.8-flash",
        ] {
            let cost = calculate_usage_cost(
                &rules,
                Some(model_name),
                1_000_000,
                1_000_000,
                1_000_000,
                0,
                0,
            )
            .unwrap();

            assert!(
                (cost - 9.15).abs() < 1e-9,
                "unexpected Gemini 3.8 Flash cost for {model_name}: {cost}"
            );
        }

        let turn_306_cost = calculate_usage_cost(
            &rules,
            Some("Gemini 3.8 Flash (High)"),
            142_420,
            76_059,
            129_867,
            0,
            0,
        )
        .expect("Gemini 3.8 Flash (High) turn 306 cost should calculate successfully");
        let expected = (142_420.0 / 1_000_000.0) * 1.50
            + (129_867.0 / 1_000_000.0) * 0.15
            + (76_059.0 / 1_000_000.0) * 7.50;
        assert!((turn_306_cost - expected).abs() < 1e-9);
    }

    #[test]
    fn gemini_3_7_flash_thinking_levels_use_packaged_pricing() {
        let rules = load_pricing_rules();

        for model_name in ["Gemini 3.7 Flash (High)", "Gemini 3.7 Flash (Low)"] {
            let cost = calculate_usage_cost(
                &rules,
                Some(model_name),
                1_000_000,
                1_000_000,
                1_000_000,
                0,
                0,
            )
            .unwrap();

            assert!(
                (cost - 9.15).abs() < 1e-9,
                "unexpected Gemini 3.7 Flash cost for {model_name}: {cost}"
            );
        }
    }

    #[test]
    fn gemini_3_6_flash_thinking_levels_use_packaged_pricing() {
        let rules = load_pricing_rules();

        for model_name in ["Gemini 3.6 Flash (High)", "Gemini 3.6 Flash (Low)"] {
            let cost = calculate_usage_cost(
                &rules,
                Some(model_name),
                1_000_000,
                1_000_000,
                1_000_000,
                0,
                0,
            )
            .unwrap();

            assert!(
                (cost - 9.15).abs() < 1e-9,
                "unexpected Gemini 3.6 Flash cost for {model_name}: {cost}"
            );
        }
    }

    #[test]
    fn cache_writes_use_official_ttl_multipliers() {
        let rules = [PricingRule {
            model_name: "Claude Fable 5".to_string(),
            input_price: 10.0,
            cache_input_price: 1.0,
            output_price: 50.0,
        }];

        let cost = calculate_usage_cost(
            &rules,
            Some("claude-fable-5"),
            1_000_000,
            1_000_000,
            1_000_000,
            1_000_000,
            1_000_000,
        )
        .unwrap();

        assert!((cost - 93.5).abs() < 1e-9);
    }

    #[test]
    fn cache_write_ttl_fields_do_not_change_non_claude_cost() {
        let rules = [PricingRule {
            model_name: "GPT-5".to_string(),
            input_price: 2.0,
            cache_input_price: 0.2,
            output_price: 8.0,
        }];

        let cost = calculate_usage_cost(
            &rules,
            Some("gpt-5"),
            1_000_000,
            1_000_000,
            1_000_000,
            1_000_000,
            1_000_000,
        )
        .unwrap();

        assert!((cost - 10.2).abs() < 1e-9);
    }

    fn gemini_pro_rules() -> Vec<PricingRule> {
        vec![
            PricingRule {
                model_name: "Gemini 3.1 Pro (Low) (<200k)".to_string(),
                input_price: 2.00,
                cache_input_price: 0.20,
                output_price: 12.00,
            },
            PricingRule {
                model_name: "Gemini 3.1 Pro (Low) (>200k)".to_string(),
                input_price: 4.00,
                cache_input_price: 0.40,
                output_price: 18.00,
            },
            PricingRule {
                model_name: "Gemini 3.1 Pro (Low)".to_string(),
                input_price: 2.00,
                cache_input_price: 0.20,
                output_price: 12.00,
            },
        ]
    }

    #[test]
    fn parse_threshold_rule_supports_variable_boundaries_and_legacy_suffix() {
        let (short_base, short) = parse_threshold_rule("Gemini 3.1 Pro (Low) (< 200K)");
        assert_eq!(short_base, "gemini31prolow");
        assert_eq!(short, Some(ThresholdRule::AtMost(200_000)));

        let (long_base, long) = parse_threshold_rule("GPT-5.5 (>272k context length)");
        assert_eq!(long_base, "gpt55");
        assert_eq!(long, Some(ThresholdRule::Above(272_000)));

        let (base, inclusive) = parse_threshold_rule("Grok 5 Beta (≥256k)");
        assert_eq!(base, "grok5beta");
        assert_eq!(inclusive, Some(ThresholdRule::AtLeast(256_000)));
    }

    #[test]
    fn threshold_uses_prompt_tokens_without_counting_output() {
        let rules = gemini_pro_rules();

        // A 190k prompt remains in the short tier even with a 20k response.
        let cost =
            calculate_cost(&rules, "Gemini 3.1 Pro (Low)", 190_000, 20_000, 0, 0, 0).unwrap();
        let expected = (190_000.0 / 1_000_000.0) * 2.00 + (20_000.0 / 1_000_000.0) * 12.00;
        assert!((cost - expected).abs() < 1e-12);
    }

    #[test]
    fn cache_read_tokens_count_toward_prompt_threshold() {
        let rules = gemini_pro_rules();

        // 190k input + 11k cached prompt = 201k, so the long tier applies.
        let cost = calculate_cost(
            &rules,
            "Gemini 3.1 Pro (Low)",
            190_000,
            20_000,
            11_000,
            0,
            0,
        )
        .unwrap();
        let expected = (190_000.0 / 1_000_000.0) * 4.00
            + (11_000.0 / 1_000_000.0) * 0.40
            + (20_000.0 / 1_000_000.0) * 18.00;
        assert!((cost - expected).abs() < 1e-12);
    }

    #[test]
    fn threshold_boundary_uses_short_tier() {
        let rules = gemini_pro_rules();

        // Exactly 200k prompt tokens remains in the <=200k tier.
        let cost =
            calculate_cost(&rules, "Gemini 3.1 Pro (Low)", 200_000, 20_000, 0, 0, 0).unwrap();
        let expected = (200_000.0 / 1_000_000.0) * 2.00 + (20_000.0 / 1_000_000.0) * 12.00;
        assert!((cost - expected).abs() < 1e-12);
    }

    #[test]
    fn threshold_rule_wins_when_default_is_listed_first() {
        let rules = [
            PricingRule {
                model_name: "GPT-5.5".to_string(),
                input_price: 5.00,
                cache_input_price: 0.50,
                output_price: 30.00,
            },
            PricingRule {
                model_name: "GPT-5.5 (>272k context length)".to_string(),
                input_price: 10.00,
                cache_input_price: 1.00,
                output_price: 45.00,
            },
            PricingRule {
                model_name: "GPT-5.5 (<272k context length)".to_string(),
                input_price: 5.00,
                cache_input_price: 0.50,
                output_price: 30.00,
            },
        ];

        let short = calculate_cost(&rules, "GPT-5.5", 100_000, 20_000, 0, 0, 0).unwrap();
        let short_expected = (100_000.0 / 1_000_000.0) * 5.00 + (20_000.0 / 1_000_000.0) * 30.00;
        assert!((short - short_expected).abs() < 1e-12);

        let long = calculate_cost(&rules, "GPT-5.5", 300_000, 20_000, 0, 0, 0).unwrap();
        let long_expected = (300_000.0 / 1_000_000.0) * 10.00 + (20_000.0 / 1_000_000.0) * 45.00;
        assert!((long - long_expected).abs() < 1e-12);
    }

    #[test]
    fn contains_fallback_prefers_the_most_specific_model_base() {
        let rules = [
            PricingRule {
                model_name: "GPT-5.4 (<272k)".to_string(),
                input_price: 2.50,
                cache_input_price: 0.25,
                output_price: 15.00,
            },
            PricingRule {
                model_name: "GPT-5.4-mini".to_string(),
                input_price: 0.75,
                cache_input_price: 0.08,
                output_price: 4.50,
            },
        ];

        let cost = calculate_cost(&rules, "GPT-5.4-mini-picker", 100_000, 0, 0, 0, 0).unwrap();

        assert!((cost - 0.075).abs() < 1e-12);
    }

    #[test]
    fn packaged_gemini_pricing_uses_standard_cache_rates() {
        let rules = load_pricing_rules();

        let short_context =
            calculate_cost(&rules, "Gemini 3.1 Pro (Low)", 100_000, 0, 100_000, 0, 0).unwrap();
        assert!((short_context - 0.22).abs() < 1e-12);

        let long_context =
            calculate_cost(&rules, "Gemini 3.1 Pro (Low)", 201_000, 0, 0, 0, 0).unwrap();
        assert!((long_context - 0.804).abs() < 1e-12);
    }

    #[test]
    fn packaged_grok_build_01_pricing_is_distinct_from_grok_45() {
        let rules = load_pricing_rules();

        let short_context =
            calculate_usage_cost(&rules, Some("grok-build-0.1"), 100_000, 0, 100_000, 0, 0)
                .unwrap();
        let long_context =
            calculate_usage_cost(&rules, Some("grok-build-0.1"), 201_000, 0, 0, 0, 0).unwrap();
        let grok_45 =
            calculate_usage_cost(&rules, Some("grok-4.5"), 100_000, 0, 100_000, 0, 0).unwrap();

        assert!((short_context - 0.12).abs() < 1e-12);
        assert!((long_context - 0.402).abs() < 1e-12);
        assert!((grok_45 - 0.23).abs() < 1e-12);
    }

    #[test]
    fn packaged_grok_46_pricing_uses_context_tiers_for_each_reasoning_effort() {
        let rules = load_pricing_rules();

        for model_name in [
            "grok-4.6",
            "Grok 4.6 (Low)",
            "Grok 4.6 (Medium)",
            "Grok 4.6 (High)",
        ] {
            let short_context =
                calculate_usage_cost(&rules, Some(model_name), 100_000, 1_000_000, 100_000, 0, 0)
                    .unwrap();
            let long_context =
                calculate_usage_cost(&rules, Some(model_name), 201_000, 1_000_000, 0, 0, 0)
                    .unwrap();

            assert!(
                (short_context - 6.25).abs() < 1e-12,
                "unexpected short-context cost for {model_name}: {short_context}"
            );
            assert!(
                (long_context - 12.804).abs() < 1e-12,
                "unexpected long-context cost for {model_name}: {long_context}"
            );
        }
    }

    #[test]
    fn packaged_grok_47_pricing_uses_context_tiers_and_fast_mode_multiplier() {
        let rules = load_pricing_rules();

        for model_name in [
            "grok-4.7",
            "Grok 4.7 (Low)",
            "Grok 4.7 (Medium)",
            "Grok 4.7 (High)",
            "Grok 4.7 (Extra High)",
        ] {
            let short_context =
                calculate_usage_cost(&rules, Some(model_name), 100_000, 1_000_000, 100_000, 0, 0)
                    .unwrap();
            let long_context =
                calculate_usage_cost(&rules, Some(model_name), 201_000, 1_000_000, 0, 0, 0)
                    .unwrap();

            assert!(
                (short_context - 6.25).abs() < 1e-12,
                "unexpected short-context cost for {model_name}: {short_context}"
            );
            assert!(
                (long_context - 12.804).abs() < 1e-12,
                "unexpected long-context cost for {model_name}: {long_context}"
            );
        }

        for model_name in [
            "grok-4.7-fast",
            "Grok 4.7 Fast",
            "Grok 4.7 Fast (Extra High)",
        ] {
            let short_context =
                calculate_usage_cost(&rules, Some(model_name), 100_000, 1_000_000, 100_000, 0, 0)
                    .unwrap();
            let long_context =
                calculate_usage_cost(&rules, Some(model_name), 201_000, 1_000_000, 0, 0, 0)
                    .unwrap();

            assert!(
                (short_context - 12.5).abs() < 1e-12,
                "unexpected short-context fast cost for {model_name}: {short_context}"
            );
            assert!(
                (long_context - 25.608).abs() < 1e-12,
                "unexpected long-context fast cost for {model_name}: {long_context}"
            );
        }
    }

    #[test]
    fn packaged_grok_5_beta_uses_list_prices_from_256k_prompt_tokens_inclusive() {
        let rules = PreparedPricingRules::from_rules(load_pricing_rules());
        for model in [
            "grok-5-beta",
            "Grok 5 Beta",
            "Grok 5 Beta (Low)",
            "Grok 5 Beta (Medium)",
            "Grok 5 Beta (High)",
            "Grok 5 Beta (Max)",
        ] {
            // Output is billed at the selected rate but does not count toward the threshold.
            for (input, cached, output, expected) in [
                (200_000, 55_999, 10_000, 0.471_199_8),
                (200_000, 56_000, 10_000, 0.942_4),
                (256_001, 0, 10_000, 1.144_004),
            ] {
                let cost = rules
                    .calculate_usage_cost(Some(model), input, output, cached, 0, 0)
                    .unwrap();
                assert!(
                    (cost - expected).abs() < 1e-12,
                    "{model} {input}+{cached}: {cost}"
                );
            }
        }
    }

    #[test]
    fn kimi_k3_resolves_pricing_from_csv() {
        let rules = load_pricing_rules();

        let cost = calculate_usage_cost(&rules, Some("kimi-k3"), 1_000_000, 1_000_000, 0, 0, 0)
            .expect("kimi-k3 should have a pricing rule");
        // input 3.00 + output 15.00 = 18.00
        assert!((cost - 18.0).abs() < 1e-12);
    }

    #[test]
    fn kimi_k3_1_pro_resolves_pricing_from_csv() {
        let rules = load_prepared_pricing_rules();

        for model_name in ["kimi-k3.1-pro", "kimi-k3.1-pro:cloud", "Kimi K3.1 Pro"] {
            for (input, output, cache_read, expected) in [
                (1_000_000, 0, 0, 2.00),
                (0, 0, 1_000_000, 0.20),
                (0, 1_000_000, 0, 10.00),
                (1_000_000, 1_000_000, 1_000_000, 12.20),
            ] {
                let cost = rules
                    .calculate_cost(model_name, input, output, cache_read, 0, 0)
                    .expect("kimi-k3.1-pro should have a pricing rule");
                assert!(
                    (cost - expected).abs() < 1e-12,
                    "unexpected cost for {model_name}: {cost}, expected {expected}"
                );
            }
        }
    }

    #[test]
    fn kimi_k3_2_flash_uses_ollama_rates_instead_of_kimi_k3() {
        let rules = PreparedPricingRules::from_rules(load_pricing_rules());
        for model in [
            "kimi-k3.2-flash",
            "kimi-k3.2-flash:cloud",
            "Kimi K3.2 Flash",
            "ollama/kimi-k3.2-flash:cloud",
        ] {
            for (input, output, cached, expected) in [
                (1_000_000, 0, 0, 0.30),
                (0, 0, 1_000_000, 0.006),
                (0, 1_000_000, 0, 1.20),
                (200_000, 10_000, 700_000, 0.0762),
            ] {
                let cost = rules
                    .calculate_cost(model, input, output, cached, 0, 0)
                    .unwrap();
                assert!(
                    (cost - expected).abs() < 1e-12,
                    "{model} input={input} output={output} cached={cached}: {cost}, expected {expected}"
                );
            }
        }
    }

    #[test]
    fn composer_2_5_speed_tiers_resolve_distinct_pricing_from_csv() {
        let rules = load_pricing_rules();

        let standard = calculate_usage_cost(
            &rules,
            Some("composer-2.5"),
            1_000_000,
            1_000_000,
            1_000_000,
            0,
            0,
        )
        .expect("composer-2.5 should have a pricing rule");
        // input 0.50 + cache read 0.20 + output 2.50 = 3.20
        assert!((standard - 3.2).abs() < 1e-12);

        let fast = calculate_usage_cost(
            &rules,
            Some("composer-2.5-fast"),
            1_000_000,
            1_000_000,
            1_000_000,
            0,
            0,
        )
        .expect("composer-2.5-fast should have a pricing rule");
        // input 3.00 + cache read 0.50 + output 15.00 = 18.50
        assert!((fast - 18.5).abs() < 1e-12);
    }

    #[test]
    fn muse_spark_open_resolves_ollama_pricing_from_csv() {
        let rules = load_prepared_pricing_rules();

        for model_name in ["muse-spark-open", "muse-spark-open:cloud"] {
            for (input, output, cache_read, expected) in [
                (1_000_000, 0, 0, 1.25),
                (0, 0, 1_000_000, 0.15),
                (0, 1_000_000, 0, 4.25),
                (1_000_000, 1_000_000, 1_000_000, 5.65),
            ] {
                let cost = rules
                    .calculate_cost(model_name, input, output, cache_read, 0, 0)
                    .expect("Muse Spark Open should have an Ollama pricing rule");
                assert!(
                    (cost - expected).abs() < 1e-12,
                    "unexpected cost for {model_name}: {cost}, expected {expected}"
                );
            }
        }
    }

    #[test]
    fn muse_spark_1_3_and_contributor_resolve_pricing_from_csv() {
        let rules = load_pricing_rules();

        let standard = calculate_usage_cost(
            &rules,
            Some("muse-spark-1.3"),
            1_000_000,
            1_000_000,
            1_000_000,
            0,
            0,
        )
        .expect("muse-spark-1.3 should have a pricing rule");
        // input 1.25 + cache read 0.15 + output 4.25 = 5.65
        assert!((standard - 5.65).abs() < 1e-12);

        let contributor = calculate_usage_cost(
            &rules,
            Some("muse-spark-1.3-contributor"),
            1_000_000,
            1_000_000,
            1_000_000,
            0,
            0,
        )
        .expect("muse-spark-1.3-contributor should have a pricing rule");
        // input 0.10 + cache read 0.002 + output 0.20 = 0.302
        assert!((contributor - 0.302).abs() < 1e-12);

        let standard_12 = calculate_usage_cost(
            &rules,
            Some("muse-spark-1.2"),
            1_000_000,
            1_000_000,
            1_000_000,
            0,
            0,
        )
        .expect("muse-spark-1.2 should have a pricing rule");
        assert!((standard_12 - 5.65).abs() < 1e-12);

        let contributor_12 = calculate_usage_cost(
            &rules,
            Some("muse-spark-1.2-contributor"),
            1_000_000,
            1_000_000,
            1_000_000,
            0,
            0,
        )
        .expect("muse-spark-1.2-contributor should have a pricing rule");
        assert!((contributor_12 - 0.302).abs() < 1e-12);
    }

    #[test]
    fn antigravity_orchestrator_models_use_planner_standard_pricing() {
        let rules = load_pricing_rules();

        // Standard (post-introductory) planner rates: Carbon/Argon 4.00/0.20/20.00,
        // Neon (the default planner) 3.00/0.15/15.00.
        for (model_name, input_price, cached_price, output_price) in [
            ("Orchestrator (Carbon)", 4.00, 0.20, 20.00),
            ("Orchestrator (Argon)", 4.00, 0.20, 20.00),
            ("Orchestrator (Neon)", 3.00, 0.15, 15.00),
        ] {
            let input =
                calculate_usage_cost(&rules, Some(model_name), 1_000_000, 0, 0, 0, 0).unwrap();
            let output =
                calculate_usage_cost(&rules, Some(model_name), 0, 1_000_000, 0, 0, 0).unwrap();
            let cached =
                calculate_usage_cost(&rules, Some(model_name), 0, 0, 1_000_000, 0, 0).unwrap();

            assert!(
                (input - input_price).abs() < 1e-9,
                "unexpected {model_name} input cost: {input}"
            );
            assert!(
                (output - output_price).abs() < 1e-9,
                "unexpected {model_name} output cost: {output}"
            );
            assert!(
                (cached - cached_price).abs() < 1e-9,
                "unexpected {model_name} cached input cost: {cached}"
            );
        }
    }
    fn price_rule(name: &str, input: f64, cache: f64, output: f64) -> PricingRule {
        PricingRule {
            model_name: name.to_string(),
            input_price: input,
            cache_input_price: cache,
            output_price: output,
        }
    }

    #[test]
    fn aliases_price_decorated_model_names_like_their_target() {
        let prepared = PreparedPricingRules::from_rules_with_aliases(
            vec![price_rule("GPT-5.1", 1.25, 0.125, 10.0)],
            vec![("duotifydev".to_string(), "GPT-5.1".to_string())],
        );

        for model_name in ["duotify-dev", "duotify-dev:1017", "Duotify Dev · low"] {
            let cost = prepared
                .calculate_cost(model_name, 1_000_000, 0, 0, 0, 0)
                .unwrap_or_else(|error| panic!("{model_name} should resolve: {error}"));
            assert!(
                (cost - 1.25).abs() < 1e-9,
                "unexpected alias cost for {model_name}: {cost}"
            );
        }

        let error = prepared
            .calculate_cost("still-unpriced", 1_000_000, 0, 0, 0, 0)
            .unwrap_err();
        assert_eq!(error, "找不到可用的模型價格規則：still-unpriced");
    }

    #[test]
    fn alias_target_without_pricing_rules_reports_both_names() {
        let prepared = PreparedPricingRules::from_rules_with_aliases(
            Vec::new(),
            vec![("duotifydev".to_string(), "missing-target".to_string())],
        );
        let error = prepared
            .calculate_cost("duotify-dev", 1_000_000, 0, 0, 0, 0)
            .unwrap_err();
        assert!(error.contains("duotify-dev"), "{error}");
        assert!(error.contains("missing-target"), "{error}");
    }

    #[test]
    fn longest_alias_key_wins_for_overlapping_names() {
        let prepared = PreparedPricingRules::from_rules_with_aliases(
            vec![
                price_rule("GPT-5.1", 1.25, 0.125, 10.0),
                price_rule("GLM 5", 0.50, 0.05, 1.00),
            ],
            vec![
                ("duotify".to_string(), "GLM 5".to_string()),
                ("duotifydev".to_string(), "GPT-5.1".to_string()),
            ],
        );

        let specific = prepared
            .calculate_cost("duotify-dev:1017", 1_000_000, 0, 0, 0, 0)
            .unwrap();
        assert!(
            (specific - 1.25).abs() < 1e-9,
            "unexpected cost: {specific}"
        );
        let generic = prepared
            .calculate_cost("duotify", 1_000_000, 0, 0, 0, 0)
            .unwrap();
        assert!((generic - 0.50).abs() < 1e-9, "unexpected cost: {generic}");
    }

    #[test]
    fn claude_aliases_keep_cache_write_pricing() {
        let prepared = PreparedPricingRules::from_rules_with_aliases(
            vec![price_rule("Claude Opus 5", 5.0, 0.5, 25.0)],
            vec![("my-opus".to_string(), "Claude Opus 5".to_string())],
        );

        let via_alias = prepared
            .calculate_cost("my-opus", 0, 0, 0, 1_000_000, 0)
            .unwrap();
        assert!(
            (via_alias - 6.25).abs() < 1e-9,
            "unexpected cost: {via_alias}"
        );
        let direct = prepared
            .calculate_cost("claude-opus-5", 0, 0, 0, 1_000_000, 0)
            .unwrap();
        assert!((direct - 6.25).abs() < 1e-9, "unexpected cost: {direct}");
    }

    #[test]
    fn custom_rules_replace_csv_threshold_variants() {
        let base = vec![
            price_rule("Grok 4.5 (<200k)", 2.0, 0.3, 6.0),
            price_rule("Grok 4.5 (>200k)", 4.0, 0.6, 12.0),
            price_rule("Grok 4.5 Fast", 10.0, 1.0, 20.0),
        ];
        let merged = merge_pricing_rules(base, &[price_rule("Grok 4.5", 0.5, 0.05, 1.0)]);

        assert_eq!(merged.len(), 2, "{merged:?}");
        assert_eq!(merged[0].model_name, "Grok 4.5");

        let prepared = PreparedPricingRules::from_rules(merged);
        // 長上下文請求原本會落到 CSV 的門檻規則，自訂價必須勝出。
        let cost = prepared
            .calculate_cost("grok-4.5", 1_000_000, 1_000_000, 0, 0, 0)
            .unwrap();
        assert!((cost - 1.5).abs() < 1e-9, "unexpected cost: {cost}");
        // 名稱相近但不同的模型不受影響。
        assert!(prepared
            .rules
            .iter()
            .any(|rule| rule.model_name == "Grok 4.5 Fast"));
    }

    #[test]
    fn merging_without_custom_rules_keeps_every_rule() {
        let base = vec![price_rule("GPT-5.1", 1.25, 0.125, 10.0)];
        let merged = merge_pricing_rules(base, &[]);
        assert_eq!(merged.len(), 1);
        assert_eq!(merged[0].model_name, "GPT-5.1");
    }
}
