pub mod authlib;
pub mod java_detect;
pub mod jvm_builder;
pub mod manifest_sync;
pub mod runtime;
pub mod state;
pub mod yggdrasil;

#[cfg(test)]
mod tests {
    use super::java_detect::parse_java_version_output;
    use super::jvm_builder::{build_launch_command, build_real_args, LaunchSpec};
    use super::manifest_sync::sha256_bytes;
    use super::runtime::{
        maven_coord_to_rel_path, maven_dedup_key, parse_fabric_version, parse_neoforge_version,
        rules_allow_os, OsRule, PreparedRuntime, Rule,
    };
    use super::yggdrasil::{create_offline_profile, offline_uuid};
    use std::path::Path;

    #[test]
    fn offline_uuid_is_deterministic_v3() {
        let u1 = offline_uuid("SteveAdmin");
        let u2 = offline_uuid("SteveAdmin");
        assert_eq!(u1, u2);
        assert_eq!(u1.len(), 32);
        assert_eq!(&u1[12..13], "3");
    }

    #[test]
    fn sha256_matches_known_vector() {
        assert_eq!(
            sha256_bytes(b"voxelhaven"),
            "e97a85aecf4778eb32b7d8bf07532759f8a9cfb9858a8ffbf9aded0b3f86afd7"
        );
    }

    #[test]
    fn parse_java_versions_correctly() {
        let j21 = "openjdk version \"21.0.13.1\" 2026-11-17 LTS\nOpenJDK Runtime Environment Temurin-21.0.13.1+2 (build 21.0.13.1+2-LTS)";
        let (major, ver, vendor) = parse_java_version_output(j21).unwrap();
        assert_eq!(major, 21);
        assert_eq!(ver, "21.0.13.1");
        assert_eq!(vendor, "Eclipse Temurin");

        let j8 = "java version \"1.8.0_392\"\nJava(TM) SE Runtime Environment (build 1.8.0_392-b08)";
        let (major8, ver8, vendor8) = parse_java_version_output(j8).unwrap();
        assert_eq!(major8, 8);
        assert_eq!(ver8, "1.8.0_392");
        assert_eq!(vendor8, "Oracle JDK");

        let j27 = "openjdk version \"27.0.1.1\" 2026-11-17\nOpenJDK Runtime Environment (build 27.0.1.1)";
        let (major27, ver27, _) = parse_java_version_output(j27).unwrap();
        assert_eq!(major27, 27);
        assert_eq!(ver27, "27.0.1.1");
    }

    #[test]
    fn maven_coords_and_dedup_keys_work() {
        assert_eq!(
            maven_coord_to_rel_path("org.ow2.asm:asm:9.10.1").unwrap(),
            "org/ow2/asm/asm/9.10.1/asm-9.10.1.jar"
        );
        assert_eq!(
            maven_coord_to_rel_path("org.lwjgl:lwjgl:3.3.3:natives-linux").unwrap(),
            "org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-linux.jar"
        );
        assert_eq!(
            maven_coord_to_rel_path("net.neoforged:srgutils:1.0.0@zip").unwrap(),
            "net/neoforged/srgutils/1.0.0/srgutils-1.0.0.zip"
        );
        assert_eq!(
            maven_dedup_key("com.google.guava:guava:32.1.2-jre"),
            "com.google.guava:guava:"
        );
        assert_eq!(
            maven_dedup_key("org.lwjgl:lwjgl:3.3.3:natives-linux"),
            "org.lwjgl:lwjgl:natives-linux"
        );
    }

    #[test]
    fn rules_filter_os_and_arch() {
        let linux_only = vec![Rule {
            action: "allow".to_string(),
            os: Some(OsRule {
                name: Some("linux".to_string()),
                arch: None,
            }),
            features: None,
        }];
        assert!(rules_allow_os(&linux_only, "linux", "x86_64"));
        assert!(!rules_allow_os(&linux_only, "windows", "x86_64"));

        let deny_osx = vec![
            Rule {
                action: "allow".to_string(),
                os: None,
                features: None,
            },
            Rule {
                action: "disallow".to_string(),
                os: Some(OsRule {
                    name: Some("osx".to_string()),
                    arch: None,
                }),
                features: None,
            },
        ];
        assert!(rules_allow_os(&deny_osx, "linux", "x86_64"));
        assert!(!rules_allow_os(&deny_osx, "osx", "arm64"));

        let x86_only = vec![Rule {
            action: "allow".to_string(),
            os: Some(OsRule {
                name: None,
                arch: Some("x86".to_string()),
            }),
            features: None,
        }];
        assert!(rules_allow_os(&x86_only, "linux", "x86"));
        assert!(!rules_allow_os(&x86_only, "linux", "x86_64"));
    }

    #[test]
    fn parse_loader_version_hints() {
        assert_eq!(
            parse_neoforge_version(Some("NeoForge 21.1.269 + Connector 2.0.0-beta.17")),
            "21.1.269"
        );
        assert_eq!(parse_neoforge_version(Some("21.1.269")), "21.1.269");
        assert_eq!(parse_neoforge_version(None), "21.1.269");
        assert_eq!(parse_fabric_version(Some("0.20.1")), "0.20.1");
        assert_eq!(parse_fabric_version(None), "0.20.1");
    }

    #[test]
    fn launch_command_supports_fabric_yggdrasil() {
        let mut profile = create_offline_profile("SteveAdmin");
        profile.mode = "yggdrasil".to_string();
        profile.access_token = "secret".to_string();
        profile.yggdrasil_url = Some("http://127.0.0.1:3800/api/yggdrasil".to_string());

        let cmd = build_launch_command(LaunchSpec {
            loader: "fabric",
            minecraft_version: "1.21.1",
            instance_dir: Path::new("/tmp/vh-fabric"),
            java_executable: None,
            authlib_injector_jar: Some("/tmp/authlib-injector.jar"),
            memory_mb: 4096,
            server_address: Some("127.0.0.1:25565"),
            profile: &profile,
            prepared_runtime: None,
        });
        assert!(!cmd.runtime_ready);
        assert!(cmd.display_command.contains("-Xmx4096M"));
        assert!(cmd
            .display_command
            .contains("-javaagent:/tmp/authlib-injector.jar=http://127.0.0.1:3800/api/yggdrasil"));
        assert!(cmd
            .display_command
            .contains("net.fabricmc.loader.impl.launch.knot.KnotClient"));
        assert!(cmd
            .display_command
            .contains("--quickPlayMultiplayer 127.0.0.1:25565"));
        assert!(!cmd.display_command.contains("secret"));
    }

    #[test]
    fn launch_command_supports_neoforge_offline() {
        let profile = create_offline_profile("Player1");
        let cmd = build_launch_command(LaunchSpec {
            loader: "neoforge",
            minecraft_version: "1.21.1",
            instance_dir: Path::new("/tmp/vh-nf"),
            java_executable: None,
            authlib_injector_jar: None,
            memory_mb: 2048,
            server_address: Some("play.voxelhaven.local:25565"),
            profile: &profile,
            prepared_runtime: None,
        });
        assert!(cmd.display_command.contains("-Xmx2048M"));
        assert!(!cmd.display_command.contains("-javaagent:"));
        assert!(cmd
            .display_command
            .contains("cpw.mods.bootstraplauncher.BootstrapLauncher"));
        assert!(cmd.display_command.contains("--userType legacy"));
    }

    #[test]
    fn launch_command_supports_real_hybrid_runtime() {
        let mut profile = create_offline_profile("SteveAdmin");
        profile.mode = "yggdrasil".to_string();
        profile.access_token = "super-secret-token".to_string();
        profile.yggdrasil_url = Some("http://127.0.0.1:3800/api/yggdrasil".to_string());

        let rt = PreparedRuntime {
            loader: "hybrid".to_string(),
            minecraft_version: "1.21.1".to_string(),
            version_id: "neoforge-21.1.269".to_string(),
            main_class: "cpw.mods.bootstraplauncher.BootstrapLauncher".to_string(),
            java_executable: "/opt/java21/bin/java".to_string(),
            runtime_dir: "/tmp/rt".to_string(),
            libraries_dir: "/tmp/rt/libraries".to_string(),
            assets_dir: "/tmp/rt/assets".to_string(),
            asset_index_id: "17".to_string(),
            classpath: vec![
                "/tmp/rt/libraries/net/neoforged/neoforge/21.1.269/neoforge-21.1.269-client.jar"
                    .to_string(),
            ],
            vanilla_jvm_args: vec!["-Djava.library.path=${natives_directory}".to_string()],
            loader_jvm_args: vec![
                "-DlibraryDirectory=/tmp/rt/libraries".to_string(),
                "-p".to_string(),
                "/tmp/rt/libraries/cpw/mods/bootstraplauncher/2.0.2/bootstraplauncher-2.0.2.jar"
                    .to_string(),
                "--add-modules".to_string(),
                "ALL-MODULE-PATH".to_string(),
            ],
            loader_game_args: vec![
                "--fml.neoForgeVersion".to_string(),
                "21.1.269".to_string(),
                "--launchTarget".to_string(),
                "forgeclient".to_string(),
            ],
            module_path: vec![
                "/tmp/rt/libraries/cpw/mods/bootstraplauncher/2.0.2/bootstraplauncher-2.0.2.jar"
                    .to_string(),
            ],
            authlib_injector_jar: Some("/tmp/rt/authlib-injector/authlib-injector.jar".to_string()),
            authlib_version: Some("1.2.8".to_string()),
            authlib_cached: true,
            assets_total: 0,
            assets_downloaded: 0,
            libraries_downloaded: 0,
        };

        let cmd = build_launch_command(LaunchSpec {
            loader: "hybrid",
            minecraft_version: "1.21.1",
            instance_dir: Path::new("/tmp/vh-hybrid"),
            java_executable: None,
            authlib_injector_jar: None,
            memory_mb: 4096,
            server_address: Some("127.0.0.1:25565"),
            profile: &profile,
            prepared_runtime: Some(&rt),
        });

        assert!(cmd.runtime_ready);
        assert_eq!(cmd.classpath_count, 1);
        assert_eq!(cmd.module_path_count, 1);
        assert_eq!(cmd.executable, "/opt/java21/bin/java");
        assert!(cmd.display_command.contains("-p "));
        assert!(cmd.display_command.contains("--add-modules ALL-MODULE-PATH"));
        assert!(cmd
            .display_command
            .contains("-DlibraryDirectory=/tmp/rt/libraries"));
        assert!(cmd.display_command.contains("-cp "));
        assert!(cmd.display_command.contains("--fml.neoForgeVersion 21.1.269"));
        assert!(cmd.display_command.contains("--launchTarget forgeclient"));
        assert!(cmd
            .display_command
            .contains("-javaagent:/tmp/rt/authlib-injector/authlib-injector.jar=http://127.0.0.1:3800/api/yggdrasil"));
        assert!(!cmd.display_command.contains("versions/1.21.1/1.21.1.jar"));
        assert!(!cmd.display_command.contains("super-secret-token"));
        assert!(cmd.display_command.contains("***REDACTED***"));

        let real_args = build_real_args(&cmd, &profile);
        assert!(real_args.contains(&"super-secret-token".to_string()));
        assert!(!real_args.contains(&"***REDACTED***".to_string()));
    }

    #[test]
    fn launch_command_supports_real_fabric_runtime() {
        let profile = create_offline_profile("FabricPlayer");
        let rt = PreparedRuntime {
            loader: "fabric".to_string(),
            minecraft_version: "1.21.1".to_string(),
            version_id: "fabric-loader-0.20.1-1.21.1".to_string(),
            main_class: "net.fabricmc.loader.impl.launch.knot.KnotClient".to_string(),
            java_executable: "/opt/java21/bin/java".to_string(),
            runtime_dir: "/tmp/rt".to_string(),
            libraries_dir: "/tmp/rt/libraries".to_string(),
            assets_dir: "/tmp/rt/assets".to_string(),
            asset_index_id: "17".to_string(),
            classpath: vec![
                "/tmp/rt/libraries/net/fabricmc/fabric-loader/0.20.1/fabric-loader-0.20.1.jar"
                    .to_string(),
                "/tmp/rt/versions/1.21.1/1.21.1.jar".to_string(),
            ],
            vanilla_jvm_args: vec!["-Djava.library.path=${natives_directory}".to_string()],
            loader_jvm_args: vec!["-DFabricMcEmu= net.minecraft.client.main.Main ".to_string()],
            loader_game_args: vec![],
            module_path: vec![],
            authlib_injector_jar: None,
            authlib_version: None,
            authlib_cached: false,
            assets_total: 0,
            assets_downloaded: 0,
            libraries_downloaded: 0,
        };

        let cmd = build_launch_command(LaunchSpec {
            loader: "fabric",
            minecraft_version: "1.21.1",
            instance_dir: Path::new("/tmp/vh-fabric"),
            java_executable: None,
            authlib_injector_jar: None,
            memory_mb: 3072,
            server_address: None,
            profile: &profile,
            prepared_runtime: Some(&rt),
        });

        assert!(cmd.runtime_ready);
        assert_eq!(cmd.module_path_count, 0);
        assert!(cmd
            .display_command
            .contains("/tmp/rt/versions/1.21.1/1.21.1.jar"));
        assert!(cmd
            .display_command
            .contains("net.fabricmc.loader.impl.launch.knot.KnotClient"));
        assert!(cmd.display_command.contains("-DFabricMcEmu="));
        assert!(!cmd.args.contains(&"-p".to_string()));
    }

    #[test]
    fn validate_safe_filename_blocks_path_traversal() {
        use super::manifest_sync::validate_safe_filename;
        assert!(validate_safe_filename("connector-2.0.0-beta.17+1.21.1-full.jar").is_ok());
        assert!(validate_safe_filename("../evil.jar").is_err());
        assert!(validate_safe_filename("/etc/passwd").is_err());
        assert!(validate_safe_filename("sub/mod.jar").is_err());
        assert!(validate_safe_filename("..").is_err());
        assert!(validate_safe_filename("").is_err());
    }

    #[test]
    fn state_patch_clears_and_preserves_java_path_across_save_reload() {
        use super::state::{
            apply_state_patch, load_state_from, save_state_to, LauncherState, LauncherStatePatch,
        };
        let dir = std::env::temp_dir().join(format!("vh-state-patch-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let state_file = dir.join("launcher-state.json");

        let mut state = LauncherState::default();
        let set_patch: LauncherStatePatch =
            serde_json::from_str(r#"{"javaPath":"/opt/jdk21/bin/java"}"#).unwrap();
        apply_state_patch(&mut state, set_patch);
        save_state_to(&state_file, &state).unwrap();

        let mut reloaded = load_state_from(&state_file);
        assert_eq!(reloaded.java_path.as_deref(), Some("/opt/jdk21/bin/java"));

        // Omitting javaPath must preserve the existing override.
        let omitted_patch: LauncherStatePatch = serde_json::from_str(r#"{"memoryMb":6144}"#).unwrap();
        assert_eq!(omitted_patch.java_path, None);
        apply_state_patch(&mut reloaded, omitted_patch);
        save_state_to(&state_file, &reloaded).unwrap();
        let reloaded_again = load_state_from(&state_file);
        assert_eq!(reloaded_again.memory_mb, 6144);
        assert_eq!(
            reloaded_again.java_path.as_deref(),
            Some("/opt/jdk21/bin/java")
        );

        // Explicit null must clear the saved override.
        let clear_patch: LauncherStatePatch = serde_json::from_str(r#"{"javaPath":null}"#).unwrap();
        assert_eq!(clear_patch.java_path, Some(None));
        let mut to_clear = reloaded_again;
        apply_state_patch(&mut to_clear, clear_patch);
        save_state_to(&state_file, &to_clear).unwrap();
        let cleared = load_state_from(&state_file);
        assert_eq!(cleared.java_path, None);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn display_command_quotes_empty_spaces_and_dollar_signs() {
        use super::jvm_builder::{quote_posix_arg, quote_windows_arg};
        assert_eq!(quote_posix_arg(""), "''");
        assert_eq!(quote_posix_arg("hello world"), "'hello world'");
        assert_eq!(quote_posix_arg("$HOME/test"), "'$HOME/test'");
        assert_eq!(quote_posix_arg("a'b"), "'a'\\''b'");
        assert_eq!(quote_windows_arg(""), "\"\"");
        assert_eq!(quote_windows_arg("hello world"), "\"hello world\"");
        assert_eq!(quote_windows_arg("a\"b\\"), "\"a\\\"b\\\\\"");

        let profile = create_offline_profile("User $1");
        let cmd = build_launch_command(LaunchSpec {
            loader: "fabric",
            minecraft_version: "1.21.1",
            instance_dir: Path::new("/tmp/vh space/$dir"),
            java_executable: Some("/opt/my java/bin/java"),
            authlib_injector_jar: None,
            memory_mb: 2048,
            server_address: None,
            profile: &profile,
            prepared_runtime: None,
        });
        assert!(!cmd.args.iter().any(|a| a.is_empty()));
        assert!(cmd.display_command.contains("'/opt/my java/bin/java'"));
        assert!(cmd.display_command.contains("'User $1'"));
        assert!(cmd.display_command.contains("'/tmp/vh space/$dir'"));
    }

    #[test]
    fn replace_file_via_backup_overwrites_corrupted_existing_file() {
        use super::state::replace_file_via_backup;
        let dir = std::env::temp_dir().join(format!("vh-replace-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let dest = dir.join("lib.jar");
        let tmp = dir.join(".lib.jar.tmp");
        std::fs::write(&dest, b"corrupted").unwrap();
        std::fs::write(&tmp, b"valid-new-bytes").unwrap();

        replace_file_via_backup(&tmp, &dest).unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"valid-new-bytes");
        assert!(!tmp.exists());
        assert!(!dir.join(".lib.jar.bak.tmp").exists());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parse_hex_digest_validates_neoforge_checksums() {
        use super::runtime::parse_hex_digest;
        let valid_sha256 = "055ACC0E97AB089923F47359A3D1395E11A5E571FE152ACE0AF1F27745D3696C  installer.jar\n";
        assert_eq!(
            parse_hex_digest(valid_sha256, 64).as_deref(),
            Some("055acc0e97ab089923f47359a3d1395e11a5e571fe152ace0af1f27745d3696c")
        );
        let valid_sha1 = "39b3e7c8218de489a460a7a2bd9f0709aa3146cf";
        assert_eq!(parse_hex_digest(valid_sha1, 40).as_deref(), Some(valid_sha1));
        assert!(parse_hex_digest("<html>404</html>", 64).is_none());
        assert!(parse_hex_digest("zzzb3e7c8218de489a460a7a2bd9f0709aa3146cf", 40).is_none());
        assert!(parse_hex_digest("abcd", 64).is_none());
    }

    #[test]
    fn default_state_enables_auto_connect_and_parses_cosmetics() {
        use super::state::LauncherState;
        use super::yggdrasil::{AuthProfile, CosmeticsCatalog};

        let def = LauncherState::default();
        assert!(def.auto_connect);

        let prof: AuthProfile = serde_json::from_str(
            r#"{
              "mode":"yggdrasil",
              "username":"vh_12345678",
              "uuid":"abc",
              "accessToken":"tok",
              "displayName":"星辰旅人",
              "title":"初来乍到",
              "starCoins":150,
              "ownedCosmetics":["starlight_cape"],
              "equippedCapeId":"starlight_cape"
            }"#,
        )
        .unwrap();
        assert_eq!(prof.display_name.as_deref(), Some("星辰旅人"));
        assert_eq!(prof.star_coins, 150);
        assert_eq!(prof.equipped_cape_id.as_deref(), Some("starlight_cape"));

        let catalog: CosmeticsCatalog = serde_json::from_str(
            r##"{
              "capes":[{"id":"starlight_cape","type":"cape","name":"星辉旅人披风","description":"d","price":50,"previewColor":"#1b2848","accentColor":"#4ad7df","textureUrl":"http://127.0.0.1:3800/textures/a.png"}],
              "trails":[],
              "titles":[]
            }"##,
        )
        .unwrap();
        assert_eq!(catalog.capes.len(), 1);
        assert_eq!(catalog.capes[0].price, 50);
    }

    #[test]
    fn default_state_uses_manifest_default_server_address_for_auto_connect() {
        use super::state::{resolve_effective_server_address, LauncherState};

        let mut state = LauncherState::default();
        assert!(state.auto_connect);
        assert_eq!(state.server_address, "");
        assert_eq!(
            resolve_effective_server_address(&state, "play.voxelhaven.gg:25565"),
            Some("play.voxelhaven.gg:25565")
        );

        state.server_address = "custom.host:25577".to_string();
        assert_eq!(
            resolve_effective_server_address(&state, "play.voxelhaven.gg:25565"),
            Some("custom.host:25577")
        );

        state.auto_connect = false;
        assert_eq!(
            resolve_effective_server_address(&state, "play.voxelhaven.gg:25565"),
            None
        );
    }

    #[test]
    fn panel_origin_mismatch_blocks_token_leak_and_clears_stale_session() {
        use super::state::{apply_state_patch, LauncherState, LauncherStatePatch};
        use super::yggdrasil::{ensure_profile_matches_panel, origins_match, AuthProfile};

        assert!(origins_match(
            "http://127.0.0.1:3800",
            "http://127.0.0.1:3800/api/yggdrasil"
        ));
        assert!(origins_match(
            "https://panel.example",
            "https://panel.example:443/api/yggdrasil"
        ));
        assert!(!origins_match(
            "http://127.0.0.1:3800",
            "http://127.0.0.1:3900/api/yggdrasil"
        ));
        assert!(!origins_match(
            "http://127.0.0.1:3800",
            "http://evil.example:3800/api/yggdrasil"
        ));

        let base = LauncherState::default();
        let mut state = LauncherState {
            panel_url: "http://127.0.0.1:3800".to_string(),
            profile: AuthProfile {
                mode: "yggdrasil".to_string(),
                access_token: "secret-token-A".to_string(),
                yggdrasil_url: Some("http://127.0.0.1:3800/api/yggdrasil".to_string()),
                ..base.profile
            },
            ..base
        };

        assert!(ensure_profile_matches_panel("http://127.0.0.1:3800", &state.profile).is_ok());
        assert!(ensure_profile_matches_panel("http://127.0.0.1:3900", &state.profile).is_err());
        assert!(ensure_profile_matches_panel("http://evil.example:3800", &state.profile).is_err());

        // Switching panel_url in state patch must clear stale Yggdrasil session.
        let patch: LauncherStatePatch =
            serde_json::from_str(r#"{"panelUrl":"http://other.example:3800"}"#).unwrap();
        apply_state_patch(&mut state, patch);
        assert_eq!(state.panel_url, "http://other.example:3800");
        assert_eq!(state.profile.mode, "offline");
        assert_eq!(state.profile.access_token, "0");
        assert_eq!(state.profile.yggdrasil_url, None);
    }
}
