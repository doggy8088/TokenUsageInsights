//! File naming and streaming I/O shared by Codex usage, timeline and search.
use std::io::{self, BufRead, BufReader};
use std::path::Path;

/// Strip exactly one .jsonl or .jsonl.zst suffix, keeping the original case.
pub(crate) fn stem(name: &str) -> Option<&str> {
    let (base, extension) = name.rsplit_once('.')?;
    let (base, extension) = if extension.eq_ignore_ascii_case("zst") {
        base.rsplit_once('.')?
    } else {
        (base, extension)
    };
    extension.eq_ignore_ascii_case("jsonl").then_some(base)
}

pub(crate) fn is_compressed(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zst"))
        && path
            .file_name()
            .and_then(|name| name.to_str())
            .and_then(stem)
            .is_some()
}

/// Broken content fails the same way until the file changes. Errors from the
/// operating system, such as a lost mount or a denied read, can clear up while
/// the file stays the same, so only the former may be remembered.
pub(crate) fn is_damaged(error: &io::Error) -> bool {
    error.raw_os_error().is_none()
}

/// Live JSONL can end mid-write. Archives must decode and parse in full before
/// either usage or the search index can replace a previous snapshot.
pub(crate) struct Reader {
    lines: io::Lines<Box<dyn BufRead>>,
    compressed: bool,
    pub(crate) malformed_lines: usize,
}

pub(crate) fn reader(path: &Path, input: impl BufRead + 'static) -> io::Result<Reader> {
    let compressed = is_compressed(path);
    let stream: Box<dyn BufRead> = if compressed {
        let mut decoder = zstd::stream::read::Decoder::with_buffer(input)?;
        // Bound the history window requested by the frame header to 128 MiB.
        decoder.window_log_max(27)?;
        Box::new(BufReader::new(decoder))
    } else {
        Box::new(input)
    };
    Ok(Reader {
        lines: stream.lines(),
        compressed,
        malformed_lines: 0,
    })
}

impl Reader {
    pub(crate) fn check_turn_coverage(&self, actual: u32, expected: u32) -> io::Result<()> {
        if self.compressed && actual < expected {
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                format!("壓縮紀錄只包含 {actual} 個回合，少於已同步的 {expected} 個回合"),
            ));
        }
        Ok(())
    }

    pub(crate) fn next_event(&mut self, usage_only: bool) -> io::Result<Option<serde_json::Value>> {
        for line in self.lines.by_ref() {
            let line = match line {
                Ok(line) => line,
                Err(error) if self.compressed => return Err(error),
                Err(_) => {
                    self.malformed_lines += 1;
                    continue;
                }
            };
            if line.trim().is_empty() {
                continue;
            }

            // IgnoredAny skips Unicode validation. Restrict this fast path to
            // live files so even non-usage events in archives match the timeline.
            if usage_only
                && !self.compressed
                && !line.contains("token_count")
                && !line.contains("turn_context")
                && !line.contains("session_meta")
                && !line.contains("task_complete")
            {
                if serde_json::from_str::<serde::de::IgnoredAny>(&line).is_err() {
                    self.malformed_lines += 1;
                }
                continue;
            }

            match serde_json::from_str(&line) {
                Ok(event) => return Ok(Some(event)),
                Err(error) if self.compressed => return Err(error.into()),
                Err(_) => self.malformed_lines += 1,
            }
        }
        Ok(None)
    }
}
