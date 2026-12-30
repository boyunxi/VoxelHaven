use serde::Serialize;
use std::collections::VecDeque;
use std::io::{BufRead, BufReader};
use std::process::Child;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use voxelhaven_launcher_core::java_detect::{
    detect_java_runtimes as core_detect_java, resolve_java_executable, JavaDetectionReport,
};
use voxelhaven_launcher_core::java_install::{
    install_portable_java21 as core_install_java21, JavaInstallResult,
};
use voxelhaven_launcher_core::jvm_builder::{build_launch_command, spawn_game_piped, LaunchSpec};
use voxelhaven_launcher_core::manifest_sync::{
    fetch_manifest as core_fetch_manifest, sync_instance, DistributionManifest, SyncReport,
};
use voxelhaven_launcher_core::runtime::{
    prepare_runtime, BootstrapProgress, PreparedRuntime, RuntimePrepareOptions,
};
use voxelhaven_launcher_core::server_ping::{
    ping_minecraft_server as core_ping_server, ServerPingResult,
};
use voxelhaven_launcher_core::state::{
    apply_state_patch, default_instance_dir, default_runtime_dir, load_state,
    resolve_effective_server_address, save_state, LauncherState, LauncherStatePatch,
};
use voxelhaven_launcher_core::yggdrasil::{
    base64_decode, buy_cosmetic as core_buy_cosmetic, create_offline_profile,
    ensure_profile_matches_panel, equip_cosmetic as core_equip_cosmetic,
    fetch_player_profile as core_fetch_player_profile,
    fetch_shop_catalog as core_fetch_shop_catalog, login_yggdrasil,
    register_account as core_register_account, reset_player_skin as core_reset_player_skin,
    set_player_skin_model as core_set_player_skin_model,
    update_player_profile as core_update_player_profile,
    upload_player_skin as core_upload_player_skin, AuthProfile, CosmeticsCatalog,
};

const MAX_LOG_LINES: usize = 800;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameLogEvent {
    pub id: u64,
    pub timestamp: String,
    pub stream: String, // "stdout" | "stderr" | "system"
    pub level: String,  // "INFO" | "WARN" | "ERROR" | "SYSTEM"
    pub line: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStateEvent {
    pub running: bool,
    pub pid: Option<u32>,
    pub loader: Option<String>,
    pub exit_code: Option<i32>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeSummary {
    pub version_id: String,
    pub main_class: String,
    pub classpath_count: usize,
    pub module_path_count: usize,
    pub assets_total: usize,
    pub assets_downloaded: usize,
    pub libraries_downloaded: usize,
    pub authlib_version: Option<String>,
    pub authlib_cached: bool,
    pub runtime_dir: String,
    pub java_executable: String,
}

impl From<&PreparedRuntime> for RuntimeSummary {
    fn from(rt: &PreparedRuntime) -> Self {
        Self {
            version_id: rt.version_id.clone(),
            main_class: rt.main_class.clone(),
            classpath_count: rt.classpath.len(),
            module_path_count: rt.module_path.len(),
            assets_total: rt.assets_total,
            assets_downloaded: rt.assets_downloaded,
            libraries_downloaded: rt.libraries_downloaded,
            authlib_version: rt.authlib_version.clone(),
            authlib_cached: rt.authlib_cached,
            runtime_dir: rt.runtime_dir.clone(),
            java_executable: rt.java_executable.clone(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareAndSyncResult {
    pub report: SyncReport,
    pub runtime: RuntimeSummary,
    pub launch_command: String,
    pub manifest: DistributionManifest,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchResult {
    pub pid: u32,
    pub launch_command: String,
    pub runtime: RuntimeSummary,
    pub report: SyncReport,
}

struct RunningGame {
    pid: u32,
    loader: String,
    child: Child,
}

#[derive(Clone)]
struct AppProcessState {
    running: Arc<Mutex<Option<RunningGame>>>,
    logs: Arc<Mutex<VecDeque<GameLogEvent>>>,
    last_state: Arc<Mutex<Option<GameStateEvent>>>,
    next_log_id: Arc<AtomicU64>,
}

impl Default for AppProcessState {
    fn default() -> Self {
        Self {
            running: Arc::new(Mutex::new(None)),
            logs: Arc::new(Mutex::new(VecDeque::new())),
            last_state: Arc::new(Mutex::new(None)),
            next_log_id: Arc::new(AtomicU64::new(1)),
        }
    }
}

fn now_hms() -> String {
    chrono::Local::now().format("%H:%M:%S").to_string()
}

fn classify_log_level(stream: &str, line: &str) -> String {
    if stream == "system" {
        return "SYSTEM".to_string();
    }
    if stream == "stderr"
        || line.contains("/ERROR]")
        || line.contains("FATAL")
        || line.contains("Exception")
        || line.contains("Caused by:")
    {
        return "ERROR".to_string();
    }
    if line.contains("/WARN]") || line.contains("[WARN]") {
        return "WARN".to_string();
    }
    "INFO".to_string()
}

fn push_and_emit_log(app: &AppHandle, proc_state: &AppProcessState, stream: &str, line: String) {
    let id = proc_state.next_log_id.fetch_add(1, Ordering::Relaxed);
    let evt = GameLogEvent {
        id,
        timestamp: now_hms(),
        stream: stream.to_string(),
        level: classify_log_level(stream, &line),
        line,
    };
    if let Ok(mut buf) = proc_state.logs.lock() {
        buf.push_back(evt.clone());
        while buf.len() > MAX_LOG_LINES {
            buf.pop_front();
        }
    }
    let _ = app.emit("launcher://game-log", &evt);
}

fn emit_game_state(app: &AppHandle, proc_state: &AppProcessState, evt: GameStateEvent) {
    if let Ok(mut last) = proc_state.last_state.lock() {
        *last = Some(evt.clone());
    }
    let _ = app.emit("launcher://game-state", &evt);
}

fn emit_progress(app: &AppHandle, progress: BootstrapProgress) {
    let _ = app.emit("launcher://progress", &progress);
}

fn run_prepare_pipeline(
    app: &AppHandle,
    proc_state: Option<&AppProcessState>,
    loader: &str,
    selected_optional_ids: Option<&[String]>,
) -> Result<(LauncherState, DistributionManifest, SyncReport, PreparedRuntime), String> {
    let state = load_state();
    let instance_dir = default_instance_dir(loader);
    let runtime_dir = default_runtime_dir();

    emit_progress(
        app,
        BootstrapProgress {
            stage: "java".to_string(),
            message: "正在探测 Java 21 运行时...".to_string(),
            current: 0,
            total: 1,
            percent: 1.0,
        },
    );
    let java = match resolve_java_executable(state.java_path.as_deref()) {
        Ok(found) => found,
        Err(err) => {
            let has_custom = state
                .java_path
                .as_deref()
                .map(str::trim)
                .is_some_and(|s| !s.is_empty());
            if has_custom {
                return Err(err);
            }
            if let Some(ps) = proc_state {
                push_and_emit_log(
                    app,
                    ps,
                    "system",
                    "未检测到 Java 21+，正在自动下载便携版 Eclipse Temurin 21 JRE...".to_string(),
                );
            }
            let app_java = app.clone();
            let java_cb = move |p: BootstrapProgress| {
                emit_progress(&app_java, p);
            };
            let installed = core_install_java21(&runtime_dir, Some(&java_cb))?;
            if let Some(ps) = proc_state {
                push_and_emit_log(
                    app,
                    ps,
                    "system",
                    format!(
                        "便携版 Java 就绪: {} ({}) {}",
                        installed.candidate.major_version,
                        installed.candidate.vendor,
                        installed.candidate.path
                    ),
                );
            }
            installed.candidate
        }
    };
    if let Some(ps) = proc_state {
        push_and_emit_log(
            app,
            ps,
            "system",
            format!("使用 Java {} ({}): {}", java.major_version, java.vendor, java.path),
        );
    }

    emit_progress(
        app,
        BootstrapProgress {
            stage: "mods".to_string(),
            message: format!("正在同步 {} 模组并校验 SHA-256...", loader.to_uppercase()),
            current: 0,
            total: 1,
            percent: 2.0,
        },
    );
    let (manifest, report) =
        sync_instance(&state.panel_url, loader, &instance_dir, selected_optional_ids)?;
    if let Some(ps) = proc_state {
        push_and_emit_log(
            app,
            ps,
            "system",
            format!(
                "模组同步完成: 下载 {} / 校验 {} / 清理 {}",
                report.downloaded.len(),
                report.verified.len(),
                report.removed.len()
            ),
        );
    }

    let need_authlib = state.profile.mode == "yggdrasil";
    let app_clone = app.clone();
    let cb = move |p: BootstrapProgress| {
        emit_progress(&app_clone, p);
    };
    let prepared = prepare_runtime(
        &RuntimePrepareOptions {
            loader,
            minecraft_version: &manifest.minecraft_version,
            loader_version_hint: Some(&manifest.loader_version),
            runtime_dir: &runtime_dir,
            java_executable: &java.path,
            skip_assets: false,
            ensure_authlib: need_authlib,
            require_authlib: need_authlib,
        },
        Some(&cb),
    )?;

    Ok((state, manifest, report, prepared))
}

#[tauri::command]
fn get_launcher_state() -> LauncherState {
    load_state().redacted()
}

#[tauri::command]
fn save_launcher_state(patch: LauncherStatePatch) -> Result<LauncherState, String> {
    let mut state = load_state();
    apply_state_patch(&mut state, patch);
    save_state(&state)?;
    Ok(state.redacted())
}

#[tauri::command]
async fn detect_java_runtimes() -> Result<JavaDetectionReport, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let state = load_state();
        core_detect_java(state.java_path.as_deref())
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))
}

#[tauri::command]
async fn install_java21(app: AppHandle) -> Result<JavaInstallResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let runtime_dir = default_runtime_dir();
        let app_clone = app.clone();
        let cb = move |p: BootstrapProgress| {
            emit_progress(&app_clone, p);
        };
        core_install_java21(&runtime_dir, Some(&cb))
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn ping_server(address: String) -> Result<ServerPingResult, String> {
    tauri::async_runtime::spawn_blocking(move || core_ping_server(&address, 3000))
        .await
        .map_err(|e| format!("后台任务失败: {e}"))
}

#[tauri::command]
async fn upload_player_skin(png_base64: String, model: String) -> Result<AuthProfile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = load_state();
        if state.profile.mode != "yggdrasil" {
            return Err("请先使用外置账号登录后再上传皮肤".to_string());
        }
        let raw_b64 = png_base64
            .trim()
            .strip_prefix("data:image/png;base64,")
            .unwrap_or(png_base64.trim());
        let png_bytes = base64_decode(raw_b64)?;
        let updated = core_upload_player_skin(&state.panel_url, &state.profile, &png_bytes, &model)?;
        state.profile = updated;
        save_state(&state)?;
        Ok(state.redacted().profile)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn set_player_skin_model(model: String) -> Result<AuthProfile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = load_state();
        if state.profile.mode != "yggdrasil" {
            return Err("请先使用外置账号登录后再切换皮肤模型".to_string());
        }
        let updated = core_set_player_skin_model(&state.panel_url, &state.profile, &model)?;
        state.profile = updated;
        save_state(&state)?;
        Ok(state.redacted().profile)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn reset_player_skin() -> Result<AuthProfile, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut state = load_state();
        if state.profile.mode != "yggdrasil" {
            return Err("请先使用外置账号登录后再重置皮肤".to_string());
        }
        let updated = core_reset_player_skin(&state.panel_url, &state.profile)?;
        state.profile = updated;
        save_state(&state)?;
        Ok(state.redacted().profile)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn fetch_manifest(loader: String) -> Result<DistributionManifest, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = load_state();
        core_fetch_manifest(&state.panel_url, &loader)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn login_account(
    mode: String,
    username: String,
    password: String,
) -> Result<AuthProfile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = load_state();
        let profile = if mode == "yggdrasil" {
            login_yggdrasil(&state.panel_url, &username, &password)?
        } else {
            create_offline_profile(&username)
        };
        state.profile = profile;
        save_state(&state)?;
        Ok(state.redacted().profile)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn register_account(
    username: Option<String>,
    display_name: Option<String>,
    password: String,
) -> Result<AuthProfile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = load_state();
        let profile = core_register_account(
            &state.panel_url,
            username.as_deref(),
            display_name.as_deref(),
            &password,
        )?;
        state.profile = profile;
        save_state(&state)?;
        Ok(state.redacted().profile)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn refresh_player_profile() -> Result<AuthProfile, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut state = load_state();
        if state.profile.mode != "yggdrasil" {
            return Ok(state.redacted().profile);
        }
        ensure_profile_matches_panel(&state.panel_url, &state.profile)?;
        let updated = core_fetch_player_profile(&state.panel_url, &state.profile)?;
        state.profile = updated;
        save_state(&state)?;
        Ok(state.redacted().profile)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn update_player_profile(
    display_name: Option<String>,
    title: Option<String>,
) -> Result<AuthProfile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = load_state();
        if state.profile.mode != "yggdrasil" {
            return Err("请先使用外置账号登录".to_string());
        }
        let updated = core_update_player_profile(
            &state.panel_url,
            &state.profile,
            display_name.as_deref(),
            title.as_deref(),
        )?;
        state.profile = updated;
        save_state(&state)?;
        Ok(state.redacted().profile)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn fetch_shop_catalog() -> Result<CosmeticsCatalog, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let state = load_state();
        core_fetch_shop_catalog(&state.panel_url)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn buy_cosmetic(item_id: String, auto_equip: Option<bool>) -> Result<AuthProfile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = load_state();
        if state.profile.mode != "yggdrasil" {
            return Err("请先使用外置账号登录后再购买装扮".to_string());
        }
        let updated = core_buy_cosmetic(
            &state.panel_url,
            &state.profile,
            &item_id,
            auto_equip.unwrap_or(true),
        )?;
        state.profile = updated;
        save_state(&state)?;
        Ok(state.redacted().profile)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn equip_cosmetic(item_type: String, item_id: Option<String>) -> Result<AuthProfile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = load_state();
        if state.profile.mode != "yggdrasil" {
            return Err("请先使用外置账号登录后再装备装扮".to_string());
        }
        let updated = core_equip_cosmetic(
            &state.panel_url,
            &state.profile,
            &item_type,
            item_id.as_deref(),
        )?;
        state.profile = updated;
        save_state(&state)?;
        Ok(state.redacted().profile)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn prepare_and_sync(
    app: AppHandle,
    loader: String,
    selected_optional_ids: Option<Vec<String>>,
) -> Result<PrepareAndSyncResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (state, manifest, report, prepared) =
            run_prepare_pipeline(&app, None, &loader, selected_optional_ids.as_deref())?;
        let instance_dir = default_instance_dir(&loader);
        let server_addr = resolve_effective_server_address(&state, &manifest.default_server_address);
        let built = build_launch_command(LaunchSpec {
            loader: &loader,
            minecraft_version: &manifest.minecraft_version,
            instance_dir: &instance_dir,
            java_executable: Some(&prepared.java_executable),
            authlib_injector_jar: prepared.authlib_injector_jar.as_deref(),
            memory_mb: state.memory_mb,
            server_address: server_addr,
            profile: &state.profile,
            prepared_runtime: Some(&prepared),
        });
        Ok(PrepareAndSyncResult {
            report,
            runtime: RuntimeSummary::from(&prepared),
            launch_command: built.display_command,
            manifest,
        })
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn one_click_launch(
    app: AppHandle,
    proc_state: State<'_, AppProcessState>,
    loader: String,
    selected_optional_ids: Option<Vec<String>>,
) -> Result<LaunchResult, String> {
    let ps = proc_state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Ok(guard) = ps.running.lock() {
            if let Some(ref cur) = *guard {
                return Err(format!("已有游戏进程正在运行 (PID {})，请先停止", cur.pid));
            }
        }

        let (state, manifest, report, prepared) =
            run_prepare_pipeline(&app, Some(&ps), &loader, selected_optional_ids.as_deref())?;

        let instance_dir = default_instance_dir(&loader);
        let server_addr = resolve_effective_server_address(&state, &manifest.default_server_address);

        let spec = LaunchSpec {
            loader: &loader,
            minecraft_version: &manifest.minecraft_version,
            instance_dir: &instance_dir,
            java_executable: Some(&prepared.java_executable),
            authlib_injector_jar: prepared.authlib_injector_jar.as_deref(),
            memory_mb: state.memory_mb,
            server_address: server_addr,
            profile: &state.profile,
            prepared_runtime: Some(&prepared),
        };

        let (mut child, built) = spawn_game_piped(spec)?;
        let pid = child.id();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        push_and_emit_log(
            &app,
            &ps,
            "system",
            format!(
                "已拉起 {} ({}) PID {} | classpath {} / module-path {}",
                loader.to_uppercase(),
                prepared.version_id,
                pid,
                built.classpath_count,
                built.module_path_count
            ),
        );

        if let Ok(mut guard) = ps.running.lock() {
            *guard = Some(RunningGame {
                pid,
                loader: loader.clone(),
                child,
            });
        }

        emit_game_state(
            &app,
            &ps,
            GameStateEvent {
                running: true,
                pid: Some(pid),
                loader: Some(loader.clone()),
                exit_code: None,
                message: format!("游戏运行中 (PID {pid})"),
            },
        );

        if let Some(out) = stdout {
            let app_out = app.clone();
            let ps_out = ps.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(out).lines().map_while(Result::ok) {
                    push_and_emit_log(&app_out, &ps_out, "stdout", line);
                }
            });
        }
        if let Some(err) = stderr {
            let app_err = app.clone();
            let ps_err = ps.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(err).lines().map_while(Result::ok) {
                    push_and_emit_log(&app_err, &ps_err, "stderr", line);
                }
            });
        }

        // Poll with try_wait every 150ms so stop_game can acquire the lock and kill immediately.
        let app_wait = app.clone();
        let ps_wait = ps.clone();
        let loader_wait = loader.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_millis(150));
            let exited = match ps_wait.running.lock() {
                Ok(mut guard) => match guard.as_mut() {
                    Some(game) if game.pid == pid => match game.child.try_wait() {
                        Ok(Some(status)) => {
                            let code = status.code();
                            *guard = None;
                            Some(code)
                        }
                        Ok(None) => None,
                        Err(_) => {
                            *guard = None;
                            Some(None)
                        }
                    },
                    _ => return,
                },
                Err(_) => return,
            };
            if let Some(code) = exited {
                let msg = match code {
                    Some(0) => "游戏已正常退出 (exit 0)".to_string(),
                    Some(c) => format!("游戏已退出 (exit {c})"),
                    None => "游戏进程已终止".to_string(),
                };
                push_and_emit_log(&app_wait, &ps_wait, "system", msg.clone());
                emit_game_state(
                    &app_wait,
                    &ps_wait,
                    GameStateEvent {
                        running: false,
                        pid: None,
                        loader: Some(loader_wait),
                        exit_code: code,
                        message: msg,
                    },
                );
                return;
            }
        });

        Ok(LaunchResult {
            pid,
            launch_command: built.display_command,
            runtime: RuntimeSummary::from(&prepared),
            report,
        })
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
async fn launch_game(
    app: AppHandle,
    proc_state: State<'_, AppProcessState>,
    loader: String,
) -> Result<LaunchResult, String> {
    one_click_launch(app, proc_state, loader, None).await
}

#[tauri::command]
async fn stop_game(
    app: AppHandle,
    proc_state: State<'_, AppProcessState>,
) -> Result<bool, String> {
    let ps = proc_state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let target = if let Ok(mut guard) = ps.running.lock() {
            guard.take()
        } else {
            return Err("获取进程锁失败".to_string());
        };
        let Some(mut game) = target else {
            return Ok(false);
        };
        let _ = game.child.kill();
        let code = game.child.wait().ok().and_then(|s| s.code());
        let msg = format!("已手动停止游戏进程 PID {}", game.pid);
        push_and_emit_log(&app, &ps, "system", msg.clone());
        emit_game_state(
            &app,
            &ps,
            GameStateEvent {
                running: false,
                pid: None,
                loader: Some(game.loader),
                exit_code: code,
                message: msg,
            },
        );
        Ok(true)
    })
    .await
    .map_err(|e| format!("后台任务失败: {e}"))?
}

#[tauri::command]
fn get_game_logs(proc_state: State<'_, AppProcessState>) -> Vec<GameLogEvent> {
    proc_state
        .logs
        .lock()
        .map(|b| b.iter().cloned().collect())
        .unwrap_or_default()
}

#[tauri::command]
fn get_game_status(proc_state: State<'_, AppProcessState>) -> GameStateEvent {
    if let Ok(guard) = proc_state.running.lock() {
        if let Some(ref game) = *guard {
            return GameStateEvent {
                running: true,
                pid: Some(game.pid),
                loader: Some(game.loader.clone()),
                exit_code: None,
                message: format!("游戏运行中 (PID {})", game.pid),
            };
        }
    }
    if let Ok(last) = proc_state.last_state.lock() {
        if let Some(ref evt) = *last {
            return evt.clone();
        }
    }
    GameStateEvent {
        running: false,
        pid: None,
        loader: None,
        exit_code: None,
        message: "就绪".to_string(),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppProcessState::default())
        .invoke_handler(tauri::generate_handler![
            get_launcher_state,
            save_launcher_state,
            detect_java_runtimes,
            install_java21,
            ping_server,
            fetch_manifest,
            login_account,
            register_account,
            refresh_player_profile,
            update_player_profile,
            upload_player_skin,
            set_player_skin_model,
            reset_player_skin,
            fetch_shop_catalog,
            buy_cosmetic,
            equip_cosmetic,
            prepare_and_sync,
            one_click_launch,
            launch_game,
            stop_game,
            get_game_logs,
            get_game_status,
        ])
        .run(tauri::generate_context!())
        .expect("error while running VoxelHaven Tauri Launcher");
}
