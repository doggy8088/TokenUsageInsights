//! File naming and streaming I/O shared by Codex usage, timeline and search.
use std::fs::File;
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

pub(crate) fn reader(path: &Path, input: BufReader<File>) -> io::Result<Box<dyn BufRead>> {
    if !is_compressed(path) {
        return Ok(Box::new(input));
    }
    let mut decoder = zstd::stream::read::Decoder::with_buffer(input)?;
    // Bound the history window requested by the frame header to 128 MiB.
    decoder.window_log_max(27)?;
    Ok(Box::new(BufReader::new(decoder)))
}
