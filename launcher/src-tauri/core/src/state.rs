use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

use crate::yggdrasil::{create_offline_profile, AuthProfile};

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
    pub profile: AuthProfile,
}

impl Default for LauncherState {
    fn default() -> Self {
        Self {
            panel_url: "http://127.0.0.1:3800".to_string(),
            loader: "hybrid".to_string(),
            memory_mb: 4096,
            server_address: "127.0.0.1:25565".to_string(),
            theme: "CLASSIC_OAK".to_string(),
            java_path: None,
            auto_connect: false,
            profile: create_offline_profile("VoxelPlayer"),
        }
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

pub fn load_state() -> LauncherState {
    let path = state_file_path();
    if let Ok(content) = fs::read_to_string(&path) {
        if let Ok(state) = serde_json::from_str::<LauncherState>(&content) {
            return state;
        }
    }
    let state = LauncherState::default();
    let _ = save_state(&state);
    state
}

pub fn save_state(state: &LauncherState) -> Result<(), String> {
    let path = state_file_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    let json = serde_json::to_string_pretty(state).map_err(|e| format!("序列化配置失败: {e}"))?;
    fs::write(&path, json).map_err(|e| format!("写入配置失败: {e}"))?;
    Ok(())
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
