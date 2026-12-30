use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::process::{Child, Command, Stdio};

use crate::runtime::{classpath_separator, PreparedRuntime};
use crate::state::default_runtime_dir;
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
    pub prepared_runtime: Option<&'a PreparedRuntime>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuiltLaunchCommand {
    pub executable: String,
    pub args: Vec<String>,
    pub display_command: String,
    pub instance_dir: String,
    pub classpath_count: usize,
    pub module_path_count: usize,
    pub runtime_ready: bool,
}

/// Quotes an argument safely for POSIX shells (`sh`/`bash`/`zsh`), preserving empty strings and metacharacters.
pub fn quote_posix_arg(arg: &str) -> String {
    if arg.is_empty() {
        return "''".to_string();
    }
    if arg.chars().all(|c| {
        c.is_ascii_alphanumeric()
            || matches!(c, '.' | '_' | '-' | '/' | ':' | '=' | '@' | '+' | ',')
    }) {
        return arg.to_string();
    }
    format!("'{}'", arg.replace('\'', "'\\''"))
}

/// Quotes an argument safely for Windows command lines (`cmd`/CreateProcess).
pub fn quote_windows_arg(arg: &str) -> String {
    if arg.is_empty() {
        return "\"\"".to_string();
    }
    if arg.chars().all(|c| {
        c.is_ascii_alphanumeric()
            || matches!(c, '.' | '_' | '-' | '/' | '\\' | ':' | '=' | '@' | '+' | ',')
    }) {
        return arg.to_string();
    }
    let mut out = String::with_capacity(arg.len() + 2);
    out.push('"');
    let mut backslashes = 0usize;
    for ch in arg.chars() {
        if ch == '\\' {
            backslashes += 1;
        } else if ch == '"' {
            for _ in 0..(backslashes * 2 + 1) {
                out.push('\\');
            }
            out.push('"');
            backslashes = 0;
        } else {
            for _ in 0..backslashes {
                out.push('\\');
            }
            out.push(ch);
            backslashes = 0;
        }
    }
    for _ in 0..(backslashes * 2) {
        out.push('\\');
    }
    out.push('"');
    out
}

fn format_display_command(java: &str, args: &[String]) -> String {
    std::iter::once(java)
        .chain(args.iter().map(String::as_str))
        .map(|a| {
            if cfg!(windows) {
                quote_windows_arg(a)
            } else {
                quote_posix_arg(a)
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn expand_runtime_arg(
    arg: &str,
    natives_dir: &Path,
    libraries_dir: &str,
    version_id: &str,
) -> String {
    arg.replace("${natives_directory}", &natives_dir.to_string_lossy())
        .replace("${launcher_name}", "VoxelHavenLauncher")
        .replace("${launcher_version}", "1.0.0")
        .replace("${library_directory}", libraries_dir)
        .replace("${classpath_separator}", classpath_separator())
        .replace("${version_name}", version_id)
}

/// Builds a JVM launch command. When `spec.prepared_runtime` is `Some`, emits real
/// `-p` / `-cp` / LWJGL / FML args ready to boot Minecraft 1.21.1; otherwise emits a template preview.
pub fn build_launch_command(spec: LaunchSpec<'_>) -> BuiltLaunchCommand {
    let loader = crate::state::normalize_loader(spec.loader);
    let max_mem = spec.memory_mb.max(1024);
    let min_mem = max_mem.clamp(512, 1024);

    let mut args = vec![
        format!("-Xms{min_mem}M"),
        format!("-Xmx{max_mem}M"),
        "-XX:+UseG1GC".to_string(),
        "-XX:+ParallelRefProcEnabled".to_string(),
        "-XX:MaxGCPauseMillis=100".to_string(),
        "-XX:+UnlockExperimentalVMOptions".to_string(),
        "-XX:+DisableExplicitGC".to_string(),
    ];

    let (java, classpath_count, module_path_count, runtime_ready) = if let Some(rt) =
        spec.prepared_runtime
    {
        let java_bin = spec
            .java_executable
            .unwrap_or(&rt.java_executable)
            .to_string();
        let natives_dir = spec.instance_dir.join("natives");

        for jvm_arg in &rt.vanilla_jvm_args {
            args.push(expand_runtime_arg(
                jvm_arg,
                &natives_dir,
                &rt.libraries_dir,
                &rt.version_id,
            ));
        }

        if spec.profile.mode == "yggdrasil" {
            if let Some(ygg_url) = &spec.profile.yggdrasil_url {
                let injector = spec
                    .authlib_injector_jar
                    .map(ToOwned::to_owned)
                    .or_else(|| rt.authlib_injector_jar.clone())
                    .unwrap_or_else(|| {
                        default_runtime_dir()
                            .join("authlib-injector")
                            .join("authlib-injector.jar")
                            .to_string_lossy()
                            .to_string()
                    });
                args.push(format!("-javaagent:{injector}={ygg_url}"));
            }
        }

        for jvm_arg in &rt.loader_jvm_args {
            args.push(expand_runtime_arg(
                jvm_arg,
                &natives_dir,
                &rt.libraries_dir,
                &rt.version_id,
            ));
        }

        args.push("-cp".to_string());
        args.push(rt.classpath.join(classpath_separator()));
        args.push(rt.main_class.clone());

        args.extend([
            "--username".to_string(),
            spec.profile.username.clone(),
            "--version".to_string(),
            rt.version_id.clone(),
            "--gameDir".to_string(),
            spec.instance_dir.to_string_lossy().to_string(),
            "--assetsDir".to_string(),
            rt.assets_dir.clone(),
            "--assetIndex".to_string(),
            rt.asset_index_id.clone(),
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
            "--versionType".to_string(),
            "VoxelHaven".to_string(),
        ]);

        for game_arg in &rt.loader_game_args {
            args.push(game_arg.clone());
        }

        (java_bin, rt.classpath.len(), rt.module_path.len(), true)
    } else {
        let java_bin = spec.java_executable.unwrap_or("java").to_string();
        args.push("-Dminecraft.launcher.brand=VoxelHavenTauriLauncher".to_string());
        args.push("-Dminecraft.launcher.version=1.0.0".to_string());

        if spec.profile.mode == "yggdrasil" {
            if let Some(ygg_url) = &spec.profile.yggdrasil_url {
                let injector = spec
                    .authlib_injector_jar
                    .map(ToOwned::to_owned)
                    .unwrap_or_else(|| {
                        default_runtime_dir()
                            .join("authlib-injector")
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

        (java_bin, 0, 0, false)
    };

    if let Some(addr) = spec.server_address {
        if !addr.trim().is_empty() {
            args.push("--quickPlayMultiplayer".to_string());
            args.push(addr.trim().to_string());
        }
    }

    let display_command = format_display_command(&java, &args);
    BuiltLaunchCommand {
        executable: java,
        args,
        display_command,
        instance_dir: spec.instance_dir.to_string_lossy().to_string(),
        classpath_count,
        module_path_count,
        runtime_ready,
    }
}

/// Replaces `"***REDACTED***"` ONLY when immediately following `"--accessToken"`.
pub fn build_real_args(built: &BuiltLaunchCommand, profile: &AuthProfile) -> Vec<String> {
    let mut real = Vec::with_capacity(built.args.len());
    let mut after_access_token = false;
    for arg in &built.args {
        if after_access_token && arg == "***REDACTED***" {
            real.push(profile.access_token.clone());
        } else {
            real.push(arg.clone());
        }
        after_access_token = arg == "--accessToken";
    }
    real
}

pub fn spawn_game_piped(spec: LaunchSpec<'_>) -> Result<(Child, BuiltLaunchCommand), String> {
    fs::create_dir_all(spec.instance_dir)
        .map_err(|e| format!("创建实例目录失败 {}: {e}", spec.instance_dir.display()))?;
    fs::create_dir_all(spec.instance_dir.join("natives"))
        .map_err(|e| format!("创建 natives 目录失败: {e}"))?;

    let built = build_launch_command(spec.clone());
    let real_args = build_real_args(&built, spec.profile);

    let mut cmd = Command::new(&built.executable);
    cmd.args(real_args)
        .current_dir(spec.instance_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let child = cmd
        .spawn()
        .map_err(|e| format!("启动 Java 进程失败 ({}): {e}", built.executable))?;
    Ok((child, built))
}

pub fn spawn_game(spec: LaunchSpec<'_>) -> Result<u32, String> {
    let (child, _) = spawn_game_piped(spec)?;
    Ok(child.id())
}
