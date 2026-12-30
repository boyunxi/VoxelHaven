use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

use crate::state::voxelhaven_home_dir;
use crate::yggdrasil::AuthProfile;

#[derive(Debug, Clone)]
pub struct LaunchSpec<'a> {
    pub loader: &'a str,
    pub minecraft_version: &'a str,
    pub instance_dir: &'a Path,
    pub java_executable: Option<&'a str>,
    pub authlib_injector_jar: Option<&'a str>,
    pub memory_mb: u32,
    pub server_address: Option<&'a str>,
    pub profile: &'a AuthProfile,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuiltLaunchCommand {
    pub executable: String,
    pub args: Vec<String>,
    pub display_command: String,
    pub instance_dir: String,
}

/// Builds a preview/template JVM launch command for the selected loader.
/// Full Mojang + NeoForge/Fabric classpath & version-profile bootstrapping is tracked for PR #2.
pub fn build_launch_command(spec: LaunchSpec<'_>) -> BuiltLaunchCommand {
    let loader = crate::state::normalize_loader(spec.loader);
    let java = spec.java_executable.unwrap_or("java").to_string();
    let max_mem = spec.memory_mb.max(1024);
    let min_mem = max_mem.min(1024).max(512);

    let mut args = vec![
        format!("-Xms{min_mem}M"),
        format!("-Xmx{max_mem}M"),
        "-XX:+UseG1GC".to_string(),
        "-XX:+ParallelRefProcEnabled".to_string(),
        "-XX:MaxGCPauseMillis=100".to_string(),
        "-XX:+UnlockExperimentalVMOptions".to_string(),
        "-XX:+DisableExplicitGC".to_string(),
        "-Dminecraft.launcher.brand=VoxelHavenTauriLauncher".to_string(),
        "-Dminecraft.launcher.version=1.0.0".to_string(),
    ];

    if spec.profile.mode == "yggdrasil" {
        if let Some(ygg_url) = &spec.profile.yggdrasil_url {
            let injector = spec
                .authlib_injector_jar
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| {
                    voxelhaven_home_dir()
                        .join("authlib-injector.jar")
                        .to_string_lossy()
                        .to_string()
                });
            args.push(format!("-javaagent:{injector}={ygg_url}"));
        }
    }

    let main_class = if loader == "neoforge" || loader == "hybrid" {
        "cpw.mods.bootstraplauncher.BootstrapLauncher"
    } else {
        "net.fabricmc.loader.impl.launch.knot.KnotClient"
    };

    let assets_dir = spec.instance_dir.join("assets");
    args.extend([
        main_class.to_string(),
        "--username".to_string(),
        spec.profile.username.clone(),
        "--version".to_string(),
        format!("VoxelHaven-{loader}-{}", spec.minecraft_version),
        "--gameDir".to_string(),
        spec.instance_dir.to_string_lossy().to_string(),
        "--assetsDir".to_string(),
        assets_dir.to_string_lossy().to_string(),
        "--assetIndex".to_string(),
        "17".to_string(),
        "--uuid".to_string(),
        spec.profile.uuid.clone(),
        "--accessToken".to_string(),
        if spec.profile.mode == "yggdrasil" {
            "***REDACTED***".to_string()
        } else {
            "0".to_string()
        },
        "--userType".to_string(),
        if spec.profile.mode == "yggdrasil" {
            "mojang".to_string()
        } else {
            "legacy".to_string()
        },
    ]);

    if let Some(addr) = spec.server_address {
        if !addr.trim().is_empty() {
            args.push("--quickPlayMultiplayer".to_string());
            args.push(addr.trim().to_string());
        }
    }

    let display_parts: Vec<String> = std::iter::once(java.clone())
        .chain(args.iter().cloned())
        .map(|a| {
            if a.contains(' ') {
                format!("\"{a}\"")
            } else {
                a
            }
        })
        .collect();

    BuiltLaunchCommand {
        executable: java,
        args,
        display_command: display_parts.join(" "),
        instance_dir: spec.instance_dir.to_string_lossy().to_string(),
    }
}

pub fn spawn_game(spec: LaunchSpec<'_>) -> Result<u32, String> {
    let built = build_launch_command(spec.clone());
    let mut cmd = Command::new(&built.executable);
    // Replace redacted access token for actual spawn
    let real_args: Vec<String> = built
        .args
        .into_iter()
        .map(|a| {
            if a == "***REDACTED***" {
                spec.profile.access_token.clone()
            } else {
                a
            }
        })
        .collect();
    cmd.args(real_args).current_dir(spec.instance_dir);
    let child = cmd
        .spawn()
        .map_err(|e| format!("启动 Java 进程失败 ({}): {e}", built.executable))?;
    Ok(child.id())
}
