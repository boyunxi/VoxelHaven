use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use voxelhaven_launcher_core::java_detect::{detect_java_runtimes, resolve_java_executable};
use voxelhaven_launcher_core::jvm_builder::{build_launch_command, spawn_game_piped, LaunchSpec};
use voxelhaven_launcher_core::manifest_sync::{fetch_manifest, sync_instance};
use voxelhaven_launcher_core::runtime::{
    load_prepared_runtime_if_ready, prepare_runtime, BootstrapProgress, RuntimePrepareOptions,
};
use voxelhaven_launcher_core::state::{default_instance_dir, default_runtime_dir};
use voxelhaven_launcher_core::yggdrasil::{create_offline_profile, login_yggdrasil, AuthProfile};

fn get_arg(args: &[String], flag: &str) -> Option<String> {
    args.iter()
        .position(|a| a == flag)
        .and_then(|i| args.get(i + 1).cloned())
}

fn has_flag(args: &[String], flag: &str) -> bool {
    args.iter().any(|a| a == flag)
}

fn print_progress(p: BootstrapProgress) {
    eprintln!(
        "[{:5.1}%] [{}] {}",
        p.percent,
        p.stage,
        p.message
    );
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let cmd = args.get(1).map(String::as_str).unwrap_or("status");
    let panel_url =
        get_arg(&args, "--panel").unwrap_or_else(|| "http://127.0.0.1:3800".to_string());
    let loader = get_arg(&args, "--loader").unwrap_or_else(|| "hybrid".to_string());
    let instance_dir = get_arg(&args, "--instance-dir")
        .map(PathBuf::from)
        .unwrap_or_else(|| default_instance_dir(&loader));
    let runtime_dir = get_arg(&args, "--runtime-dir")
        .map(PathBuf::from)
        .unwrap_or_else(default_runtime_dir);
    let custom_java = get_arg(&args, "--java");

    let res: Result<(), String> = (|| {
        match cmd {
            "status" => {
                let manifest = fetch_manifest(&panel_url, &loader)?;
                println!("{}", serde_json::to_string_pretty(&manifest).unwrap());
            }
            "java" => {
                let report = detect_java_runtimes(custom_java.as_deref());
                println!("{}", serde_json::to_string_pretty(&report).unwrap());
            }
            "prepare" => {
                let skip_assets = has_flag(&args, "--skip-assets");
                let with_authlib = has_flag(&args, "--with-authlib");
                let java = resolve_java_executable(custom_java.as_deref())?;
                eprintln!(
                    "[VoxelHaven CLI] 使用 Java {} ({}) -> {}",
                    java.major_version, java.vendor, java.path
                );
                let opts = RuntimePrepareOptions {
                    loader: &loader,
                    minecraft_version: "1.21.1",
                    loader_version_hint: None,
                    runtime_dir: &runtime_dir,
                    java_executable: &java.path,
                    skip_assets,
                    ensure_authlib: with_authlib,
                    require_authlib: false,
                };
                let cb = |p: BootstrapProgress| print_progress(p);
                let prepared = prepare_runtime(&opts, Some(&cb))?;
                println!("{}", serde_json::to_string_pretty(&prepared).unwrap());
            }
            "login" => {
                let user = get_arg(&args, "--user").unwrap_or_else(|| "SteveAdmin".to_string());
                let pass = get_arg(&args, "--pass").unwrap_or_default();
                let mut profile = if pass.is_empty() {
                    create_offline_profile(&user)
                } else {
                    login_yggdrasil(&panel_url, &user, &pass)?
                };
                if profile.mode == "yggdrasil" {
                    profile.access_token = "***OK***".to_string();
                }
                println!("{}", serde_json::to_string_pretty(&profile).unwrap());
            }
            "sync" => {
                let (manifest, report) = sync_instance(&panel_url, &loader, &instance_dir, None)?;
                println!(
                    "[VoxelHaven Tauri Core CLI] 同步完成 ({} {})",
                    manifest.loader, manifest.minecraft_version
                );
                println!("{}", serde_json::to_string_pretty(&report).unwrap());
            }
            "launch" => {
                let user = get_arg(&args, "--user").unwrap_or_else(|| "SteveAdmin".to_string());
                let mem: u32 = get_arg(&args, "--memory")
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(4096);
                let server = get_arg(&args, "--server");
                let mode = get_arg(&args, "--mode").unwrap_or_else(|| "offline".to_string());
                let do_exec = has_flag(&args, "--exec");
                let skip_assets = has_flag(&args, "--skip-assets");

                let profile = if mode == "yggdrasil" {
                    AuthProfile {
                        mode: "yggdrasil".to_string(),
                        username: user,
                        uuid: "9b2f5a107c4e4b3a8e21102030405060".to_string(),
                        access_token: "dry-run-token".to_string(),
                        yggdrasil_url: Some(format!(
                            "{}/api/yggdrasil",
                            panel_url.trim_end_matches('/')
                        )),
                    }
                } else {
                    create_offline_profile(&user)
                };

                let java_path = resolve_java_executable(custom_java.as_deref())
                    .ok()
                    .map(|j| j.path);

                let prepared = if do_exec {
                    let java = resolve_java_executable(custom_java.as_deref())?;
                    let cb = |p: BootstrapProgress| print_progress(p);
                    Some(prepare_runtime(
                        &RuntimePrepareOptions {
                            loader: &loader,
                            minecraft_version: "1.21.1",
                            loader_version_hint: None,
                            runtime_dir: &runtime_dir,
                            java_executable: &java.path,
                            skip_assets,
                            ensure_authlib: profile.mode == "yggdrasil",
                            require_authlib: profile.mode == "yggdrasil",
                        },
                        Some(&cb),
                    )?)
                } else {
                    java_path.as_deref().and_then(|jp| {
                        load_prepared_runtime_if_ready(&loader, "1.21.1", None, &runtime_dir, jp)
                    })
                };

                let spec = LaunchSpec {
                    loader: &loader,
                    minecraft_version: "1.21.1",
                    instance_dir: &instance_dir,
                    java_executable: java_path.as_deref(),
                    authlib_injector_jar: None,
                    memory_mb: mem,
                    server_address: server.as_deref(),
                    profile: &profile,
                    prepared_runtime: prepared.as_ref(),
                };

                if do_exec {
                    let (mut child, built) = spawn_game_piped(spec)?;
                    eprintln!("[VoxelHaven CLI] 已启动进程 PID {}", child.id());
                    eprintln!("[VoxelHaven CLI] 命令: {}", built.display_command);
                    let stdout = child.stdout.take();
                    let stderr = child.stderr.take();
                    std::thread::scope(|scope| {
                        let h1 = stdout.map(|o| {
                            scope.spawn(move || {
                                for line in BufReader::new(o).lines().map_while(Result::ok) {
                                    println!("{line}");
                                }
                            })
                        });
                        let h2 = stderr.map(|e| {
                            scope.spawn(move || {
                                for line in BufReader::new(e).lines().map_while(Result::ok) {
                                    eprintln!("{line}");
                                }
                            })
                        });
                        if let Some(h) = h1 {
                            let _ = h.join();
                        }
                        if let Some(h) = h2 {
                            let _ = h.join();
                        }
                    });
                    let status = child.wait().map_err(|e| format!("等待游戏进程失败: {e}"))?;
                    eprintln!("[VoxelHaven CLI] 进程退出: {:?}", status.code());
                } else {
                    let built = build_launch_command(spec);
                    println!("{}", built.display_command);
                }
            }
            _ => {
                return Err(
                    "用法: vh-launcher-cli <status|java|prepare|login|sync|launch> [--panel URL] [--loader hybrid|neoforge|fabric] [--instance-dir DIR] [--runtime-dir DIR] [--java PATH] [--skip-assets] [--with-authlib] [--exec]".to_string(),
                );
            }
        }
        Ok(())
    })();

    if let Err(err) = res {
        eprintln!("[Error] {err}");
        std::process::exit(1);
    }
}
