use std::{collections::HashSet, path::PathBuf};

use nsh_core::prelude::*;

/// An SSH host entry parsed from `~/.ssh/config`.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct DiscoveredHost {
    /// Host alias from the `Host` directive.
    pub alias: String,
    /// Optional `HostName` directive (falls back to `alias` when absent).
    pub host_name: Option<String>,
    /// Optional `User` directive (`None` when omitted in `~/.ssh/config`).
    pub user: Option<String>,
    /// Optional `Port` directive.
    pub port: Option<u16>,
    /// Optional `IdentityFile` directive.
    pub identity_file: Option<String>,
}

/// Returns the user's default `~/.ssh/config` path if an environment home directory exists.
pub fn default_ssh_config_path() -> Option<PathBuf> {
    #[cfg(windows)]
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"));
    #[cfg(not(windows))]
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"));

    home.map(|dir| PathBuf::from(dir).join(".ssh").join("config"))
}

/// Reads and parses `~/.ssh/config`, returning an empty list if absent or unreadable.
pub fn read_default_ssh_config() -> Vec<DiscoveredHost> {
    let Some(path) = default_ssh_config_path() else {
        return Vec::new();
    };
    let Ok(content) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    parse_ssh_config_str(&content)
}

#[derive(Default)]
struct PendingBlock {
    aliases: Vec<String>,
    host_name: Option<String>,
    user: Option<String>,
    port: Option<u16>,
    identity_file: Option<String>,
}

fn strip_comment(line: &str) -> &str {
    let mut in_quotes = false;
    for (idx, ch) in line.char_indices() {
        match ch {
            '"' => in_quotes = !in_quotes,
            '#' if !in_quotes => return &line[..idx],
            _ => {}
        }
    }
    line
}

fn split_directive(line: &str) -> Option<(&str, &str)> {
    let trimmed = strip_comment(line).trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Some(eq_idx) = trimmed.find('=') {
        let before = trimmed[..eq_idx].trim();
        if !before.is_empty() && !before.chars().any(char::is_whitespace) {
            return Some((before, trimmed[eq_idx + 1..].trim()));
        }
    }

    let mut split_at = None;
    for (idx, ch) in trimmed.char_indices() {
        if ch.is_whitespace() {
            split_at = Some(idx);
            break;
        }
    }
    let idx = split_at?;
    let key = trimmed[..idx].trim();
    let val = trimmed[idx..].trim();
    if key.is_empty() || val.is_empty() {
        None
    } else {
        Some((key, val))
    }
}

fn unquote(val: &str) -> String {
    let trimmed = val.trim();
    if trimmed.len() >= 2 && trimmed.starts_with('"') && trimmed.ends_with('"') {
        trimmed[1..trimmed.len() - 1].to_owned()
    } else {
        trimmed.to_owned()
    }
}

fn is_concrete_alias(alias: &str) -> bool {
    !alias.is_empty() && !alias.contains('*') && !alias.contains('?') && !alias.starts_with('!')
}

fn flush_block(block: &mut PendingBlock, out: &mut Vec<DiscoveredHost>, seen: &mut HashSet<String>) {
    for alias in block.aliases.drain(..) {
        if !is_concrete_alias(&alias) || !seen.insert(alias.clone()) {
            continue;
        }
        out.push(DiscoveredHost {
            alias,
            host_name: block.host_name.clone(),
            user: block.user.clone(),
            port: block.port,
            identity_file: block.identity_file.clone(),
        });
    }
    block.host_name = None;
    block.user = None;
    block.port = None;
    block.identity_file = None;
}

/// Parses OpenSSH config text into concrete host entries, ignoring wildcard blocks.
pub fn parse_ssh_config_str(content: &str) -> Vec<DiscoveredHost> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut current = PendingBlock::default();
    let mut in_match_block = false;

    for raw_line in content.lines() {
        let Some((key, value)) = split_directive(raw_line) else {
            continue;
        };
        let key_lower = key.to_ascii_lowercase();
        if key_lower == "host" {
            flush_block(&mut current, &mut out, &mut seen);
            in_match_block = false;
            current.aliases = value
                .split_whitespace()
                .map(unquote)
                .filter(|s| !s.is_empty())
                .collect();
            continue;
        }
        if key_lower == "match" {
            flush_block(&mut current, &mut out, &mut seen);
            in_match_block = true;
            continue;
        }
        if in_match_block || current.aliases.is_empty() {
            continue;
        }

        match key_lower.as_str() {
            "hostname" if current.host_name.is_none() => {
                current.host_name = Some(unquote(value));
            }
            "user" if current.user.is_none() => {
                current.user = Some(unquote(value));
            }
            "port" if current.port.is_none() => {
                if let Ok(port) = unquote(value).parse::<u16>()
                    && port > 0
                {
                    current.port = Some(port);
                }
            }
            "identityfile" if current.identity_file.is_none() => {
                current.identity_file = Some(unquote(value));
            }
            _ => {}
        }
    }

    flush_block(&mut current, &mut out, &mut seen);
    out
}

#[cfg(test)]
mod tests {
    use super::parse_ssh_config_str;

    #[test]
    fn parses_hosts_with_optional_user_and_ignores_wildcards() {
        let cfg = r#"
# Global defaults
Host *
  ServerAliveInterval 60

Host dev-linux-01
  HostName 10.1.2.30

Host build-box prod-box
  HostName=10.1.2.40
  User deploy
  Port 2222
  IdentityFile "~/.ssh/id_work"
"#;
        let hosts = parse_ssh_config_str(cfg);
        assert_eq!(hosts.len(), 3);
        assert_eq!(hosts[0].alias, "dev-linux-01");
        assert_eq!(hosts[0].host_name.as_deref(), Some("10.1.2.30"));
        assert_eq!(hosts[0].user, None);
        assert_eq!(hosts[0].port, None);

        assert_eq!(hosts[1].alias, "build-box");
        assert_eq!(hosts[1].host_name.as_deref(), Some("10.1.2.40"));
        assert_eq!(hosts[1].user.as_deref(), Some("deploy"));
        assert_eq!(hosts[1].port, Some(2222));
        assert_eq!(hosts[1].identity_file.as_deref(), Some("~/.ssh/id_work"));
        assert_eq!(hosts[2].alias, "prod-box");
    }
}
