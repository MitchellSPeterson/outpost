/// Incremental UTF-8 decoder that buffers trailing partial code points across chunk boundaries.
#[derive(Debug, Default)]
pub struct Utf8StreamDecoder {
    pending: Vec<u8>,
}

impl Utf8StreamDecoder {
    /// Creates an empty stream decoder.
    pub fn new() -> Self {
        Self::default()
    }

    /// Appends `bytes` and returns all complete UTF-8 text decoded so far.
    pub fn push(&mut self, bytes: &[u8]) -> String {
        if bytes.is_empty() && self.pending.is_empty() {
            return String::new();
        }
        self.pending.extend_from_slice(bytes);
        let mut out = String::new();

        loop {
            match std::str::from_utf8(&self.pending) {
                Ok(valid) => {
                    out.push_str(valid);
                    self.pending.clear();
                    break;
                }
                Err(err) => {
                    let valid_up_to = err.valid_up_to();
                    if valid_up_to > 0 {
                        // Safety: `from_utf8` verified `..valid_up_to` is valid UTF-8.
                        let prefix = unsafe {
                            std::str::from_utf8_unchecked(&self.pending[..valid_up_to])
                        };
                        out.push_str(prefix);
                    }
                    match err.error_len() {
                        Some(bad_len) => {
                            out.push('\u{FFFD}');
                            self.pending.drain(..valid_up_to + bad_len);
                        }
                        None => {
                            if valid_up_to > 0 {
                                self.pending.drain(..valid_up_to);
                            }
                            break;
                        }
                    }
                }
            }
        }

        out
    }

    /// Flushes any leftover incomplete bytes at EOF as replacement characters.
    pub fn finish(&mut self) -> String {
        if self.pending.is_empty() {
            return String::new();
        }
        let mut out = String::new();
        while !self.pending.is_empty() {
            match std::str::from_utf8(&self.pending) {
                Ok(valid) => {
                    out.push_str(valid);
                    self.pending.clear();
                }
                Err(err) => {
                    let valid_up_to = err.valid_up_to();
                    if valid_up_to > 0 {
                        let prefix = unsafe {
                            std::str::from_utf8_unchecked(&self.pending[..valid_up_to])
                        };
                        out.push_str(prefix);
                    }
                    out.push('\u{FFFD}');
                    let skip = valid_up_to + err.error_len().unwrap_or(self.pending.len() - valid_up_to);
                    self.pending.drain(..skip);
                }
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::Utf8StreamDecoder;

    #[test]
    fn decodes_ascii_and_multibyte_across_splits() {
        let mut dec = Utf8StreamDecoder::new();
        let sample = "hello ─ 🚀 world";
        let bytes = sample.as_bytes();
        let mut collected = String::new();
        for chunk in bytes.chunks(1) {
            collected.push_str(&dec.push(chunk));
        }
        collected.push_str(&dec.finish());
        assert_eq!(collected, sample);
    }

    #[test]
    fn replaces_invalid_bytes_and_recovers() {
        let mut dec = Utf8StreamDecoder::new();
        let out = dec.push(&[b'a', 0xff, b'b']);
        assert_eq!(out, "a\u{FFFD}b");
        assert_eq!(dec.finish(), "");
    }

    #[test]
    fn flushes_truncated_tail_on_eof() {
        let mut dec = Utf8StreamDecoder::new();
        let partial = "ok".as_bytes();
        assert_eq!(dec.push(partial), "ok");
        assert_eq!(dec.push(&[0xf0, 0x9f]), "");
        assert_eq!(dec.finish(), "\u{FFFD}");
    }
}
