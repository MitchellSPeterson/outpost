//! Outpost's native SSH PTY bridge, `~/.ssh/config` reader, and `machines.json` store.

mod machines_file;
mod pty;
mod ssh_args;
mod ssh_config;
mod utf8;

use nsh_core::prelude::*;

pub use crate::{
    machines_file::{MachineConfig, MachinesConfigFile, SavedFolderConfig},
    pty::{PtySessionHandle, SshExitEvent},
    ssh_args::{RemoteShell, SshConnectOptions},
    ssh_config::DiscoveredHost,
};

#[native_module("outpost-native")]
fn native(registry: &mut Registry) {
    registry.module::<Ssh>().class::<SshSession>();
}

/// Live PTY-backed SSH session exposed to TSX.
#[class]
pub struct SshSession {
    handle: PtySessionHandle,
    command_preview: String,
}

impl Drop for SshSession {
    fn drop(&mut self) {
        self.handle.close();
    }
}

#[class]
impl SshSession {
    /// Sends UTF-8 keyboard or paste input to the SSH terminal session.
    pub fn write(&mut self, data: String) -> Result<(), String> {
        self.handle.write(&data)
    }

    /// Resizes the PTY window dimensions in character cells.
    pub fn resize(&mut self, cols: u16, rows: u16) -> Result<(), String> {
        self.handle.resize(cols, rows)
    }

    /// Closes the SSH session and terminates the underlying OpenSSH process.
    pub fn close(&mut self) {
        self.handle.close();
    }

    /// Whether the SSH child process is still running.
    #[getter]
    pub fn alive(&self) -> bool {
        self.handle.is_alive()
    }

    /// Formatted SSH command line that launched this session.
    #[getter]
    pub fn command_preview(&self) -> String {
        self.command_preview.clone()
    }
}

/// Native SSH, OpenSSH config discovery, and `machines.json` operations.
#[module]
pub struct Ssh;

#[module]
impl Ssh {
    /// Builds the OpenSSH command preview string for the given connection options.
    pub fn build_command_preview(options: SshConnectOptions) -> Result<String, String> {
        let args = ssh_args::build_ssh_args(&options)?;
        let binary = ssh_args::find_ssh_binary().unwrap_or_else(|| {
            if cfg!(target_os = "windows") {
                "ssh.exe".to_owned()
            } else {
                "ssh".to_owned()
            }
        });
        Ok(ssh_args::format_command_preview(&binary, &args))
    }

    /// Returns the detected OpenSSH client executable path, or `null` when unavailable.
    pub fn detect_ssh_binary() -> Option<String> {
        ssh_args::find_ssh_binary()
    }

    /// Parses concrete host entries from the user's `~/.ssh/config`.
    pub fn parse_ssh_config() -> Vec<DiscoveredHost> {
        ssh_config::read_default_ssh_config()
    }

    /// Loads pre-defined machines from a sidecar `machines.json` or the user config directory.
    pub fn load_machines_config() -> MachinesConfigFile {
        machines_file::load_machines_config()
    }

    /// Saves pre-defined machines into the user's `machines.json` unless locked by a sidecar.
    pub fn save_machines_config(
        machines: Vec<MachineConfig>,
        locked: bool,
    ) -> Result<String, String> {
        machines_file::save_machines_config(machines, locked)
    }

    /// Returns the per-user configuration directory where `machines.json` is stored.
    pub fn config_dir_path() -> String {
        machines_file::outpost_config_dir()
            .to_string_lossy()
            .into_owned()
    }

    /// Starts an interactive OpenSSH session inside a native PTY and streams output via callbacks.
    pub fn connect(
        options: SshConnectOptions,
        #[args(data)] on_data: Callback<String>,
        #[args(event)] on_exit: Callback<SshExitEvent>,
        _cx: &mut ModuleCx,
    ) -> Result<SshSession, String> {
        let args = ssh_args::build_ssh_args(&options)?;
        let binary = ssh_args::find_ssh_binary().ok_or_else(|| {
            "Could not find OpenSSH client (`ssh.exe` / `ssh`) on PATH or in System32\\OpenSSH."
                .to_owned()
        })?;
        let command_preview = ssh_args::format_command_preview(&binary, &args);
        let cols = options.cols.unwrap_or(120);
        let rows = options.rows.unwrap_or(32);

        let (handle, mut rx) = pty::spawn_pty_command(&binary, &args, cols, rows)?;
        let task_handle = handle.clone();

        spawn(async move {
            while let Some(event) = rx.recv().await {
                if task_handle.is_closed() {
                    break;
                }
                match event {
                    pty::PtyEvent::Data(chunk) => {
                        on_data.post(chunk);
                    }
                    pty::PtyEvent::Exit(exit) => {
                        on_exit.post(exit);
                        break;
                    }
                }
            }
        });

        Ok(SshSession {
            handle,
            command_preview,
        })
    }
}
