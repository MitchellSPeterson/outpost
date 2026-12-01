use std::path::{Path, PathBuf};

use nsh_core::prelude::*;

/// Target shell syntax on the remote machine when opening a saved folder.
#[derive(
    Debug,
    Clone,
    Copy,
    Default,
    PartialEq,
    Eq,
    PropEnum,
    serde::Serialize,
    serde::Deserialize,
)]
#[serde(rename_all = "camelCase")]
pub enum RemoteShell {
    /// POSIX shell (`sh` / `bash` / `zsh`) used by Linux and macOS targets.
    #[default]
    Posix,
    /// PowerShell on Windows OpenSSH targets.
    Powershell,
    /// Windows `cmd.exe` on Windows OpenSSH targets.
    Cmd,
}

/// Options used to launch an SSH session against a pre-defined machine.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct SshConnectOptions {
    /// Hostname, IP address, `~/.ssh/config` host alias, or `username@host`.
    pub host: String,
    /// Optional SSH username; overrides any `username@` in `host`, or leave blank to use SSH config or local username.
    pub user: Option<String>,
    /// Optional SSH TCP port; omitted when unset so `~/.ssh/config` defaults apply.
    pub port: Option<u16>,
    /// Optional private key file path passed via `-i`.
    pub identity_file: Option<String>,
    /// Optional remote directory to enter when the session starts.
    pub folder: Option<String>,
    /// Remote shell flavor used when opening a saved folder.
    pub remote_shell: Option<RemoteShell>,
    /// Optional extra OpenSSH CLI flags from the machine definition.
    pub extra_args: Option<Vec<String>>,
    /// Initial terminal width in columns.
    pub cols: Option<u16>,
    /// Initial terminal height in rows.
    pub rows: Option<u16>,
}

fn validate_token(value: &str, label: &str, allow_at: bool) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(format!("{label} cannot be empty"));
    }
    if trimmed.starts_with('-') {
        return Err(format!("{label} cannot start with '-'"));
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c == '\0') {
        return Err(format!("{label} cannot contain whitespace"));
    }
    if !allow_at && trimmed.contains('@') {
        return Err(format!("{label} cannot contain '@'"));
    }
    Ok(trimmed.to_owned())
}

fn split_host_target(raw_host: &str) -> Result<(Option<String>, String), String> {
    let trimmed = raw_host.trim();
    if trimmed.is_empty() {
        return Err("Host cannot be empty".to_owned());
    }
    if let Some((inline_user, bare_host)) = trimmed.rsplit_once('@') {
        if inline_user.is_empty() {
            return Err("Host cannot start with '@' (missing username before '@')".to_owned());
        }
        if bare_host.is_empty() {
            return Err("Host cannot end with '@' (missing hostname after '@')".to_owned());
        }
        let user = validate_token(inline_user, "SSH user", true)?;
        let host = validate_token(bare_host, "Host", false)?;
        Ok((Some(user), host))
    } else {
        let host = validate_token(trimmed, "Host", false)?;
        Ok((None, host))
    }
}

fn escape_posix_single(value: &str) -> String {
    value.replace('\'', "'\"'\"'")
}

fn escape_powershell_single(value: &str) -> String {
    value.replace('\'', "''")
}

fn build_remote_folder_command(folder: &str, shell: RemoteShell) -> Result<String, String> {
    if folder.contains('\0') || folder.contains('\r') || folder.contains('\n') {
        return Err("Folder path contains invalid control characters".to_owned());
    }

    match shell {
        RemoteShell::Posix => {
            let escaped_display = escape_posix_single(folder);
            let cd_target = if folder == "~" {
                "~".to_owned()
            } else if let Some(rest) = folder.strip_prefix("~/") {
                format!("~/'{}'", escape_posix_single(rest))
            } else {
                format!("-- '{}'", escape_posix_single(folder))
            };
            Ok(format!(
                "cd {cd_target} || printf '\\r\\n[outpost] Could not open folder %s, starting in home directory\\r\\n' '{escaped_display}'; exec \"${{SHELL:-/bin/sh}}\" -l"
            ))
        }
        RemoteShell::Powershell => {
            let escaped = escape_powershell_single(folder);
            Ok(format!(
                "powershell -NoExit -Command \"if (Test-Path -LiteralPath '{escaped}') {{ Set-Location -LiteralPath '{escaped}' }} else {{ Write-Host '[outpost] Folder not found: {escaped}' }}\""
            ))
        }
        RemoteShell::Cmd => {
            if folder.contains('"') {
                return Err("Windows cmd folder path cannot contain double quotes".to_owned());
            }
            Ok(format!(
                "cmd /k \"cd /d \\\"{folder}\\\" || echo [outpost] Folder not found\""
            ))
        }
    }
}

/// Builds OpenSSH CLI arguments for `options`.
pub fn build_ssh_args(options: &SshConnectOptions) -> Result<Vec<String>, String> {
    let (inline_user, bare_host) = split_host_target(&options.host)?;
    let explicit_user = match options.user.as_deref().map(str::trim) {
        Some("") | None => None,
        Some(raw) => Some(validate_token(raw, "SSH user", true)?),
    };

    let effective_user = explicit_user.or(inline_user);
    let destination = match effective_user {
        Some(u) => format!("{u}@{bare_host}"),
        None => bare_host,
    };

    let folder = options
        .folder
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut args = Vec::new();
    if folder.is_some() {
        args.push("-t".to_owned());
    }

    if let Some(port) = options.port {
        if port == 0 {
            return Err("SSH port must be between 1 and 65535".to_owned());
        }
        args.push("-p".to_owned());
        args.push(port.to_string());
    }

    if let Some(identity) = options
        .identity_file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if identity.contains('\0') {
            return Err("Identity file path contains NUL byte".to_owned());
        }
        args.push("-i".to_owned());
        args.push(identity.to_owned());
    }

    if let Some(extra) = options.extra_args.as_ref() {
        for item in extra {
            let trimmed = item.trim();
            if !trimmed.is_empty() {
                if trimmed.contains('\0') {
                    return Err("Extra SSH argument contains NUL byte".to_owned());
                }
                args.push(trimmed.to_owned());
            }
        }
    }

    args.push("--".to_owned());
    args.push(destination);

    if let Some(dir) = folder {
        let shell = options.remote_shell.unwrap_or_default();
        args.push(build_remote_folder_command(dir, shell)?);
    }

    Ok(args)
}

/// Formats a human-readable command line preview for display and clipboard copy.
pub fn format_command_preview(binary: &str, args: &[String]) -> String {
    let mut parts = Vec::with_capacity(args.len() + 1);
    parts.push(quote_preview_arg(binary));
    for arg in args {
        parts.push(quote_preview_arg(arg));
    }
    parts.join(" ")
}

fn quote_preview_arg(arg: &str) -> String {
    if !arg.is_empty()
        && !arg
            .chars()
            .any(|c| c.is_whitespace() || matches!(c, '"' | '\'' | '$' | '\\'))
    {
        return arg.to_owned();
    }
    format!("'{}'", escape_posix_single(arg))
}

/// Resolves the OpenSSH client binary on the local host (`ssh.exe` on Windows, `ssh` elsewhere).
pub fn find_ssh_binary() -> Option<String> {
    let names: &[&str] = if cfg!(target_os = "windows") {
        &["ssh.exe", "ssh"]
    } else {
        &["ssh"]
    };

    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in names {
                let candidate = dir.join(name);
                if is_executable_file(&candidate) {
                    return Some(candidate.to_string_lossy().into_owned());
                }
            }
        }
    }

    let fallbacks: &[&str] = if cfg!(target_os = "windows") {
        &[r"C:\Windows\System32\OpenSSH\ssh.exe"]
    } else {
        &["/usr/bin/ssh", "/bin/ssh", "/usr/local/bin/ssh"]
    };

    for fallback in fallbacks {
        let path = PathBuf::from(fallback);
        if is_executable_file(&path) {
            return Some(path.to_string_lossy().into_owned());
        }
    }

    None
}

fn is_executable_file(path: &Path) -> bool {
    std::fs::metadata(path).is_ok_and(|meta| meta.is_file())
}

#[cfg(test)]
mod tests {
    use super::{RemoteShell, SshConnectOptions, build_ssh_args, format_command_preview};

    #[test]
    fn omits_user_when_undefined_or_blank() {
        let args = build_ssh_args(&SshConnectOptions {
            host: "dev-linux-01.internal".to_owned(),
            user: Some("   ".to_owned()),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(args, vec!["--", "dev-linux-01.internal"]);
    }

    #[test]
    fn supports_inline_username_at_host_and_windows_ad_formats() {
        let simple = build_ssh_args(&SshConnectOptions {
            host: "alice@dev-box.internal".to_owned(),
            user: None,
            ..Default::default()
        })
        .unwrap();
        assert_eq!(simple, vec!["--", "alice@dev-box.internal"]);

        let domain = build_ssh_args(&SshConnectOptions {
            host: "CORP\\alice@dev-box.internal".to_owned(),
            user: None,
            ..Default::default()
        })
        .unwrap();
        assert_eq!(domain, vec!["--", "CORP\\alice@dev-box.internal"]);

        let upn = build_ssh_args(&SshConnectOptions {
            host: "alice@corp.local@dev-box.internal".to_owned(),
            user: None,
            ..Default::default()
        })
        .unwrap();
        assert_eq!(upn, vec!["--", "alice@corp.local@dev-box.internal"]);

        let overridden = build_ssh_args(&SshConnectOptions {
            host: "bob@dev-box.internal".to_owned(),
            user: Some("alice".to_owned()),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(overridden, vec!["--", "alice@dev-box.internal"]);
    }

    #[test]
    fn includes_user_port_and_identity_when_provided() {
        let args = build_ssh_args(&SshConnectOptions {
            host: "10.20.4.18".to_owned(),
            user: Some("deploy".to_owned()),
            port: Some(2222),
            identity_file: Some("C:\\Users\\m\\.ssh\\id_ed25519".to_owned()),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(
            args,
            vec![
                "-p",
                "2222",
                "-i",
                "C:\\Users\\m\\.ssh\\id_ed25519",
                "--",
                "deploy@10.20.4.18"
            ]
        );
    }

    #[test]
    fn builds_posix_folder_cd_with_quotes_and_tilde() {
        let home_sub = build_ssh_args(&SshConnectOptions {
            host: "dev-box".to_owned(),
            folder: Some("~/my project/it's here".to_owned()),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(home_sub[0], "-t");
        assert_eq!(home_sub[1], "--");
        assert_eq!(home_sub[2], "dev-box");
        assert!(home_sub[3].contains("cd ~/'my project/it'\"'\"'s here'"));

        let abs = build_ssh_args(&SshConnectOptions {
            host: "dev-box".to_owned(),
            folder: Some("/srv/api".to_owned()),
            ..Default::default()
        })
        .unwrap();
        assert!(abs[3].contains("cd -- '/srv/api'"));
    }

    #[test]
    fn builds_powershell_and_cmd_folder_commands() {
        let ps = build_ssh_args(&SshConnectOptions {
            host: "win-box".to_owned(),
            folder: Some("C:\\work\\don't-break".to_owned()),
            remote_shell: Some(RemoteShell::Powershell),
            ..Default::default()
        })
        .unwrap();
        assert!(ps[3].contains("powershell -NoExit"));
        assert!(ps[3].contains("don''t-break"));

        let cmd = build_ssh_args(&SshConnectOptions {
            host: "win-box".to_owned(),
            folder: Some("C:\\work\\repo".to_owned()),
            remote_shell: Some(RemoteShell::Cmd),
            ..Default::default()
        })
        .unwrap();
        assert!(cmd[3].contains("cmd /k"));
        assert!(cmd[3].contains("C:\\work\\repo"));
    }

    #[test]
    fn rejects_option_injection_and_malformed_targets() {
        for bad_host in [
            "",
            "-oProxyCommand=calc",
            "@dev-box",
            "alice@",
            "-oProxyCommand=calc@dev-box",
            "alice@-oProxyCommand=calc",
            "alice bad@dev-box",
            "good host",
        ] {
            assert!(
                build_ssh_args(&SshConnectOptions {
                    host: bad_host.to_owned(),
                    ..Default::default()
                })
                .is_err(),
                "expected error for host {bad_host:?}"
            );
        }

        assert!(
            build_ssh_args(&SshConnectOptions {
                host: "good-host".to_owned(),
                user: Some("bad user".to_owned()),
                ..Default::default()
            })
            .is_err()
        );
        assert!(
            build_ssh_args(&SshConnectOptions {
                host: "good-host".to_owned(),
                user: Some("-oProxyCommand=calc".to_owned()),
                ..Default::default()
            })
            .is_err()
        );
    }

    #[test]
    fn formats_preview_cleanly() {
        let preview = format_command_preview("ssh.exe", &["--".into(), "dev-box".into()]);
        assert_eq!(preview, "ssh.exe -- dev-box");
    }
}
