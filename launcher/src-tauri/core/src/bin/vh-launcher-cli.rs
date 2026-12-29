use std::path::PathBuf;
use voxelhaven_launcher_core::jvm_builder::{build_launch_command, LaunchSpec};
use voxelhaven_launcher_core::manifest_sync::{fetch_manifest, sync_instance};
use voxelhaven_launcher_core::state::default_instance_dir;
use voxelhaven_launcher_core::yggdrasil::{create_offline_profile, login_yggdrasil, AuthProfile};

fn get_arg(args: &[String], flag: &str) -> Option<String> {
    args.iter()
        .position(|a| a == flag)
        .and_then(|i| args.get(i + 1).cloned())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let cmd = args.get(1).map(String::as_str).unwrap_or("status");
    let panel_url = get_arg(&args, "--panel").unwrap_or_else(|| "http://127.0.0.1:3800".to_string());
    let loader = get_arg(&args, "--loader").unwrap_or_else(|| "hybrid".to_string());
    let instance_dir = get_arg(&args, "--instance-dir")
        .map(PathBuf::from)
        .unwrap_or_else(|| default_instance_dir(&loader));

    let res: Result<(), String> = (|| {
        match cmd {
            "status" => {
                let manifest = fetch_manifest(&panel_url, &loader)?;
                println!("{}", serde_json::to_string_pretty(&manifest).unwrap());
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
                    .unwrap_or(3072);
                let server = get_arg(&args, "--server").unwrap_or_else(|| "127.0.0.1:25565".to_string());
                let mode = get_arg(&args, "--mode").unwrap_or_else(|| "offline".to_string());
                let profile = if mode == "yggdrasil" {
                    AuthProfile {
                        mode: "yggdrasil".to_string(),
                        username: user,
                        uuid: "9b2f5a107c4e4b3a8e21102030405060".to_string(),
                        access_token: "dry-run-token".to_string(),
                        yggdrasil_url: Some(format!("{}/api/yggdrasil", panel_url.trim_end_matches('/'))),
                    }
                } else {
                    create_offline_profile(&user)
                };
                let built = build_launch_command(LaunchSpec {
                    loader: &loader,
                    minecraft_version: "1.21.1",
                    instance_dir: &instance_dir,
                    java_executable: None,
                    authlib_injector_jar: None,
                    memory_mb: mem,
                    server_address: Some(&server),
                    profile: &profile,
                });
                println!("{}", built.display_command);
            }
            _ => {
                return Err(
                    "用法: vh-launcher-cli <status|login|sync|launch> [--panel URL] [--loader hybrid|neoforge|fabric] [--instance-dir DIR]".to_string()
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
