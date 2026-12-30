use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

use crate::yggdrasil::{create_offline_profile, AuthProfile};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedServer {
    pub id: String,
    pub name: String,
    pub address: String,
    #[serde(default)]
    pub loader: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherState {
    pub panel_url: String,
    pub loader: String,
    pub memory_mb: u32,
    pub server_address: String,
    pub theme: String,
    #[serde(default)]
    pub java_path: Option<String>,
    #[serde(default)]
    pub auto_connect: bool,
    #[serde(default)]
    pub saved_servers: Vec<SavedServer>,
    pub profile: AuthProfile,
}

impl Default for LauncherState {
    fn default() -> Self {
        Self {
            panel_url: "http://127.0.0.1:3800".to_string(),
            loader: "hybrid".to_string(),
            memory_mb: 4096,
            // Empty means "use manifest.defaultServerAddress" so remote servers work out of the box.
            server_address: String::new(),
            theme: "CLASSIC_OAK".to_string(),
            java_path: None,
            auto_connect: true,
            saved_servers: Vec::new(),
            profile: create_offline_profile("VoxelPlayer"),
        }
    }
}

/// Resolves the effective multiplayer server address when `auto_connect` is enabled.
/// Uses the user's explicit override when non-empty; otherwise falls back to `manifest_default`.
pub fn resolve_effective_server_address<'a>(
    state: &'a LauncherState,
    manifest_default: &'a str,
) -> Option<&'a str> {
    if !state.auto_connect {
        return None;
    }
    let override_addr = state.server_address.trim();
    if !override_addr.is_empty() {
        return Some(override_addr);
    }
    let def = manifest_default.trim();
    if !def.is_empty() {
        Some(def)
    } else {
        None
    }
}

fn deserialize_optional_nullable<'de, D>(
    deserializer: D,
) -> Result<Option<Option<String>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Option::<String>::deserialize(deserializer).map(Some)
}

/// Partial update payload where omitted `javaPath` deserializes to `None` (no change)
/// and explicit `"javaPath": null` deserializes to `Some(None)` (clear saved override).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherStatePatch {
    pub panel_url: Option<String>,
    pub loader: Option<String>,
    pub memory_mb: Option<u32>,
    pub server_address: Option<String>,
    pub theme: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_nullable")]
    pub java_path: Option<Option<String>>,
    pub auto_connect: Option<bool>,
    pub saved_servers: Option<Vec<SavedServer>>,
}

pub fn apply_state_patch(state: &mut LauncherState, patch: LauncherStatePatch) {
    if let Some(u) = patch.panel_url {
        let trimmed = u.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            state.panel_url = trimmed.to_string();
            // Clear stale Yggdrasil session whenever panel origin changes so old tokens can never leak.
            if state.profile.mode == "yggdrasil" {
                let bound_url = state.profile.yggdrasil_url.as_deref().unwrap_or("");
                if !crate::yggdrasil::origins_match(bound_url, &state.panel_url) {
                    let fallback_name = state
                        .profile
                        .display_name
                        .clone()
                        .unwrap_or_else(|| state.profile.username.clone());
                    state.profile = create_offline_profile(&fallback_name);
                }
            }
        }
    }
    if let Some(l) = patch.loader {
        if l == "hybrid" || l == "fabric" || l == "neoforge" {
            state.loader = l;
        }
    }
    if let Some(m) = patch.memory_mb {
        state.memory_mb = m.clamp(1024, 16384);
    }
    if let Some(a) = patch.server_address {
        state.server_address = a.trim().to_string();
    }
    if let Some(t) = patch.theme {
        state.theme = t;
    }
    if let Some(jp) = patch.java_path {
        state.java_path = jp.and_then(|s| {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        });
    }
    if let Some(ac) = patch.auto_connect {
        state.auto_connect = ac;
    }
    if let Some(servers) = patch.saved_servers {
        let mut seen = std::collections::HashSet::new();
        let mut deduped = Vec::new();
        for s in servers {
            let addr = s.address.trim().to_string();
            if addr.is_empty() {
                continue;
            }
            let key = addr.to_ascii_lowercase();
            if !seen.insert(key.clone()) {
                continue;
            }
            let id_trimmed = s.id.trim();
            let id = if id_trimmed.is_empty() {
                key
            } else {
                id_trimmed.to_string()
            };
            let name_trimmed = s.name.trim();
            let name = if name_trimmed.is_empty() {
                addr.clone()
            } else {
                name_trimmed.to_string()
            };
            let loader = s.loader.and_then(|l| {
                let t = l.trim();
                if t.is_empty() {
                    None
                } else {
                    Some(t.to_string())
                }
            });
            deduped.push(SavedServer {
                id,
                name,
                address: addr,
                loader,
            });
        }
        state.saved_servers = deduped;
    }
}

/// Backup-swap overwrite strategy so Windows can safely replace existing corrupted files
/// without losing the previous file if the rename fails.
pub fn replace_file_via_backup(tmp: &Path, dest: &Path) -> Result<(), String> {
    if !dest.exists() {
        return fs::rename(tmp, dest)
            .map_err(|e| format!("落盘文件 {} 失败: {e}", dest.display()));
    }
    let fname = dest
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let backup = dest.with_file_name(format!(".{fname}.bak.tmp"));
    if backup.exists() {
        let _ = fs::remove_file(&backup);
    }
    fs::rename(dest, &backup)
        .map_err(|e| format!("备份旧文件 {} 失败: {e}", dest.display()))?;
    match fs::rename(tmp, dest) {
        Ok(()) => {
            let _ = fs::remove_file(&backup);
            Ok(())
        }
        Err(e) => {
            let _ = fs::rename(&backup, dest);
            Err(format!("替换文件 {} 失败: {e}", dest.display()))
        }
    }
}

/// Replaces `dest` with `tmp`, overwriting any existing file safely across Unix and Windows.
pub fn replace_file_safely(tmp: &Path, dest: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        fs::rename(tmp, dest).map_err(|e| format!("落盘文件 {} 失败: {e}", dest.display()))
    }
    #[cfg(windows)]
    {
        replace_file_via_backup(tmp, dest)
    }
}

pub fn normalize_loader(loader: &str) -> &'static str {
    match loader.trim().to_ascii_lowercase().as_str() {
        "fabric" => "fabric",
        "neoforge" => "neoforge",
        _ => "hybrid",
    }
}

pub fn voxelhaven_home_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".voxelhaven")
}

pub fn state_file_path() -> PathBuf {
    voxelhaven_home_dir().join("launcher-state.json")
}

pub fn default_instance_dir(loader: &str) -> PathBuf {
    let safe_loader = normalize_loader(loader);
    voxelhaven_home_dir().join("instances").join(safe_loader)
}

pub fn default_runtime_dir() -> PathBuf {
    voxelhaven_home_dir().join("runtime")
}

pub fn load_state_from(path: &Path) -> LauncherState {
    if let Ok(content) = fs::read_to_string(path) {
        if let Ok(state) = serde_json::from_str::<LauncherState>(&content) {
            return state;
        }
    }
    LauncherState::default()
}

pub fn save_state_to(path: &Path, state: &LauncherState) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    let json = serde_json::to_string_pretty(state).map_err(|e| format!("序列化配置失败: {e}"))?;
    let fname = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("launcher-state.json");
    let tmp = path.with_file_name(format!(".{fname}.tmp"));
    fs::write(&tmp, json).map_err(|e| format!("写入临时配置失败: {e}"))?;
    replace_file_safely(&tmp, path)
}

pub fn load_state() -> LauncherState {
    let path = state_file_path();
    if path.is_file() {
        return load_state_from(&path);
    }
    let state = LauncherState::default();
    let _ = save_state_to(&path, &state);
    state
}

pub fn save_state(state: &LauncherState) -> Result<(), String> {
    save_state_to(&state_file_path(), state)
}

impl LauncherState {
    pub fn redacted(&self) -> Self {
        let mut copy = self.clone();
        if copy.profile.mode == "yggdrasil" && !copy.profile.access_token.is_empty() {
            copy.profile.access_token = "***SET***".to_string();
        }
        copy
    }
}
