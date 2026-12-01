use std::path::{Path, PathBuf};

use nsh_core::prelude::*;

use crate::ssh_args::RemoteShell;

/// Saved remote folder attached to a pre-defined machine.
#[derive(Debug, Clone, Default, PartialEq, JsObject, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedFolderConfig {
    /// Stable identifier for this saved folder.
    pub id: String,
    /// Display label shown in the sidebar and machine overview.
    pub label: String,
    /// Remote directory path passed when opening SSH into this folder.
    pub path: String,
    /// Whether this folder is pinned near the top of the machine's list.
    pub pinned: Option<bool>,
}

/// Pre-defined SSH machine entry serialized in `machines.json`.
#[derive(Debug, Clone, Default, PartialEq, JsObject, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MachineConfig {
    /// Stable identifier for this pre-defined machine.
    pub id: String,
    /// Friendly machine display name.
    pub name: String,
    /// Hostname, IP address, or `~/.ssh/config` host alias.
    pub host: String,
    /// Optional SSH username; omitted when using SSH config or current Windows username.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user: Option<String>,
    /// Optional SSH TCP port.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    /// Optional private key file path.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identity_file: Option<String>,
    /// Remote shell flavor when opening saved folders.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remote_shell: Option<RemoteShell>,
    /// Optional notes or team description for this machine.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Optional extra OpenSSH CLI flags.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extra_args: Option<Vec<String>>,
    /// Saved remote directories belonging to this machine.
    #[serde(default)]
    pub saved_folders: Vec<SavedFolderConfig>,
}

/// Result returned when loading `machines.json`.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct MachinesConfigFile {
    /// Path that supplied the loaded configuration, or `null` when none existed.
    pub source_path: Option<String>,
    /// When `true`, machine additions/removals are locked in the UI.
    pub locked: bool,
    /// Pre-defined machines loaded from disk.
    pub machines: Vec<MachineConfig>,
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawMachinesDocument {
    #[serde(default)]
    locked: bool,
    #[serde(default)]
    machines: Vec<MachineConfig>,
}

/// Returns Outpost's per-user configuration directory.
pub fn outpost_config_dir() -> PathBuf {
    #[cfg(windows)]
    {
        if let Some(app_data) = std::env::var_os("APPDATA") {
            return PathBuf::from(app_data).join("dev.mitchellpeterson.outpost");
        }
        if let Some(profile) = std::env::var_os("USERPROFILE") {
            return PathBuf::from(profile)
                .join("AppData")
                .join("Roaming")
                .join("dev.mitchellpeterson.outpost");
        }
    }

    #[cfg(not(windows))]
    {
        if let Some(xdg) = std::env::var_os("XDG_CONFIG_HOME")
            && !xdg.is_empty()
        {
            return PathBuf::from(xdg).join("outpost");
        }
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join(".config").join("outpost");
        }
    }

    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

fn user_machines_path() -> PathBuf {
    outpost_config_dir().join("machines.json")
}

fn sidecar_machines_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    Some(dir.join("machines.json"))
}

fn read_machines_file(path: &Path) -> Option<MachinesConfigFile> {
    let raw = std::fs::read_to_string(path).ok()?;
    let doc: RawMachinesDocument = serde_json::from_str(&raw).ok()?;
    Some(MachinesConfigFile {
        source_path: Some(path.to_string_lossy().into_owned()),
        locked: doc.locked,
        machines: doc.machines,
    })
}

/// Loads `machines.json` from a sidecar next to the executable or the user's config directory.
pub fn load_machines_config() -> MachinesConfigFile {
    if let Some(sidecar) = sidecar_machines_path()
        && sidecar.is_file()
        && let Some(loaded) = read_machines_file(&sidecar)
    {
        return loaded;
    }

    let user_path = user_machines_path();
    if user_path.is_file()
        && let Some(loaded) = read_machines_file(&user_path)
    {
        return loaded;
    }

    MachinesConfigFile::default()
}

/// Saves `machines.json` into the user config directory unless an admin-locked sidecar forbids it.
pub fn save_machines_config_to(
    path: &Path,
    sidecar: Option<&Path>,
    machines: Vec<MachineConfig>,
    locked: bool,
) -> Result<String, String> {
    if let Some(sidecar_path) = sidecar
        && sidecar_path.is_file()
        && let Some(existing) = read_machines_file(sidecar_path)
        && existing.locked
    {
        return Err(format!(
            "Machine definitions are locked by {}",
            sidecar_path.display()
        ));
    }

    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|err| format!("Could not create config directory: {err}"))?;
    }

    let doc = RawMachinesDocument { locked, machines };
    let json = serde_json::to_string_pretty(&doc)
        .map_err(|err| format!("Could not serialize machines.json: {err}"))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(|err| format!("Could not write machines.json: {err}"))?;
    std::fs::rename(&tmp, path).map_err(|err| format!("Could not finalize machines.json: {err}"))?;
    Ok(path.to_string_lossy().into_owned())
}

/// Saves `machines.json` to the default user configuration path.
pub fn save_machines_config(
    machines: Vec<MachineConfig>,
    locked: bool,
) -> Result<String, String> {
    let path = user_machines_path();
    let sidecar = sidecar_machines_path();
    save_machines_config_to(&path, sidecar.as_deref(), machines, locked)
}

#[cfg(test)]
mod tests {
    use super::{
        MachineConfig, SavedFolderConfig, read_machines_file, save_machines_config_to,
    };

    #[test]
    fn round_trips_machines_without_user_and_respects_locked_sidecar() {
        let root = std::env::temp_dir().join(format!(
            "outpost-machines-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();

        let user_path = root.join("user").join("machines.json");
        let machines = vec![MachineConfig {
            id: "m1".to_owned(),
            name: "dev-linux-01".to_owned(),
            host: "dev-linux-01.internal".to_owned(),
            user: None,
            port: None,
            identity_file: None,
            remote_shell: None,
            description: Some("No explicit user".to_owned()),
            extra_args: None,
            saved_folders: vec![SavedFolderConfig {
                id: "f1".to_owned(),
                label: "API".to_owned(),
                path: "/srv/api".to_owned(),
                pinned: Some(true),
            }],
        }];

        let saved_path = save_machines_config_to(&user_path, None, machines, false).unwrap();
        let loaded = read_machines_file(std::path::Path::new(&saved_path)).unwrap();
        assert!(!loaded.locked);
        assert_eq!(loaded.machines.len(), 1);
        assert_eq!(loaded.machines[0].user, None);
        assert_eq!(loaded.machines[0].saved_folders[0].path, "/srv/api");

        let locked_sidecar = root.join("sidecar.json");
        std::fs::write(&locked_sidecar, r#"{"locked":true,"machines":[]}"#).unwrap();
        let err = save_machines_config_to(&user_path, Some(&locked_sidecar), vec![], false);
        assert!(err.is_err());

        let _ = std::fs::remove_dir_all(&root);
    }
}
