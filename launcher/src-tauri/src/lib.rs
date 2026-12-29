use serde::Serialize;
use voxelhaven_launcher_core::jvm_builder::{build_launch_command, spawn_game, LaunchSpec};
use voxelhaven_launcher_core::manifest_sync::{
    fetch_manifest as core_fetch_manifest, sync_instance, DistributionManifest, SyncReport,
};
use voxelhaven_launcher_core::state::{
    default_instance_dir, load_state, save_state, LauncherState,
};
use voxelhaven_launcher_core::yggdrasil::{create_offline_profile, login_yggdrasil, AuthProfile};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncPrepareResult {
    pub report: SyncReport,
    pub launch_command: String,
    pub manifest: DistributionManifest,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchResult {
    pub pid: u32,
    pub launch_command: String,
}

#[tauri::command]
fn get_launcher_state() -> LauncherState {
    load_state().redacted()
}

#[tauri::command]
fn save_launcher_state(
    panel_url: Option<String>,
    loader: Option<String>,
    memory_mb: Option<u32>,
    server_address: Option<String>,
    theme: Option<String>,
) -> Result<LauncherState, String> {
    let mut state = load_state();
    if let Some(u) = panel_url {
        let trimmed = u.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            state.panel_url = trimmed.to_string();
        }
    }
    if let Some(l) = loader {
        if l == "hybrid" || l == "fabric" || l == "neoforge" {
            state.loader = l;
        }
    }
    if let Some(m) = memory_mb {
        state.memory_mb = m.clamp(1024, 16384);
    }
    if let Some(a) = server_address {
        state.server_address = a.trim().to_string();
    }
    if let Some(t) = theme {
        state.theme = t;
    }
    save_state(&state)?;
    Ok(state.redacted())
}

#[tauri::command]
fn fetch_manifest(loader: String) -> Result<DistributionManifest, String> {
    let state = load_state();
    core_fetch_manifest(&state.panel_url, &loader)
}

#[tauri::command]
fn login_account(
    mode: String,
    username: String,
    password: String,
) -> Result<AuthProfile, String> {
    let mut state = load_state();
    let profile = if mode == "yggdrasil" {
        login_yggdrasil(&state.panel_url, &username, &password)?
    } else {
        create_offline_profile(&username)
    };
    state.profile = profile;
    save_state(&state)?;
    Ok(state.redacted().profile)
}

#[tauri::command]
fn sync_and_prepare(
    loader: String,
    selected_optional_ids: Option<Vec<String>>,
) -> Result<SyncPrepareResult, String> {
    let state = load_state();
    let instance_dir = default_instance_dir(&loader);
    let (manifest, report) = sync_instance(
        &state.panel_url,
        &loader,
        &instance_dir,
        selected_optional_ids.as_deref(),
    )?;
    let server_addr = if state.server_address.trim().is_empty() {
        manifest.default_server_address.as_str()
    } else {
        state.server_address.as_str()
    };
    let built = build_launch_command(LaunchSpec {
        loader: &loader,
        minecraft_version: &manifest.minecraft_version,
        instance_dir: &instance_dir,
        java_executable: None,
        authlib_injector_jar: None,
        memory_mb: state.memory_mb,
        server_address: Some(server_addr),
        profile: &state.profile,
    });
    Ok(SyncPrepareResult {
        report,
        launch_command: built.display_command,
        manifest,
    })
}

#[tauri::command]
fn launch_game(loader: String) -> Result<LaunchResult, String> {
    let state = load_state();
    let instance_dir = default_instance_dir(&loader);
    let manifest = core_fetch_manifest(&state.panel_url, &loader)?;
    let server_addr = if state.server_address.trim().is_empty() {
        manifest.default_server_address.as_str()
    } else {
        state.server_address.as_str()
    };
    let spec = LaunchSpec {
        loader: &loader,
        minecraft_version: &manifest.minecraft_version,
        instance_dir: &instance_dir,
        java_executable: None,
        authlib_injector_jar: None,
        memory_mb: state.memory_mb,
        server_address: Some(server_addr),
        profile: &state.profile,
    };
    let built = build_launch_command(spec.clone());
    let pid = spawn_game(spec)?;
    Ok(LaunchResult {
        pid,
        launch_command: built.display_command,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_launcher_state,
            save_launcher_state,
            fetch_manifest,
            login_account,
            sync_and_prepare,
            launch_game,
        ])
        .run(tauri::generate_context!())
        .expect("error while running VoxelHaven Tauri Launcher");
}
